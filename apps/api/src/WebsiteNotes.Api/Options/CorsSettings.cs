namespace WebsiteNotes.Api.Options;

public sealed class CorsSettings
{
    /// <summary>Comma-separated list; "*" allows any origin.</summary>
    public string AllowedOrigins { get; set; } = "";
}
