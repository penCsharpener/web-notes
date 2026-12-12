using System.Text.Json;
using WebsiteNotes.Api.Contracts;

namespace WebsiteNotes.Api.Data;

/// <summary>Dapper row for notes (snake_case columns map via MatchNamesWithUnderscores).</summary>
public sealed class NoteRow
{
    public Guid Id { get; set; }
    public string Domain { get; set; } = "";
    public string MatchMode { get; set; } = "";
    public string MatchKey { get; set; } = "";
    public string Url { get; set; } = "";
    public string PageTitle { get; set; } = "";
    public string Body { get; set; } = "";
    public string[] Tags { get; set; } = [];
    public string? AnchorJson { get; set; }
    public bool IsTodo { get; set; }
    public bool IsDone { get; set; }
    public DateTime? RemindAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime? DeletedAt { get; set; }
    public int Version { get; set; }
    public string DeviceId { get; set; } = "";
    public long Seq { get; set; }
    public string Profile { get; set; } = ProfileNames.Default;
    public long TotalCount { get; set; }

    public NoteDto ToDto()
    {
        JsonElement? anchor = null;
        if (AnchorJson is not null)
        {
            using var doc = JsonDocument.Parse(AnchorJson);
            anchor = doc.RootElement.Clone();
        }
        return new NoteDto
        {
            Id = Id, Domain = Domain, MatchMode = MatchMode, MatchKey = MatchKey, Url = Url, PageTitle = PageTitle,
            Body = Body, Tags = Tags, Anchor = anchor, IsTodo = IsTodo, IsDone = IsDone,
            RemindAt = Utc(RemindAt), ExpiresAt = Utc(ExpiresAt), CreatedAt = Utc(CreatedAt), UpdatedAt = Utc(UpdatedAt),
            DeletedAt = Utc(DeletedAt), Version = Version, DeviceId = DeviceId, Seq = Seq, Profile = Profile,
        };
    }

    public static DateTime Utc(DateTime d) => d.Kind == DateTimeKind.Utc ? d : DateTime.SpecifyKind(d, DateTimeKind.Utc);
    public static DateTime? Utc(DateTime? d) => d is null ? null : Utc(d.Value);
}
