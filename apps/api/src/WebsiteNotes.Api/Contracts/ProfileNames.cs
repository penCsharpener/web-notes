using System.Text.RegularExpressions;

namespace WebsiteNotes.Api.Contracts;

/// <summary>Profile name rule: same character set as tags, 1..50 characters.</summary>
public static partial class ProfileNames
{
    public const string Default = "default";
    public const int MaxLength = 50;
    public const string Rule = "lowercase letters, digits, _ and - only, 1..50 characters";

    // \z instead of $: .NET's $ also matches before a trailing "\n".
    [GeneratedRegex(@"^[\p{Ll}\p{Lo}\p{N}_-]+\z")] private static partial Regex ProfileRx();

    public static bool IsValid(string? name) =>
        !string.IsNullOrEmpty(name) && name.Length <= MaxLength && ProfileRx().IsMatch(name);
}
