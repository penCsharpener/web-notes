using System.Net;
using System.Text.Json.Nodes;
using Xunit;
using static WebsiteNotes.Api.Tests.ApiFixture;

namespace WebsiteNotes.Api.Tests;

[Collection("api")]
public sealed class ListNotesTests(ApiFixture fx) : IAsyncLifetime
{
    private readonly Guid _user = Guid.NewGuid();
    private HttpClient _c = null!;
    private readonly Dictionary<string, Guid> _ids = new();

    public async ValueTask InitializeAsync()
    {
        _c = fx.Client(_user);
        var now = DateTime.UtcNow;
        JsonObject N(string name, Action<JsonObject>? tweak = null, string body = "plain", string domain = "example.com",
            string key = "example.com/p", string[]? tags = null, int updatedMinAgo = 10)
        {
            var id = Guid.NewGuid(); _ids[name] = id;
            var n = Note(id, body, now.AddMinutes(-updatedMinAgo), domain: domain, matchKey: key, tags: tags);
            n["createdAt"] = Iso(now.AddDays(-30 + updatedMinAgo / 10.0));
            tweak?.Invoke(n);
            return n;
        }
        await Push(_c,
            N("alpha", body: "The quick brown fox", tags: ["work", "idea"], updatedMinAgo: 50, tweak: n => n["pageTitle"] = "Fox page"),
            N("beta", body: "100%_sure thing", domain: "sub.example.com", key: "sub.example.com/a", updatedMinAgo: 40),
            N("todoopen", tweak: n => n["isTodo"] = true, updatedMinAgo: 30),
            N("tododone", tweak: n => { n["isTodo"] = true; n["isDone"] = true; }, updatedMinAgo: 29),
            N("remfuture", tweak: n => n["remindAt"] = Iso(now.AddDays(1)), updatedMinAgo: 20),
            N("rempast", tweak: n => n["remindAt"] = Iso(now.AddDays(-1)), updatedMinAgo: 19),
            N("expfuture", tweak: n => n["expiresAt"] = Iso(now.AddDays(30)), updatedMinAgo: 18),
            N("expsoon", tweak: n => n["expiresAt"] = Iso(now.AddDays(3)), updatedMinAgo: 17),
            N("expired", tweak: n => n["expiresAt"] = Iso(now.AddDays(-1)), updatedMinAgo: 16),
            N("deleted", tweak: n => n["deletedAt"] = Iso(now.AddMinutes(-1)), updatedMinAgo: 15),
            N("other", domain: "other.org", key: "other.org/x", tags: ["work"], updatedMinAgo: 5, tweak: n => n["profile"] = "work"));
    }

    public ValueTask DisposeAsync() => ValueTask.CompletedTask;

    private async Task<HashSet<string>> Names(string query, int? total = null)
    {
        var j = await GetJson(_c, "/api/notes" + query);
        var set = j["items"]!.AsArray().Select(i => _ids.First(kv => kv.Value.ToString() == (string?)i!["id"]).Key).ToHashSet();
        if (total is not null) Assert.Equal(total, (int)(long)j["total"]!);
        return set;
    }

