using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using Xunit;
using static WebsiteNotes.Api.Tests.ApiFixture;

namespace WebsiteNotes.Api.Tests;

[Collection("api")]
public sealed class SyncTests(ApiFixture fx)
{
    [Fact]
    public async Task Health_is_ok_without_header()
    {
        var j = await GetJson(fx.Client(), "/api/health");
        Assert.Equal("ok", (string?)j["status"]);
        Assert.Equal("ok", (string?)j["db"]);
    }

    [Fact]
    public async Task Missing_user_header_is_400_problem()
    {
        var res = await fx.Client().GetAsync("/api/sync/pull?since=0");
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [Fact]
    public async Task Push_then_pull_round_trip()
    {
        var c = fx.Client(Guid.NewGuid());
        var n = Note(tags: ["work"]);
        n["anchor"] = JsonNode.Parse("""{"v":1,"quote":{"exact":"foo","prefix":"a ","suffix":" b"},"position":{"start":10,"end":13},"textLength":5000}""");
        n["remindAt"] = "2026-12-12T08:00:00.000Z";
        n["isTodo"] = true;
        var push = await Push(c, n);
        Assert.Equal("applied", (string?)push["results"]![0]!["status"]);
        var seq = (long)push["results"]![0]!["seq"]!;

        var pull = await GetJson(c, "/api/sync/pull?since=0");
        var notes = pull["notes"]!.AsArray();
        Assert.Single(notes);
        var got = notes[0]!;
        Assert.Equal((string?)n["id"], (string?)got["id"]);
        Assert.Equal(seq, (long)got["seq"]!);
        Assert.Equal("foo", (string?)got["anchor"]!["quote"]!["exact"]);
        Assert.Equal("work", (string?)got["tags"]![0]);
        Assert.Equal("2026-12-12T08:00:00Z", (string?)got["remindAt"]);
        Assert.True((bool)got["isTodo"]!);
        Assert.Null(got["deletedAt"]);
        Assert.Equal(seq, (long)pull["nextCursor"]!);
        Assert.False((bool)pull["hasMore"]!);
    }

    [Fact]
    public async Task Older_updatedAt_is_stale_with_server_copy()
    {
        var c = fx.Client(Guid.NewGuid());
        var id = Guid.NewGuid();
        var t = DateTime.UtcNow.AddMinutes(-5);
        await Push(c, Note(id, body: "new", updatedAt: t, version: 2));
        var r = await Push(c, Note(id, body: "old", updatedAt: t.AddMinutes(-1), version: 3));
        var res = r["results"]![0]!;
        Assert.Equal("stale", (string?)res["status"]);
        Assert.Equal("new", (string?)res["note"]!["body"]);
        Assert.NotNull(res["seq"]);
    }

    [Fact]
    public async Task Tie_is_broken_by_version_then_device()
    {
        var c = fx.Client(Guid.NewGuid());
        var id = Guid.NewGuid();
        var t = DateTime.UtcNow.AddMinutes(-5);
        await Push(c, Note(id, body: "v1", updatedAt: t, version: 1, deviceId: "dev-b"));
        // higher version wins even with lower device id
        var r = await Push(c, Note(id, body: "v2", updatedAt: t, version: 2, deviceId: "dev-a"));
        Assert.Equal("applied", (string?)r["results"]![0]!["status"]);
        // same version, higher device id wins
        r = await Push(c, Note(id, body: "v2b", updatedAt: t, version: 2, deviceId: "dev-c"));
        Assert.Equal("applied", (string?)r["results"]![0]!["status"]);
        // same version, lower device id loses
        r = await Push(c, Note(id, body: "v2a", updatedAt: t, version: 2, deviceId: "dev-b"));
        Assert.Equal("stale", (string?)r["results"]![0]!["status"]);
        Assert.Equal("v2b", (string?)r["results"]![0]!["note"]!["body"]);
        // identical re-push is stale (equal tuple)
        r = await Push(c, Note(id, body: "v2b", updatedAt: t, version: 2, deviceId: "dev-c"));
        Assert.Equal("stale", (string?)r["results"]![0]!["status"]);
    }

    [Fact]
    public async Task Rejected_note_does_not_block_others()
    {
        var c = fx.Client(Guid.NewGuid());
        var bad = Note(matchKey: "has space");
        var good = Note();
        var r = await Push(c, bad, good);
        Assert.Equal("rejected", (string?)r["results"]![0]!["status"]);
        Assert.Contains("matchKey", (string?)r["results"]![0]!["error"]);
        Assert.Equal("applied", (string?)r["results"]![1]!["status"]);
        var pull = await GetJson(c, "/api/sync/pull?since=0");
        Assert.Single(pull["notes"]!.AsArray());
    }

    [Fact]
    public async Task Device_tie_break_uses_ordinal_comparison()
    {
        var c = fx.Client(Guid.NewGuid());
        var id = Guid.NewGuid();
        var t = DateTime.UtcNow.AddMinutes(-5);
        await Push(c, Note(id, updatedAt: t, deviceId: "a"));
        // ordinal: "B" (0x42) < "a" (0x61), so "B" loses; a locale collation would let it win
        var r = await Push(c, Note(id, body: "x", updatedAt: t, deviceId: "B"));
        Assert.Equal("stale", (string?)r["results"]![0]!["status"]);
    }

    [Fact]
    public async Task Nul_characters_and_null_strings_do_not_break_the_batch()
    {
        var c = fx.Client(Guid.NewGuid());
        var nulBody = Note(body: "a\0b");
        var nulTitle = Note(); nulTitle["pageTitle"] = "t\0";
        var nulUrl = Note(); nulUrl["url"] = "https://example.com/\0";
        var nulAnchor = Note(); nulAnchor["anchor"] = JsonNode.Parse("{\"quote\":{\"exact\":\"a\\u0000b\"}}");
        var nullBody = Note(body: null); nullBody["pageTitle"] = null;
        var good = Note();
        var r = await Push(c, nulBody, nulTitle, nulUrl, nulAnchor, nullBody, good);
        var res = r["results"]!.AsArray();
        for (var i = 0; i < 4; i++) Assert.Equal("rejected", (string?)res[i]!["status"]);
        Assert.Equal("applied", (string?)res[4]!["status"]);
        Assert.Equal("applied", (string?)res[5]!["status"]);
        var stored = (await GetJson(c, "/api/sync/pull?since=0"))["notes"]!.AsArray();
        Assert.Equal(2, stored.Count);
        Assert.Equal("", (string?)stored.Single(n => (string?)n!["id"] == (string?)nullBody["id"])!["body"]);
    }

    [Theory]
    [InlineData("javascript:alert(1)")]
    [InlineData("data:text/html,hi")]
    [InlineData("file:///etc/passwd")]
    [InlineData("/relative/path")]
    [InlineData("not a url")]
    public async Task Non_http_urls_are_rejected(string url)
    {
        var c = fx.Client(Guid.NewGuid());
        var bad = Note(); bad["url"] = url;
        var r = await Push(c, bad, Note());
        var res = r["results"]!.AsArray();
        Assert.Equal("rejected", (string?)res[0]!["status"]);
        Assert.Contains("url", (string?)res[0]!["error"]);
        Assert.Equal("applied", (string?)res[1]!["status"]);
    }

    [Fact]
    public async Task Domains_normalizeUrl_can_produce_are_accepted()
    {
        var c = fx.Client(Guid.NewGuid());
        var r = await Push(c,
            Note(domain: "[::1]", matchKey: "[::1]:3000/x"),
            Note(domain: "my_host.example.com", matchKey: "my_host.example.com/x"),
            Note(domain: "xn--bcher-kva.example", matchKey: "xn--bcher-kva.example/x"));
        foreach (var x in r["results"]!.AsArray()) Assert.Equal("applied", (string?)x!["status"]);
    }

    [Fact]
    public async Task Future_updatedAt_is_clamped()
    {
        var c = fx.Client(Guid.NewGuid());
        var n = Note(updatedAt: DateTime.UtcNow.AddDays(30));
        n["createdAt"] = Iso(DateTime.UtcNow.AddDays(-1));
        await Push(c, n);
        var got = (await GetJson(c, "/api/sync/pull?since=0"))["notes"]![0]!;
        Assert.True(DateTime.Parse((string)got["updatedAt"]!).ToUniversalTime() < DateTime.UtcNow.AddMinutes(1));
    }

    [Fact]
    public async Task Push_envelope_validation()
    {
        var c = fx.Client(Guid.NewGuid());
        var empty = await c.PostAsJsonAsync("/api/sync/push", new JsonObject { ["deviceId"] = "d", ["notes"] = new JsonArray() });
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        var tooMany = new JsonArray(Enumerable.Range(0, 201).Select(_ => (JsonNode)Note()).ToArray());
        var res = await c.PostAsJsonAsync("/api/sync/push", new JsonObject { ["deviceId"] = "d", ["notes"] = tooMany });
        Assert.Equal(HttpStatusCode.BadRequest, res.StatusCode);
        var noDevice = await c.PostAsJsonAsync("/api/sync/push", new JsonObject { ["deviceId"] = "", ["notes"] = new JsonArray(Note()) });
        Assert.Equal(HttpStatusCode.BadRequest, noDevice.StatusCode);
    }

    [Fact]
    public async Task Pull_cursor_and_hasMore()
    {
        var c = fx.Client(Guid.NewGuid());
        await Push(c, Note(), Note(), Note());
        var p1 = await GetJson(c, "/api/sync/pull?since=0&limit=2");
        Assert.Equal(2, p1["notes"]!.AsArray().Count);
        Assert.True((bool)p1["hasMore"]!);
        var cursor = (long)p1["nextCursor"]!;
        Assert.Equal((long)p1["notes"]![1]!["seq"]!, cursor);
        var p2 = await GetJson(c, $"/api/sync/pull?since={cursor}&limit=2");
        Assert.Single(p2["notes"]!.AsArray());
        Assert.False((bool)p2["hasMore"]!);
        var p3 = await GetJson(c, $"/api/sync/pull?since={(long)p2["nextCursor"]!}");
        Assert.Empty(p3["notes"]!.AsArray());
        Assert.Equal((long)p2["nextCursor"]!, (long)p3["nextCursor"]!);
        var bad = await c.GetAsync("/api/sync/pull?since=0&limit=5000");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task Pull_unknown_user_is_empty_and_creates_no_user()
    {
        var u = Guid.NewGuid();
        var p = await GetJson(fx.Client(u), "/api/sync/pull?since=0");
        Assert.Empty(p["notes"]!.AsArray());
        var n = await fx.Db(c => Dapper.SqlMapper.ExecuteScalarAsync<long>(c, "SELECT count(*) FROM users WHERE id = @u", new { u }));
        Assert.Equal(0, n);
        var me = await fx.Client(u).GetAsync("/api/me");
        Assert.Equal(HttpStatusCode.NotFound, me.StatusCode);
    }

    [Fact]
    public async Task Me_get_note_domains_tags()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var id = Guid.NewGuid();
        var gone = Note(tags: ["a"], domain: "b.com", matchKey: "b.com/x");
        gone["deletedAt"] = Iso(DateTime.UtcNow.AddMinutes(-1));
        await Push(c, Note(id, tags: ["a", "b"]), Note(tags: ["a"], domain: "other.org", matchKey: "other.org/y"), gone);
        var me = await GetJson(c, "/api/me");
        Assert.Equal(2, (long)me["noteCount"]!);
        Assert.Equal(1, (long)me["deletedCount"]!);
        Assert.True((long)me["maxSeq"]! > 0);
        var n = await GetJson(c, $"/api/notes/{id}");
        Assert.Equal(id.ToString(), (string?)n["id"]);
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync($"/api/notes/{Guid.NewGuid()}")).StatusCode);
        var doms = (await GetJson(c, "/api/domains"))["items"]!.AsArray();
        Assert.Equal(2, doms.Count);
        Assert.DoesNotContain(doms, d => (string?)d!["domain"] == "b.com");
        var tags = (await GetJson(c, "/api/tags"))["items"]!.AsArray();
        Assert.Equal("a", (string?)tags[0]!["tag"]);
        Assert.Equal(2, (long)tags[0]!["count"]!);
    }

    [Fact]
    public async Task Cors_preflight_allows_extension_origin()
    {
        foreach (var (origin, ok) in new[] { ("chrome-extension://abcdef", true), ("https://reader.test", true), ("https://evil.test", false) })
        {
            var req = new HttpRequestMessage(HttpMethod.Options, "/api/sync/push");
            req.Headers.Add("Origin", origin);
            req.Headers.Add("Access-Control-Request-Method", "POST");
            req.Headers.Add("Access-Control-Request-Headers", "content-type,x-user-id,x-device-id");
            var res = await fx.Client().SendAsync(req);
            Assert.Equal(ok, res.Headers.Contains("Access-Control-Allow-Origin"));
            if (ok) Assert.Contains(origin, res.Headers.GetValues("Access-Control-Allow-Origin"));
        }
    }
}
