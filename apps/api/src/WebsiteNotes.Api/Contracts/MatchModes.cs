namespace WebsiteNotes.Api.Contracts;

public static class MatchModes
{
    public static readonly HashSet<string> All = new(StringComparer.Ordinal)
        { "exact", "ignoreQuery", "pathPrefix", "domain", "wildcard" };
}
