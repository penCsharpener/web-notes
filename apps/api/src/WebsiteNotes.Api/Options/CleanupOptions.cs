namespace WebsiteNotes.Api.Options;

public sealed class CleanupOptions
{
    public int IntervalMinutes { get; set; } = 60;
    public int ExpiryGraceDays { get; set; } = 7;
    public int TombstoneRetentionDays { get; set; } = 90;
    /// <summary>Delay before the first run (design: 1 minute).</summary>
    public int InitialDelaySeconds { get; set; } = 60;
}
