using Microsoft.AspNetCore.Cors.Infrastructure;

namespace WebsiteNotes.Api.Infrastructure;

public static class CorsPolicy
{
    private static readonly string[] ExtensionSchemes = ["chrome-extension", "moz-extension", "safari-web-extension"];

    public static Action<CorsPolicyBuilder> Build(IConfiguration config)
    {
        var allowed = (config["Cors:AllowedOrigins"] ?? "")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var any = allowed.Contains("*");
        var set = new HashSet<string>(allowed.Select(o => o.TrimEnd('/')), StringComparer.OrdinalIgnoreCase);

        return p => p
            .SetIsOriginAllowed(origin =>
            {
                if (any) return true;
                if (Uri.TryCreate(origin, UriKind.Absolute, out var uri) &&
                    ExtensionSchemes.Contains(uri.Scheme, StringComparer.OrdinalIgnoreCase)) return true;
                return set.Contains(origin.TrimEnd('/'));
            })
            .AllowAnyMethod()
            .WithHeaders("Content-Type", "X-User-Id", "X-Device-Id", "X-Client-Version")
            .SetPreflightMaxAge(TimeSpan.FromMinutes(10));
    }
}
