using Dapper;
using Npgsql;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Features.Notes;

namespace WebsiteNotes.Api.Data;

public sealed record PushOutcome(bool Applied, long Seq, NoteDto? Current, string? Error = null);

/// <param name="MaxSeq">Highest seq of the user in the same snapshot; only set for a profile-filtered pull.</param>
public sealed record PullResult(List<NoteDto> Notes, long? ExpiredPurgedThroughSeq, long? MaxSeq = null);

public sealed class NoteRepository(NpgsqlDataSource ds)
{
    private const string Cols = """
        id, domain, match_mode, match_key, url, page_title, body, tags, is_todo, is_done,
        remind_at, expires_at, created_at, updated_at, deleted_at, version, device_id, seq, profile,
        anchor::text AS anchor_json
        """;

    private const string UpsertSql = """
        INSERT INTO notes (user_id, id, domain, match_mode, match_key, url, page_title, body, tags, anchor,
                           is_todo, is_done, remind_at, expires_at, created_at, updated_at, deleted_at, version, device_id, profile)
        VALUES (@UserId, @Id, @Domain, @MatchMode, @MatchKey, @Url, @PageTitle, @Body, @Tags, CAST(@AnchorJson AS jsonb),
                @IsTodo, @IsDone, @RemindAt, @ExpiresAt, @CreatedAt, @UpdatedAt, @DeletedAt, @Version, @DeviceId, @Profile)
        ON CONFLICT (user_id, id) DO UPDATE SET
          domain = EXCLUDED.domain, match_mode = EXCLUDED.match_mode, match_key = EXCLUDED.match_key,
          url = EXCLUDED.url, page_title = EXCLUDED.page_title, body = EXCLUDED.body, tags = EXCLUDED.tags,
          anchor = EXCLUDED.anchor, is_todo = EXCLUDED.is_todo, is_done = EXCLUDED.is_done,
          remind_at = EXCLUDED.remind_at, expires_at = EXCLUDED.expires_at, updated_at = EXCLUDED.updated_at,
          deleted_at = EXCLUDED.deleted_at, version = EXCLUDED.version, device_id = EXCLUDED.device_id,
          profile = EXCLUDED.profile,
          -- A profile change records the old profile (once) and drops the new one, so A -> B -> A leaves {B}.
          -- "notes.*" is the row before this update, so these expressions see the old profile.
          former_profiles = CASE
            WHEN EXCLUDED.profile = notes.profile THEN notes.former_profiles
            ELSE array_remove(
              CASE WHEN notes.profile = ANY(notes.former_profiles) THEN notes.former_profiles
                   ELSE notes.former_profiles || notes.profile END,
              EXCLUDED.profile)
          END,
          seq = nextval('note_seq'), server_updated_at = now()
        WHERE (EXCLUDED.updated_at, EXCLUDED.version, EXCLUDED.device_id COLLATE "C")
            > (notes.updated_at, notes.version, notes.device_id COLLATE "C")
        RETURNING seq;
        """;

