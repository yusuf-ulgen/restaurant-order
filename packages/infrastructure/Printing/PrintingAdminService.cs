using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using RestaurantOrder.Application.Auth;
using RestaurantOrder.Application.Printing;
using RestaurantOrder.Application.RestaurantConfig;
using RestaurantOrder.Domain.Auth;
using RestaurantOrder.Domain.Branches;
using RestaurantOrder.Domain.Common;
using RestaurantOrder.Domain.Printing;
using RestaurantOrder.Domain.Tenants;
using RestaurantOrder.Infrastructure.Billing;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure.Printing;

/// <summary>ADM-07: yazıcı ve köprü yönetimi.</summary>
public sealed class PrintingAdminService(RestaurantOrderDbContext db, IPermissionRegistry permissions) : IPrintingAdminService
{
    public async Task<IReadOnlyList<PrinterDto>> ListPrintersAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var printers = await db.Printers.AsNoTracking()
            .Where(p => p.TenantId == tenantId && p.BranchId == branchId).OrderBy(p => p.Name).ToListAsync(ct);
        return printers.Select(Map).ToList();
    }

    public async Task<PrinterDto> CreatePrinterAsync(
        TenantId tenantId, BranchId branchId, SavePrinterRequest request, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var settings = await ValidateAsync(tenantId, branchId, request, ct);
        var printer = Printer.Create(tenantId, branchId, settings, DateTimeOffset.UtcNow);
        db.Printers.Add(printer);
        AddAudit(SecurityAuditEventType.PrinterChanged, actor, branchId, new { printerId = printer.Id, printer.Name, printer.Host, printer.Port, action = "created" });
        await SaveAsync(tenantId, ct);
        return Map(printer);
    }

    public async Task<PrinterDto> UpdatePrinterAsync(
        TenantId tenantId, BranchId branchId, Guid printerId, SavePrinterRequest request, Guid? concurrencyToken,
        AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        if (concurrencyToken is null) throw new ConcurrencyPreconditionException("Concurrency token is required via If-Match header.");
        var printer = await FindPrinterAsync(tenantId, branchId, printerId, ct);
        if (printer.ConcurrencyToken != concurrencyToken) throw new ConcurrencyConflictException("The printer was changed by another user.");

        printer.Update(await ValidateAsync(tenantId, branchId, request, ct), DateTimeOffset.UtcNow);
        AddAudit(SecurityAuditEventType.PrinterChanged, actor, branchId,
            new { printerId = printer.Id, printer.Name, printer.Host, printer.Port, printer.IsActive, action = "updated" });
        await SaveAsync(tenantId, ct);
        return Map(printer);
    }

    public async Task<PrintJobDto> PrintTestPageAsync(
        TenantId tenantId, BranchId branchId, Guid printerId, string? idempotencyKey, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        var branch = await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var key = $"u-{BillingAccess.RequireKey(idempotencyKey)}-{printerId:N}";
        var printer = await FindPrinterAsync(tenantId, branchId, printerId, ct);
        var job = await db.PrintJobs.AsNoTracking().FirstOrDefaultAsync(j => j.TenantId == tenantId && j.IdempotencyKey == key, ct);
        if (job == null)
        {
            var now = DateTimeOffset.UtcNow;
            job = PrintJob.Create(
                printer, PrintJobKind.Test, printer.Id, $"Test · {printer.Name}",
                PrintDocument.ForTest(branch.Name, printer.Name, PrintQueue.ToLocalTime(branch, now)), key, now, actor.SubjectId);
            db.PrintJobs.Add(job);
            await SaveAsync(tenantId, ct);
        }

        return PrintJobService.Map(job, new Dictionary<Guid, string> { [printer.Id] = printer.Name });
    }

    public async Task<IReadOnlyList<PrintBridgeDto>> ListBridgesAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var bridges = await db.PrintBridges.AsNoTracking()
            .Where(b => b.TenantId == tenantId && b.BranchId == branchId && b.RevokedAtUtc == null).OrderBy(b => b.Name).ToListAsync(ct);
        return bridges.Select(Map).ToList();
    }

    public async Task<RegisteredPrintBridgeDto> RegisterBridgeAsync(
        TenantId tenantId, BranchId branchId, RegisterPrintBridgeRequest request, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var (bridge, token) = PrintBridge.Register(tenantId, branchId, request.Name, DateTimeOffset.UtcNow);
        db.PrintBridges.Add(bridge);
        AddAudit(SecurityAuditEventType.PrintBridgeRegistered, actor, branchId, new { bridgeId = bridge.Id, bridge.Name });
        await SaveAsync(tenantId, ct);
        return new RegisteredPrintBridgeDto(Map(bridge), token);
    }

    public async Task RevokeBridgeAsync(TenantId tenantId, BranchId branchId, Guid bridgeId, AuthenticatedPrincipal actor, CancellationToken ct = default)
    {
        await EnsureAccessAsync(tenantId, branchId, actor, ct);
        var bridge = await db.PrintBridges.FirstOrDefaultAsync(b => b.TenantId == tenantId && b.BranchId == branchId && b.Id == bridgeId, ct)
            ?? throw new ResourceNotFoundException("Print bridge not found.");
        bridge.Revoke(DateTimeOffset.UtcNow);
        AddAudit(SecurityAuditEventType.PrintBridgeRevoked, actor, branchId, new { bridgeId = bridge.Id, bridge.Name });
        await SaveAsync(tenantId, ct);
    }

    private async Task<Branch> EnsureAccessAsync(TenantId tenantId, BranchId branchId, AuthenticatedPrincipal actor, CancellationToken ct)
    {
        BillingAccess.EnsureBranchScope(actor, branchId);
        if (!permissions.IsPermitted(actor, Permissions.BranchPrintersManage))
        {
            throw new InvalidAuthorizationScopeException("Missing required permission 'branch.printers.manage'.");
        }

        return await db.Branches.AsNoTracking().FirstOrDefaultAsync(b => b.TenantId == tenantId && b.Id == branchId, ct)
            ?? throw new ResourceNotFoundException("Branch not found.");
    }

    private async Task<Printer> FindPrinterAsync(TenantId tenantId, BranchId branchId, Guid printerId, CancellationToken ct) =>
        await db.Printers.FirstOrDefaultAsync(p => p.TenantId == tenantId && p.BranchId == branchId && p.Id == printerId, ct)
        ?? throw new ResourceNotFoundException("Printer not found.");

    /// <summary>İstasyon ve yedek yazıcı kimlikleri başka şubeye ait olamaz.</summary>
    private async Task<PrinterSettings> ValidateAsync(TenantId tenantId, BranchId branchId, SavePrinterRequest request, CancellationToken ct)
    {
        var stationIds = (request.StationIds ?? []).Distinct().ToList();
        if (stationIds.Count > 0)
        {
            var ids = stationIds.Select(id => new PreparationStationId(id)).ToList();
            var known = await db.PreparationStations.CountAsync(s => s.TenantId == tenantId && s.BranchId == branchId && ids.Contains(s.Id), ct);
            if (known != stationIds.Count) throw new DomainException("Every station must belong to this branch.");
        }

        if (request.BackupPrinterId is { } backupId &&
            !await db.Printers.AnyAsync(p => p.TenantId == tenantId && p.BranchId == branchId && p.Id == backupId, ct))
        {
            throw new DomainException("The backup printer must belong to this branch.");
        }

        return new PrinterSettings(
            request.Name, request.Host, request.Port, request.Columns, BillingAccess.ParseName<PrinterCodePage>(request.CodePage, nameof(request.CodePage)),
            stationIds, request.PrintsUnassigned, request.PrintsBills, request.BackupPrinterId, request.IsActive);
    }

    private async Task SaveAsync(TenantId tenantId, CancellationToken ct)
    {
        var localTx = db.Database.CurrentTransaction == null ? await db.BeginTenantTransactionAsync(tenantId.Value, cancellationToken: ct) : null;
        try
        {
            await db.SaveChangesAsync(ct);
            if (localTx != null) await localTx.CommitAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            throw new ConcurrencyConflictException("The record was changed by another user.");
        }
        finally
        {
            if (localTx != null) await localTx.DisposeAsync();
        }
    }

    private void AddAudit(string eventType, AuthenticatedPrincipal actor, BranchId branchId, object details) =>
        db.SecurityAuditEvents.Add(SecurityAuditEvent.Create(
            tenantId: actor.Scope.TenantId!.Value, eventType: eventType, nowUtc: DateTimeOffset.UtcNow,
            userId: new UserId(actor.SubjectId), branchId: branchId, detailsJson: JsonSerializer.Serialize(details)));

    private static PrinterDto Map(Printer p) => new(
        p.Id, p.Name, p.Host, p.Port, p.Columns, p.CodePage.ToString(), p.StationIds, p.PrintsUnassigned, p.PrintsBills, p.BackupPrinterId, p.IsActive, p.ConcurrencyToken);

    private static PrintBridgeDto Map(PrintBridge b) => new(b.Id, b.Name, b.IsOnline(DateTimeOffset.UtcNow), b.LastSeenAtUtc, b.CreatedAtUtc);
}
