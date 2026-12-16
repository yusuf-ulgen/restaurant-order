using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Printing;

namespace RestaurantOrder.Infrastructure.Persistence.Configurations;

public class PrinterConfiguration : IEntityTypeConfiguration<Printer>
{
    public void Configure(EntityTypeBuilder<Printer> builder)
    {
        builder.ToTable("printers", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_printers_port", "port BETWEEN 1024 AND 65535");
            t.HasCheckConstraint("ck_printers_columns", "columns BETWEEN 24 AND 64");
            t.HasCheckConstraint("ck_printers_code_page", "code_page IN (1, 2, 3)");
            t.HasCheckConstraint("ck_printers_backup", "backup_printer_id IS NULL OR backup_printer_id <> id");
        });
        builder.HasKey(p => p.Id);
        builder.HasAlternateKey(p => new { p.TenantId, p.BranchId, p.Id });
        BillingMapping.MapScope(builder, p => p.TenantId, p => p.BranchId);
        builder.Property(p => p.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(p => p.Name).HasColumnName("name").HasMaxLength(Printer.MaxNameLength);
        builder.Property(p => p.Host).HasColumnName("host").HasMaxLength(15);
        builder.Property(p => p.Port).HasColumnName("port");
        builder.Property(p => p.Columns).HasColumnName("columns");
        builder.Property(p => p.CodePage).HasColumnName("code_page").HasConversion<int>();
        builder.Property(p => p.StationIds).HasColumnName("station_ids").AsJson();
        builder.Property(p => p.PrintsUnassigned).HasColumnName("prints_unassigned");
        builder.Property(p => p.PrintsBills).HasColumnName("prints_bills");
        builder.Property(p => p.BackupPrinterId).HasColumnName("backup_printer_id");
        builder.Property(p => p.IsActive).HasColumnName("is_active");
        builder.Property(p => p.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken();
        builder.Property(p => p.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(p => p.UpdatedAtUtc).HasColumnName("updated_at_utc");

        builder.HasOne<Branch>().WithMany().HasForeignKey(p => new { p.TenantId, p.BranchId }).HasPrincipalKey(b => new { b.TenantId, b.Id })
            .HasConstraintName("fk_printers_branch").OnDelete(DeleteBehavior.Restrict);
        builder.HasOne<Printer>().WithMany().HasForeignKey(p => p.BackupPrinterId)
            .HasConstraintName("fk_printers_backup").OnDelete(DeleteBehavior.Restrict);
    }
}

public class PrintBridgeConfiguration : IEntityTypeConfiguration<PrintBridge>
{
    public void Configure(EntityTypeBuilder<PrintBridge> builder)
    {
        builder.ToTable("print_bridges", "tenancy");
        builder.HasKey(b => b.Id);
        BillingMapping.MapScope(builder, b => b.TenantId, b => b.BranchId);
        builder.Property(b => b.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(b => b.Name).HasColumnName("name").HasMaxLength(PrintBridge.MaxNameLength);
        builder.Property(b => b.SecretHash).HasColumnName("secret_hash").HasMaxLength(64);
        builder.Property(b => b.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(b => b.LastSeenAtUtc).HasColumnName("last_seen_at_utc");
        builder.Property(b => b.RevokedAtUtc).HasColumnName("revoked_at_utc");
        builder.HasOne<Branch>().WithMany().HasForeignKey(b => new { b.TenantId, b.BranchId }).HasPrincipalKey(b => new { b.TenantId, b.Id })
            .HasConstraintName("fk_print_bridges_branch").OnDelete(DeleteBehavior.Restrict);
    }
}

public class PrintJobConfiguration : IEntityTypeConfiguration<PrintJob>
{
    public void Configure(EntityTypeBuilder<PrintJob> builder)
    {
        builder.ToTable("print_jobs", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_print_jobs_kind", "kind IN (1, 2, 3, 4)");
            t.HasCheckConstraint("ck_print_jobs_status", "status IN (1, 2, 3, 4, 5, 6)");
            t.HasCheckConstraint("ck_print_jobs_lease", "(status = 2) = (lease_expires_at_utc IS NOT NULL) AND (status <> 2 OR lease_id IS NOT NULL)");
        });
        builder.HasKey(j => j.Id);
        BillingMapping.MapScope(builder, j => j.TenantId, j => j.BranchId);
        builder.Property(j => j.Id).HasColumnName("id").ValueGeneratedNever();
        builder.Property(j => j.PrinterId).HasColumnName("printer_id");
        builder.Property(j => j.Kind).HasColumnName("kind").HasConversion<int>();
        builder.Property(j => j.SourceId).HasColumnName("source_id");
        builder.Property(j => j.Title).HasColumnName("title").HasMaxLength(PrintJob.MaxTitleLength);
        builder.Property(j => j.Document).HasColumnName("document").AsJson();
        builder.Property(j => j.Status).HasColumnName("status").HasConversion<int>().IsConcurrencyToken();
        builder.Property(j => j.AttemptCount).HasColumnName("attempt_count");
        builder.Property(j => j.NextAttemptAtUtc).HasColumnName("next_attempt_at_utc");
        builder.Property(j => j.LeaseId).HasColumnName("lease_id");
        builder.Property(j => j.LeaseExpiresAtUtc).HasColumnName("lease_expires_at_utc");
        builder.Property(j => j.LastError).HasColumnName("last_error").HasMaxLength(PrintJob.MaxErrorLength);
        builder.Property(j => j.FailedOverFromPrinterId).HasColumnName("failed_over_from_printer_id");
        builder.Property(j => j.ReprintOfJobId).HasColumnName("reprint_of_job_id");
        builder.Property(j => j.RequestedByUserId).HasColumnName("requested_by_user_id");
        builder.Property(j => j.IdempotencyKey).HasColumnName("idempotency_key").HasMaxLength(PrintJob.MaxIdempotencyKeyLength);
        builder.Property(j => j.CreatedAtUtc).HasColumnName("created_at_utc");
        builder.Property(j => j.CompletedAtUtc).HasColumnName("completed_at_utc");
        builder.Property(j => j.ResolvedAtUtc).HasColumnName("resolved_at_utc");
        builder.Ignore(j => j.NeedsAttention);

        builder.HasOne<Printer>().WithMany()
            .HasForeignKey(j => new { j.TenantId, j.BranchId, j.PrinterId }).HasPrincipalKey(p => new { p.TenantId, p.BranchId, p.Id })
            .HasConstraintName("fk_print_jobs_printer").OnDelete(DeleteBehavior.Restrict);
        builder.HasIndex(j => new { j.TenantId, j.IdempotencyKey }).IsUnique().HasDatabaseName("ix_print_jobs_tenant_idempotency_key");
        builder.HasIndex(j => new { j.TenantId, j.BranchId, j.CreatedAtUtc }).HasDatabaseName("ix_print_jobs_branch_created");
        builder.HasIndex(j => new { j.TenantId, j.BranchId, j.NextAttemptAtUtc }).HasDatabaseName("ix_print_jobs_open").HasFilter("status IN (1, 2, 3)");
    }
}
