using System.Net;
using Dapper;
using Xunit;
using static WebsiteNotes.Api.Tests.ApiFixture;

namespace WebsiteNotes.Api.Tests;

[Collection("api")]
public sealed class CleanupTests(ApiFixture fx)
{
    [Fact]
    public async Task Expired_notes_are_tombstoned_with_new_seq()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var expired = Note(); expired["expiresAt"] = Iso(DateTime.UtcNow.AddDays(-8));
        var recent = Note(); recent["expiresAt"] = Iso(DateTime.UtcNow.AddDays(-2));
        var r = await Push(c, expired, recent);
        var oldSeq = (long)r["results"]![0]!["seq"]!;

        var res = await fx.Cleanup.RunOnceAsync(default);
        Assert.True(res.Tombstoned >= 1);

        var pull = await GetJson(c, "/api/sync/pull?since=0");
        var notes = pull["notes"]!.AsArray();
        var t = notes.Single(n => (string?)n!["id"] == (string?)expired["id"])!;
        Assert.NotNull(t["deletedAt"]);
        Assert.Equal("server", (string?)t["deviceId"]);
        Assert.Equal(2, (int)t["version"]!);
        Assert.True((long)t["seq"]! > oldSeq);
        var other = notes.Single(n => (string?)n!["id"] == (string?)recent["id"])!;
        Assert.Null(other["deletedAt"]);
    }

    [Fact]
    public async Task Tombstone_always_beats_prior_version_under_lww()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var n = Note(updatedAt: DateTime.UtcNow.AddMinutes(4)); n["expiresAt"] = Iso(DateTime.UtcNow.AddDays(-8));
        await Push(c, n);
        var before = DateTime.Parse((string)(await GetJson(c, "/api/sync/pull?since=0"))["notes"]![0]!["updatedAt"]!).ToUniversalTime();
        await fx.Cleanup.RunOnceAsync(default);
        var after = DateTime.Parse((string)(await GetJson(c, "/api/sync/pull?since=0"))["notes"]![0]!["updatedAt"]!).ToUniversalTime();
        Assert.True(after > before);
    }

    [Fact]
    public async Task Old_tombstones_are_purged_and_old_cursors_get_410()
    {
        var u = Guid.NewGuid();
        var c = fx.Client(u);
        var doomed = Note(); doomed["deletedAt"] = Iso(DateTime.UtcNow.AddDays(-1));
        var keep = Note();
        var r = await Push(c, keep, doomed);
        var doomedSeq = (long)r["results"]![1]!["seq"]!;
        var keepSeq = (long)r["results"]![0]!["seq"]!;
        await fx.Db(x => x.ExecuteAsync("UPDATE notes SET deleted_at = now() - interval '100 days' WHERE user_id = @u AND deleted_at IS NOT NULL", new { u }));

        var res = await fx.Cleanup.RunOnceAsync(default);
        Assert.True(res.Purged >= 1);

        var purged = await fx.Db(x => x.ExecuteScalarAsync<long>("SELECT purged_through_seq FROM users WHERE id = @u", new { u }));
        Assert.Equal(doomedSeq, purged);

        var gone = await c.GetAsync($"/api/sync/pull?since={doomedSeq - 1}");
        Assert.Equal(HttpStatusCode.Gone, gone.StatusCode);
        var body = await gone.Content.ReadAsStringAsync();
        Assert.Contains("cursor_expired", body);
        Assert.Contains($"\"purgedThroughSeq\":{doomedSeq}", body);

        // since == purged_through_seq, 0, and later cursors are fine
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync($"/api/sync/pull?since={doomedSeq}")).StatusCode);
        var full = await GetJson(c, "/api/sync/pull?since=0");
        Assert.Single(full["notes"]!.AsArray());
        Assert.Equal(keepSeq, (long)full["notes"]![0]!["seq"]!);
    }
}
