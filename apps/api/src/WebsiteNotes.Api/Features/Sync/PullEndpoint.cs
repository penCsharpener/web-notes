using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Sync;

public sealed class PullRequest : IUserScoped, IProfileFiltered
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public long Since { get; set; }
    public int Limit { get; set; } = 500;
    /// <summary>Optional: only notes of this profile. The cursor stays the user-global seq.</summary>
    public string? Profile { get; set; }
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
        this.AddProfileFilterRule();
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
        var profile = req.ProfileFilter();
        var pulled = await notes.PullAsync(req.UserId, req.Since, req.Limit + 1, profile, ct);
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

        // Cursor semantics with a profile filter: since/nextCursor stay the user-global seq, so one cursor works
        // for filtered and unfiltered pulls and the purge watermark (410) applies unchanged.
        // - hasMore: nextCursor = seq of the last returned note. Rows of other profiles below it were skipped
        //   by the filter, rows above it are scanned on the next page.
        // - !hasMore: every matching row up to the snapshot's max(seq) has been returned, so nextCursor jumps to
        //   that max(seq) even when the tail belongs to other profiles. Without this a client whose profile is
        //   idle would keep an old cursor forever and, once those rows are purged, run into 410 for nothing.
        //   Safe because writes of one user are serialized by the per-user advisory lock (push and cleanup), so
        //   the committed rows of a user always form a seq prefix: no smaller seq can appear later.
        var nextCursor = rows.Count > 0 ? rows[^1].Seq ?? req.Since : req.Since;
        if (!hasMore && pulled.MaxSeq is { } max && max > nextCursor) nextCursor = max;

        await Send.OkAsync(new PullResponse
        {
            Notes = rows,
            NextCursor = nextCursor,
            HasMore = hasMore,
            ServerTime = DateTime.UtcNow,
        }, ct);
    }
}
