using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Me;

public sealed class UserRequest : IUserScoped
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
}

public sealed class UserRequestValidator : Validator<UserRequest>
{
    public UserRequestValidator() => this.AddUserRule();
}

public sealed class MeResponse
{
    public Guid UserId { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime LastSeenAt { get; set; }
    public long NoteCount { get; set; }
    public long DeletedCount { get; set; }
    public long MaxSeq { get; set; }
}

public sealed class GetMeEndpoint(UserRepository users) : Endpoint<UserRequest, MeResponse>
{
    public override void Configure()
    {
        Get("me");
        AllowAnonymous();
    }

    public override async Task HandleAsync(UserRequest req, CancellationToken ct)
    {
        var me = await users.GetMeAsync(req.UserId, ct);
        if (me is null)
        {
            AddError("userId", "User not found.");
            await Send.ErrorsAsync(404, ct);
            return;
        }
        await Send.OkAsync(new MeResponse
        {
            UserId = me.UserId, CreatedAt = me.CreatedAt, LastSeenAt = me.LastSeenAt,
            NoteCount = me.NoteCount, DeletedCount = me.DeletedCount, MaxSeq = me.MaxSeq,
        }, ct);
    }
}
