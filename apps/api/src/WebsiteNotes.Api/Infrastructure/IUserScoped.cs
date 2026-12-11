using FastEndpoints;
using FluentValidation;

namespace WebsiteNotes.Api.Infrastructure;

public interface IUserScoped
{
    Guid UserId { get; set; }
}

public static class UserScopedRules
{
    public static void AddUserRule<T>(this AbstractValidator<T> v) where T : IUserScoped =>
        v.RuleFor(x => x.UserId).NotEqual(Guid.Empty).WithMessage("X-User-Id header must be a non-empty GUID.");
}
