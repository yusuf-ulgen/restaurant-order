using System.Runtime.CompilerServices;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Configuration.Json;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace RestaurantOrder.IntegrationTests;

/// <summary>
/// Entegrasyon testi sürecinin tamamı için host yapılandırma varsayılanları.
/// </summary>
/// <remarks>
/// Her test, kendi <c>WebApplicationFactory</c> örneğini kurar. Varsayılan host, <c>appsettings*.json</c>
/// dosyalarını <c>reloadOnChange</c> ile yükler ve her host için bir dosya izleyicisi açar. Linux CI
/// koşucusunda kullanıcı başına inotify örneği sınırı 128'dir; yüzlerce test hostu bu sınırı doldurur ve
/// sonraki hostlar "The configured user limit (128) on the number of inotify instances has been reached"
/// hatasıyla hiç başlayamaz (PR #28 koşusunda 420 testin 137'si bu nedenle düştü).
/// Testler yapılandırma dosyasını çalışma anında değiştirmediği için yeniden yükleme izlemesi kapatılır.
/// </remarks>
internal static class TestHostEnvironment
{
    internal const string ReloadConfigOnChangeKey = "hostBuilder__reloadConfigOnChange";

    [ModuleInitializer]
    internal static void DisableConfigurationFileWatchers()
    {
        // WebApplication.CreateBuilder host yapılandırmasını hem DOTNET_ hem ASPNETCORE_ önekli
        // ortam değişkenlerinden okur; worker hostları yalnızca DOTNET_ önekini kullanır.
        Environment.SetEnvironmentVariable($"DOTNET_{ReloadConfigOnChangeKey}", "false");
        Environment.SetEnvironmentVariable($"ASPNETCORE_{ReloadConfigOnChangeKey}", "false");
    }
}

public class TestHostEnvironmentTests : IClassFixture<TestcontainersFixture>
{
    private readonly TestcontainersFixture _fixture;

    public TestHostEnvironmentTests(TestcontainersFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public void ApiTestHost_LoadsJsonConfigurationWithoutFileWatchers()
    {
        if (!TestcontainersGuard.ShouldRun(_fixture))
        {
            return;
        }

        using var factory = RestaurantConfigTestHelpers.CreateTestFactory(_fixture);
        using var client = factory.CreateClient();

        var configuration = Assert.IsAssignableFrom<IConfigurationRoot>(
            factory.Services.GetRequiredService<IConfiguration>());
        var jsonProviders = configuration.Providers.OfType<JsonConfigurationProvider>().ToList();

        // appsettings.json en azından yüklenmiş olmalı; hiçbiri değişiklik izlememeli.
        Assert.NotEmpty(jsonProviders);
        Assert.All(jsonProviders, provider => Assert.False(
            provider.Source.ReloadOnChange,
            $"'{provider.Source.Path}' reloadOnChange ile yüklendi; her test hostu bir inotify örneği tüketir."));
    }
}
