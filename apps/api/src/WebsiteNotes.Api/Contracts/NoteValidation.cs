using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace WebsiteNotes.Api.Contracts;

public static partial class NoteValidation
{
    [GeneratedRegex(@"^(\*|\[[0-9a-f:.]+\]|[a-z0-9._-]+)$")] private static partial Regex DomainRx();
    [GeneratedRegex(@"^[\p{Ll}\p{Lo}\p{N}_-]+$")] private static partial Regex TagRx();

    /// <summary>Returns an error message ("field: reason") or null when valid.</summary>
    public static string? Validate(NoteDto n)
    {
        if (n.Id == Guid.Empty) return "id: must not be empty";
        if (n.MatchMode is null || !MatchModes.All.Contains(n.MatchMode)) return "matchMode: must be one of exact, ignoreQuery, pathPrefix, domain, wildcard";
        if (string.IsNullOrEmpty(n.MatchKey)) return "matchKey: must not be empty";
        if (n.MatchKey.Length > 2048) return "matchKey: at most 2048 characters";
        if (n.MatchKey.Any(char.IsWhiteSpace)) return "matchKey: must not contain whitespace";
        if (string.IsNullOrEmpty(n.Domain) || n.Domain.Length > 253) return "domain: 1..253 characters";
        if (!DomainRx().IsMatch(n.Domain)) return "domain: invalid format";
        if (string.IsNullOrEmpty(n.Url) || n.Url.Length > 4096) return "url: 1..4096 characters";
        if (n.Url.Contains('\0')) return "url: must not contain NUL characters";
        if (!Uri.TryCreate(n.Url, UriKind.Absolute, out var uri) || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            return "url: must be an absolute http or https URL";
        if (n.Domain.Contains('\0') || n.MatchKey.Contains('\0')) return "domain/matchKey: must not contain NUL characters";
        if (n.PageTitle is not null && n.PageTitle.Contains('\0')) return "pageTitle: must not contain NUL characters";
        if (n.Body is not null && n.Body.Contains('\0')) return "body: must not contain NUL characters";
        if ((n.PageTitle ?? "").Length > 300) return "pageTitle: at most 300 characters";
        if ((n.Body ?? "").Length > 200_000) return "body: at most 200000 characters";
        if (n.Tags is null) return "tags: must not be null";
        if (n.Tags.Length > 20) return "tags: at most 20 tags";
        foreach (var t in n.Tags)
        {
            if (string.IsNullOrEmpty(t) || t.Length > 50) return "tags: each tag must be 1..50 characters";
            if (!TagRx().IsMatch(t)) return "tags: invalid tag (lowercase letters, digits, _ and - only)";
        }
        if (n.Anchor is { } a)
        {
            if (a.ValueKind != JsonValueKind.Null)
            {
                // \u0000 (escaped or raw NUL) is rejected by Postgres jsonb.
                var raw = a.GetRawText();
                if (raw.Contains("\\u0000", StringComparison.OrdinalIgnoreCase) || raw.Contains('\0'))
                    return "anchor: must not contain NUL characters";
                if (a.ValueKind != JsonValueKind.Object) return "anchor: must be an object or null";
                if (Encoding.UTF8.GetByteCount(a.GetRawText()) > 10 * 1024) return "anchor: at most 10 KB";
                if (!a.TryGetProperty("quote", out var q) || q.ValueKind != JsonValueKind.Object ||
                    !q.TryGetProperty("exact", out var ex) || ex.ValueKind != JsonValueKind.String)
                    return "anchor: quote.exact must be a string";
                var len = ex.GetString()!.Length;
                if (len < 1 || len > 2000) return "anchor: quote.exact must be 1..2000 characters";
            }
        }
        if (n.Version < 1) return "version: must be at least 1";
        if (n.CreatedAt > n.UpdatedAt) return "createdAt: must not be after updatedAt";
        if (string.IsNullOrEmpty(n.DeviceId) || n.DeviceId.Length > 64) return "deviceId: 1..64 characters";
        if (n.DeviceId.Contains('\0')) return "deviceId: must not contain NUL characters";
        if (!ProfileNames.IsValid(n.Profile)) return $"profile: invalid profile name ({ProfileNames.Rule})";
        return null;
    }
}
