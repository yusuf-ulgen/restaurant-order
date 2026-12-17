using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using RestaurantOrder.Api.Health;
using RestaurantOrder.Infrastructure.Persistence;
using StackExchange.Redis;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// Integration tests verifying PostgreSQL 16 and Redis 7 container connectivity,
/// query execution, health checks, and resource isolation.
/// </summary>
public class TestcontainersIntegrationTests : IClassFixture<TestcontainersFixture>
{
    private readonly TestcontainersFixture _fixture;

    public TestcontainersIntegrationTests(TestcontainersFixture fixture)
    {
        _fixture = fixture;
    }


    [Fact]
    public async Task PostgreSql_Container_Connectivity_And_QueryExecution()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture)) return;

        Assert.NotEmpty(_fixture.DatabaseConnectionString);

        // 1. Direct Npgsql connection and table creation test
        await using var connection = new NpgsqlConnection(_fixture.DatabaseConnectionString);
        await connection.OpenAsync();

        await using var createCmd = connection.CreateCommand();
        createCmd.CommandText = "CREATE TABLE IF NOT EXISTS test_orders (id SERIAL PRIMARY KEY, note VARCHAR(50));";
        await createCmd.ExecuteNonQueryAsync();

        await using var insertCmd = connection.CreateCommand();
        insertCmd.CommandText = "INSERT INTO test_orders (note) VALUES ('integration_test_item') RETURNING id;";
        var insertedId = await insertCmd.ExecuteScalarAsync();
        Assert.NotNull(insertedId);

        // 2. Verify NpgsqlDatabaseHealthCheck against live container
        Assert.True(await IsHealthyAsync(_fixture.DatabaseConnectionString, Environments.Development));
    }

    [Fact]
    public async Task DatabaseHealthCheck_InProduction_RefusesAnAccountThatBypassesRowSecurity()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture)) return;

        var restricted = new NpgsqlConnectionStringBuilder(_fixture.DatabaseConnectionString) { Username = $"probe_{Guid.NewGuid():N}", Password = Guid.NewGuid().ToString("N") };
        await using (var connection = new NpgsqlConnection(_fixture.DatabaseConnectionString))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = $"CREATE ROLE {restricted.Username} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '{restricted.Password}';";
            await command.ExecuteNonQueryAsync();
        }

        Assert.False(await IsHealthyAsync(_fixture.DatabaseConnectionString, Environments.Production));
        Assert.True(await IsHealthyAsync(restricted.ConnectionString, Environments.Production));
    }

    [Fact]
    public async Task MigrateCommand_BuildsAnEmptyDatabase_AndIsRepeatable()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture)) return;

        var database = $"migrate_{Guid.NewGuid():N}";
        await using (var connection = new NpgsqlConnection(_fixture.DatabaseConnectionString))
        {
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            command.CommandText = $"CREATE DATABASE {database};";
            await command.ExecuteNonQueryAsync();
        }

        var target = new NpgsqlConnectionStringBuilder(_fixture.DatabaseConnectionString) { Database = database }.ConnectionString;
        var first = new StringWriter();
        Assert.True(await DatabaseMigrator.RunAsync(target, first) == 0, first.ToString());
        Assert.Contains("geçiş uygulandı", first.ToString());
        var second = new StringWriter();
        Assert.Equal(0, await DatabaseMigrator.RunAsync(target, second));
        Assert.Equal("Veritabanı güncel.", second.ToString().Trim());

        var unreachable = new StringWriter();
        Assert.Equal(1, await DatabaseMigrator.RunAsync("Host=127.0.0.1;Port=1;Username=u;Password=do-not-print;Timeout=2", unreachable));
        Assert.DoesNotContain("do-not-print", unreachable.ToString());
        Assert.Equal(2, await DatabaseMigrator.RunAsync(" ", TextWriter.Null));
    }

    private static Task<bool> IsHealthyAsync(string connectionString, string environment)
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { { "DATABASE_URL", connectionString } }).Build();
        return new NpgsqlDatabaseHealthCheck(config, new TestHostEnvironment { EnvironmentName = environment }, NullLogger<NpgsqlDatabaseHealthCheck>.Instance).IsHealthyAsync();
    }

    [Fact]
    public async Task Redis_Container_Connectivity_And_Ping()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture)) return;

        Assert.NotEmpty(_fixture.RedisEndpoint);

        // 1. Direct StackExchange.Redis connection and SET/GET test
        var redis = await ConnectionMultiplexer.ConnectAsync(_fixture.RedisEndpoint);
        var db = redis.GetDatabase();

        await db.StringSetAsync("test_session_token", "active_session_val", TimeSpan.FromMinutes(1));
        var retrieved = await db.StringGetAsync("test_session_token");
        Assert.Equal("active_session_val", retrieved.ToString());

        // 2. Verify StackExchangeRedisHealthCheck against live container
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                { "REDIS_URL", _fixture.RedisEndpoint }
            })
            .Build();

        var env = new TestHostEnvironment { EnvironmentName = Environments.Production };
        var provider = new StackExchangeRedisConnectionProvider(config, env, NullLogger<StackExchangeRedisConnectionProvider>.Instance);
        var checker = new StackExchangeRedisHealthCheck(provider, config, env, NullLogger<StackExchangeRedisHealthCheck>.Instance);

        var isHealthy = await checker.IsHealthyAsync();
        Assert.True(isHealthy);
    }

    [Fact]
    public void Container_Isolation_And_Configuration_Integrity()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture)) return;

        Assert.Contains("restaurant_order_test", _fixture.DatabaseConnectionString);
        Assert.NotEmpty(_fixture.RedisEndpoint);
    }

    private class TestHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Production;
        public string ApplicationName { get; set; } = "RestaurantOrder.Api";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } =
            new Microsoft.Extensions.FileProviders.NullFileProvider();
    }
}
