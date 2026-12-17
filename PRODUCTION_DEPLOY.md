# DeployManager — Production Deployment Guide (HestiaCP VPS)

## Architecture Summary

DeployManager runs as a **pnpm monorepo** with **3 isolated `systemd` services**:

1. `deploymgr-broker.service` _(root)_ — Local Unix socket (`/run/deploymgr/broker.sock`, `0660 root:deploymgr`) executing strictly allowlisted HestiaCP `v-*` CLI calls, atomic symlink switches, Blue-Green Node/NestJS systemd cutovers, and PHP-FPM/Nginx reloads.
2. `deploymgr-api.service` _(unprivileged `deploymgr`)_ — NestJS REST API, Auth/RBAC, GitHub Webhooks, SSE Live Log streaming, and static React dashboard bundle (`127.0.0.1:4000`).
3. `deploymgr-worker.service` _(unprivileged `deploymgr`)_ — Dedicated BullMQ background worker executing clones, memory-capped builds, health checks, and rollbacks without slowing down the API.

---

## Step 1 — Local Development (Windows / macOS)

```bash
# 1. Start local PostgreSQL 16 + Redis 7
docker compose -f docker-compose.dev.yml up -d

# 2. Copy environment template
cp .env.example .env

# 3. Install dependencies, push schema & seed local server
pnpm install
pnpm db:generate
pnpm --filter @deploymgr/api db:push
pnpm db:seed

# 4. Run API (with embedded worker + mock HestiaCP broker) + React UI
pnpm dev
```

Open `http://localhost:5173` → complete first-run Super Admin setup.

---

## Step 2 — Go Live on Your HestiaCP Ubuntu VPS

### 2.1 Create the Manager Domain in HestiaCP

In your HestiaCP panel (or via SSH):

```bash
v-add-web-domain admin deploy.yourdomain.com
v-add-letsencrypt-domain admin deploy.yourdomain.com
v-add-web-domain-ssl-force admin deploy.yourdomain.com
```

_(Ensure DNS `A` record for `deploy.yourdomain.com` points to your VPS IP before issuing SSL.)_

### 2.2 Upload / Clone Repository onto VPS

```bash
git clone <your-deploymanager-repo> /root/deploymanager
cd /root/deploymanager
```

### 2.3 Run the Automated Production Installer

```bash
sudo MANAGER_DOMAIN="deploy.yourdomain.com" HESTIA_USER="admin" bash infra/hestia/install.sh
```

### 2.4 Verify Production Services

```bash
systemctl status deploymgr-broker deploymgr-api deploymgr-worker
curl -s http://127.0.0.1:4000/api/health
```

Expected health output:

```json
{
  "status": "ok",
  "brokerMode": "unix",
  "checks": { "postgres": "up", "redis": "up", "broker": "up" }
}
```

### 2.5 First-Run Setup in Browser

1. Visit `https://deploy.yourdomain.com` and create your **Super Admin** account.
2. Open **Servers → Sync Inventory & Telemetry** to import existing HestiaCP domains and detect installed PHP/Node/pnpm/Composer versions.
3. Open **Settings → GitHub App** to link your organization's GitHub App (Webhook URL: `https://deploy.yourdomain.com/api/webhooks/github`), or use per-project **SSH Deploy Keys** directly from any Project workspace.
4. Add your team developers under **Settings → Team** (`OPERATOR`, `DEVELOPER`, `VIEWER`).

---

## Updating Production Later

```bash
cd /opt/deploymanager
git pull origin main
pnpm install --frozen-lockfile
pnpm --filter @deploymgr/api db:generate
pnpm build
pnpm --filter @deploymgr/api exec prisma db push
sudo systemctl restart deploymgr-broker deploymgr-api deploymgr-worker
```
