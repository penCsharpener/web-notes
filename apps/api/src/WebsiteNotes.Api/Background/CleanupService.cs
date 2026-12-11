using Dapper;
using Microsoft.Extensions.Options;
using Npgsql;
using WebsiteNotes.Api.Options;

namespace WebsiteNotes.Api.Background;

public sealed record CleanupResult(int Users, int Tombstoned, int Purged);

public sealed class CleanupService(NpgsqlDataSource ds, IOptions<CleanupOptions> options, ILogger<CleanupService> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var o = options.Value;
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(o.InitialDelaySeconds), stoppingToken);
            using var timer = new PeriodicTimer(TimeSpan.FromMinutes(Math.Max(1, o.IntervalMinutes)));
            do
            {
                try { await RunOnceAsync(stoppingToken); }
                catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
                {
                    log.LogError(ex, "Cleanup run failed");
                }
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (OperationCanceledException) { /* shutting down */ }
    }

    public async Task<CleanupResult> RunOnceAsync(CancellationToken ct)
    {
        var o = options.Value;
        var args = new { GraceDays = o.ExpiryGraceDays, RetentionDays = o.TombstoneRetentionDays };
        await using var c = await ds.OpenConnectionAsync(ct);

        var users = (await c.QueryAsync<Guid>(new CommandDefinition("""
            SELECT DISTINCT user_id FROM notes
            WHERE (deleted_at IS NULL AND expires_at < now() - make_interval(days => @GraceDays))
               OR (deleted_at < now() - make_interval(days => @RetentionDays))
            """, args, cancellationToken: ct))).ToList();

        int tombstoned = 0, purged = 0;
        foreach (var userId in users)
        {
            await using var tx = await c.BeginTransactionAsync(ct);
            var p = new { UserId = userId, args.GraceDays, args.RetentionDays };
            await c.ExecuteAsync(new CommandDefinition(
                "SELECT pg_advisory_xact_lock(hashtextextended(@UserId::text, 0))", p, tx, cancellationToken: ct));
            tombstoned += await c.ExecuteAsync(new CommandDefinition("""
                UPDATE notes SET deleted_at = now(), updated_at = GREATEST(now(), updated_at + interval '1 millisecond'), version = version + 1, device_id = 'server',
                                 seq = nextval('note_seq'), server_updated_at = now()
                WHERE user_id = @UserId AND deleted_at IS NULL AND expires_at < now() - make_interval(days => @GraceDays)
                """, p, tx, cancellationToken: ct));
            purged += await c.ExecuteScalarAsync<int>(new CommandDefinition("""
                WITH purged AS (DELETE FROM notes WHERE user_id = @UserId
                                AND deleted_at < now() - make_interval(days => @RetentionDays) RETURNING seq),
                     upd AS (UPDATE users SET purged_through_seq = GREATEST(purged_through_seq, (SELECT max(seq) FROM purged))
                             WHERE id = @UserId AND EXISTS (SELECT 1 FROM purged) RETURNING 1)
                SELECT count(*)::int FROM purged
                """, p, tx, cancellationToken: ct));
            await tx.CommitAsync(ct);
        }

        log.LogInformation("Cleanup: {Users} users, {Tombstoned} notes tombstoned, {Purged} tombstones purged", users.Count, tombstoned, purged);
        return new CleanupResult(users.Count, tombstoned, purged);
    }
}