    [Fact] public async Task Default_excludes_deleted() { var s = await Names("", 10); Assert.DoesNotContain("deleted", s); }
    [Fact] public async Task Deleted_include_and_only()
    {
        Assert.Contains("deleted", await Names("?deleted=include", 11));
        Assert.Equal(new[] { "deleted" }, await Names("?deleted=only", 1));
    }
    [Fact] public async Task Domain_exact_and_subdomains()
    {
        Assert.DoesNotContain("beta", await Names("?domain=example.com"));
        var s = await Names("?domain=example.com&includeSubdomains=true");
        Assert.Contains("beta", s); Assert.DoesNotContain("other", s);
    }
    [Fact] public async Task Key_substring_with_like_escaping()
    {
        Assert.Equal(new[] { "beta" }, await Names("?key=sub.example.com/a"));
        Assert.Equal(new[] { "other" }, await Names("?key=OTHER.org"));
        Assert.Empty(await Names("?key=%25")); // literal %, no match in keys/urls
    }
    [Fact] public async Task Fulltext_q_and_ilike_fallback()
    {
        Assert.Equal(new[] { "alpha" }, await Names("?q=quick"));
        Assert.Equal(new[] { "alpha" }, await Names("?q=fox")); // matches title and body
        Assert.Equal(new[] { "beta" }, await Names("?q=100%25_sure")); // substring with escaped wildcards
        Assert.Equal(new[] { "alpha" }, await Names("?q=qui&sort=relevance")); // prefix via ILIKE
    }
    [Fact] public async Task Todo_filters()
    {
        Assert.Equal(new[] { "todoopen", "tododone" }.ToHashSet(), await Names("?todo=only"));
        Assert.Equal(new[] { "todoopen" }, await Names("?todo=open"));
        Assert.Equal(new[] { "tododone" }, await Names("?todo=done"));
    }
    [Fact] public async Task Reminder_filters()
    {
        Assert.Equal(new[] { "remfuture", "rempast" }.ToHashSet(), await Names("?reminder=has"));
        Assert.Equal(new[] { "remfuture" }, await Names("?reminder=upcoming"));
        Assert.Equal(new[] { "rempast" }, await Names("?reminder=past"));
        Assert.DoesNotContain("remfuture", await Names("?reminder=none"));
    }
    [Fact] public async Task Expiry_filters()
    {
        Assert.Equal(new[] { "expired" }, await Names("?expiry=expired"));
        Assert.Equal(new[] { "expsoon" }, await Names("?expiry=expiring"));
        var active = await Names("?expiry=active");
        Assert.Contains("expfuture", active); Assert.Contains("alpha", active); Assert.DoesNotContain("expired", active);
    }
    [Fact] public async Task Tags_are_AND()
    {
        Assert.Equal(new[] { "alpha", "other" }.ToHashSet(), await Names("?tags=work"));
        Assert.Equal(new[] { "alpha" }, await Names("?tags=work&tags=idea"));
        Assert.Empty(await Names("?tags=nope"));
    }
    [Fact] public async Task Date_range_by_field()
    {
        var from = Uri.EscapeDataString(Iso(DateTime.UtcNow.AddMinutes(-45)));
        var s = await Names($"?from={from}");
        Assert.DoesNotContain("alpha", s); Assert.Contains("beta", s);
        var to = Uri.EscapeDataString(Iso(DateTime.UtcNow.AddMinutes(-45)));
        Assert.Equal(new[] { "alpha" }, await Names($"?to={to}"));
        var cf = Uri.EscapeDataString(Iso(DateTime.UtcNow.AddDays(-100)));
        Assert.Equal(10, (await Names($"?dateField=created&from={cf}")).Count);
        Assert.Equal(new[] { "remfuture", "rempast" }.ToHashSet(), await Names($"?dateField=remind&from={cf}"));
    }
    [Fact] public async Task Sort_and_paging()
    {
        var j = await GetJson(_c, "/api/notes?sort=updated_asc&pageSize=3");
        Assert.Equal((string?)_ids["alpha"].ToString(), (string?)j["items"]![0]!["id"]);
        Assert.Equal(10, (int)(long)j["total"]!);
        var past = await GetJson(_c, "/api/notes?page=9&pageSize=3");
        Assert.Empty(past["items"]!.AsArray());
        Assert.Equal(10, (int)(long)past["total"]!);
        var desc = await GetJson(_c, "/api/notes");
        Assert.Equal(_ids["other"].ToString(), (string?)desc["items"]![0]!["id"]);
        var rem = await GetJson(_c, "/api/notes?sort=remind_asc");
        Assert.Equal(_ids["rempast"].ToString(), (string?)rem["items"]![0]!["id"]);
    }
    [Fact] public async Task Validation_errors()
    {
        foreach (var q in new[] { "?todo=maybe", "?sort=relevance", "?page=0", "?page=100001", "?page=2147483647", "?pageSize=201", "?deleted=x", "?dateField=x",
                                  "?expiry=x", "?reminder=x", "?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z" })
            Assert.Equal(HttpStatusCode.BadRequest, (await _c.GetAsync("/api/notes" + q)).StatusCode);
    }
    [Fact] public async Task Profile_filter()
    {
        Assert.Equal(new[] { "other" }, await Names("?profile=work", 1));
        var def = await Names("?profile=default", 9);
        Assert.DoesNotContain("other", def);
        Assert.Contains("other", await Names("?profile=", 10)); // empty = all profiles
        Assert.Empty(await Names("?profile=nope", 0));
        Assert.Equal(new[] { "other" }, await Names("?profile=work&tags=work", 1));
        Assert.Equal(HttpStatusCode.BadRequest, (await _c.GetAsync("/api/notes?profile=Work")).StatusCode);
        var item = (await GetJson(_c, "/api/notes?profile=work"))["items"]![0]!;
        Assert.Equal("work", (string?)item["profile"]);
    }
    [Fact] public async Task Other_users_notes_are_invisible()
    {
        var j = await GetJson(fx.Client(Guid.NewGuid()), "/api/notes");
        Assert.Equal(0, (long)j["total"]!);
    }
}
