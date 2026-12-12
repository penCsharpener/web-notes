using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Dapper;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Npgsql;
using Testcontainers.PostgreSql;
using WebsiteNotes.Api.Background;
using Xunit;

namespace WebsiteNotes.Api.Tests;

public sealed class ApiFixture : IAsyncLifetime
{
    private readonly PostgreSqlContainer _pg = new PostgreSqlBuilder(Environment.GetEnvironmentVariable("WN_TEST_PG_IMAGE") ?? "postgres:18-alpine").Build();
    public WebApplicationFactory<Program> Factory { get; private set; } = null!;
    public string ConnectionString { get; private set; } = "";

    public async ValueTask InitializeAsync()
    {
        await _pg.StartAsync();
        ConnectionString = _pg.GetConnectionString();
        Assert.True(Migrator.Run(ConnectionString), "migrations failed");
        Factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseSetting("ConnectionStrings:Notes", ConnectionString);
            b.UseSetting("Cors:AllowedOrigins", "https://reader.test");
            b.UseSetting("Cleanup:InitialDelaySeconds", "100000"); // keep the hosted loop idle; tests call RunOnceAsync
        });
    }

    public async ValueTask DisposeAsync()
    {
        if (Factory is not null) await Factory.DisposeAsync();
        await _pg.DisposeAsync();
    }

    public HttpClient Client(Guid? user = null)
    {
        var c = Factory.CreateClient();
        if (user is { } u) c.DefaultRequestHeaders.Add("X-User-Id", u.ToString());
        return c;
    }

    public async Task<T> Db<T>(Func<NpgsqlConnection, Task<T>> f)
    {
        await using var c = new NpgsqlConnection(ConnectionString);
        await c.OpenAsync();
        return await f(c);
    }

    public CleanupService Cleanup => Factory.Services.GetServices<IHostedService>().OfType<CleanupService>().Single();

    // ---- helpers ----
    public static JsonObject Note(Guid? id = null, string? body = "hello", DateTime? updatedAt = null, int version = 1,
        string deviceId = "dev-a", string domain = "example.com", string[]? tags = null, string matchKey = "example.com/docs",
        string matchMode = "exact", string? profile = null)
    {
        var n = NoteWithoutProfile(id, body, updatedAt, version, deviceId, domain, tags, matchKey, matchMode);
        if (profile is not null) n["profile"] = profile;
        return n;
    }

    private static JsonObject NoteWithoutProfile(Guid? id, string? body, DateTime? updatedAt, int version,
        string deviceId, string domain, string[]? tags, string matchKey, string matchMode) => new()
    {
        ["id"] = (id ?? Guid.NewGuid()).ToString(),
        ["domain"] = domain,
        ["matchMode"] = matchMode,
        ["matchKey"] = matchKey,
        ["url"] = "https://" + matchKey,
        ["pageTitle"] = "Title",
        ["body"] = body,
        ["tags"] = new JsonArray((tags ?? []).Select(t => (JsonNode)JsonValue.Create(t)!).ToArray()),
        ["anchor"] = null,
        ["isTodo"] = false,
        ["isDone"] = false,
        ["remindAt"] = null,
        ["expiresAt"] = null,
        ["createdAt"] = Iso((updatedAt ?? DateTime.UtcNow).AddMinutes(-10)),
        ["updatedAt"] = Iso(updatedAt ?? DateTime.UtcNow.AddMinutes(-1)),
        ["deletedAt"] = null,
        ["version"] = version,
        ["deviceId"] = deviceId,
    };

    public static string Iso(DateTime d) => d.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");

    public static async Task<JsonNode> Push(HttpClient c, params JsonObject[] notes)
    {
        var res = await c.PostAsJsonAsync("/api/sync/push", new JsonObject
        {
            ["deviceId"] = "dev-a",
            ["notes"] = new JsonArray(notes.Select(n => (JsonNode)n).ToArray()),
        });
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }

    public static async Task<JsonNode> GetJson(HttpClient c, string url)
    {
        var res = await c.GetAsync(url);
        res.EnsureSuccessStatusCode();
        return (await res.Content.ReadFromJsonAsync<JsonNode>())!;
    }
}

[CollectionDefinition("api")]
public sealed class ApiCollection : ICollectionFixture<ApiFixture>;
