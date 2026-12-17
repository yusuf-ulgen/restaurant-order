using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace RestaurantOrder.Infrastructure.Persistence;

/// <summary>
/// <c>migrate</c> komutu: bekleyen veritabanı geçişlerini, uygulamayla aynı imajdan ve geçiş sahibi hesabıyla uygular.
/// Böylece sunucuda .NET SDK gerekmez. Yarım kalan geçiş geri alınır; komut yeniden çalıştırılabilir.
/// </summary>
public static class DatabaseMigrator
{
    public const string CommandName = "migrate";

    public static async Task<int> RunAsync(string? connectionString, TextWriter output, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            await output.WriteLineAsync("MIGRATION_DATABASE_URL tanımlı değil.");
            return 2;
        }

        try
        {
            var options = new DbContextOptionsBuilder<RestaurantOrderDbContext>()
                .UseNpgsql(connectionString, npgsql => npgsql
                    .MigrationsAssembly(typeof(RestaurantOrderDbContext).Assembly.FullName)
                    .CommandTimeout((int)TimeSpan.FromMinutes(10).TotalSeconds))
                .Options;
            await using var context = new RestaurantOrderDbContext(options);

            var pending = (await context.Database.GetPendingMigrationsAsync(ct)).ToList();
            foreach (var migration in pending) await output.WriteLineAsync($"Bekleyen geçiş: {migration}");
            if (pending.Count > 0) await context.Database.MigrateAsync(ct);

            await output.WriteLineAsync(pending.Count == 0 ? "Veritabanı güncel." : $"{pending.Count} geçiş uygulandı.");
            return 0;
        }
        catch (Exception ex) when (ex is NpgsqlException or InvalidOperationException or ArgumentException)
        {
            // Bağlantı dizesi yazılmaz; PostgreSQL'in hata metni parola içermez.
            await output.WriteLineAsync($"Geçiş uygulanamadı: {(ex is NpgsqlException ? ex.Message : ex.GetType().Name)}");
            return 1;
        }
    }
}
