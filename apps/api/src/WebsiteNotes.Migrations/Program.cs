using System.Reflection;
using DbUp;

var cs = Environment.GetEnvironmentVariable("ConnectionStrings__Notes") ?? args.FirstOrDefault()
         ?? throw new InvalidOperationException("Connection string missing");
return Migrator.Run(cs) ? 0 : 1;

/// <summary>DbUp runner; public so the test project can run the same logic in-process.</summary>
public static class Migrator
{
    public static bool Run(string connectionString)
    {
        for (var i = 1; ; i++)
        {
            try { EnsureDatabase.For.PostgresqlDatabase(connectionString); break; }
            catch when (i < 10) { Thread.Sleep(2000); }
        }

        var result = DeployChanges.To.PostgresqlDatabase(connectionString)
            .WithScriptsEmbeddedInAssembly(Assembly.GetExecutingAssembly(), s => s.EndsWith(".sql"))
            .WithTransactionPerScript().LogToConsole().Build().PerformUpgrade();
        return result.Successful;
    }
}
