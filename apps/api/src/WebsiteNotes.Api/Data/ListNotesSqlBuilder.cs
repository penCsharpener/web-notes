using Dapper;
using WebsiteNotes.Api.Features.Notes;

namespace WebsiteNotes.Api.Data;

/// <summary>Builds the reader list query. Only fixed fragments are concatenated; every value is a parameter.</summary>
public static class ListNotesSqlBuilder
{
    public const string Columns = """
        n.id, n.domain, n.match_mode, n.match_key, n.url, n.page_title, n.body, n.tags, n.is_todo, n.is_done,
        n.remind_at, n.expires_at, n.created_at, n.updated_at, n.deleted_at, n.version, n.device_id, n.seq, n.profile
        """;

    public sealed record Built(string Where, string OrderBy, DynamicParameters Parameters);

    public static string Escape(string v) => v.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_");

    public static Built Build(ListNotesRequest r)
    {
        var p = new DynamicParameters();
        p.Add("UserId", r.UserId);
        var w = new System.Text.StringBuilder("n.user_id = @UserId");

        switch (r.Deleted)
        {
            case "exclude": w.Append(" AND n.deleted_at IS NULL"); break;
            case "only": w.Append(" AND n.deleted_at IS NOT NULL"); break;
        }

        if (!string.IsNullOrEmpty(r.Profile))
        {
            p.Add("Profile", r.Profile);
            w.Append(" AND n.profile = @Profile");
        }
        if (!string.IsNullOrWhiteSpace(r.Domain))
        {
            p.Add("Domain", r.Domain.Trim().ToLowerInvariant());
            p.Add("Subdomains", r.IncludeSubdomains == true);
            p.Add("DomainLike", "%." + Escape(r.Domain.Trim().ToLowerInvariant()));
            w.Append(" AND (n.domain = @Domain OR (@Subdomains AND n.domain LIKE @DomainLike ESCAPE '\\'))");
        }
        if (!string.IsNullOrWhiteSpace(r.Key))
        {
            p.Add("KeyLike", "%" + Escape(r.Key) + "%");
            w.Append(" AND (n.match_key ILIKE @KeyLike ESCAPE '\\' OR n.url ILIKE @KeyLike ESCAPE '\\')");
        }
        var hasQ = !string.IsNullOrWhiteSpace(r.Q);
        if (hasQ)
        {
            p.Add("Q", r.Q);
            p.Add("QLike", "%" + Escape(r.Q!) + "%");
            w.Append(" AND (n.search @@ websearch_to_tsquery('simple', @Q) OR n.body ILIKE @QLike ESCAPE '\\' OR n.page_title ILIKE @QLike ESCAPE '\\')");
        }
        switch (r.Todo)
        {
            case "only": w.Append(" AND n.is_todo"); break;
            case "open": w.Append(" AND n.is_todo AND NOT n.is_done"); break;
            case "done": w.Append(" AND n.is_todo AND n.is_done"); break;
        }
        switch (r.Reminder)
        {
            case "has": w.Append(" AND n.remind_at IS NOT NULL"); break;
            case "none": w.Append(" AND n.remind_at IS NULL"); break;
            case "upcoming": w.Append(" AND n.remind_at > now()"); break;
            case "past": w.Append(" AND n.remind_at <= now()"); break;
        }
        switch (r.Expiry)
        {
            case "active": w.Append(" AND (n.expires_at IS NULL OR n.expires_at > now())"); break;
            case "expired": w.Append(" AND n.expires_at <= now()"); break;
            case "expiring": w.Append(" AND n.expires_at > now() AND n.expires_at <= now() + interval '7 days'"); break;
        }
        if (r.Tags is { Length: > 0 })
        {
            p.Add("Tags", r.Tags.Select(t => t.ToLowerInvariant()).Distinct().ToArray());
            w.Append(" AND n.tags @> @Tags");
        }
        var dateCol = r.DateField switch { "created" => "n.created_at", "remind" => "n.remind_at", _ => "n.updated_at" };
        if (r.From is { } from) { p.Add("From", Utc(from)); w.Append($" AND {dateCol} >= @From"); }
        if (r.To is { } to) { p.Add("To", Utc(to)); w.Append($" AND {dateCol} < @To"); }

        var order = r.Sort switch
        {
            "updated_asc" => "n.updated_at ASC",
            "created_desc" => "n.created_at DESC",
            "remind_asc" => "n.remind_at ASC NULLS LAST",
            "relevance" when hasQ => "ts_rank(n.search, websearch_to_tsquery('simple', @Q)) DESC, n.updated_at DESC",
            _ => "n.updated_at DESC",
        };
        return new Built(w.ToString(), order + ", n.id", p);
    }

    private static DateTime Utc(DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc),
    };
}
