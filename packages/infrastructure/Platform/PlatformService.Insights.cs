using System.Globalization;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Platform;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Common;

namespace RestaurantOrder.Infrastructure.Platform;

/// <summary>Planlar, aylık özet, denetim günlüğü ve kuyruklar.</summary>
public sealed partial class PlatformService
{
    /// <summary>Platformun takvimi. Şubeler farklı saat dilimlerinde olsa da ay sınırı tektir.</summary>
    private static readonly TimeZoneInfo PlatformTimeZone = TimeZoneInfo.FindSystemTimeZoneById(Timezone.DefaultId);

    public Task<IReadOnlyList<SubscriptionPlanDto>> ListPlansAsync(PlatformActor actor, CancellationToken ct = default) =>
        GuardAsync<IReadOnlyList<SubscriptionPlanDto>>(async () => await db.Database.SqlQuery<SubscriptionPlanDto>($"""
            SELECT id AS "Id", name AS "Name", monthly_fee_minor_units AS "MonthlyFeeMinorUnits", currency AS "Currency",
                commission_basis_points AS "CommissionBasisPoints", fixed_fee_minor_units AS "FixedFeeMinorUnits", is_active AS "IsActive",
                concurrency_token AS "ConcurrencyToken", active_tenants AS "ActiveTenants"
            FROM platform.list_plans({Session(actor)})
            """).ToListAsync(ct));

    public Task<SubscriptionPlanDto> SavePlanAsync(PlatformActor actor, Guid planId, SavePlanCommand command, Guid? concurrencyToken, CancellationToken ct = default) =>
        GuardAsync(async () =>
        {
            var name = Clean(command.Name);
            if (name is null or { Length: > 80 }) throw new DomainException("The plan name must have 1 to 80 characters.");
            if (command.MonthlyFeeMinorUnits is < 0 or > 100_000_000_000 || command.FixedFeeMinorUnits is < 0 or > 100_000_000_000)
            {
                throw new DomainException("Fees are out of range.");
            }

            if (command.CommissionBasisPoints is < 0 or > 10_000) throw new DomainException("The commission must be between 0 and 100 percent.");
            var currency = new Currency(command.Currency).Code;

            await using (var tx = await db.Database.BeginTransactionAsync(ct))
            {
                var saved = await db.Database.SqlQuery<Guid?>($"""
                    SELECT platform.save_plan({Session(actor)}, {planId}, {name}::text, {command.MonthlyFeeMinorUnits}, {currency}::text,
                        {command.CommissionBasisPoints}, {command.FixedFeeMinorUnits}, {command.IsActive}, {concurrencyToken}::uuid) AS "Value"
                    """).ToListAsync(ct);
                if (saved.Single() == null) throw new ConcurrencyConflictException("The plan was changed by someone else.");
                await AuditAsync(actor, concurrencyToken == null ? SecurityAuditEventType.PlanCreated : SecurityAuditEventType.PlanUpdated, null,
                    new { planId, name, command.MonthlyFeeMinorUnits, currency, command.CommissionBasisPoints, command.FixedFeeMinorUnits, command.IsActive }, ct);
                await tx.CommitAsync(ct);
            }

            return (await ListPlansAsync(actor, ct)).Single(p => p.Id == planId);
        }, "A plan with this name already exists.");

    public async Task<PlatformRevenueDto> GetRevenueAsync(PlatformActor actor, int year, int month, CancellationToken ct = default)
    {
        if (year is < 2020 or > 2100 || month is < 1 or > 12) throw new DomainException("The month is invalid.");
        var start = new DateTime(year, month, 1);
        var from = ToUtc(start);
        var to = ToUtc(start.AddMonths(1));
        var volumes = await GuardAsync(() => db.Database.SqlQuery<TenantVolumeDto>($"""
            SELECT tenant_id AS "TenantId", tenant_name AS "TenantName", currency AS "Currency", bill_count AS "BillCount", volume_minor_units AS "VolumeMinorUnits"
            FROM platform.tenant_volumes({Session(actor)}, {from}, {to})
            """).ToListAsync(ct));
        var commissions = await GuardAsync(() => db.Database.SqlQuery<TenantCommissionDto>($"""
            SELECT tenant_id AS "TenantId", tenant_name AS "TenantName", currency AS "Currency", payment_count AS "PaymentCount",
                volume_minor_units AS "VolumeMinorUnits", commission_minor_units AS "CommissionMinorUnits"
            FROM platform.tenant_commissions({Session(actor)}, {from}, {to})
            """).ToListAsync(ct));
        var fees = (await ListPlansAsync(actor, ct))
            .GroupBy(p => p.Currency)
            .Select(g => new CurrencyAmountDto(g.Key, g.Sum(p => p.MonthlyFeeMinorUnits * p.ActiveTenants)))
            .OrderBy(a => a.Currency, StringComparer.Ordinal).ToList();
        return new PlatformRevenueDto(
            start.ToString("yyyy-MM", CultureInfo.InvariantCulture), fees,
            volumes.OrderBy(v => v.Currency, StringComparer.Ordinal).ThenByDescending(v => v.VolumeMinorUnits).ToList(),
            commissions.OrderBy(v => v.Currency, StringComparer.Ordinal).ThenByDescending(v => v.CommissionMinorUnits).ToList());
    }

    public async Task<AuditPageDto> SearchAuditAsync(PlatformActor actor, AuditQuery query, CancellationToken ct = default)
    {
        if (query.Before.HasValue != query.BeforeId.HasValue) throw new DomainException("before and beforeId must be given together.");
        var before = query.Before?.ToUniversalTime();
        var rows = await GuardAsync(() => db.Database.SqlQuery<AuditEventDto>($"""
            SELECT id AS "Id", source AS "Source", event_type AS "EventType", created_at AS "CreatedAtUtc", tenant_id AS "TenantId", tenant_name AS "TenantName",
                actor_email AS "ActorEmail", ip_address AS "IpAddress", details_json AS "DetailsJson"
            FROM platform.search_audit({Session(actor)}, {query.TenantId}::uuid, {Clean(query.Actor)}::text, {Clean(query.EventType)}::text,
                {before}::timestamptz, {query.BeforeId}::uuid, {AuditPageSize + 1})
            """).ToListAsync(ct));
        return new AuditPageDto(rows.Take(AuditPageSize).ToList(), rows.Count > AuditPageSize);
    }

    public Task<IReadOnlyList<QueueHealthDto>> GetQueueHealthAsync(PlatformActor actor, CancellationToken ct = default) =>
        GuardAsync<IReadOnlyList<QueueHealthDto>>(async () => await db.Database.SqlQuery<QueueHealthDto>($"""
            SELECT queue AS "Queue", pending AS "Pending", oldest_pending_at AS "OldestPendingAtUtc", failed AS "Failed"
            FROM platform.queue_health({Session(actor)})
            """).ToListAsync(ct));

    private static DateTimeOffset ToUtc(DateTime local) => new(TimeZoneInfo.ConvertTimeToUtc(local, PlatformTimeZone), TimeSpan.Zero);
}
