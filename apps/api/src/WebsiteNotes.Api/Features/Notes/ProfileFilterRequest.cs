using FastEndpoints;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Notes;

/// <summary>X-User-Id plus the optional <c>profile</c> query filter (used by /api/domains and /api/tags).</summary>
public sealed class ProfileFilterRequest : IUserScoped, IProfileFiltered
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public string? Profile { get; set; }
}

public sealed class ProfileFilterRequestValidator : Validator<ProfileFilterRequest>
{
    public ProfileFilterRequestValidator()
    {
        this.AddUserRule();
        this.AddProfileFilterRule();
    }
}
