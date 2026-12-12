using System.Text.Json;
using System.Text.Json.Serialization;
using FastEndpoints;
using FastEndpoints.Swagger;
using Npgsql;
using WebsiteNotes.Api.Background;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;
using WebsiteNotes.Api.Options;

var bld = WebApplication.CreateBuilder(args);
bld.Services.AddSingleton(_ => NpgsqlDataSource.Create(bld.Configuration.GetConnectionString("Notes")!));
bld.Services.Configure<CleanupOptions>(bld.Configuration.GetSection("Cleanup"));
bld.Services.Configure<CorsSettings>(bld.Configuration.GetSection("Cors"));
bld.Services.AddSingleton<NoteRepository>().AddSingleton<UserRepository>().AddSingleton<ProfileRepository>();
bld.Services.AddHostedService<CleanupService>();
bld.Services.AddCors(o => o.AddPolicy("wn", CorsPolicy.Build(bld.Configuration)));
bld.Services.AddFastEndpoints();
if (bld.Configuration.GetValue<bool>("Api:EnableSwagger")) bld.Services.SwaggerDocument();
bld.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 10 * 1024 * 1024);
DapperSetup.Configure();
var app = bld.Build();
app.UseCors("wn");
app.UseFastEndpoints(c =>
{
    c.Endpoints.RoutePrefix = "api";
    c.Errors.UseProblemDetails();
    c.Serializer.Options.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    c.Serializer.Options.DefaultIgnoreCondition = JsonIgnoreCondition.Never;
});
if (app.Configuration.GetValue<bool>("Api:EnableSwagger")) app.UseSwaggerGen(); // /swagger
app.Run();

public partial class Program;
