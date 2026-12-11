using Dapper;
using FastEndpoints;
using Npgsql;

namespace WebsiteNotes.Api.Features.Health;

public sealed class HealthResponse
{
    public string Status { get; set; } = "ok";
    public string Db { get; set; } = "ok";
    public string Version { get; set; } = "0.1.0";
    public DateTime ServerTime { get; set; }
}

public sealed class HealthEndpoint(NpgsqlDataSource ds) : EndpointWithoutRequest<HealthResponse>
{
    public override void Configure()
    {
        Get("health");
        AllowAnonymous();
    }

    public override async Task HandleAsync(CancellationToken ct)
    {
        var res = new HealthResponse { ServerTime = DateTime.UtcNow };
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(2));
            await using var c = await ds.OpenConnectionAsync(timeout.Token);
            await c.ExecuteScalarAsync<int>(new CommandDefinition("SELECT 1", cancellationToken: timeout.Token));
        }
        catch (Exception) when (!ct.IsCancellationRequested)
        {
            res.Status = "degraded";
            res.Db = "error";
            await Send.ResponseAsync(res, 503, ct);
            return;
        }
        await Send.OkAsync(res, ct);
    }
}
