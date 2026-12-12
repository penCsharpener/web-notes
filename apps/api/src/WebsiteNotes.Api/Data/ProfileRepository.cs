using Dapper;
using Npgsql;
using WebsiteNotes.Api.Contracts;

namespace WebsiteNotes.Api.Data;

public sealed class ProfileRepository(NpgsqlDataSource ds)
{
    /// <summary>
    /// "default", every created profile and every profile of a non-deleted note, with the count of non-deleted
    /// notes; "default" first, then by name (ordinal).
    /// </summary>
    public async Task<List<(string Profile, long Count)>> ListAsync(Guid userId, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        var rows = await c.QueryAsync<(string Profile, long Count)>(new CommandDefinition("""
            WITH counts AS (
              SELECT profile, count(*) AS count FROM notes
              WHERE user_id = @UserId AND deleted_at IS NULL GROUP BY profile
            ), names AS (
              SELECT @Default::text AS name
              UNION SELECT name FROM profiles WHERE user_id = @UserId
              UNION SELECT profile FROM counts
            )
            SELECT names.name AS profile, COALESCE(counts.count, 0) AS count
            FROM names LEFT JOIN counts ON counts.profile = names.name
            ORDER BY names.name <> @Default, names.name COLLATE "C"
            """, new { UserId = userId, Default = ProfileNames.Default }, cancellationToken: ct));
        return rows.ToList();
    }

    /// <summary>Creates the profile (and the user row if needed); returns false when it already existed.</summary>
    public async Task<bool> CreateAsync(Guid userId, string name, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);
        await c.ExecuteAsync(new CommandDefinition(
            "INSERT INTO users (id) VALUES (@UserId) ON CONFLICT (id) DO UPDATE SET last_seen_at = now()",
            new { UserId = userId }, tx, cancellationToken: ct));
        var inserted = await c.ExecuteAsync(new CommandDefinition(
            "INSERT INTO profiles (user_id, name) VALUES (@UserId, @Name) ON CONFLICT (user_id, name) DO NOTHING",
            new { UserId = userId, Name = name }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return inserted == 1;
    }
}
