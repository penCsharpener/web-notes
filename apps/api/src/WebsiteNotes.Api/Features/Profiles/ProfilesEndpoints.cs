using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Features.Me;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Profiles;

public sealed record ProfileCount(string Profile, long Count);
public sealed class ProfilesResponse { public List<ProfileCount> Items { get; set; } = []; }

/// <summary>GET /api/profiles: "default" first (count 0 if empty), then created and used profiles by name.</summary>
public sealed class ListProfilesEndpoint(ProfileRepository profiles) : Endpoint<UserRequest, ProfilesResponse>
{
    public override void Configure()
    {
        Get("profiles");
        AllowAnonymous();
    }

    public override async Task HandleAsync(UserRequest req, CancellationToken ct)
    {
        var rows = await profiles.ListAsync(req.UserId, ct);
        await Send.OkAsync(new ProfilesResponse { Items = rows.Select(r => new ProfileCount(r.Profile, r.Count)).ToList() }, ct);
    }
}

public sealed class CreateProfileRequest : IUserScoped
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public string Name { get; set; } = "";
}

public sealed class CreateProfileResponse
{
    public string Profile { get; set; } = "";
    public bool Created { get; set; }
}

public sealed class CreateProfileValidator : Validator<CreateProfileRequest>
{
    public CreateProfileValidator()
    {
        this.AddUserRule();
        RuleFor(x => x.Name).Must(ProfileNames.IsValid).WithMessage($"name must be a valid profile name ({ProfileNames.Rule}).");
    }
}

/// <summary>POST /api/profiles {name}: idempotent; created=false when the profile already existed.</summary>
public sealed class CreateProfileEndpoint(ProfileRepository profiles) : Endpoint<CreateProfileRequest, CreateProfileResponse>
{
    public override void Configure()
    {
        Post("profiles");
        AllowAnonymous();
    }

    public override async Task HandleAsync(CreateProfileRequest req, CancellationToken ct)
    {
        var created = await profiles.CreateAsync(req.UserId, req.Name, ct);
        await Send.OkAsync(new CreateProfileResponse { Profile = req.Name, Created = created }, ct);
    }
}
