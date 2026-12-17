using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Persistence.Configurations;

internal static class BillingMapping
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static void MapScope<T>(
        EntityTypeBuilder<T> builder,
        System.Linq.Expressions.Expression<Func<T, TenantId>> tenant,
        System.Linq.Expressions.Expression<Func<T, BranchId>> branch) where T : class
    {
        builder.Property(tenant).HasColumnName("tenant_id").HasConversion(id => id.Value, value => new TenantId(value)).IsRequired();
        builder.Property(branch).HasColumnName("branch_id").HasConversion(id => id.Value, value => new BranchId(value)).IsRequired();
    }

    public static PropertyBuilder<T> AsJson<T>(this PropertyBuilder<T> property) where T : class
    {
        property.HasColumnType("jsonb").HasConversion(
            value => JsonSerializer.Serialize(value, Json),
            value => JsonSerializer.Deserialize<T>(value, Json)!,
            new ValueComparer<T>(
                (a, b) => JsonSerializer.Serialize(a, Json) == JsonSerializer.Serialize(b, Json),
                value => JsonSerializer.Serialize(value, Json).GetHashCode(),
                value => JsonSerializer.Deserialize<T>(JsonSerializer.Serialize(value, Json), Json)!));
        return property;
    }
}

public class BillConfiguration : IEntityTypeConfiguration<Bill>
{
    public void Configure(EntityTypeBuilder<Bill> builder)
    {
        builder.ToTable("bills", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_bills_status", "status IN (1, 2, 3, 4)");
            t.HasCheckConstraint("ck_bills_discount", "discount_type IN (0, 1, 2) AND discount_value >= 0 AND discount_minor_units >= 0 AND discount_minor_units <= gross_minor_units");
            t.HasCheckConstraint("ck_bills_total", "total_minor_units = gross_minor_units - discount_minor_units AND total_minor_units = net_minor_units + tax_minor_units + service_charge_minor_units");
            t.HasCheckConstraint("ck_bills_collected", "refunded_minor_units >= 0 AND collected_minor_units >= refunded_minor_units AND (finalized_at_utc IS NOT NULL OR collected_minor_units - refunded_minor_units <= total_minor_units)");
        });
        builder.HasKey(b => b.Id);
        builder.HasAlternateKey(b => new { b.TenantId, b.BranchId, b.Id });
        BillingMapping.MapScope(builder, b => b.TenantId, b => b.BranchId);
        builder.Property(b => b.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(b => b.DiningSessionId).HasColumnName("dining_session_id").HasConversion(id => id.Value, value => new DiningSessionId(value));
        builder.Property(b => b.Currency).HasColumnName("currency").HasMaxLength(3).HasConversion(c => c.Code, value => new Currency(value));
        builder.Property(b => b.Status).HasColumnName("status").HasConversion<int>();
        builder.Property(b => b.DiscountType).HasColumnName("discount_type").HasConversion<int>();
        builder.Property(b => b.DiscountValue).HasColumnName("discount_value");
        builder.Property(b => b.DiscountReason).HasColumnName("discount_reason").HasMaxLength(Bill.MaxReasonLength);
        builder.Property(b => b.DiscountAuthorizedBy).HasColumnName("discount_authorized_by");
        builder.Property(b => b.GrossMinorUnits).HasColumnName("gross_minor_units");
        builder.Property(b => b.DiscountMinorUnits).HasColumnName("discount_minor_units");
        builder.Property(b => b.NetMinorUnits).HasColumnName("net_minor_units");
        builder.Property(b => b.TaxMinorUnits).HasColumnName("tax_minor_units");
        builder.Property(b => b.ServiceChargeMinorUnits).HasColumnName("service_charge_minor_units");
        builder.Property(b => b.TotalMinorUnits).HasColumnName("total_minor_units");
        builder.Property(b => b.TaxBreakdown).HasColumnName("tax_breakdown").AsJson();
        builder.Property(b => b.CollectedMinorUnits).HasColumnName("collected_minor_units");
        builder.Property(b => b.RefundedMinorUnits).HasColumnName("refunded_minor_units");
        builder.Property(b => b.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken();
        builder.Property(b => b.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(b => b.UpdatedAtUtc).HasColumnName("updated_at_utc");
        builder.Property(b => b.FinalizedAtUtc).HasColumnName("finalized_at_utc");
        builder.Property(b => b.DayClosingId).HasColumnName("day_closing_id");
        builder.Ignore(b => b.IsFinalized);
        builder.Ignore(b => b.BalanceMinorUnits);

        builder.HasOne<DiningSession>().WithMany()
            .HasForeignKey(b => new { b.TenantId, b.BranchId, b.DiningSessionId })
            .HasPrincipalKey(s => new { s.TenantId, s.BranchId, s.Id })
            .HasConstraintName("fk_bills_dining_session").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<DayClosing>().WithMany().HasForeignKey(b => b.DayClosingId)
            .HasConstraintName("fk_bills_day_closing").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(b => new { b.TenantId, b.DiningSessionId }).IsUnique().HasDatabaseName("ix_bills_tenant_session");
        builder.HasIndex(b => new { b.TenantId, b.BranchId, b.DayClosingId }).HasDatabaseName("ix_bills_day_closing");
        builder.HasIndex(b => new { b.TenantId, b.BranchId, b.FinalizedAtUtc }).HasDatabaseName("ix_bills_finalized");
    }
}

public class BillPaymentConfiguration : IEntityTypeConfiguration<BillPayment>
{
    public void Configure(EntityTypeBuilder<BillPayment> builder)
    {
        builder.ToTable("bill_payments", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_bill_payments_method", "method IN (1, 2)");
            t.HasCheckConstraint("ck_bill_payments_amount", "amount_minor_units > 0 AND tip_minor_units >= 0");
            t.HasCheckConstraint("ck_bill_payments_online", "NOT is_online OR method = 2");
            t.HasCheckConstraint("ck_bill_payments_tip", "(tip_minor_units = 0) = (tip_destination IS NULL) AND (tip_destination IS NOT DISTINCT FROM 1) = (tip_recipient_user_id IS NOT NULL)");
            t.HasCheckConstraint("ck_bill_payments_tendered", "cash_tendered_minor_units IS NULL OR (method = 1 AND cash_tendered_minor_units >= amount_minor_units + tip_minor_units)");
        });
        builder.HasKey(p => p.Id);
        BillingMapping.MapScope(builder, p => p.TenantId, p => p.BranchId);
        builder.Property(p => p.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(p => p.BillId).HasColumnName("bill_id");
        builder.Ignore(p => p.Method);
        builder.Property(p => p.RecordedMethod).HasColumnName("method").HasConversion<int>();
        builder.Property(p => p.IsOnline).HasColumnName("is_online").HasDefaultValue(false);
        builder.Property(p => p.AmountMinorUnits).HasColumnName("amount_minor_units");
        builder.Property(p => p.TipMinorUnits).HasColumnName("tip_minor_units");
        builder.Property(p => p.TipDestination).HasColumnName("tip_destination").HasConversion<int?>();
        builder.Property(p => p.TipRecipientUserId).HasColumnName("tip_recipient_user_id");
        builder.Property(p => p.CashTenderedMinorUnits).HasColumnName("cash_tendered_minor_units");
        builder.Property(p => p.Reference).HasColumnName("reference").HasMaxLength(BillPayment.MaxReferenceLength);
        builder.Property(p => p.CollectedByUserId).HasColumnName("collected_by_user_id");
        builder.Property(p => p.CollectedByRole).HasColumnName("collected_by_role").HasMaxLength(50);
        builder.Property(p => p.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(Order.MaxIdempotencyKeyLength);
        builder.Property(p => p.RequestFingerprint).HasColumnName("request_fingerprint").HasMaxLength(64);
        builder.Property(p => p.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(p => p.DayClosingId).HasColumnName("day_closing_id");
        builder.Ignore(p => p.ChangeMinorUnits);

        builder.HasOne<Bill>().WithMany()
            .HasForeignKey(p => new { p.TenantId, p.BranchId, p.BillId })
            .HasPrincipalKey(b => new { b.TenantId, b.BranchId, b.Id })
            .HasConstraintName("fk_bill_payments_bill").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<DayClosing>().WithMany().HasForeignKey(p => p.DayClosingId)
            .HasConstraintName("fk_bill_payments_day_closing").OnDelete(DeleteBehavior.Restrict);
        builder.HasMany(p => p.Items).WithOne().HasForeignKey(i => i.PaymentId)
            .HasConstraintName("fk_bill_payment_items_payment").OnDelete(DeleteBehavior.Restrict);
        builder.Navigation(p => p.Items).UsePropertyAccessMode(PropertyAccessMode.Field);
        builder.HasIndex(p => new { p.TenantId, p.IdempotencyKey }).IsUnique().HasDatabaseName("ix_bill_payments_tenant_idempotency_key");
        builder.HasIndex(p => new { p.TenantId, p.BranchId, p.DayClosingId }).HasDatabaseName("ix_bill_payments_day_closing");
    }
}

public class BillPaymentItemConfiguration : IEntityTypeConfiguration<BillPaymentItem>
{
    public void Configure(EntityTypeBuilder<BillPaymentItem> builder)
    {
        builder.ToTable("bill_payment_items", "tenancy", t => t.HasCheckConstraint("ck_bill_payment_items_quantity", "quantity >= 1 AND quantity <= 99"));
        builder.HasKey(i => i.Id);
        builder.Property(i => i.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(i => i.TenantId).HasColumnName("tenant_id").HasConversion(id => id.Value, value => new TenantId(value));
        builder.Property(i => i.PaymentId).HasColumnName("payment_id");
        builder.Property(i => i.OrderItemId).HasColumnName("order_item_id");
        builder.Property(i => i.Quantity).HasColumnName("quantity");
        builder.HasIndex(i => new { i.TenantId, i.OrderItemId }).HasDatabaseName("ix_bill_payment_items_order_item");
    }
}

public class BillRefundConfiguration : IEntityTypeConfiguration<BillRefund>
{
    public void Configure(EntityTypeBuilder<BillRefund> builder)
    {
        builder.ToTable("bill_refunds", "tenancy", t =>
            t.HasCheckConstraint("ck_bill_refunds_amount", "amount_minor_units >= 0 AND tip_minor_units >= 0 AND amount_minor_units + tip_minor_units > 0"));
        builder.HasKey(r => r.Id);
        BillingMapping.MapScope(builder, r => r.TenantId, r => r.BranchId);
        builder.Property(r => r.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(r => r.BillId).HasColumnName("bill_id");
        builder.Property(r => r.PaymentId).HasColumnName("payment_id");
        builder.Property(r => r.AmountMinorUnits).HasColumnName("amount_minor_units");
        builder.Property(r => r.TipMinorUnits).HasColumnName("tip_minor_units");
        builder.Property(r => r.Reason).HasColumnName("reason").HasMaxLength(Bill.MaxReasonLength);
        builder.Property(r => r.RequestedByUserId).HasColumnName("requested_by_user_id");
        builder.Property(r => r.AuthorizedByUserId).HasColumnName("authorized_by_user_id");
        builder.Property(r => r.AuthorizedByRole).HasColumnName("authorized_by_role").HasMaxLength(50);
        builder.Property(r => r.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(Order.MaxIdempotencyKeyLength);
        builder.Property(r => r.RequestFingerprint).HasColumnName("request_fingerprint").HasMaxLength(64);
        builder.Property(r => r.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(r => r.DayClosingId).HasColumnName("day_closing_id");

        builder.HasOne<Bill>().WithMany()
            .HasForeignKey(r => new { r.TenantId, r.BranchId, r.BillId })
            .HasPrincipalKey(b => new { b.TenantId, b.BranchId, b.Id })
            .HasConstraintName("fk_bill_refunds_bill").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<BillPayment>().WithMany().HasForeignKey(r => r.PaymentId)
            .HasConstraintName("fk_bill_refunds_payment").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<DayClosing>().WithMany().HasForeignKey(r => r.DayClosingId)
            .HasConstraintName("fk_bill_refunds_day_closing").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(r => new { r.TenantId, r.IdempotencyKey }).IsUnique().HasDatabaseName("ix_bill_refunds_tenant_idempotency_key");
        builder.HasIndex(r => new { r.TenantId, r.BranchId, r.DayClosingId }).HasDatabaseName("ix_bill_refunds_day_closing");
    }
}

public class DayClosingConfiguration : IEntityTypeConfiguration<DayClosing>
{
    public void Configure(EntityTypeBuilder<DayClosing> builder)
    {
        builder.ToTable("day_closings", "tenancy", t => t.HasCheckConstraint("ck_day_closings_sequence", "sequence_number >= 1"));
        builder.HasKey(c => c.Id);
        BillingMapping.MapScope(builder, c => c.TenantId, c => c.BranchId);
        builder.Property(c => c.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(c => c.SequenceNumber).HasColumnName("sequence_number");
        builder.Property(c => c.PeriodStartUtc).HasColumnName("period_start_utc");
        builder.Property(c => c.ClosedAtUtc).HasColumnName("closed_at_utc");
        builder.Property(c => c.Report).HasColumnName("report").AsJson();
        builder.Property(c => c.ClosedByUserId).HasColumnName("closed_by_user_id");
        builder.Property(c => c.ClosedByRole).HasColumnName("closed_by_role").HasMaxLength(50);
        builder.Property(c => c.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(Order.MaxIdempotencyKeyLength);
        builder.Property(c => c.RequestFingerprint).HasColumnName("request_fingerprint").HasMaxLength(64);

        builder.HasOne<Branch>().WithMany()
            .HasForeignKey(c => new { c.TenantId, c.BranchId })
            .HasPrincipalKey(b => new { b.TenantId, b.Id })
            .HasConstraintName("fk_day_closings_branch").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(c => new { c.TenantId, c.BranchId, c.SequenceNumber }).IsUnique().HasDatabaseName("ix_day_closings_branch_sequence");
        builder.HasIndex(c => new { c.TenantId, c.IdempotencyKey }).IsUnique().HasDatabaseName("ix_day_closings_tenant_idempotency_key");
    }
}
