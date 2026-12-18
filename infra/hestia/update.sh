#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# DeployManager — Safe Production Update Script (Idempotent, Zero-Secret-Loss)
# Invoked automatically by GitHub Actions (.github/workflows/deploy.yml)
# or manually via: sudo bash /opt/deploymanager/infra/hestia/update.sh
# ==============================================================================

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${HOME:-/root}/.local/share/pnpm:${PATH:-}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "ERROR: update.sh must be run as root."
  exit 1
fi

INSTALL_DIR="${INSTALL_DIR:-/opt/deploymanager}"
ENV_FILE="/etc/deploymgr/deploymgr.env"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Run infra/hestia/install.sh first for initial setup."
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "ERROR: pnpm not found in PATH (${PATH})."
  exit 1
fi

cd "${INSTALL_DIR}"

echo "==> [1/6] Loading production environment from ${ENV_FILE}..."
set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

API_PORT="${API_PORT:-4000}"

echo "==> [2/6] Installing workspace dependencies & generating Prisma Client..."
pnpm install --frozen-lockfile || pnpm install --no-frozen-lockfile
pnpm --filter @deploymgr/api db:generate

echo "==> [3/6] Building all packages (shared, broker, api, web)..."
pnpm build

echo "==> [4/6] Syncing PostgreSQL schema & indexes..."
pnpm --filter @deploymgr/api exec prisma db push
chown -R deploymgr:deploymgr "${INSTALL_DIR}"
mkdir -p /var/cache/deploymgr && chmod 1777 /var/cache/deploymgr

echo "==> [5/6] Syncing HestiaCP templates & systemd units..."
TPL_DIR="/usr/local/hestia/data/templates/web/nginx"
if [[ -d "${TPL_DIR}" ]]; then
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
fi

cp -f "${INSTALL_DIR}"/infra/hestia/systemd/deploymgr-*.service /etc/systemd/system/
systemctl daemon-reload
systemctl restart deploymgr-broker.service
sleep 1
systemctl restart deploymgr-api.service deploymgr-worker.service

echo "==> [6/6] Verifying systemd services & live API health on http://127.0.0.1:${API_PORT}/api/health..."
HEALTH_OK=0
for _ in $(seq 1 25); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/api/health" | grep -q '"status":"ok"'; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [[ "${HEALTH_OK}" -ne 1 ]]; then
  echo "ERROR: DeployManager API failed health verification after restart!"
  journalctl -u deploymgr-broker.service -u deploymgr-api.service -u deploymgr-worker.service -n 50 --no-pager || true
  exit 1
fi

for svc in deploymgr-broker.service deploymgr-api.service deploymgr-worker.service; do
  if ! systemctl is-active --quiet "${svc}"; then
    echo "ERROR: ${svc} is not active after restart!"
    journalctl -u "${svc}" -n 40 --no-pager || true
    exit 1
  fi
done

echo "==> Production update completed cleanly! (${APP_ORIGIN:-http://127.0.0.1:${API_PORT}})"
curl -fsS "http://127.0.0.1:${API_PORT}/api/health"
echo ""
