using FastEndpoints;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Infrastructure;

namespace WebsiteNotes.Api.Features.Notes;

public sealed record DomainCount(string Domain, long Count);
public sealed class DomainsResponse { public List<DomainCount> Items { get; set; } = []; }

public sealed class ListDomainsEndpoint(NoteRepository notes) : Endpoint<ProfileFilterRequest, DomainsResponse>
{
    public override void Configure()
    {
        Get("domains");
        AllowAnonymous();
    }

    public override async Task HandleAsync(ProfileFilterRequest req, CancellationToken ct)
    {
        var rows = await notes.ListDomainsAsync(req.UserId, req.ProfileFilter(), ct);
        await Send.OkAsync(new DomainsResponse { Items = rows.Select(r => new DomainCount(r.Domain, r.Count)).ToList() }, ct);
    }
}
