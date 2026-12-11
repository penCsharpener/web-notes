using Dapper;
using Npgsql;

namespace WebsiteNotes.Api.Data;

public sealed record MeInfo(Guid UserId, DateTime CreatedAt, DateTime LastSeenAt, long NoteCount, long DeletedCount, long MaxSeq);

public sealed class UserRepository(NpgsqlDataSource ds)
{
    public async Task<MeInfo?> GetMeAsync(Guid userId, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        var row = await c.QuerySingleOrDefaultAsync<MeRow>(new CommandDefinition("""
            SELECT u.id AS user_id, u.created_at, u.last_seen_at,
                   (SELECT count(*) FROM notes n WHERE n.user_id = u.id AND n.deleted_at IS NULL) AS note_count,
                   (SELECT count(*) FROM notes n WHERE n.user_id = u.id AND n.deleted_at IS NOT NULL) AS deleted_count,
                   COALESCE((SELECT max(seq) FROM notes n WHERE n.user_id = u.id), 0) AS max_seq
            FROM users u WHERE u.id = @UserId
            """, new { UserId = userId }, cancellationToken: ct));
        return row is null ? null : new MeInfo(row.UserId, NoteRow.Utc(row.CreatedAt), NoteRow.Utc(row.LastSeenAt), row.NoteCount, row.DeletedCount, row.MaxSeq);
    }

    public async Task<long?> GetPurgedThroughSeqAsync(Guid userId, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        return await c.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(
            "SELECT purged_through_seq FROM users WHERE id = @UserId", new { UserId = userId }, cancellationToken: ct));
    }

    private sealed class MeRow
    {
        public Guid UserId { get; set; }
        public DateTime CreatedAt { get; set; }
        public DateTime LastSeenAt { get; set; }
        public long NoteCount { get; set; }
        public long DeletedCount { get; set; }
        public long MaxSeq { get; set; }
    }
}
