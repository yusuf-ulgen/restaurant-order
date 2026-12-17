using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using RestaurantOrder.Infrastructure.Persistence;

namespace RestaurantOrder.Infrastructure;

public static class DependencyInjection
{
    /// <summary>
    /// Registers persistence services, including RestaurantOrderDbContext with PostgreSQL/Npgsql.
    /// Follows fail-fast configuration rules: in Staging/Production, missing connection strings throw immediately.
    /// In Development, allows local fallback or connection string from DATABASE_URL / ConnectionStrings:Database.
    /// </summary>
    /// <param name="hostsApi">
    /// Worker bunu <c>false</c> verir: kimlik bildirimlerini API gönderir ve QR'ı API imzalar. Worker'ın veritabanı rolünün
    /// bildirim kuyruğuna yetkisi yoktur; imza ve posta sırları da ona verilmez.
    /// </param>
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment,
        bool hostsApi = true)
    {
        var rawConn = configuration["DATABASE_URL"] ?? configuration.GetConnectionString("Database");

        if (string.IsNullOrWhiteSpace(rawConn))
        {
            if (environment.IsProduction() || environment.IsEnvironment("Staging"))
            {
                throw new InvalidOperationException(
                    $"FATAL CONFIGURATION ERROR: DATABASE_URL (or ConnectionStrings:Database) is required in '{environment.EnvironmentName}' environment.");
            }

            // In development without configured connection string, provide a default local connection string
            rawConn = "Host=localhost;Port=5432;Database=restaurant_order_dev;Username=postgres;Password=postgres";
        }

        var connectionString = NormalizeConnectionString(rawConn);

        services.AddDbContext<RestaurantOrderDbContext>(options =>
        {
            options.UseNpgsql(connectionString, npgsqlOptions =>
            {
                npgsqlOptions.MigrationsAssembly(typeof(RestaurantOrderDbContext).Assembly.FullName);
            });

            if (environment.IsDevelopment())
            {
                options.EnableDetailedErrors();
            }
        });

        services.AddScoped<ITenantDatabaseSession, TenantDatabaseSession>();

        // IAM Security & Hashing Services
        services.AddSingleton<RestaurantOrder.Application.Auth.IPasswordHasher, RestaurantOrder.Infrastructure.Auth.AspNetCorePasswordHasher>();

        services.Configure<RestaurantOrder.Application.Auth.PinHasherOptions>(options =>
        {
            var section = configuration.GetSection(RestaurantOrder.Application.Auth.PinHasherOptions.DefaultSectionName);
            section.Bind(options);

            options.Environment = environment.EnvironmentName;
            var envPepper = configuration["PIN_PEPPER_SECRET"];
            if (!string.IsNullOrWhiteSpace(envPepper))
            {
                options.PepperValue = envPepper;
            }
        });
        services.AddSingleton<RestaurantOrder.Application.Auth.IPinHasher, RestaurantOrder.Infrastructure.Auth.PepperedPinHasher>();
        services.AddScoped<RestaurantOrder.Application.Auth.IIamUserLookupGateway, RestaurantOrder.Infrastructure.Auth.PostgreSqlIamUserLookupGateway>();
        services.AddScoped<RestaurantOrder.Application.Auth.IIamBootstrapGateway, RestaurantOrder.Infrastructure.Auth.PostgreSqlIamBootstrapGateway>();

        // JWT & Authentication Services
        services.Configure<RestaurantOrder.Application.Auth.JwtSettings>(options =>
        {
            var section = configuration.GetSection(RestaurantOrder.Application.Auth.JwtSettings.SectionName);
            section.Bind(options);

            var envSecret = configuration["JWT_SECRET"];
            if (!string.IsNullOrWhiteSpace(envSecret))
            {
                options.Secret = envSecret;
            }
            else if (string.IsNullOrWhiteSpace(options.Secret) && environment.IsDevelopment())
            {
                options.Secret = "dev-only-insecure-jwt-secret-min-32-chars-long!";
            }
        });

        services.Configure<RestaurantOrder.Application.Auth.AuthSettings>(options =>
        {
            configuration.GetSection(RestaurantOrder.Application.Auth.AuthSettings.SectionName).Bind(options);
            options.SuperAdminEmails.AddRange((configuration["SUPER_ADMIN_EMAILS"] ?? string.Empty)
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
        });
        services.AddScoped<RestaurantOrder.Application.Platform.IPlatformService, RestaurantOrder.Infrastructure.Platform.PlatformService>();
        services.AddScoped<RestaurantOrder.Infrastructure.Platform.SuperAdminProvisioner>();
        services.AddSingleton(new RestaurantOrder.Infrastructure.Billing.Online.OnlinePaymentOptions(configuration, environment));
        services.AddHttpClient(RestaurantOrder.Infrastructure.Billing.Online.IyzicoGateway.HttpClientName, client => client.Timeout = TimeSpan.FromSeconds(25));
        services.AddSingleton<RestaurantOrder.Application.Billing.IPaymentGateway, RestaurantOrder.Infrastructure.Billing.Online.IyzicoGateway>();
        services.AddScoped<RestaurantOrder.Application.Billing.IOnlinePaymentService, RestaurantOrder.Infrastructure.Billing.Online.OnlinePaymentService>();
        services.AddScoped<RestaurantOrder.Application.Billing.IPaymentAccountService, RestaurantOrder.Infrastructure.Billing.Online.PaymentAccountService>();

        // Distributed Redis Infrastructure
        services.AddSingleton<RestaurantOrder.Infrastructure.Redis.IRedisDatabaseProvider, RestaurantOrder.Infrastructure.Redis.StackExchangeRedisDatabaseProvider>();

        services.AddSingleton<RestaurantOrder.Infrastructure.Auth.JwtTokenService>();
        services.AddSingleton<RestaurantOrder.Application.Auth.IJwtTokenGenerator>(sp => sp.GetRequiredService<RestaurantOrder.Infrastructure.Auth.JwtTokenService>());
        services.AddSingleton<RestaurantOrder.Application.Auth.IRefreshTokenService, RestaurantOrder.Infrastructure.Auth.RefreshTokenService>();
        services.AddScoped<RestaurantOrder.Application.Auth.IPlatformSessionStore, RestaurantOrder.Infrastructure.Auth.PostgreSqlPlatformSessionStore>();
        services.AddScoped<RestaurantOrder.Application.Auth.ILoginRateLimiter, RestaurantOrder.Infrastructure.Auth.RedisLoginRateLimiter>();
        services.AddScoped<RestaurantOrder.Application.Auth.ITokenRevocationValidator, RestaurantOrder.Infrastructure.Auth.DistributedTokenRevocationValidator>();
        services.AddScoped<RestaurantOrder.Application.Auth.IBranchScopeValidator, RestaurantOrder.Infrastructure.Auth.BranchScopeValidator>();
        services.AddScoped<RestaurantOrder.Infrastructure.Auth.IAuthSessionManager, RestaurantOrder.Infrastructure.Auth.AuthSessionManager>();
        services.AddScoped<RestaurantOrder.Application.Auth.IAuthService, RestaurantOrder.Infrastructure.Auth.AuthService>();

        // Central Authorization & Capability Registry
        services.AddSingleton<RestaurantOrder.Application.Auth.IJwtClaimPrincipalParser, RestaurantOrder.Application.Auth.JwtClaimPrincipalParser>();
        services.AddSingleton<RestaurantOrder.Application.Auth.IResourceOwnershipRequirement, RestaurantOrder.Application.Auth.DefaultResourceOwnershipRequirement>();
        services.AddSingleton<RestaurantOrder.Application.Auth.IPermissionRegistry, RestaurantOrder.Application.Auth.PermissionRegistry>();
        services.AddSingleton<Microsoft.AspNetCore.Authorization.IAuthorizationHandler, RestaurantOrder.Infrastructure.Auth.PermissionAuthorizationHandler>();

        // Trusted Terminal & Staff PIN Authentication
        services.AddScoped<RestaurantOrder.Application.Auth.ITerminalEnrollmentStore, RestaurantOrder.Infrastructure.Auth.RedisTerminalEnrollmentStore>();
        services.AddScoped<RestaurantOrder.Application.Auth.ITerminalPinRateLimiter, RestaurantOrder.Infrastructure.Auth.RedisTerminalPinRateLimiter>();
        services.AddScoped<RestaurantOrder.Application.Auth.ITrustedTerminalService, RestaurantOrder.Infrastructure.Auth.TrustedTerminalService>();
        services.AddScoped<RestaurantOrder.Application.Auth.IStaffPinAuthService, RestaurantOrder.Infrastructure.Auth.StaffPinAuthService>();
        services.AddScoped<RestaurantOrder.Application.Auth.IStaffIdentityService, RestaurantOrder.Infrastructure.Auth.StaffIdentityService>();

        // Restaurant Configuration Services
        services.AddScoped<RestaurantOrder.Application.RestaurantConfig.IRestaurantConfigService, RestaurantOrder.Infrastructure.RestaurantConfig.RestaurantConfigService>();

        // Catalog & Menu Services
        services.AddScoped<RestaurantOrder.Application.Catalog.ICatalogService, RestaurantOrder.Infrastructure.Catalog.CatalogService>();
        services.AddScoped<RestaurantOrder.Application.Catalog.ICatalogAvailabilityService>(sp => sp.GetRequiredService<RestaurantOrder.Application.Catalog.ICatalogService>());

        // Floor & Table Services (Phase 6)
        services.AddSingleton<Microsoft.Extensions.Options.IValidateOptions<RestaurantOrder.Infrastructure.Floor.QrSecurityOptions>, RestaurantOrder.Infrastructure.Floor.QrSecurityOptionsValidator>();
        var qrSecurity = services.AddOptions<RestaurantOrder.Infrastructure.Floor.QrSecurityOptions>()
            .Bind(configuration.GetSection(RestaurantOrder.Infrastructure.Floor.QrSecurityOptions.SectionName))
            // Compose, tanımsız ikinci anahtarı boş metin olarak iletir; boş anahtar tanımsız sayılır.
            .PostConfigure(options =>
            {
                foreach (var blank in options.Keys.Where(key => string.IsNullOrWhiteSpace(key.Value) && key.Key != options.CurrentKeyId).Select(key => key.Key).ToList())
                {
                    options.Keys.Remove(blank);
                }
            });
        if (hostsApi) qrSecurity.ValidateOnStart();
        services.AddSingleton<RestaurantOrder.Application.Floor.IQrSecurityService, RestaurantOrder.Infrastructure.Floor.QrSecurityService>();
        services.AddScoped<RestaurantOrder.Application.Floor.IQrRateLimiter, RestaurantOrder.Infrastructure.Floor.RedisQrRateLimiter>();
        services.AddScoped<RestaurantOrder.Application.Floor.ICustomerSessionValidator, RestaurantOrder.Infrastructure.Floor.CustomerSessionValidator>();
        services.AddScoped<RestaurantOrder.Application.Floor.IQrPublicService, RestaurantOrder.Infrastructure.Floor.QrPublicService>();
        services.AddScoped<RestaurantOrder.Application.Floor.IFloorService, RestaurantOrder.Infrastructure.Floor.FloorService>();
        services.AddScoped<RestaurantOrder.Application.Floor.IServiceRequestRateLimiter, RestaurantOrder.Infrastructure.Floor.RedisServiceRequestRateLimiter>();
        services.AddScoped<RestaurantOrder.Application.Floor.ICustomerServiceRequestService, RestaurantOrder.Infrastructure.Floor.CustomerServiceRequestService>();
        services.AddScoped<RestaurantOrder.Application.Floor.IStaffServiceRequestService, RestaurantOrder.Infrastructure.Floor.StaffServiceRequestService>();

        // Order Services (Phase 8)
        services.AddScoped<RestaurantOrder.Application.Orders.Pricing.IOrderPricingEngine, RestaurantOrder.Infrastructure.Orders.Pricing.OrderPricingEngine>();
        services.AddScoped<RestaurantOrder.Application.Orders.ISupervisorPinService, RestaurantOrder.Infrastructure.Orders.SupervisorPinService>();
        services.AddScoped<RestaurantOrder.Application.Orders.ICustomerOrderService, RestaurantOrder.Infrastructure.Orders.CustomerOrderService>();
        services.AddScoped<RestaurantOrder.Application.Orders.IStaffOrderService, RestaurantOrder.Infrastructure.Orders.StaffOrderService>();
        services.AddScoped<RestaurantOrder.Application.Kds.IKdsService, RestaurantOrder.Infrastructure.Kds.KdsService>();
        services.AddScoped<RestaurantOrder.Application.Billing.IBillingService, RestaurantOrder.Infrastructure.Billing.BillingService>();
        services.AddScoped<RestaurantOrder.Application.Billing.IDayClosingService, RestaurantOrder.Infrastructure.Billing.DayClosingService>();
        services.AddScoped<RestaurantOrder.Application.Printing.IPrintingAdminService, RestaurantOrder.Infrastructure.Printing.PrintingAdminService>();
        services.AddScoped<RestaurantOrder.Application.Printing.IPrintJobService, RestaurantOrder.Infrastructure.Printing.PrintJobService>();
        services.AddScoped<RestaurantOrder.Application.Printing.IPrintBridgeGateway, RestaurantOrder.Infrastructure.Printing.PrintBridgeGateway>();
        services.AddScoped<RestaurantOrder.Application.Reporting.IReportingService, RestaurantOrder.Infrastructure.Reporting.ReportingService>();

        // Operational Outbox (Phase 9)
        services.AddScoped<RestaurantOrder.Application.Events.IOperationalOutboxWriter, RestaurantOrder.Infrastructure.Events.OperationalOutboxWriter>();
        services.AddSingleton<RestaurantOrder.Application.Events.IRealtimeEventPublisher, RestaurantOrder.Infrastructure.Events.RedisRealtimeEventPublisher>();
        services.AddScoped<RestaurantOrder.Application.Events.IOperationalOutboxDispatcher, RestaurantOrder.Infrastructure.Events.OperationalOutboxDispatcher>();
        services.AddScoped<RestaurantOrder.Application.Notifications.IPushNotificationDeliveryStager, RestaurantOrder.Infrastructure.Notifications.PushNotificationDeliveryStager>();
        services.AddScoped<RestaurantOrder.Application.Notifications.IPushNotificationDispatcher, RestaurantOrder.Infrastructure.Notifications.PushNotificationDispatcher>();

        // Identity Notifications & Outbox Infrastructure
        services.AddSingleton<RestaurantOrder.Infrastructure.Auth.IIdentityOutboxPayloadProtector, RestaurantOrder.Infrastructure.Auth.AesGcmIdentityOutboxPayloadProtector>();
        services.AddHttpClient();
        RestaurantOrder.Infrastructure.Notifications.PushServiceCollectionExtensions.AddOperationalPush(services, configuration);
        if (hostsApi && RestaurantOrder.Infrastructure.Auth.SmtpOptions.IsConfigured(configuration))
        {
            services.AddSingleton(RestaurantOrder.Infrastructure.Auth.SmtpOptions.Read(configuration, environment));
            services.AddScoped<RestaurantOrder.Infrastructure.Auth.IIdentityNotificationTransport, RestaurantOrder.Infrastructure.Auth.SmtpIdentityNotificationTransport>();
        }
        else
        {
            services.AddScoped<RestaurantOrder.Infrastructure.Auth.IIdentityNotificationTransport, RestaurantOrder.Infrastructure.Auth.WebhookIdentityNotificationTransport>();
        }
        services.AddScoped<RestaurantOrder.Infrastructure.Auth.IIdentityNotificationOutboxDispatcher, RestaurantOrder.Infrastructure.Auth.IdentityNotificationOutboxDispatcher>();

        var rawNotificationProvider = configuration["NOTIFICATION_PROVIDER"] ?? configuration["Notification:Provider"];
        var isProdOrStaging = environment.IsProduction() || environment.IsEnvironment("Staging");

        if (!hostsApi)
        {
            // Kuyruğu yalnızca API tarar ve gönderir.
            services.AddSingleton<RestaurantOrder.Application.Auth.IIdentityNotificationSender, RestaurantOrder.Infrastructure.Auth.RefusingIdentityNotificationSender>();
        }
        else if (isProdOrStaging)
        {
            if (string.Equals(rawNotificationProvider, "TestSink", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException("FATAL CONFIGURATION ERROR: TestSink notification provider is strictly prohibited in Staging/Production.");
            }

            if (!string.Equals(rawNotificationProvider, "TransactionalOutbox", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    $"FATAL CONFIGURATION ERROR: Unsupported Notification:Provider '{rawNotificationProvider}' in '{environment.EnvironmentName}'. Must be 'TransactionalOutbox'.");
            }

            services.AddScoped<RestaurantOrder.Application.Auth.IIdentityNotificationSender, RestaurantOrder.Infrastructure.Auth.TransactionalOutboxIdentityNotificationSender>();
            services.AddHostedService<RestaurantOrder.Infrastructure.Auth.IdentityNotificationOutboxBackgroundService>();
        }
        else
        {
            if (string.Equals(rawNotificationProvider, "TransactionalOutbox", StringComparison.OrdinalIgnoreCase))
            {
                services.AddScoped<RestaurantOrder.Application.Auth.IIdentityNotificationSender, RestaurantOrder.Infrastructure.Auth.TransactionalOutboxIdentityNotificationSender>();
                services.AddHostedService<RestaurantOrder.Infrastructure.Auth.IdentityNotificationOutboxBackgroundService>();
            }
            else
            {
                services.AddSingleton<RestaurantOrder.Infrastructure.Auth.TestSinkIdentityNotificationSender>();
                services.AddSingleton<RestaurantOrder.Application.Auth.IIdentityNotificationSender>(sp =>
                    sp.GetRequiredService<RestaurantOrder.Infrastructure.Auth.TestSinkIdentityNotificationSender>());
            }
        }

        if (environment.IsDevelopment())
        {
            services.AddScoped<RestaurantOrder.Infrastructure.Persistence.Seed.IDevDataSeeder, RestaurantOrder.Infrastructure.Persistence.Seed.DevDataSeeder>();
        }

        return services;
    }

    private static string NormalizeConnectionString(string raw)
    {
        if (raw.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase) ||
            raw.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase))
        {
            var uri = new Uri(raw);
            var userInfo = uri.UserInfo.Split(':');
            var builder = new NpgsqlConnectionStringBuilder
            {
                Host = uri.Host,
                Port = uri.Port > 0 ? uri.Port : 5432,
                Database = uri.AbsolutePath.TrimStart('/'),
                Username = userInfo.Length > 0 ? userInfo[0] : "postgres",
                Password = userInfo.Length > 1 ? userInfo[1] : string.Empty,
                Timeout = 15,
                CommandTimeout = 30
            };
            return builder.ConnectionString;
        }

        return raw;
    }
}
