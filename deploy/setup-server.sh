#!/usr/bin/env bash
# Jednokratna priprema Hetzner servera (Ubuntu 24.04). Pokreni kao root:
#   curl -fsSL https://raw.githubusercontent.com/MilanJulinac42/spiko-edu-kurs/main/deploy/setup-server.sh | bash
# ili: scp deploy/setup-server.sh root@<IP>:~ && ssh root@<IP> bash setup-server.sh
set -euo pipefail

REPO_URL="https://github.com/MilanJulinac42/spiko-edu-kurs.git"
APP_DIR="/opt/spikoedu"
DEPLOY_USER="deploy"

echo "==> Sistemski paketi"
apt-get update -y
apt-get install -y ca-certificates curl git ufw

echo "==> Docker (zvanični install skript)"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi

echo "==> Firewall: samo SSH + HTTP/HTTPS"
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> Swap 2GB (Next build ume da pojede RAM na manjim serverima)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Deploy korisnik ($DEPLOY_USER) sa pristupom Docker-u"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" "$DEPLOY_USER"
fi
usermod -aG docker "$DEPLOY_USER"
mkdir -p "/home/$DEPLOY_USER/.ssh"
# Root-ovi autorizovani ključevi važe i za deploy korisnika (dodaj GitHub Actions ključ posle)
[ -f /root/.ssh/authorized_keys ] && cp -n /root/.ssh/authorized_keys "/home/$DEPLOY_USER/.ssh/authorized_keys" || true
chown -R "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
chmod 700 "/home/$DEPLOY_USER/.ssh"

echo "==> Kod u $APP_DIR"
if [ ! -d "$APP_DIR/.git" ]; then
  git clone "$REPO_URL" "$APP_DIR"
fi
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$APP_DIR"

echo
echo "Gotovo. Sledeće:"
echo "  1) cp $APP_DIR/deploy/.env.example $APP_DIR/deploy/.env && nano $APP_DIR/deploy/.env"
echo "  2) cd $APP_DIR && docker compose -f deploy/docker-compose.yml up -d --build"
