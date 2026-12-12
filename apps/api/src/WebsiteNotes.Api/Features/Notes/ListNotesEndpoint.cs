using FastEndpoints;
using FluentValidation;
using WebsiteNotes.Api.Contracts;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Notes;

public sealed class ListNotesRequest : IUserScoped, IProfileFiltered
{
    [FromHeader("X-User-Id")] public Guid UserId { get; set; }
    public string? Q { get; set; }
    public string? Key { get; set; }
    public string? Domain { get; set; }
    public bool? IncludeSubdomains { get; set; }
    public string Todo { get; set; } = "all";
    public string Reminder { get; set; } = "all";
    public string Expiry { get; set; } = "all";
    public string[]? Tags { get; set; }
    public string DateField { get; set; } = "updated";
    public DateTime? From { get; set; }
    public DateTime? To { get; set; }
    public string Deleted { get; set; } = "exclude";
    public string Sort { get; set; } = "updated_desc";
    public int Page { get; set; } = 1;
    public int PageSize { get; set; } = 50;
    /// <summary>Optional single profile; null or empty = all profiles.</summary>
    public string? Profile { get; set; }
}

public sealed class ListNotesResponse
{
    public List<NoteDto> Items { get; set; } = [];
    public long Total { get; set; }
    public int Page { get; set; }
    public int PageSize { get; set; }
}

public sealed class ListNotesValidator : Validator<ListNotesRequest>
{
    private static string[] Set(params string[] v) => v;

    public ListNotesValidator()
    {
        this.AddUserRule();
        this.AddProfileFilterRule();
        RuleFor(x => x.Todo).Must(Set("all", "only", "open", "done").Contains).WithMessage("todo must be one of all, only, open, done.");
        RuleFor(x => x.Reminder).Must(Set("all", "has", "none", "upcoming", "past").Contains).WithMessage("reminder must be one of all, has, none, upcoming, past.");
        RuleFor(x => x.Expiry).Must(Set("all", "active", "expired", "expiring").Contains).WithMessage("expiry must be one of all, active, expired, expiring.");
        RuleFor(x => x.Deleted).Must(Set("exclude", "include", "only").Contains).WithMessage("deleted must be one of exclude, include, only.");
        RuleFor(x => x.DateField).Must(Set("updated", "created", "remind").Contains).WithMessage("dateField must be one of updated, created, remind.");
        RuleFor(x => x.Sort).Must(Set("updated_desc", "updated_asc", "created_desc", "remind_asc", "relevance").Contains)
            .WithMessage("sort must be one of updated_desc, updated_asc, created_desc, remind_asc, relevance.");
        RuleFor(x => x.Page).InclusiveBetween(1, 100_000).WithMessage("page must be between 1 and 100000.");
        RuleFor(x => x.PageSize).InclusiveBetween(1, 200).WithMessage("pageSize must be between 1 and 200.");
        RuleFor(x => x.Q).NotEmpty().When(x => x.Sort == "relevance").WithMessage("sort=relevance requires q.");
        RuleFor(x => x).Must(x => x.From!.Value < x.To!.Value).When(x => x.From.HasValue && x.To.HasValue)
            .WithName("from").WithMessage("from must be before to.");
    }
}

public sealed class ListNotesEndpoint(NoteRepository notes) : Endpoint<ListNotesRequest, ListNotesResponse>
{
    public override void Configure()
    {
        Get("notes");
        AllowAnonymous();
    }

    public override async Task HandleAsync(ListNotesRequest req, CancellationToken ct)
    {
        var (items, total) = await notes.ListAsync(req, ct);
        await Send.OkAsync(new ListNotesResponse { Items = items, Total = total, Page = req.Page, PageSize = req.PageSize }, ct);
    }
}
