using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Sync;

public sealed class PullRequest : IUserScoped
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public long Since { get; set; }
    public int Limit { get; set; } = 500;
}

public sealed class PullResponse
{
    public List<NoteDto> Notes { get; set; } = [];
    public long NextCursor { get; set; }
    public bool HasMore { get; set; }
    public DateTime ServerTime { get; set; }
}

public sealed class PullValidator : Validator<PullRequest>
{
    public PullValidator()
    {
        this.AddUserRule();
        RuleFor(x => x.Since).GreaterThanOrEqualTo(0).WithMessage("since must be at least 0.");
        RuleFor(x => x.Limit).InclusiveBetween(1, 1000).WithMessage("limit must be between 1 and 1000.");
    }
}

public sealed class PullEndpoint(NoteRepository notes) : Endpoint<PullRequest, PullResponse>
{
    public override void Configure()
    {
        Get("sync/pull");
        AllowAnonymous();
    }

    public override async Task HandleAsync(PullRequest req, CancellationToken ct)
    {
        var pulled = await notes.PullAsync(req.UserId, req.Since, req.Limit + 1, ct);
        if (pulled.ExpiredPurgedThroughSeq is { } p)
        {
            HttpContext.Response.StatusCode = 410;
            await HttpContext.Response.WriteAsJsonAsync(new
            {
                type = "https://httpstatuses.io/410",
                title = "cursor_expired",
                status = 410,
                purgedThroughSeq = p,
            }, (System.Text.Json.JsonSerializerOptions?)null, "application/problem+json", ct);
            return;
        }

        var rows = pulled.Notes;
        var hasMore = rows.Count > req.Limit;
        if (hasMore) rows.RemoveAt(rows.Count - 1);

        await Send.OkAsync(new PullResponse
        {
            Notes = rows,
            NextCursor = rows.Count > 0 ? rows[^1].Seq ?? req.Since : req.Since,
            HasMore = hasMore,
            ServerTime = DateTime.UtcNow,
        }, ct);
    }
}
