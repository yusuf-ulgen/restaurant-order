using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using RestaurantOrder.Application.Kds;
using RestaurantOrder.Application.Orders;
using RestaurantOrder.Application.Tenancy;
using RestaurantOrder.Infrastructure.Persistence;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// KDS testleri için tek şubelik gerçek veritabanı kurulumu: iki masa, mutfak/bar istasyonu ve üç ürün
/// (Burger → mutfak, Kola → bar, Ekmek → istasyonsuz).
/// </summary>
internal sealed class KdsTestWorld
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public required string ConnectionString { get; init; }
    public required HttpClient Client { get; init; }
    public Guid TenantId { get; } = Guid.NewGuid();
    public Guid BranchId { get; } = Guid.NewGuid();
    public Guid TableId { get; } = Guid.NewGuid();
    public Guid OtherTableId { get; } = Guid.NewGuid();
    public Guid SessionId { get; } = Guid.NewGuid();
    public Guid SessionToken { get; } = Guid.NewGuid();
    public Guid KitchenStationId { get; } = Guid.NewGuid();
    public Guid BarStationId { get; } = Guid.NewGuid();
    public Guid BurgerId { get; } = Guid.NewGuid();
    public Guid ColaId { get; } = Guid.NewGuid();
    public Guid BreadId { get; } = Guid.NewGuid();

    public static async Task<KdsTestWorld> CreateAsync(TestcontainersFixture fixture, HttpClient? client = null)
    {
        var options = new DbContextOptionsBuilder<RestaurantOrderDbContext>()
            .UseNpgsql(fixture.DatabaseConnectionString, o => o.MigrationsAssembly(typeof(RestaurantOrderDbContext).Assembly.FullName))
            .Options;
        await using (var context = new RestaurantOrderDbContext(options))
        {
            await context.Database.MigrateAsync();
        }

        var world = new KdsTestWorld
        {
            ConnectionString = fixture.DatabaseConnectionString,
            Client = client ?? RestaurantConfigTestHelpers.CreateTestClient(fixture)
        };
        await world.SeedAsync(world.ConnectionString);
        return world;
    }

    public async Task SeedAsync(string connectionString)
    {
        await using var conn = new NpgsqlConnection(connectionString);
        await conn.OpenAsync();
        await using var cmd = conn.CreateCommand();
        cmd.CommandText = """
            INSERT INTO tenancy.tenants (id, name, slug, status, created_at, concurrency_token)
            VALUES (@tenant, 'KDS Tenant', 't-' || @tenant, 'Active', NOW(), gen_random_uuid());
            INSERT INTO tenancy.brands (id, tenant_id, name, slug, status, created_at, concurrency_token)
            VALUES (@brand, @tenant, 'KDS Brand', 'b-' || @brand, 'Active', NOW(), gen_random_uuid());
            INSERT INTO tenancy.branches (id, tenant_id, brand_id, name, slug, timezone, currency, status, created_at, concurrency_token)
            VALUES (@branch, @tenant, @brand, 'KDS Branch', 'br-' || @branch, 'Europe/Istanbul', 'TRY', 'Active', NOW(), gen_random_uuid());
            INSERT INTO tenancy.branch_settings (id, tenant_id, branch_id, timezone, currency, default_locale, supported_locales, prices_include_tax, default_tax_rate_bps, is_service_charge_enabled, service_charge_rate_bps, is_order_taking_enabled, created_at, concurrency_token)
            VALUES (gen_random_uuid(), @tenant, @branch, 'Europe/Istanbul', 'TRY', 'tr-TR', '["tr-TR"]', true, 0, false, 0, true, NOW(), gen_random_uuid());
            INSERT INTO tenancy.dining_areas (id, tenant_id, branch_id, name, code, area_type, sort_order, is_active, created_at, concurrency_token)
            VALUES (@area, @tenant, @branch, 'Salon', 'salon', 1, 1, true, NOW(), gen_random_uuid());
            INSERT INTO tenancy.restaurant_tables (id, tenant_id, branch_id, dining_area_id, table_number, name, public_code, capacity, position_x, position_y, width, height, rotation_degrees, shape, is_active, qr_version, concurrency_token, created_at)
            VALUES (@table, @tenant, @branch, @area, 'K-1', 'Masa 1', md5(random()::text), 4, 0, 0, 100, 100, 0, 1, true, 1, gen_random_uuid(), NOW()),
                   (@otherTable, @tenant, @branch, @area, 'K-2', 'Masa 2', md5(random()::text), 4, 200, 0, 100, 100, 0, 1, true, 1, gen_random_uuid(), NOW());
            INSERT INTO tenancy.dining_sessions (id, tenant_id, branch_id, table_id, status, guest_count, opened_at_utc, activated_at_utc, created_at_utc, concurrency_token)
            VALUES (@session, @tenant, @branch, @table, 2, 2, NOW(), NOW(), NOW(), @sessionToken);
            INSERT INTO tenancy.preparation_stations (id, tenant_id, branch_id, code, display_name, station_type, sort_order, is_active, created_at, concurrency_token)
            VALUES (@kitchen, @tenant, @branch, 'mutfak', 'Ana Mutfak', 1, 0, true, NOW(), gen_random_uuid()),
                   (@bar, @tenant, @branch, 'bar', 'Bar', 2, 1, true, NOW(), gen_random_uuid());
            INSERT INTO tenancy.menus (id, tenant_id, branch_id, name, slug, status, sort_order, created_at, concurrency_token)
            VALUES (@menu, @tenant, @branch, 'Menü', 'menu', 2, 1, NOW(), gen_random_uuid());
            INSERT INTO tenancy.menu_categories (id, tenant_id, branch_id, menu_id, name, slug, sort_order, is_active, created_at, concurrency_token)
            VALUES (@category, @tenant, @branch, @menu, 'Genel', 'genel', 1, true, NOW(), gen_random_uuid());
            INSERT INTO tenancy.menu_items (id, tenant_id, branch_id, menu_id, category_id, preparation_station_id, name, slug, base_price_minor_units, sort_order, is_active, created_at, concurrency_token)
            VALUES (@burger, @tenant, @branch, @menu, @category, @kitchen, 'Burger', 'burger', 1000, 1, true, NOW(), gen_random_uuid()),
                   (@cola, @tenant, @branch, @menu, @category, @bar, 'Kola', 'kola', 500, 2, true, NOW(), gen_random_uuid()),
                   (@bread, @tenant, @branch, @menu, @category, NULL, 'Ekmek', 'ekmek', 100, 3, true, NOW(), gen_random_uuid());
            """;
        foreach (var (name, value) in new (string, Guid)[]
                 {
                     ("tenant", TenantId), ("brand", Guid.NewGuid()), ("branch", BranchId), ("area", Guid.NewGuid()),
                     ("table", TableId), ("otherTable", OtherTableId), ("session", SessionId), ("sessionToken", SessionToken),
                     ("kitchen", KitchenStationId), ("bar", BarStationId), ("menu", Guid.NewGuid()), ("category", Guid.NewGuid()),
                     ("burger", BurgerId), ("cola", ColaId), ("bread", BreadId)
                 })
        {
            cmd.Parameters.AddWithValue(name, value);
        }

        await cmd.ExecuteNonQueryAsync();
    }

    public string Token(string role, Guid? branchId = null) => RestaurantConfigTestHelpers.GenerateToken(
        Guid.NewGuid(), Guid.NewGuid(), TenantId, role == "RestaurantAdmin" ? null : branchId ?? BranchId, role: role);

    public async Task<HttpResponseMessage> SendAsync(HttpMethod method, string url, string? token, object? body = null,
        Guid? ifMatch = null, string? idempotencyKey = null)
    {
        var request = token == null ? new HttpRequestMessage(method, url) : RestaurantConfigTestHelpers.CreateAuthenticatedRequest(method, url, token);
        if (ifMatch.HasValue) request.Headers.TryAddWithoutValidation("If-Match", $"\"{ifMatch:D}\"");
        if (idempotencyKey != null) request.Headers.Add("Idempotency-Key", idempotencyKey);
        if (body != null) request.Content = JsonContent.Create(body);
        return await Client.SendAsync(request);
    }

    public static async Task<T> ReadAsync<T>(HttpResponseMessage response, System.Net.HttpStatusCode expected = System.Net.HttpStatusCode.OK)
    {
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == expected, $"Beklenen {expected}, gelen {(int)response.StatusCode}: {body}");
        return JsonSerializer.Deserialize<T>(body, Json)!;
    }

    public async Task<StaffOrderResponseDto> PlaceOrderAsync(params (Guid ItemId, int Quantity)[] lines)
    {
        var prices = new Dictionary<Guid, long> { [BurgerId] = 1000, [ColaId] = 500, [BreadId] = 100 };
        var request = new CreateStaffOrderRequest(
            lines.Select(l => new StaffOrderItemRequest(l.ItemId, null, l.Quantity, "Alerji: fıstık", null, prices[l.ItemId])).ToList(),
            RestaurantConfigTestHelpers.DefaultTaxZeroPolicyFingerprint,
            lines.Sum(l => prices[l.ItemId] * l.Quantity));
        return await ReadAsync<StaffOrderResponseDto>(
            await SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{BranchId}/sessions/{SessionId}/orders", Token("Waiter"), request,
                idempotencyKey: $"kds-{Guid.NewGuid():N}"),
            System.Net.HttpStatusCode.Created);
    }

    public string Kds(string path) => $"/api/v1/kds/branches/{BranchId}/{path}";

    public async Task<KdsBoardDto> BoardAsync(string queue, string view = "active", string? role = null) =>
        await ReadAsync<KdsBoardDto>(await SendAsync(HttpMethod.Get, Kds($"tickets?queue={queue}&view={view}"), Token(role ?? Capitalize(queue))));

    public Task<HttpResponseMessage> ActAsync(string action, KdsTicketDto ticket, string? role = null, Guid? itemId = null) =>
        SendAsync(HttpMethod.Post, Kds($"tickets/{ticket.Id}/{action}"), Token(role ?? ticket.Queue), new KdsTicketActionRequest(itemId), ticket.ConcurrencyToken);

    public async Task<KdsTicketDto> ActOkAsync(string action, KdsTicketDto ticket, Guid? itemId = null) =>
        await ReadAsync<KdsTicketDto>(await ActAsync(action, ticket, itemId: itemId));

    public Task<HttpResponseMessage> ServeAsync(Guid orderId, Guid itemId, string role = "Waiter") =>
        SendAsync(HttpMethod.Post, $"/api/v1/floor/branches/{BranchId}/sessions/{SessionId}/orders/{orderId}/items/{itemId}/serve", Token(role));

    public RestaurantOrderDbContext Db() => new(
        new DbContextOptionsBuilder<RestaurantOrderDbContext>().UseNpgsql(ConnectionString).Options, new TenantContext(TenantId));

    private static string Capitalize(string value) => char.ToUpperInvariant(value[0]) + value[1..];
}
