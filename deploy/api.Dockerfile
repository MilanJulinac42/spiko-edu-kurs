# Spiko Edu API (apps/api) — Bun + Elysia.
# Build context = repo root (zbog @spiko/shared workspace zavisnosti).
FROM oven/bun:1.3

WORKDIR /app

# .dockerignore izbacuje node_modules, .next i .env fajlove — tajne NE ulaze u image.
COPY . .
RUN bun install

WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=4000
EXPOSE 4000

# Na svakom startu: primeni nove migracije (idempotentno), pa pokreni server.
CMD ["sh", "-c", "bun run src/db/migrate.ts && exec bun run src/index.ts"]
