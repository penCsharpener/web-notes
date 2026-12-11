# syntax=docker/dockerfile:1.7
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props WebsiteNotes.slnx ./
COPY src/WebsiteNotes.Api/WebsiteNotes.Api.csproj src/WebsiteNotes.Api/
COPY src/WebsiteNotes.Migrations/WebsiteNotes.Migrations.csproj src/WebsiteNotes.Migrations/
RUN dotnet restore src/WebsiteNotes.Api/WebsiteNotes.Api.csproj \
 && dotnet restore src/WebsiteNotes.Migrations/WebsiteNotes.Migrations.csproj
COPY src ./src
RUN dotnet publish src/WebsiteNotes.Api -c Release -o /out/api --no-restore /p:UseAppHost=false \
 && dotnet publish src/WebsiteNotes.Migrations -c Release -o /out/migrator --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/runtime:11.0-alpine AS migrator
WORKDIR /app
COPY --from=build /out/migrator .
USER $APP_UID
ENTRYPOINT ["dotnet", "WebsiteNotes.Migrations.dll"]

FROM mcr.microsoft.com/dotnet/aspnet:11.0-alpine AS api
WORKDIR /app
COPY --from=build /out/api .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "WebsiteNotes.Api.dll"]
