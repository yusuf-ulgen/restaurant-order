using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestaurantOrder.Domain.Orders;
using RestaurantOrder.Infrastructure.Persistence;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// Fiş tablosundan önce verilmiş siparişlerin migrasyonla mutfak ve bara düştüğünü doğrular.
/// </summary>
public class StationTicketMigrationIntegrationTests(TestcontainersFixture fixture) : IClassFixture<TestcontainersFixture>
{
    private const string PreviousMigration = "20261027130000_HardenWorkerQueuePrivileges";

    [Fact]
    public async Task AddStationTickets_BackfillsOpenOrders_AndSkipsFinishedOnes()
    {
        if (!TestcontainersGuard.ShouldRun(fixture)) return;

        var database = $"kds_backfill_{Guid.NewGuid():N}";
        await using (var admin = new NpgsqlConnection(fixture.DatabaseConnectionString))
        {
            await admin.OpenAsync();
            await using var create = new NpgsqlCommand($"CREATE DATABASE {database}", admin);
            await create.ExecuteNonQueryAsync();
        }

        var connectionString = new NpgsqlConnectionStringBuilder(fixture.DatabaseConnectionString) { Database = database }.ConnectionString;
        var options = new DbContextOptionsBuilder<RestaurantOrderDbContext>()
            .UseNpgsql(connectionString, o => o.MigrationsAssembly(typeof(RestaurantOrderDbContext).Assembly.FullName))
            .Options;
        await using var db = new RestaurantOrderDbContext(options);
        await db.Database.MigrateAsync(PreviousMigration);

        var world = new KdsTestWorld { ConnectionString = connectionString, Client = new HttpClient() };
        await world.SeedAsync(connectionString);

        // Kalem durumları: 2 Submitted, 3 InPreparation, 4 Ready, 5 Served, 6 Cancelled
        var open = await InsertOrderAsync(world, 1, 3, (world.BurgerId, world.KitchenStationId, 3), (world.ColaId, world.BarStationId, 2), (world.BreadId, null, 2));
        var ready = await InsertOrderAsync(world, 2, 4, (world.BurgerId, world.KitchenStationId, 4), (world.ColaId, world.BarStationId, 5));
        var served = await InsertOrderAsync(world, 3, 5, (world.BurgerId, world.KitchenStationId, 5));
        var cancelled = await InsertOrderAsync(world, 4, 6, (world.BurgerId, world.KitchenStationId, 6));

        await db.Database.MigrateAsync();

        var tickets = await db.StationTickets.IgnoreQueryFilters().AsNoTracking().ToListAsync();
        var openTickets = tickets.Where(t => t.OrderId.Value == open).ToList();
        Assert.Equal(3, openTickets.Count);
        Assert.Equal(StationTicketStatus.Acknowledged, openTickets.Single(t => t.PreparationStationId?.Value == world.KitchenStationId).Status);
        var bar = openTickets.Single(t => t.Queue == KdsQueue.Bar);
        Assert.Equal((StationTicketStatus.Queued, (DateTimeOffset?)null), (bar.Status, bar.AcknowledgedAtUtc));
        Assert.Equal(KdsQueue.Kitchen, openTickets.Single(t => t.PreparationStationId == null).Queue);

        var readyTicket = Assert.Single(tickets, t => t.OrderId.Value == ready);
        Assert.Equal(StationTicketStatus.Ready, readyTicket.Status);
        Assert.NotNull(readyTicket.ReadyAtUtc);
        Assert.DoesNotContain(tickets, t => t.OrderId.Value == served || t.OrderId.Value == cancelled);
    }

    private static async Task<Guid> InsertOrderAsync(KdsTestWorld w, int round, int status, params (Guid Item, Guid? Station, int Status)[] items)
    {
        var orderId = Guid.NewGuid();
        await using var conn = new NpgsqlConnection(w.ConnectionString);
        await conn.OpenAsync();
        await using (var cmd = new NpgsqlCommand("""
            INSERT INTO tenancy.orders (id, tenant_id, branch_id, dining_session_id, table_id, round_number, order_source, currency, status, subtotal_minor_units, tax_minor_units, service_charge_minor_units, total_minor_units, idempotency_key, request_fingerprint, concurrency_token, created_at_utc)
            VALUES ($1, $2, $3, $4, $5, $6, 1, 'TRY', $7, 100, 0, 0, 100, $8, '', gen_random_uuid(), NOW())
            """, conn))
        {
            foreach (object value in new object[] { orderId, w.TenantId, w.BranchId, w.SessionId, w.TableId, round, status, $"k-{orderId:N}" })
                cmd.Parameters.Add(new NpgsqlParameter { Value = value });
            await cmd.ExecuteNonQueryAsync();
        }

        foreach (var item in items)
        {
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO tenancy.order_items (id, order_id, tenant_id, menu_item_id, item_name, quantity, preparation_station_id, unit_price_minor_units, modifier_total_minor_units, line_total_minor_units, tax_rate_basis_points, status, created_at_utc)
                VALUES (gen_random_uuid(), $1, $2, $3, 'Ürün', 1, $4, 100, 0, 100, 0, $5, NOW())
                """, conn);
            foreach (object value in new object[] { orderId, w.TenantId, item.Item, (object?)item.Station ?? DBNull.Value, item.Status })
                cmd.Parameters.Add(new NpgsqlParameter { Value = value });
            await cmd.ExecuteNonQueryAsync();
        }

        return orderId;
    }
}
