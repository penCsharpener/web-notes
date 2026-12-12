using System.Text.Json.Nodes;
using Dapper;
using Xunit;
using static WebsiteNotes.Api.Tests.ApiFixture;

namespace WebsiteNotes.Api.Tests;

/// <summary>A note changes its profile via push; browsers of the old profile must see the move (former_profiles).</summary>
[Collection("api")]
public sealed class ProfileMoveTests(ApiFixture fx)
{
    private static readonly DateTime T0 = new(2026, 1, 1, 12, 0, 0, DateTimeKind.Utc);

    private static async Task<JsonArray> PullNotes(HttpClient c, string profile, long since = 0) =>
        (await GetJson(c, $"/api/sync/pull?since={since}&profile={profile}"))["notes"]!.AsArray();

    private Task<string[]> Former(Guid user, Guid id) => fx.Db(db => db.QuerySingleAsync<string[]>(
        "SELECT former_profiles FROM notes WHERE user_id = @user AND id = @id", new { user, id }));

    private static JsonObject Move(Guid id, string profile, int version) =>
        Note(id, updatedAt: T0.AddMinutes(version), version: version, profile: profile);

    [Fact]
    public async Task Move_shows_up_in_old_and_new_profile_but_not_in_unrelated_one()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var id = Guid.NewGuid();
        await Push(c, Move(id, "a", 1));
        var cursorA = (long)(await GetJson(c, "/api/sync/pull?since=0&profile=a"))["nextCursor"]!;
        var cursorC = (long)(await GetJson(c, "/api/sync/pull?since=0&profile=c"))["nextCursor"]!;

        await Push(c, Move(id, "b", 2));
        Assert.Equal(["a"], await Former(u, id));

        var a = await PullNotes(c, "a", cursorA);
        var moved = Assert.Single(a);
        Assert.Equal("b", (string?)moved!["profile"]);
        Assert.Equal(2, (int)moved["version"]!);
        Assert.Null(moved["formerProfiles"]); // server-internal, never in the DTO

        Assert.Equal("b", (string?)Assert.Single(await PullNotes(c, "b"))!["profile"]);
        Assert.Empty(await PullNotes(c, "c", cursorC));
        Assert.Empty(await PullNotes(c, "c"));

        // The reader's list stays strict: the note is listed under b only.
        Assert.Equal(0, (long)(await GetJson(c, "/api/notes?profile=a"))["total"]!);
        Assert.Equal(1, (long)(await GetJson(c, "/api/notes?profile=b"))["total"]!);
    }

    [Fact]
    public async Task Move_back_and_forth_keeps_former_profiles_minimal()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var id = Guid.NewGuid();
        await Push(c, Move(id, "a", 1));
        await Push(c, Move(id, "b", 2));
        await Push(c, Move(id, "a", 3));
        Assert.Equal(["b"], await Former(u, id));
        Assert.Equal("a", (string?)Assert.Single(await PullNotes(c, "a"))!["profile"]);
        Assert.Equal("a", (string?)Assert.Single(await PullNotes(c, "b"))!["profile"]);

        await Push(c, Move(id, "b", 4));
        Assert.Equal(["a"], await Former(u, id));
        await Push(c, Move(id, "c", 5));
        Assert.Equal(["a", "b"], await Former(u, id));
        foreach (var p in new[] { "a", "b", "c" })
            Assert.Equal("c", (string?)Assert.Single(await PullNotes(c, p))!["profile"]);
        Assert.Empty(await PullNotes(c, "d"));

        // A normal edit without a profile change keeps former_profiles; old profiles still see the update.
        await Push(c, Move(id, "c", 6));
        Assert.Equal(["a", "b"], await Former(u, id));
        Assert.Equal(6, (int)Assert.Single(await PullNotes(c, "a"))!["version"]!);
    }

    [Fact]
    public async Task Stale_push_of_old_profile_loses_and_repush_is_idempotent()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var id = Guid.NewGuid();
        await Push(c, Move(id, "a", 1));
        var move = Move(id, "b", 2);
        await Push(c, move);
        var seqAfterMove = (long)Assert.Single(await PullNotes(c, "b"))!["seq"]!;

        // A browser of "a" re-pushes its stale copy (older tuple): rejected, server row unchanged.
        var stale = (await Push(c, Note(id, body: "stale", updatedAt: T0.AddMinutes(1).AddSeconds(30), version: 1,
            deviceId: "dev-z", profile: "a")))["results"]![0]!;
        Assert.Equal("stale", (string?)stale["status"]);
        Assert.Equal("b", (string?)stale["note"]!["profile"]);

        // Same move again: not newer, so not applied; seq and former_profiles stay as they were.
        var again = (await Push(c, Move(id, "b", 2)))["results"]![0]!;
        Assert.Equal("stale", (string?)again["status"]);
        Assert.Equal(["a"], await Former(u, id));
        Assert.Equal(seqAfterMove, (long)Assert.Single(await PullNotes(c, "b"))!["seq"]!);
    }

    [Fact]
    public async Task Cursor_and_hasMore_with_moved_notes_in_the_page()
    {
        var c = fx.Client(Guid.NewGuid());
        var m1 = Guid.NewGuid();
        var m2 = Guid.NewGuid();
        // seq: m1(a)=1, a1=2, x1(x)=3, m2(a)=4, a2=5, then moves m1->b=6, x2(x)=7, m2->b=8, x3(x)=9
        await Push(c, Move(m1, "a", 1), Note(profile: "a"), Note(profile: "x"), Move(m2, "a", 1), Note(profile: "a"));
        await Push(c, Move(m1, "b", 2), Note(profile: "x"), Move(m2, "b", 2), Note(profile: "x"));
        var maxSeq = (long)(await GetJson(c, "/api/sync/pull?since=0"))["nextCursor"]!;

        var all = await PullNotes(c, "a");
        Assert.Equal(4, all.Count); // a1, a2, m1 (now b), m2 (now b)
        var seqs = all.Select(n => (long)n!["seq"]!).ToList();
        Assert.Equal(seqs.Order().ToList(), seqs);
        Assert.Equal(2, all.Count(n => (string?)n!["profile"] == "b"));

        // Page through with limit=1: every row exactly once, in seq order, cursor = last row while hasMore.
        var seen = new List<long>();
        long since = 0;
        for (var i = 0; i < 10; i++)
        {
            var page = await GetJson(c, $"/api/sync/pull?since={since}&limit=1&profile=a");
            var notes = page["notes"]!.AsArray();
            var hasMore = (bool)page["hasMore"]!;
            seen.AddRange(notes.Select(n => (long)n!["seq"]!));
            if (hasMore) Assert.Equal((long)notes[^1]!["seq"]!, (long)page["nextCursor"]!);
            since = (long)page["nextCursor"]!;
            if (!hasMore) break;
        }
        Assert.Equal(seqs, seen);
        Assert.Equal(maxSeq, since); // jumps past the trailing "x" row

        // Page of 3 ending exactly on a moved note.
        var p = await GetJson(c, "/api/sync/pull?since=0&limit=3&profile=a");
        Assert.True((bool)p["hasMore"]!);
        Assert.Equal(seqs[2], (long)p["nextCursor"]!);
    }
}
