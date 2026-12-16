using RestaurantOrder.Domain.Common;
using RestaurantOrder.Infrastructure.Platform;

namespace RestaurantOrder.Api.Platform;

/// <summary>
/// <c>provision-super-admin &lt;e-posta&gt;</c> komutu. Parola komut satırında görünmesin diye standart girdiden okunur.
/// </summary>
public static class SuperAdminCommand
{
    public static async Task<int> RunAsync(IServiceProvider services, string[] args, TextReader input, TextWriter output)
    {
        if (args.Length != 2)
        {
            await output.WriteLineAsync($"Kullanım: {SuperAdminProvisioner.CommandName} <e-posta> (parola standart girdiden okunur)");
            return 2;
        }

        await using var scope = services.CreateAsyncScope();
        try
        {
            var created = await scope.ServiceProvider.GetRequiredService<SuperAdminProvisioner>().RunAsync(args[1], await input.ReadLineAsync());
            await output.WriteLineAsync(created ? "Süper Admin hesabı açıldı." : "Süper Admin parolası yenilendi; açık oturumlar kapatıldı.");
            return 0;
        }
        catch (DomainException ex)
        {
            await output.WriteLineAsync($"İşlem yapılmadı: {ex.Message}");
            return 1;
        }
    }
}
