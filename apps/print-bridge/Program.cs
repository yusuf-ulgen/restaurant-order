using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using RestaurantOrder.PrintBridge;

var builder = Host.CreateApplicationBuilder(args);
var options = BridgeOptions.Read(builder.Configuration);
builder.Services.AddSingleton(BridgeWorker.CreateHttpClient(options));
builder.Services.AddSingleton(new PrinterClient());
builder.Services.AddHostedService<BridgeWorker>();
await builder.Build().RunAsync();
