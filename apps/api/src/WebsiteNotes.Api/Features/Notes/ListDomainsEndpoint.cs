using FastEndpoints;
using WebsiteNotes.Api.Data;
using WebsiteNotes.Api.Features.Me;

namespace WebsiteNotes.Api.Features.Notes;

public sealed record DomainCount(string Domain, long Count);
public sealed class DomainsResponse { public List<DomainCount> Items { get; set; } = []; }

public sealed class ListDomainsEndpoint(NoteRepository notes) : Endpoint<UserRequest, DomainsResponse>
{
    public override void Configure()
    {
        Get("domains");
        AllowAnonymous();
    }

    public override async Task HandleAsync(UserRequest req, CancellationToken ct)
    {
        var rows = await notes.ListDomainsAsync(req.UserId, ct);
        await Send.OkAsync(new DomainsResponse { Items = rows.Select(r => new DomainCount(r.Domain, r.Count)).ToList() }, ct);
    }
}
