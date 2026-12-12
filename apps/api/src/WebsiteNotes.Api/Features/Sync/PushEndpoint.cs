using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Sync;

public sealed class PushRequest : IUserScoped
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public string DeviceId { get; set; } = "";
    public List<NoteDto> Notes { get; set; } = [];
}

public sealed class PushResult
{
    public Guid Id { get; set; }
    public string Status { get; set; } = "";
    public long? Seq { get; set; }
    public NoteDto? Note { get; set; }
    public string? Error { get; set; }
}

public sealed class PushResponse
{
    public List<PushResult> Results { get; set; } = [];
    public DateTime ServerTime { get; set; }
}

public sealed class PushValidator : Validator<PushRequest>
{
    public PushValidator()
    {
        this.AddUserRule();
        RuleFor(x => x.DeviceId).NotEmpty().WithMessage("deviceId must not be empty.");
        RuleFor(x => x.Notes).NotNull().Must(n => n is { Count: >= 1 and <= 200 })
            .WithMessage("At most 200 notes per push (and at least 1).");
    }
}

public sealed class PushEndpoint(NoteRepository notes) : Endpoint<PushRequest, PushResponse>
{
    public override void Configure()
    {
        Post("sync/push");
        AllowAnonymous();
    }

    public override async Task HandleAsync(PushRequest req, CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        var results = new PushResult[req.Notes.Count];
        var valid = new List<(int Index, NoteDto Note)>();

        for (var i = 0; i < req.Notes.Count; i++)
        {
            var n = req.Notes[i];
            if (n is not null && string.IsNullOrEmpty(n.Profile)) n.Profile = ProfileNames.Default; // old clients
            var error = n is null ? "note: must not be null" : NoteValidation.Validate(n);
            if (error is not null)
            {
                results[i] = new PushResult { Id = n?.Id ?? Guid.Empty, Status = "rejected", Error = error };
                continue;
            }
            n!.CreatedAt = NoteRow.Utc(n.CreatedAt.ToUniversalTimeSafe());
            n.UpdatedAt = n.UpdatedAt.ToUniversalTimeSafe();
            if (n.UpdatedAt > now.AddMinutes(5)) n.UpdatedAt = now; // protect LWW from broken clocks
            if (n.CreatedAt > n.UpdatedAt) n.CreatedAt = n.UpdatedAt;
            valid.Add((i, n));
        }

        if (valid.Count > 0)
        {
            var outcomes = await notes.PushAsync(req.UserId, valid.Select(v => v.Note).ToList(), ct);
            for (var k = 0; k < valid.Count; k++)
            {
                var (idx, note) = valid[k];
                var o = outcomes[k];
                results[idx] = o.Error is not null
                    ? new PushResult { Id = note.Id, Status = "rejected", Error = o.Error }
                    : o.Applied
                    ? new PushResult { Id = note.Id, Status = "applied", Seq = o.Seq }
                    : new PushResult { Id = note.Id, Status = "stale", Seq = o.Seq, Note = o.Current };
            }
        }

        await Send.OkAsync(new PushResponse { Results = [.. results], ServerTime = DateTime.UtcNow }, ct);
    }
}

internal static class DateTimeExt
{
    public static DateTime ToUniversalTimeSafe(this DateTime d) => d.Kind switch
    {
        DateTimeKind.Utc => d,
        DateTimeKind.Local => d.ToUniversalTime(),
        _ => DateTime.SpecifyKind(d, DateTimeKind.Utc),
    };
}