    /// <summary>Applies already-validated notes in one transaction under the per-user advisory lock.</summary>
    public async Task<List<PushOutcome>> PushAsync(Guid userId, IReadOnlyList<NoteDto> notes, CancellationToken ct)
    {
        var results = new List<PushOutcome>(notes.Count);
        await using var c = await ds.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(ct);

        await c.ExecuteAsync(new CommandDefinition(
            "SELECT pg_advisory_xact_lock(hashtextextended(@UserId::text, 0))", new { UserId = userId }, tx, cancellationToken: ct));
        await c.ExecuteAsync(new CommandDefinition(
            "INSERT INTO users (id) VALUES (@UserId) ON CONFLICT (id) DO UPDATE SET last_seen_at = now()",
            new { UserId = userId }, tx, cancellationToken: ct));

        var appliedProfiles = new HashSet<string>(StringComparer.Ordinal);
        foreach (var n in notes)
        {
            await c.ExecuteAsync(new CommandDefinition("SAVEPOINT note_upsert", transaction: tx, cancellationToken: ct));
            long? seq;
            try
            {
            seq = await c.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(UpsertSql, new
            {
                UserId = userId,
                n.Id, n.Domain, n.MatchMode, n.MatchKey, n.Url, PageTitle = n.PageTitle ?? "", Body = n.Body ?? "",
                Tags = n.Tags,
                AnchorJson = n.Anchor is { ValueKind: not System.Text.Json.JsonValueKind.Null } a ? a.GetRawText() : null,
                n.IsTodo, n.IsDone,
                RemindAt = Utc(n.RemindAt), ExpiresAt = Utc(n.ExpiresAt),
                CreatedAt = Utc(n.CreatedAt), UpdatedAt = Utc(n.UpdatedAt), DeletedAt = Utc(n.DeletedAt),
                n.Version, n.DeviceId, n.Profile,
            }, tx, cancellationToken: ct));
            }
            catch (PostgresException ex)
            {
                // One bad note must not abort the batch: undo just this statement and report it as rejected.
                await c.ExecuteAsync(new CommandDefinition("ROLLBACK TO SAVEPOINT note_upsert", transaction: tx, cancellationToken: ct));
                results.Add(new PushOutcome(false, 0, null, $"database rejected note ({ex.SqlState})"));
                continue;
            }
            await c.ExecuteAsync(new CommandDefinition("RELEASE SAVEPOINT note_upsert", transaction: tx, cancellationToken: ct));

            if (seq is { } s)
            {
                appliedProfiles.Add(n.Profile);
                results.Add(new PushOutcome(true, s, null));
                continue;
            }
            var row = await c.QuerySingleAsync<NoteRow>(new CommandDefinition(
                $"SELECT {Cols} FROM notes WHERE user_id = @UserId AND id = @Id", new { UserId = userId, n.Id }, tx, cancellationToken: ct));
            results.Add(new PushOutcome(false, row.Seq, row.ToDto()));
        }

        // Keep GET /api/profiles complete: every profile a note was written to exists in profiles.
        if (appliedProfiles.Count > 0)
            await c.ExecuteAsync(new CommandDefinition(
                "INSERT INTO profiles (user_id, name) SELECT @UserId, unnest(@Names) ON CONFLICT (user_id, name) DO NOTHING",
                new { UserId = userId, Names = appliedProfiles.ToArray() }, tx, cancellationToken: ct));

