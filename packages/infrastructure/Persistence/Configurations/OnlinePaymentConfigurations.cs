using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RestaurantOrder.Domain.Billing;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Floor;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Persistence.Configurations;

public class PaymentAccountConfiguration : IEntityTypeConfiguration<PaymentAccount>
{
    public void Configure(EntityTypeBuilder<PaymentAccount> builder)
    {
        builder.ToTable("payment_accounts", "tenancy");
        builder.HasKey(a => a.TenantId);
        builder.Property(a => a.TenantId).HasColumnName("tenant_id").HasConversion(id => id.Value, value => new TenantId(value)).ValueGeneratedNever();
        builder.Property(a => a.ProtectedApiKey).HasColumnName("protected_api_key").HasMaxLength(600);
        builder.Property(a => a.ProtectedSecretKey).HasColumnName("protected_secret_key").HasMaxLength(600);
        builder.Property(a => a.ApiKeyHint).HasColumnName("api_key_hint").HasMaxLength(4);
        builder.Property(a => a.BillingAddress).HasColumnName("billing_address").HasMaxLength(250);
        builder.Property(a => a.BillingCity).HasColumnName("billing_city").HasMaxLength(60);
        builder.Property(a => a.UpdatedAtUtc).HasColumnName("updated_at_utc");
        builder.Property(a => a.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken();
        builder.HasOne<Tenant>().WithOne().HasForeignKey<PaymentAccount>(a => a.TenantId).HasConstraintName("fk_payment_accounts_tenant").OnDelete(DeleteBehavior.Cascade);
    }
}

public class OnlinePaymentConfiguration : IEntityTypeConfiguration<OnlinePayment>
{
    public void Configure(EntityTypeBuilder<OnlinePayment> builder)
    {
        builder.ToTable("online_payments", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_online_payments_status", "status IN (1, 2, 3, 4, 5, 6, 7)");
            t.HasCheckConstraint("ck_online_payments_amount", "amount_minor_units > 0 AND tip_minor_units >= 0 AND commission_minor_units BETWEEN 0 AND amount_minor_units");
            t.HasCheckConstraint("ck_online_payments_recorded", "(status = 4) = (bill_payment_id IS NOT NULL)");
        });
        builder.HasKey(p => p.Id);
        BillingMapping.MapScope(builder, p => p.TenantId, p => p.BranchId);
        builder.Property(p => p.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(p => p.DiningSessionId).HasColumnName("dining_session_id").HasConversion(id => id.Value, value => new DiningSessionId(value));
        builder.Property(p => p.AmountMinorUnits).HasColumnName("amount_minor_units");
        builder.Property(p => p.TipMinorUnits).HasColumnName("tip_minor_units");
        builder.Property(p => p.Currency).HasColumnName("currency").HasMaxLength(3).HasConversion(c => c.Code, value => new Currency(value));
        builder.Property(p => p.Status).HasColumnName("status").HasConversion<int>();
        builder.Property(p => p.ProviderToken).HasColumnName("provider_token").HasMaxLength(200);
        builder.Property(p => p.PageUrl).HasColumnName("page_url").HasMaxLength(1000);
        builder.Property(p => p.ProviderPaymentId).HasColumnName("provider_payment_id").HasMaxLength(64);
        builder.Property(p => p.ProviderTransactionId).HasColumnName("provider_transaction_id").HasMaxLength(64);
        builder.Property(p => p.FailureCode).HasColumnName("failure_code").HasMaxLength(60);
        builder.Property(p => p.BillPaymentId).HasColumnName("bill_payment_id");
        builder.Property(p => p.CommissionBasisPoints).HasColumnName("commission_basis_points");
        builder.Property(p => p.CommissionFixedMinorUnits).HasColumnName("commission_fixed_minor_units");
        builder.Property(p => p.CommissionMinorUnits).HasColumnName("commission_minor_units");
        builder.Property(p => p.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(Order.MaxIdempotencyKeyLength);
        builder.Property(p => p.RequestFingerprint).HasColumnName("request_fingerprint").HasMaxLength(64);
        builder.Property(p => p.CheckCount).HasColumnName("check_count");
        builder.Property(p => p.NextCheckAtUtc).HasColumnName("next_check_at_utc");
        builder.Property(p => p.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(p => p.ExpiresAtUtc).HasColumnName("expires_at_utc");
        builder.Property(p => p.CompletedAtUtc).HasColumnName("completed_at_utc");
        builder.Property(p => p.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken();
        builder.Ignore(p => p.ChargeMinorUnits);
        builder.Ignore(p => p.IsAwaitingResult);

        builder.HasOne<DiningSession>().WithMany()
            .HasForeignKey(p => new { p.TenantId, p.BranchId, p.DiningSessionId })
            .HasPrincipalKey(s => new { s.TenantId, s.BranchId, s.Id })
            .HasConstraintName("fk_online_payments_dining_session").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<BillPayment>().WithMany().HasForeignKey(p => p.BillPaymentId)
            .HasConstraintName("fk_online_payments_bill_payment").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(p => new { p.TenantId, p.IdempotencyKey }).IsUnique().HasDatabaseName("ix_online_payments_idempotency_key");
        builder.HasIndex(p => p.BillPaymentId).IsUnique().HasDatabaseName("ix_online_payments_bill_payment");
        builder.HasIndex(p => new { p.TenantId, p.BranchId, p.CreatedAtUtc }).HasDatabaseName("ix_online_payments_branch_created");
        builder.HasIndex(p => p.NextCheckAtUtc).HasDatabaseName("ix_online_payments_due").HasFilter("next_check_at_utc IS NOT NULL");
        builder.HasIndex(p => p.CompletedAtUtc).HasDatabaseName("ix_online_payments_completed").HasFilter("status = 4");
    }
}

public class OnlineRefundConfiguration : IEntityTypeConfiguration<OnlineRefund>
{
    public void Configure(EntityTypeBuilder<OnlineRefund> builder)
    {
        builder.ToTable("online_refunds", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_online_refunds_status", "status IN (1, 2, 3) AND (status = 1) = (next_check_at_utc IS NOT NULL)");
            t.HasCheckConstraint("ck_online_refunds_amount", "amount_minor_units >= 0 AND tip_minor_units >= 0 AND amount_minor_units + tip_minor_units > 0");
        });
        builder.HasKey(r => r.Id);
        BillingMapping.MapScope(builder, r => r.TenantId, r => r.BranchId);
        builder.Property(r => r.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(r => r.OnlinePaymentId).HasColumnName("online_payment_id");
        builder.Property(r => r.AmountMinorUnits).HasColumnName("amount_minor_units");
        builder.Property(r => r.TipMinorUnits).HasColumnName("tip_minor_units");
        builder.Property(r => r.Reason).HasColumnName("reason").HasMaxLength(Bill.MaxReasonLength);
        builder.Property(r => r.RequestedByUserId).HasColumnName("requested_by_user_id");
        builder.Property(r => r.AuthorizedByUserId).HasColumnName("authorized_by_user_id");
        builder.Property(r => r.AuthorizedByRole).HasColumnName("authorized_by_role").HasMaxLength(50);
        builder.Property(r => r.Status).HasColumnName("status").HasConversion<int>();
        builder.Property(r => r.FailureCode).HasColumnName("failure_code").HasMaxLength(60);
        builder.Property(r => r.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(Order.MaxIdempotencyKeyLength + 40);
        builder.Property(r => r.RequestFingerprint).HasColumnName("request_fingerprint").HasMaxLength(64);
        builder.Property(r => r.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(r => r.NextCheckAtUtc).HasColumnName("next_check_at_utc");
        builder.Property(r => r.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken();
        builder.HasOne<OnlinePayment>().WithMany().HasForeignKey(r => r.OnlinePaymentId)
            .HasConstraintName("fk_online_refunds_payment").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(r => new { r.TenantId, r.IdempotencyKey }).IsUnique().HasDatabaseName("ix_online_refunds_idempotency_key");
        // Aynı ödemenin iki iadesi birlikte sonuç bekleyemez.
        builder.HasIndex(r => r.OnlinePaymentId).IsUnique().HasDatabaseName("ux_online_refunds_pending").HasFilter("status = 1");
    }
}
