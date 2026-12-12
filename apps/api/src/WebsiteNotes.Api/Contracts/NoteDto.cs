using System.Text.Json;

namespace WebsiteNotes.Api.Contracts;

public sealed class NoteDto
{
    public Guid Id { get; set; }
    public string Domain { get; set; } = "";
    public string MatchMode { get; set; } = "";
    public string MatchKey { get; set; } = "";
    public string Url { get; set; } = "";
    public string PageTitle { get; set; } = "";
    public string Body { get; set; } = "";
    public string[] Tags { get; set; } = [];
    public JsonElement? Anchor { get; set; }
    public bool IsTodo { get; set; }
    public bool IsDone { get; set; }
    public DateTime? RemindAt { get; set; }
    public DateTime? ExpiresAt { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime UpdatedAt { get; set; }
    public DateTime? DeletedAt { get; set; }
    public int Version { get; set; }
    public string DeviceId { get; set; } = "";
    public long? Seq { get; set; }
    /// <summary>Profile the note belongs to; missing or empty on push (old clients) means "default".</summary>
    public string Profile { get; set; } = ProfileNames.Default;
}
