#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# DeployManager — Production Ubuntu / HestiaCP VPS Installer
# Usage: sudo MANAGER_DOMAIN="deploy.yourdomain.com" bash infra/hestia/install.sh
# ==============================================================================

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: Please run this installer as root (sudo bash infra/hestia/install.sh)."
  exit 1
fi

if [[ ! -d /usr/local/hestia ]]; then
  echo "ERROR: HestiaCP was not detected in /usr/local/hestia."
  exit 1
fi

INSTALL_DIR="${INSTALL_DIR:-/opt/deploymanager}"
MANAGER_DOMAIN="${MANAGER_DOMAIN:-deploy.yourdomain.com}"
HESTIA_USER="${HESTIA_USER:-admin}"
API_PORT="${API_PORT:-4000}"
SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

echo "==> [1/8] Installing system prerequisites (Node 22, pnpm, PostgreSQL, Redis)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl gnupg ca-certificates postgresql postgresql-contrib redis-server build-essential

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y -qq nodejs
fi

if ! command -v pnpm >/dev/null 2>&1; then
  npm install -g pnpm@10
fi

systemctl enable --now postgresql redis-server

echo "==> [2/8] Creating unprivileged deploymgr service account & build caches..."
if ! id -u deploymgr >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin deploymgr
fi
mkdir -p /etc/deploymgr /var/log/deploymgr /var/cache/deploymgr/{npm,pnpm,composer}
chown -R deploymgr:deploymgr /var/log/deploymgr
chmod 1777 /var/cache/deploymgr /var/cache/deploymgr/{npm,pnpm,composer}

echo "==> [3/8] Configuring PostgreSQL database & credentials..."
if [[ ! -f /etc/deploymgr/deploymgr.env ]]; then
  PG_PASS="$(openssl rand -hex 20)"
  MASTER_KEY="$(openssl rand -hex 32)"
  SESSION_SECRET="$(openssl rand -hex 32)"

  sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='deploymgr'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE USER deploymgr WITH PASSWORD '${PG_PASS}';"
  sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='deploymgr'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE DATABASE deploymgr OWNER deploymgr;"

  cat >/etc/deploymgr/deploymgr.env <<EOF
NODE_ENV=production
APP_NAME=DeployManager
APP_ORIGIN=https://${MANAGER_DOMAIN}
API_PORT=${API_PORT}
API_HOST=127.0.0.1
DATABASE_URL=postgresql://deploymgr:${PG_PASS}@127.0.0.1:5432/deploymgr?schema=public&connection_limit=20
REDIS_URL=redis://127.0.0.1:6379
MASTER_ENCRYPTION_KEY=${MASTER_KEY}
SESSION_SECRET=${SESSION_SECRET}
SESSION_TTL_HOURS=12
COOKIE_SECURE=true
BROKER_MODE=unix
BROKER_SOCKET_PATH=/run/deploymgr/broker.sock
DEPLOY_CONCURRENCY=2
DEPLOY_KEEP_RELEASES=3
DEPLOY_BUILD_MEMORY_MB=1536
DEPLOY_BUILD_TIMEOUT_MS=600000
DEPLOY_PORT_RANGE_START=4100
DEPLOY_PORT_RANGE_END=4999
WEB_DIST_DIR=../../web/dist
EOF
  chown root:deploymgr /etc/deploymgr/deploymgr.env
  chmod 0640 /etc/deploymgr/deploymgr.env
  echo "    Generated /etc/deploymgr/deploymgr.env with AES-256-GCM master key."
else
  echo "    Existing /etc/deploymgr/deploymgr.env preserved."
fi

echo "==> [4/8] Syncing source code to ${INSTALL_DIR}..."
mkdir -p "${INSTALL_DIR}"
if [[ "${SOURCE_DIR}" != "${INSTALL_DIR}" ]]; then
  rsync -a --delete --exclude 'node_modules' --exclude '.env' --exclude '.git' "${SOURCE_DIR}/" "${INSTALL_DIR}/"
fi

