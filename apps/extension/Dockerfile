FROM oven/bun:1.4 AS deps
WORKDIR /repo
COPY package.json bun.lock bunfig.toml tsconfig.base.json biome.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/extension/package.json apps/extension/
COPY apps/reader/package.json apps/reader/
RUN bun install --frozen-lockfile

FROM deps AS build
ARG TARGET=chrome
ENV TARGET=$TARGET
ENV OUT_DIR=/repo/apps/extension/dist
COPY packages/shared packages/shared
COPY apps/extension apps/extension
WORKDIR /repo/apps/extension
RUN bun run typecheck && bun run build

FROM busybox:1.37 AS artifact
COPY --from=build /repo/apps/extension/dist /dist
CMD ["sh", "-c", "rm -rf /out/* /out/.[!.]* 2>/dev/null; cp -r /dist/. /out/ && echo 'Extension written to ./dist/extension'"]
