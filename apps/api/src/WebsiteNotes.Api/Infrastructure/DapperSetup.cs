using Dapper;

namespace WebsiteNotes.Api.Infrastructure;

public static class DapperSetup
{
    public static void Configure() => DefaultTypeMap.MatchNamesWithUnderscores = true;
}
