#!/usr/bin/env bash
# Povuci nove image-e sa GHCR i restartuj samo izmenjene servise.
# Pokreće ga systemd timer (spiko-update.timer) na svaka 2 min; može i ručno.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/spikoedu}"
BRANCH="${DEPLOY_BRANCH:-main}"
cd "$APP_DIR"

# Compose fajl i Caddyfile dolaze iz git-a
git fetch -q origin "$BRANCH"
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$BRANCH")" ]; then
  git reset -q --hard "origin/$BRANCH"
  echo "[update] git -> $(git rev-parse --short HEAD)"
fi

COMPOSE="docker compose -f deploy/docker-compose.yml"
$COMPOSE pull -q
# up -d menja samo kontejnere čiji se image ili konfiguracija promenili
$COMPOSE up -d --remove-orphans 2>&1 | grep -vE 'Running|Up-to-date' || true
docker image prune -f >/dev/null
