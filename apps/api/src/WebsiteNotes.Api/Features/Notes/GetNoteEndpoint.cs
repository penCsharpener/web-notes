using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Notes;

public sealed class GetNoteRequest : IUserScoped
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public Guid Id { get; set; }
}

public sealed class GetNoteValidator : Validator<GetNoteRequest>
{
    public GetNoteValidator() => this.AddUserRule();
}

public sealed class GetNoteEndpoint(NoteRepository notes) : Endpoint<GetNoteRequest, NoteDto>
{
    public override void Configure()
    {
        Get("notes/{id}");
        AllowAnonymous();
    }

    public override async Task HandleAsync(GetNoteRequest req, CancellationToken ct)
    {
        var n = await notes.GetAsync(req.UserId, req.Id, ct);
        if (n is null)
        {
            AddError("id", "Note not found.");
            await Send.ErrorsAsync(404, ct);
            return;
        }
        await Send.OkAsync(n, ct);
    }
}
