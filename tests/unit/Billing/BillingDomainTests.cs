using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Orders.Pricing;
using RestaurantOrder.Domain.Tenants;
using Xunit;

namespace RestaurantOrder.UnitTests.Billing;

public class BillingDomainTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 16, 20, 0, 0, TimeSpan.Zero);
    private static readonly PaymentActor Cashier = new(Guid.NewGuid(), "Cashier");
    private static readonly PaymentActor Manager = new(Guid.NewGuid(), "BranchManager");

    private static Order CreateOrder(bool pricesIncludeTax, int serviceBps, params (long Price, int Quantity, int TaxBps)[] lines)
    {
        var tenant = TenantId.New();
        var items = lines.Select((l, i) => OrderItem.Create(
            OrderId.New(), tenant, RestaurantOrder.Domain.Catalog.MenuItemId.New(), null, $"Ürün {i}", null, l.Quantity, l.Price, l.TaxBps)).ToList();
        long net = 0, tax = 0;
        foreach (var l in lines)
        {
            var (_, lineNet, lineTax) = OrderPricingCalculator.CalculateLineItemFinancials(l.Price, 0, l.Quantity, l.TaxBps, pricesIncludeTax);
            net += lineNet;
            tax += lineTax;
        }

        var (service, total) = OrderPricingCalculator.CalculateOrderTotals(net, tax, serviceBps > 0, serviceBps);
        return Order.CreateSubmittedWithTotals(
            tenant, BranchId.New(), DiningSessionId.New(), RestaurantTableId.New(), 1, OrderSource.Staff, Currency.Default,
            $"k-{Guid.NewGuid():N}", items, net, tax, service, total);
    }

    private static Bill OpenBill(Order order)
    {
        var bill = Bill.Open(order.TenantId, order.BranchId, order.DiningSessionId, order.Currency, Now);
        bill.ApplyCalculation(BillCalculator.Calculate([order]), Now);
        return bill;
    }

    private static BillPayment Pay(Bill bill, long amount, PaymentMethod method = PaymentMethod.Cash, long tip = 0,
        TipDestination? destination = null, Guid? waiter = null, long? tendered = null, string? reference = null)
    {
        var payment = BillPayment.Create(
            bill, method, amount, tip, destination, waiter, tendered, reference, [], Cashier, Guid.NewGuid().ToString("N"), "f", Now);
        bill.RecordPayment(payment, Now);
        return payment;
    }

    private static BillRefund Refund(Bill bill, BillPayment payment, long amount, long tip = 0, params BillRefund[] previous)
    {
        var refund = BillRefund.Create(payment, previous, amount, tip, "Yanlış kayıt", Cashier.UserId, Manager, Guid.NewGuid().ToString("N"), "f", Now);
        bill.RecordRefund(refund, Now);
        return refund;
    }

    private static void AssertBalanced(BillCalculation c)
    {
        Assert.Equal(c.GrossMinorUnits - c.DiscountMinorUnits, c.TotalMinorUnits);
        Assert.Equal(c.TotalMinorUnits, c.NetMinorUnits + c.TaxMinorUnits + c.ServiceChargeMinorUnits);
        Assert.Equal(c.TotalMinorUnits, c.Lines.Sum(l => l.PayableMinorUnits));
        Assert.Equal(c.NetMinorUnits, c.TaxBreakdown.Sum(t => t.NetMinorUnits));
        Assert.Equal(c.TaxMinorUnits, c.TaxBreakdown.Sum(t => t.TaxMinorUnits));
        Assert.All(c.Lines, l =>
        {
            Assert.True(l.NetMinorUnits >= 0 && l.TaxMinorUnits >= 0 && l.ServiceChargeMinorUnits >= 0);
            Assert.Equal(l.PayableMinorUnits, Enumerable.Range(0, l.Quantity).Sum(i => MoneyAllocation.UnitShare(l.PayableMinorUnits, l.Quantity, i)));
        });
    }

    [Fact]
    public void SplitEqually_GivesRemainingCentsToTheLastGuests()
    {
        Assert.Equal([3333L, 3334L, 3334L], MoneyAllocation.SplitEqually(10001, 3));
        Assert.Equal([0L, 0L, 1L, 1L], MoneyAllocation.SplitEqually(2, 4));
        Assert.Throws<DomainException>(() => MoneyAllocation.SplitEqually(-1, 2));
        Assert.Throws<DomainException>(() => MoneyAllocation.SplitEqually(1, 0));
    }

    [Fact]
    public void Allocation_AlwaysConservesTheTotal()
    {
        var random = new Random(13);
        for (var run = 0; run < 2000; run++)
        {
            var total = random.NextInt64(0, 10_000_000_000);
            var weights = Enumerable.Range(0, random.Next(1, 12)).Select(_ => random.NextInt64(0, 1_000_000)).Append(1).ToArray();
            var shares = MoneyAllocation.Proportionally(total, weights);
            Assert.Equal(total, shares.Sum());
            Assert.All(shares, s => Assert.True(s >= 0));
            Assert.Equal(total, MoneyAllocation.SplitEqually(total, weights.Length).Sum());
        }

        Assert.Equal([0L, 0L], MoneyAllocation.Proportionally(0, [0, 0]));
        Assert.Throws<DomainException>(() => MoneyAllocation.Proportionally(5, [0, 0]));
        Assert.Throws<DomainException>(() => MoneyAllocation.Proportionally(5, [-1, 2]));
    }

    [Fact]
    public void Calculate_MatchesOrderTotals_AndStaysBalancedWithDiscountsAndCancellations()
    {
        var random = new Random(31);
        int[] taxes = [0, 100, 1000, 2000];
        for (var run = 0; run < 1000; run++)
        {
            var lines = Enumerable.Range(0, random.Next(1, 7))
                .Select(_ => (random.NextInt64(1, 50_000), random.Next(1, 6), taxes[random.Next(taxes.Length)])).ToArray();
            var order = CreateOrder(run % 2 == 0, random.Next(0, 3) * 500, lines);

            var full = BillCalculator.Calculate([order]);
            Assert.Equal(order.TotalMinorUnits, full.TotalMinorUnits);
            Assert.Equal(order.TaxMinorUnits, full.TaxMinorUnits);
            Assert.Equal(order.ServiceChargeMinorUnits, full.ServiceChargeMinorUnits);
            AssertBalanced(full);

            AssertBalanced(BillCalculator.Calculate([order], BillDiscountType.Percent, random.Next(1, 10_001)));
            AssertBalanced(BillCalculator.Calculate([order], BillDiscountType.Amount, random.NextInt64(1, 100_000)));

            var cancelled = order.Items.First();
            order.CancelItemPrePrep(cancelled.Id, Manager.UserId, Manager.Role, "Vazgeçildi", Now);
            var partial = BillCalculator.Calculate([order]);
            AssertBalanced(partial);
            Assert.DoesNotContain(partial.Lines, l => l.OrderItemId == cancelled.Id.Value);
            Assert.Equal(full.TotalMinorUnits > partial.TotalMinorUnits, full.Lines[0].PayableMinorUnits > 0);
        }
    }

    [Fact]
    public void Calculate_RejectsInvalidDiscounts_AndCapsAmountAtTheBill()
    {
        var order = CreateOrder(true, 0, (1000, 1, 1000));
        Assert.Throws<DomainException>(() => BillCalculator.Calculate([order], BillDiscountType.Percent, 10_001));
        Assert.Throws<DomainException>(() => BillCalculator.Calculate([order], BillDiscountType.Amount, -1));
        Assert.Equal(0, BillCalculator.Calculate([order], BillDiscountType.Amount, 5000).TotalMinorUnits);
        Assert.Equal(0, BillCalculator.Calculate([]).TotalMinorUnits);
    }

    [Fact]
    public void Bill_MovesFromOpenToPaid_RejectsOverpayment_AndReopensDebtOnRefund()
    {
        var bill = OpenBill(CreateOrder(true, 0, (1000, 1, 1000)));
        Assert.Equal((BillStatus.Open, 1000L), (bill.Status, bill.BalanceMinorUnits));

        var first = Pay(bill, 400);
        Assert.Equal((BillStatus.PartiallyPaid, 600L), (bill.Status, bill.BalanceMinorUnits));
        Assert.Equal(BillingConflictException.CodeBalanceExceeded, Assert.Throws<BillingConflictException>(() => Pay(bill, 601)).Code);
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: 101, destination: TipDestination.Pool));
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: long.MaxValue, destination: TipDestination.Pool));
        Assert.Equal(BillingConflictException.CodeUnpaidBalance, Assert.Throws<BillingConflictException>(() => bill.FinalizeOnClose(Now)).Code);

        Pay(bill, 600);
        Assert.Equal((BillStatus.Paid, 0L), (bill.Status, bill.BalanceMinorUnits));

        Refund(bill, first, 400);
        Assert.Equal((BillStatus.PartiallyPaid, 400L), (bill.Status, bill.BalanceMinorUnits));
    }

    [Fact]
    public void FinalizedBill_IsFrozen_ButStillAcceptsRefundsWithoutReopeningDebt()
    {
        var order = CreateOrder(true, 0, (1000, 1, 0));
        var bill = OpenBill(order);
        var payment = Pay(bill, 1000);
        bill.FinalizeOnClose(Now);

        Refund(bill, payment, 300);
        Assert.Equal((BillStatus.Paid, 0L, 300L), (bill.Status, bill.BalanceMinorUnits, bill.RefundedMinorUnits));
        foreach (var act in new Action[]
                 {
                     () => bill.ApplyCalculation(BillCalculator.Calculate([order]), Now),
                     () => bill.SetDiscount(BillDiscountType.Percent, 100, "x", Manager.UserId),
                     () => Pay(bill, 1),
                     () => bill.FinalizeOnClose(Now)
                 })
        {
            Assert.Equal(BillingConflictException.CodeBillFinalized, Assert.Throws<BillingConflictException>(act).Code);
        }
    }

    [Fact]
    public void Discount_RequiresReason_CanBeRemoved_AndCannotDropBelowPaidAmount()
    {
        var order = CreateOrder(true, 0, (1000, 1, 0));
        var bill = OpenBill(order);
        Assert.Throws<DomainException>(() => bill.SetDiscount(BillDiscountType.Percent, 1000, " ", Manager.UserId));
        Assert.Throws<DomainException>(() => bill.SetDiscount(BillDiscountType.Percent, 0, "Sadakat", Manager.UserId));
        Assert.Throws<DomainException>(() => bill.SetDiscount(BillDiscountType.Percent, 10, new string('x', 501), Manager.UserId));

        Pay(bill, 900);
        bill.SetDiscount(BillDiscountType.Percent, 1000, "Sadakat", Manager.UserId);
        bill.ApplyCalculation(BillCalculator.Calculate([order], bill.DiscountType, bill.DiscountValue), Now);
        Assert.Equal((BillStatus.Paid, 100L), (bill.Status, bill.DiscountMinorUnits));

        bill.SetDiscount(BillDiscountType.Percent, 5000, "Fazla", Manager.UserId);
        Assert.Equal(BillingConflictException.CodeOverpaid, Assert.Throws<BillingConflictException>(() =>
            bill.ApplyCalculation(BillCalculator.Calculate([order], bill.DiscountType, bill.DiscountValue), Now)).Code);

        bill.SetDiscount(BillDiscountType.None, 0, null, Manager.UserId);
        Assert.Null(bill.DiscountReason);
        Assert.Null(bill.DiscountAuthorizedBy);
    }

    [Fact]
    public void FullyCancelledOrder_VoidsTheBill()
    {
        var order = CreateOrder(true, 0, (1000, 1, 0));
        order.CancelItemPrePrep(order.Items.Single().Id, Manager.UserId, Manager.Role, "İptal", Now);
        var bill = OpenBill(order);
        bill.FinalizeOnClose(Now);
        Assert.Equal((BillStatus.Voided, 0L), (bill.Status, bill.TotalMinorUnits));
    }

    [Fact]
    public void Payment_ValidatesTipCashAndReference()
    {
        var bill = OpenBill(CreateOrder(true, 0, (10_000, 1, 0)));
        var waiter = Guid.NewGuid();

        Assert.Throws<DomainException>(() => Pay(bill, 0));
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: -1));
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: 10));
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: 10, destination: TipDestination.Waiter));
        Assert.Throws<DomainException>(() => Pay(bill, 100, PaymentMethod.ExternalPos, tendered: 100));
        Assert.Throws<DomainException>(() => Pay(bill, 100, tip: 10, destination: TipDestination.Pool, tendered: 109));
        Assert.Throws<DomainException>(() => Pay(bill, 100, PaymentMethod.ExternalPos, reference: "4111 1111 1111 1111"));
        Assert.Throws<DomainException>(() => Pay(bill, 100, PaymentMethod.ExternalPos, reference: "<b>"));
        Assert.Throws<DomainException>(() => Pay(bill, 100, PaymentMethod.ExternalPos, reference: new string('1', 51)));
        Assert.Equal(0, bill.CollectedMinorUnits);

        var cash = Pay(bill, 1000, tip: 100, destination: TipDestination.Waiter, waiter: waiter, tendered: 2000);
        Assert.Equal((900L, waiter), (cash.ChangeMinorUnits, cash.TipRecipientUserId));
        var pool = Pay(bill, 1000, PaymentMethod.ExternalPos, tip: 100, destination: TipDestination.Pool, waiter: waiter, reference: " Slip-42 ");
        Assert.Equal(("Slip-42", null, 0L), (pool.Reference, pool.TipRecipientUserId, pool.ChangeMinorUnits));
        // Bahşiş hesaba sayılmaz.
        Assert.Equal(2000, bill.CollectedMinorUnits);
    }

    [Fact]
    public void Refunds_NeverExceedTheOriginalPayment()
    {
        var bill = OpenBill(CreateOrder(true, 0, (1000, 1, 0)));
        var payment = Pay(bill, 1000, tip: 100, destination: TipDestination.Pool);
        Assert.Throws<DomainException>(() => Refund(bill, payment, 0));
        Assert.Throws<DomainException>(() => Refund(bill, payment, -5, 10));

        var first = Refund(bill, payment, 700, 100);
        Assert.Equal(BillingConflictException.CodeRefundExceeded, Assert.Throws<BillingConflictException>(() => Refund(bill, payment, 301, 0, first)).Code);
        Assert.Equal(BillingConflictException.CodeRefundExceeded, Assert.Throws<BillingConflictException>(() => Refund(bill, payment, 0, 1, first)).Code);
        Refund(bill, payment, 300, 0, first);
        Assert.Equal((BillStatus.Open, 1000L), (bill.Status, bill.BalanceMinorUnits));
    }

    private static (Bill Bill, BillPayment Cash, BillPayment Card, BillRefund Refund, Guid Waiter) SettledDay()
    {
        var waiter = Guid.NewGuid();
        var bill = OpenBill(CreateOrder(true, 0, (1100, 1, 1000), (2000, 1, 0)));
        var cash = Pay(bill, 1100, tip: 100, destination: TipDestination.Waiter, waiter: waiter);
        var card = Pay(bill, 2000, PaymentMethod.ExternalPos, tip: 300, destination: TipDestination.Pool);
        bill.FinalizeOnClose(Now);
        return (bill, cash, card, Refund(bill, cash, 200, 50), waiter);
    }

    [Fact]
    public void DayReport_SeparatesSalesTipsAndRefunds_AndComputesExpectedCash()
    {
        var (bill, cash, card, refund, waiter) = SettledDay();
        var report = DayClosing.BuildReport("TRY", [bill], [cash, card], [(refund, cash)]);

        Assert.Equal((1, 3100L, 100L, 3000L), (report.ClosedBillCount, report.TotalSalesMinorUnits, report.TaxMinorUnits, report.NetSalesMinorUnits));
        Assert.Equal([(0, 2000L), (1000, 1000L)], report.TaxBreakdown.Select(t => (t.TaxRateBasisPoints, t.NetMinorUnits)));
        Assert.Equal(new StaffTipTotal(waiter, 50), Assert.Single(report.WaiterTips));
        Assert.Equal(300, report.TipPoolMinorUnits);

        Guid a = Guid.NewGuid(), b = Guid.NewGuid();
        var closing = DayClosing.Close(
            bill.TenantId, bill.BranchId, 1, null, report, [bill], [cash, card], [refund], 500, 1400,
            [new TipPoolWork(a, 480), new TipPoolWork(b, 240)], Manager, "k", "f", Now);

        // Kasa: 500 açılış + 1100 + 100 − 200 − 50 = 1450; sayım 1400 → 50 eksik.
        Assert.Equal((1450L, -50L), (closing.Report.Cash!.ExpectedMinorUnits, closing.Report.Cash.DifferenceMinorUnits));
        Assert.Equal((200L, 100L), (
            closing.Report.TipPoolShares.Single(s => s.StaffUserId == a).AmountMinorUnits,
            closing.Report.TipPoolShares.Single(s => s.StaffUserId == b).AmountMinorUnits));
        Assert.All([bill.DayClosingId, cash.DayClosingId, card.DayClosingId, refund.DayClosingId], id => Assert.Equal(closing.Id, id));

        Assert.Throws<DomainException>(() => DayClosing.Close(
            bill.TenantId, bill.BranchId, 2, Now, report, [bill], [cash], [], 0, 0, [], Manager, "k2", "f", Now));
    }

    [Fact]
    public void DayClosing_RejectsEmptyDaysNegativeCashAndMixedCurrencies()
    {
        var (bill, cash, card, refund, _) = SettledDay();
        var report = DayClosing.BuildReport("TRY", [bill], [cash, card], [(refund, cash)]);
        Assert.Equal(BillingConflictException.CodeNothingToClose, Assert.Throws<BillingConflictException>(() => DayClosing.Close(
            bill.TenantId, bill.BranchId, 1, null, report, [], [], [], 0, 0, [], Manager, "k", "f", Now)).Code);
        Assert.Throws<DomainException>(() => DayClosing.Close(
            bill.TenantId, bill.BranchId, 1, null, report, [bill], [], [], -1, 0, [], Manager, "k", "f", Now));
        Assert.Equal(BillingConflictException.CodeMixedCurrency,
            Assert.Throws<BillingConflictException>(() => DayClosing.BuildReport("EUR", [bill], [], [])).Code);
    }

    [Fact]
    public void TipPool_ValidatesWorkAndConservesMoney()
    {
        var a = Guid.NewGuid();
        Assert.Empty(DayClosing.DistributePool(100, []));
        Assert.Throws<DomainException>(() => DayClosing.DistributePool(0, [new(a, 60)]));
        Assert.Throws<DomainException>(() => DayClosing.DistributePool(100, [new(a, 0)]));
        Assert.Throws<DomainException>(() => DayClosing.DistributePool(100, [new(a, 1441)]));
        Assert.Throws<DomainException>(() => DayClosing.DistributePool(100, [new(a, 60), new(a, 60)]));
        Assert.Throws<DomainException>(() => DayClosing.DistributePool(
            100, Enumerable.Range(0, 201).Select(_ => new TipPoolWork(Guid.NewGuid(), 1)).ToList()));
        Assert.Equal(100, DayClosing.DistributePool(100, [new(a, 1), new(Guid.NewGuid(), 1), new(Guid.NewGuid(), 1)]).Sum(s => s.AmountMinorUnits));
    }
}
