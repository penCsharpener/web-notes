using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Features.Notes;
using Xunit;
using static WebsiteNotes.Api.Tests.ApiFixture;

namespace WebsiteNotes.Api.Tests;

public sealed class ProfileValidationTests
{
    [Theory]
    [InlineData("default", true)]
    [InlineData("work", true)]
    [InlineData("work-2_b", true)]
    [InlineData("büro", true)]
    [InlineData("", false)]
    [InlineData(null, false)]
    [InlineData("Work", false)]
    [InlineData("my work", false)]
    [InlineData("work\n", false)]
    [InlineData("a.b", false)]
    public void Profile_name_rule(string? name, bool ok) => Assert.Equal(ok, ProfileNames.IsValid(name));

    [Fact]
    public void Profile_name_length()
    {
        Assert.True(ProfileNames.IsValid(new string('a', 50)));
        Assert.False(ProfileNames.IsValid(new string('a', 51)));
    }

    [Fact]
    public void List_sql_builder_profile_filter()
    {
        var none = ListNotesSqlBuilder.Build(new ListNotesRequest { UserId = Guid.NewGuid() });
        Assert.DoesNotContain("profile", none.Where);
        Assert.DoesNotContain("Profile", none.Parameters.ParameterNames);

        var empty = ListNotesSqlBuilder.Build(new ListNotesRequest { UserId = Guid.NewGuid(), Profile = "" });
        Assert.DoesNotContain("profile", empty.Where);

        var work = ListNotesSqlBuilder.Build(new ListNotesRequest { UserId = Guid.NewGuid(), Profile = "work" });
        Assert.Contains("n.profile = @Profile", work.Where);
        Assert.Equal("work", work.Parameters.Get<string>("Profile"));
        Assert.Contains("n.profile", ListNotesSqlBuilder.Columns);
    }
}

[Collection("api")]
public sealed class ProfilesTests(ApiFixture fx)
{
    private static async Task<List<(string Profile, long Count)>> Profiles(HttpClient c) =>
        (await GetJson(c, "/api/profiles"))["items"]!.AsArray()
            .Select(i => ((string)i!["profile"]!, (long)i["count"]!)).ToList();

    [Fact]
    public async Task Push_defaults_and_validates_profile()
    {
        var c = fx.Client(Guid.NewGuid());
        var missing = Note();
        var empty = Note(profile: "");
        var nul = Note(); nul["profile"] = null;
        var work = Note(profile: "work");
        var bad = Note(profile: "Work");
        var push = await Push(c, missing, empty, nul, work, bad);
        var r = push["results"]!.AsArray();
        Assert.All(r.Take(4), x => Assert.Equal("applied", (string?)x!["status"]));
        Assert.Equal("rejected", (string?)r[4]!["status"]);
        Assert.StartsWith("profile:", (string?)r[4]!["error"]);

        var pulled = (await GetJson(c, "/api/sync/pull?since=0"))["notes"]!.AsArray();
        Assert.Equal(4, pulled.Count);
        Assert.Equal(3, pulled.Count(n => (string?)n!["profile"] == "default"));
        Assert.Single(pulled, n => (string?)n!["profile"] == "work");
    }

    [Fact]
    public async Task Pull_filters_by_profile_and_advances_cursor_past_other_profiles()
    {
        var c = fx.Client(Guid.NewGuid());
        // seq order: w1, p1, w2, p2, p3 (the tail belongs to "private")
        await Push(c, Note(profile: "work"), Note(profile: "private"), Note(profile: "work"),
            Note(profile: "private"), Note(profile: "private"));
        var all = await GetJson(c, "/api/sync/pull?since=0");
        var maxSeq = (long)all["nextCursor"]!;

        var w = await GetJson(c, "/api/sync/pull?since=0&profile=work");
        var wn = w["notes"]!.AsArray();
        Assert.Equal(2, wn.Count);
        Assert.All(wn, n => Assert.Equal("work", (string?)n!["profile"]));
        Assert.False((bool)w["hasMore"]!);
        Assert.Equal(maxSeq, (long)w["nextCursor"]!); // jumps past the private tail

        // paging: hasMore keeps the cursor at the last returned matching row
        var p1 = await GetJson(c, "/api/sync/pull?since=0&limit=1&profile=work");
        Assert.True((bool)p1["hasMore"]!);
        Assert.Equal((long)p1["notes"]![0]!["seq"]!, (long)p1["nextCursor"]!);
        var p2 = await GetJson(c, $"/api/sync/pull?since={(long)p1["nextCursor"]!}&limit=1&profile=work");
        Assert.Single(p2["notes"]!.AsArray());
        var p3 = await GetJson(c, $"/api/sync/pull?since={(long)p2["nextCursor"]!}&limit=1&profile=work");
        Assert.Empty(p3["notes"]!.AsArray());
        Assert.False((bool)p3["hasMore"]!);
        Assert.Equal(maxSeq, (long)p3["nextCursor"]!);

        // nothing matches: cursor still advances to max(seq); never moves backwards
        var none = await GetJson(c, "/api/sync/pull?since=0&profile=nobody");
        Assert.Empty(none["notes"]!.AsArray());
        Assert.Equal(maxSeq, (long)none["nextCursor"]!);
        var ahead = await GetJson(c, $"/api/sync/pull?since={maxSeq + 100}&profile=work");
        Assert.Equal(maxSeq + 100, (long)ahead["nextCursor"]!);

        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/sync/pull?since=0&profile=Bad")).StatusCode);
        Assert.Equal(5, (await GetJson(c, "/api/sync/pull?since=0&profile="))["notes"]!.AsArray().Count);
    }

