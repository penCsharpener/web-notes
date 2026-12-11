# Build context = repo root (docker build -f apps/reader/Dockerfile .)
FROM oven/bun:1.4 AS deps
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json biome.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/extension/package.json apps/extension/
COPY apps/reader/package.json apps/reader/
RUN bun install --frozen-lockfile

FROM deps AS build
COPY packages/shared packages/shared
COPY apps/reader apps/reader
WORKDIR /repo/apps/reader
RUN bun run typecheck && bun run build

FROM nginxinc/nginx-unprivileged:stable-alpine AS runtime
# API_UPSTREAM (e.g. http://api:8080) is substituted into the template at container start.
ENV API_UPSTREAM=http://api:8080
COPY apps/reader/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/reader/dist /usr/share/nginx/html
EXPOSE 8080
