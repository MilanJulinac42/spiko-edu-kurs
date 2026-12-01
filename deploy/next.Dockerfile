# Next.js aplikacija iz monorepo-a (apps/web ili apps/admin) — standalone build.
# Build context = repo root. Primer: --build-arg APP=web
ARG APP=web

FROM node:22-alpine AS build
ARG APP
WORKDIR /repo

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci --legacy-peer-deps --no-audit --no-fund

COPY . .

# NEXT_PUBLIC_* se ugrađuju u JS bundle u trenutku build-a
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_WEB_URL
ARG NEXT_PUBLIC_BUNNY_LIBRARY_ID
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_WEB_URL=$NEXT_PUBLIC_WEB_URL \
    NEXT_PUBLIC_BUNNY_LIBRARY_ID=$NEXT_PUBLIC_BUNNY_LIBRARY_ID \
    NEXT_TELEMETRY_DISABLED=1

RUN npm --workspace apps/$APP run build

FROM node:22-alpine AS runtime
ARG APP
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0

RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /repo/apps/$APP/.next/standalone ./
COPY --from=build --chown=app:app /repo/apps/$APP/.next/static ./apps/$APP/.next/static
COPY --from=build --chown=app:app /repo/apps/$APP/public ./apps/$APP/public

USER app
EXPOSE 3000
ENV APP_DIR=apps/$APP
CMD ["sh", "-c", "exec node $APP_DIR/server.js"]
