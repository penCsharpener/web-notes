using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;

namespace WebsiteNotes.Api.Infrastructure;

public interface IUserScoped
{
    Guid UserId { get; set; }
}

/// <summary>Request with the optional <c>profile</c> query filter (null or empty = all profiles).</summary>
public interface IProfileFiltered
{
    string? Profile { get; set; }
}

public static class UserScopedRules
{
    public static void AddUserRule<T>(this AbstractValidator<T> v) where T : IUserScoped =>
        v.RuleFor(x => x.UserId).NotEqual(Guid.Empty).WithMessage("X-User-Id header must be a non-empty GUID.");

    public static void AddProfileFilterRule<T>(this AbstractValidator<T> v) where T : IProfileFiltered =>
        v.RuleFor(x => x.Profile).Must(ProfileNames.IsValid).When(x => !string.IsNullOrEmpty(x.Profile))
            .WithMessage($"profile must be a valid profile name ({ProfileNames.Rule}).");

    /// <summary>Empty query value means "no filter".</summary>
    public static string? ProfileFilter(this IProfileFiltered r) => string.IsNullOrEmpty(r.Profile) ? null : r.Profile;
}