        await tx.CommitAsync(ct);
        return results;
    }

    /// <summary>
    /// Reads purged_through_seq and the rows in one REPEATABLE READ snapshot so a concurrent purge cannot
    /// hide tombstones: when since &lt; purged_through_seq the result carries the purge watermark (caller answers 410).
    /// </summary>
    /// <remarks>
    /// With <paramref name="profile"/> set, only that profile's notes are returned, but the cursor stays the
    /// user-global seq: the purge check (410) is unchanged and user-global, because purged tombstones may have
    /// belonged to any profile. The result then also carries the user's max(seq) from the same snapshot, so the
    /// endpoint can move the cursor past trailing rows of other profiles (see PullEndpoint).
    /// </remarks>
    public async Task<PullResult> PullAsync(Guid userId, long since, int limitPlusOne, string? profile, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        await using var tx = await c.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        if (since > 0)
        {
            var purged = await c.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(
                "SELECT purged_through_seq FROM users WHERE id = @UserId", new { UserId = userId }, tx, cancellationToken: ct));
            if (purged is { } p && since < p) return new PullResult([], p);
        }
        // With a profile: the profile's own notes plus notes that moved away from it (former_profiles), so the old
        // profile's browsers see the move once per change and drop their copy. Two disjoint branches, each read
        // in seq order from its own index (ix_notes_user_profile_seq, ix_notes_user_seq_moved).
        var sql = profile is null
            ? $"SELECT {Cols} FROM notes WHERE user_id = @UserId AND seq > @Since ORDER BY seq LIMIT @LimitPlusOne"
            : $"""
               (SELECT {Cols} FROM notes WHERE user_id = @UserId AND profile = @Profile AND seq > @Since
                ORDER BY seq LIMIT @LimitPlusOne)
               UNION ALL
               (SELECT {Cols} FROM notes WHERE user_id = @UserId AND cardinality(former_profiles) > 0
                  AND @Profile = ANY(former_profiles) AND profile <> @Profile AND seq > @Since
                ORDER BY seq LIMIT @LimitPlusOne)
               ORDER BY seq LIMIT @LimitPlusOne
               """;
        var rows = await c.QueryAsync<NoteRow>(new CommandDefinition(
            sql, new { UserId = userId, Since = since, LimitPlusOne = limitPlusOne, Profile = profile }, tx, cancellationToken: ct));
        var list = rows.Select(r => r.ToDto()).ToList();
        long? maxSeq = null;
        if (profile is not null)
            maxSeq = await c.ExecuteScalarAsync<long>(new CommandDefinition(
                "SELECT COALESCE(max(seq), 0) FROM notes WHERE user_id = @UserId", new { UserId = userId }, tx, cancellationToken: ct));
        await tx.CommitAsync(ct);
        return new PullResult(list, null, maxSeq);
    }

    public async Task<NoteDto?> GetAsync(Guid userId, Guid id, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        var row = await c.QuerySingleOrDefaultAsync<NoteRow>(new CommandDefinition(
            $"SELECT {Cols} FROM notes WHERE user_id = @UserId AND id = @Id", new { UserId = userId, Id = id }, cancellationToken: ct));
        return row?.ToDto();
    }

    public async Task<(List<NoteDto> Items, long Total)> ListAsync(ListNotesRequest r, CancellationToken ct)
    {
        var b = ListNotesSqlBuilder.Build(r);
        var p = b.Parameters;
        p.Add("PageSize", r.PageSize);
        p.Add("Offset", (long)(r.Page - 1) * r.PageSize);

        await using var c = await ds.OpenConnectionAsync(ct);
        var rows = (await c.QueryAsync<NoteRow>(new CommandDefinition($"""
            SELECT {ListNotesSqlBuilder.Columns}, n.anchor::text AS anchor_json, count(*) OVER () AS total_count
            FROM notes n WHERE {b.Where}
            ORDER BY {b.OrderBy}
            LIMIT @PageSize OFFSET @Offset
            """, p, cancellationToken: ct))).ToList();

        long total;
        if (rows.Count > 0) total = rows[0].TotalCount;
        else if (r.Page > 1) total = await c.ExecuteScalarAsync<long>(new CommandDefinition(
            $"SELECT count(*) FROM notes n WHERE {b.Where}", p, cancellationToken: ct));
        else total = 0;
        return (rows.Select(x => x.ToDto()).ToList(), total);
    }

    public async Task<List<(string Domain, long Count)>> ListDomainsAsync(Guid userId, string? profile, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        var rows = await c.QueryAsync<(string Domain, long Count)>(new CommandDefinition("""
            SELECT domain, count(*) AS count FROM notes
            WHERE user_id = @UserId AND deleted_at IS NULL AND (@Profile::text IS NULL OR profile = @Profile)
            GROUP BY domain ORDER BY count(*) DESC, domain
            """, new { UserId = userId, Profile = profile }, cancellationToken: ct));
        return rows.ToList();
    }

    public async Task<List<(string Tag, long Count)>> ListTagsAsync(Guid userId, string? profile, CancellationToken ct)
    {
        await using var c = await ds.OpenConnectionAsync(ct);
        var rows = await c.QueryAsync<(string Tag, long Count)>(new CommandDefinition("""
            SELECT t AS tag, count(*) AS count FROM notes n, unnest(n.tags) AS t
            WHERE n.user_id = @UserId AND n.deleted_at IS NULL AND (@Profile::text IS NULL OR n.profile = @Profile)
            GROUP BY t ORDER BY count(*) DESC, t
            """, new { UserId = userId, Profile = profile }, cancellationToken: ct));
        return rows.ToList();
    }

    private static DateTime? Utc(DateTime? d) => d is null ? null : Utc(d.Value);
    private static DateTime Utc(DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc),
    };
}
