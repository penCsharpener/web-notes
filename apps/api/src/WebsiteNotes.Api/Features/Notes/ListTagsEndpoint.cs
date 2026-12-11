using FastEndpoints;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Features.Me;

namespace WebsiteNotes.Api.Features.Notes;

public sealed record TagCount(string Tag, long Count);
public sealed class TagsResponse { public List<TagCount> Items { get; set; } = []; }

public sealed class ListTagsEndpoint(NoteRepository notes) : Endpoint<UserRequest, TagsResponse>
{
    public override void Configure()
    {
        Get("tags");
        AllowAnonymous();
    }

    public override async Task HandleAsync(UserRequest req, CancellationToken ct)
    {
        var rows = await notes.ListTagsAsync(req.UserId, ct);
        await Send.OkAsync(new TagsResponse { Items = rows.Select(r => new TagCount(r.Tag, r.Count)).ToList() }, ct);
    }
}
