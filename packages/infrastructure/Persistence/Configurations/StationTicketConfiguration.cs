using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Domain.Tenants;

namespace RestaurantOrder.Infrastructure.Persistence.Configurations;

public class StationTicketConfiguration : IEntityTypeConfiguration<StationTicket>
{
    public void Configure(EntityTypeBuilder<StationTicket> builder)
    {
        builder.ToTable("station_tickets", "tenancy", t =>
        {
            t.HasCheckConstraint("ck_station_tickets_queue", "queue IN (1, 2)");
            t.HasCheckConstraint("ck_station_tickets_status", "status IN (1, 2, 3, 4, 5)");
            t.HasCheckConstraint("ck_station_tickets_recall_count", "recall_count >= 0");
        });

        builder.HasKey(t => t.Id);

        builder.Property(t => t.Id)
            .HasColumnName("id")
            .HasConversion(id => id.Value, value => new StationTicketId(value))
            .ValueGeneratedNever()
            .IsRequired();

        builder.Property(t => t.TenantId)
            .HasColumnName("tenant_id")
            .HasConversion(id => id.Value, value => new TenantId(value))
            .IsRequired();

        builder.Property(t => t.BranchId)
            .HasColumnName("branch_id")
            .HasConversion(id => id.Value, value => new BranchId(value))
            .IsRequired();

        builder.Property(t => t.OrderId)
            .HasColumnName("order_id")
            .HasConversion(id => id.Value, value => new OrderId(value))
            .IsRequired();

        builder.Property(t => t.PreparationStationId)
            .HasColumnName("preparation_station_id")
            .HasConversion(
                id => id.HasValue ? id.Value.Value : (Guid?)null,
                value => value.HasValue ? new PreparationStationId(value.Value) : null)
            .IsRequired(false);

        builder.Property(t => t.Queue).HasColumnName("queue").HasConversion<int>().IsRequired();
        builder.Property(t => t.Status).HasColumnName("status").HasConversion<int>().IsRequired();
        builder.Property(t => t.RecallCount).HasColumnName("recall_count").IsRequired();
        builder.Property(t => t.ConcurrencyToken).HasColumnName("concurrency_token").IsConcurrencyToken().IsRequired();
        builder.Property(t => t.CreatedAtUtc).HasColumnName("created_at_utc").IsRequired();
        builder.Property(t => t.AcknowledgedAtUtc).HasColumnName("acknowledged_at_utc").IsRequired(false);
        builder.Property(t => t.ReadyAtUtc).HasColumnName("ready_at_utc").IsRequired(false);
        builder.Property(t => t.CompletedAtUtc).HasColumnName("completed_at_utc").IsRequired(false);
        builder.Property(t => t.LastRecalledAtUtc).HasColumnName("last_recalled_at_utc").IsRequired(false);
        builder.Property(t => t.UpdatedAtUtc).HasColumnName("updated_at_utc").IsRequired(false);

        builder.HasOne<Branch>()
            .WithMany()
            .HasPrincipalKey(b => new { b.TenantId, b.Id })
            .HasForeignKey(t => new { t.TenantId, t.BranchId })
            .HasConstraintName("fk_station_tickets_branch")
            .OnDelete(DeleteBehavior.Restrict);

        builder.HasOne<Order>()
            .WithMany()
            .HasPrincipalKey(o => o.Id)
            .HasForeignKey(t => t.OrderId)
            .HasConstraintName("fk_station_tickets_order")
            .OnDelete(DeleteBehavior.Cascade);

        builder.HasOne<PreparationStation>()
            .WithMany()
            .HasPrincipalKey(ps => new { ps.TenantId, ps.BranchId, ps.Id })
            .HasForeignKey(t => new { t.TenantId, t.BranchId, t.PreparationStationId })
            .HasConstraintName("fk_station_tickets_preparation_station")
            .OnDelete(DeleteBehavior.Restrict);

        // Sipariş başına istasyon başına tek fiş; istasyonsuz fiş de tekildir (NULLS NOT DISTINCT).
        builder.HasIndex(t => new { t.TenantId, t.OrderId, t.PreparationStationId })
            .IsUnique()
            .AreNullsDistinct(false)
            .HasDatabaseName("ix_station_tickets_tenant_order_station");

        builder.HasIndex(t => new { t.TenantId, t.BranchId, t.Queue, t.Status, t.CreatedAtUtc })
            .HasDatabaseName("ix_station_tickets_board");
    }
}