echo "==> [5/8] Installing dependencies, generating Prisma Client & building monorepo..."
cd "${INSTALL_DIR}"
pnpm install --no-frozen-lockfile
set -a
# shellcheck disable=SC1091
source /etc/deploymgr/deploymgr.env
set +a
pnpm --filter @deploymgr/api db:generate
pnpm build
pnpm --filter @deploymgr/api exec prisma db push
pnpm --filter @deploymgr/api db:seed
chown -R deploymgr:deploymgr "${INSTALL_DIR}"

echo "==> [6/8] Installing HestiaCP upgrade-safe Nginx templates..."
TPL_DIR="/usr/local/hestia/data/templates/web/nginx"
cp -f "${INSTALL_DIR}"/infra/hestia/templates/*.tpl "${TPL_DIR}/"
cp -f "${INSTALL_DIR}"/infra/hestia/templates/*.stpl "${TPL_DIR}/"
cp -f "${INSTALL_DIR}/infra/hestia/templates/deploymgr-spa.tpl" "${TPL_DIR}/deploymgr-static.tpl"
cp -f "${INSTALL_DIR}/infra/hestia/templates/deploymgr-spa.stpl" "${TPL_DIR}/deploymgr-static.stpl"
if [[ -d "${TPL_DIR}/php-fpm" ]]; then
  cp -f "${INSTALL_DIR}"/infra/hestia/templates/*.tpl "${TPL_DIR}/php-fpm/"
  cp -f "${INSTALL_DIR}"/infra/hestia/templates/*.stpl "${TPL_DIR}/php-fpm/"
  cp -f "${INSTALL_DIR}/infra/hestia/templates/deploymgr-spa.tpl" "${TPL_DIR}/php-fpm/deploymgr-static.tpl"
  cp -f "${INSTALL_DIR}/infra/hestia/templates/deploymgr-spa.stpl" "${TPL_DIR}/php-fpm/deploymgr-static.stpl"
fi

echo "==> [7/8] Installing and starting hardened systemd services..."
cp -f "${INSTALL_DIR}"/infra/hestia/systemd/deploymgr-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable deploymgr-broker.service deploymgr-api.service deploymgr-worker.service
systemctl restart deploymgr-broker.service
sleep 1
systemctl restart deploymgr-api.service deploymgr-worker.service

echo "==> [8/8] Configuring HestiaCP reverse proxy include for ${MANAGER_DOMAIN}..."
CONF_DIR="/home/${HESTIA_USER}/conf/web/${MANAGER_DOMAIN}"
if [[ -d "${CONF_DIR}" ]]; then
  # Switch domain to deploymgr-proxy template first so Hestia's default location / does not conflict
  /usr/local/hestia/bin/v-change-web-domain-proxy-tpl "${HESTIA_USER}" "${MANAGER_DOMAIN}" deploymgr-proxy no >/dev/null 2>&1 || \
    /usr/local/hestia/bin/v-change-web-domain-tpl "${HESTIA_USER}" "${MANAGER_DOMAIN}" deploymgr-proxy no >/dev/null 2>&1 || true

  PROXY_CONF="location / {
    proxy_pass http://127.0.0.1:${API_PORT};
    proxy_http_version 1.1;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection \"upgrade\";
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 3600s;
}
"
  printf '%s' "${PROXY_CONF}" >"${CONF_DIR}/nginx.conf_deploymgr_panel"
  printf '%s' "${PROXY_CONF}" >"${CONF_DIR}/nginx.ssl.conf_deploymgr_panel"
  nginx -t && systemctl reload nginx
  echo "    Configured reverse proxy for https://${MANAGER_DOMAIN} -> 127.0.0.1:${API_PORT}"
else
  echo "    NOTE: Create domain ${MANAGER_DOMAIN} in HestiaCP under user '${HESTIA_USER}' with Let's Encrypt SSL, then re-run installer or copy the reverse proxy snippet from PRODUCTION_DEPLOY.md."
fi

echo ""
echo "========================================================================"
echo " DeployManager installed successfully!"
echo " API Health:  curl -s http://127.0.0.1:${API_PORT}/api/health"
echo " Panel URL:   https://${MANAGER_DOMAIN}"
echo " Services:    systemctl status deploymgr-broker deploymgr-api deploymgr-worker"
echo "========================================================================"