    [Fact]
    public async Task Pull_with_profile_still_answers_410_below_purge_watermark()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        await Push(c, Note(profile: "work"));
        await fx.Db(db => Dapper.SqlMapper.ExecuteAsync(db, "UPDATE users SET purged_through_seq = 1000000000 WHERE id = @u", new { u }));
        var res = await c.GetAsync("/api/sync/pull?since=1&profile=other");
        Assert.Equal(HttpStatusCode.Gone, res.StatusCode);
    }

    [Fact]
    public async Task Profiles_list_and_create()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        Assert.Equal([("default", 0L)], await Profiles(c));

        var gone = Note(profile: "zeta");
        gone["deletedAt"] = Iso(DateTime.UtcNow.AddMinutes(-1));
        await Push(c, Note(profile: "work"), Note(profile: "work"), Note(profile: "alpha"), gone);

        var create = await c.PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = "private" });
        create.EnsureSuccessStatusCode();
        var cj = (await create.Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.Equal("private", (string?)cj["profile"]);
        Assert.True((bool)cj["created"]!);
        var again = (await (await c.PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = "private" }))
            .Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.False((bool)again["created"]!);
        var workAgain = (await (await c.PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = "work" }))
            .Content.ReadFromJsonAsync<JsonNode>())!;
        Assert.False((bool)workAgain["created"]!); // registered by the push

        // zeta only has a deleted note but was registered when pushed: listed with count 0
        Assert.Equal([("default", 0L), ("alpha", 1L), ("private", 0L), ("work", 2L), ("zeta", 0L)], await Profiles(c));

        foreach (var name in new[] { "", "Work", "my work", new string('a', 51) })
        {
            var bad = await c.PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = name });
            Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        }
        Assert.Equal(HttpStatusCode.BadRequest, (await fx.Client().GetAsync("/api/profiles")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await fx.Client().PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = "x" })).StatusCode);
    }

    [Fact]
    public async Task Post_profile_for_new_user_creates_user()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        (await c.PostAsJsonAsync("/api/profiles", new JsonObject { ["name"] = "work" })).EnsureSuccessStatusCode();
        Assert.Equal([("default", 0L), ("work", 0L)], await Profiles(c));
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/me")).StatusCode);
    }

    [Fact]
    public async Task Domains_and_tags_filter_by_profile()
    {
        var c = fx.Client(Guid.NewGuid());
        await Push(c,
            Note(profile: "work", tags: ["a"], domain: "work.com", matchKey: "work.com/x"),
            Note(profile: "work", tags: ["a", "b"], domain: "work.com", matchKey: "work.com/y"),
            Note(tags: ["a"], domain: "home.org", matchKey: "home.org/x"));

        var doms = (await GetJson(c, "/api/domains?profile=work"))["items"]!.AsArray();
        Assert.Single(doms);
        Assert.Equal("work.com", (string?)doms[0]!["domain"]);
        Assert.Equal(2, (long)doms[0]!["count"]!);
        Assert.Equal(2, (await GetJson(c, "/api/domains"))["items"]!.AsArray().Count);

        var tags = (await GetJson(c, "/api/tags?profile=default"))["items"]!.AsArray();
        Assert.Single(tags);
        Assert.Equal(1, (long)tags[0]!["count"]!);
        var allTags = (await GetJson(c, "/api/tags"))["items"]!.AsArray();
        Assert.Equal(3, (long)allTags[0]!["count"]!);

        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/tags?profile=A")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/domains?profile=a b")).StatusCode);
    }
}
