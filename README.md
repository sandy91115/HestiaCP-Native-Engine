# DeployManager — HestiaCP Multi-Stack Deployment Control Plane

**DeployManager** is a fast, privilege-separated, zero-downtime deployment and hosting control plane purpose-built for **HestiaCP Ubuntu/Debian VPS** servers. It enables engineering teams to connect domains to Git repositories across heterogeneous stacks (**HTML/CSS/JS, React/Vite, Next.js Static & SSR, Node.js, NestJS/TypeScript, PHP, and Laravel**), trigger automated webhook deployments, monitor real-time streaming build logs, and perform instant 1-click rollbacks without manual SSH access.

---
<img width="1920" height="890" alt="image" src="https://github.com/user-attachments/assets/2372dcbc-a411-499e-9a7a-720ed4c1f1a0" />

## Key Features

- **Universal Multi-Stack Auto-Detection:** Automatically detects and configures build & runtime pipelines for Static HTML, React/Vite SPAs, Next.js (Static Export & SSR), Node.js/TypeScript, NestJS, PHP/WordPress, and Laravel (plus monorepo subdirectories and custom command overrides).
- **Zero-Downtime Releases & 1-Click Rollback:**
  - **Static / PHP / Laravel:** Immutable `releases/<id>` directories with atomic `current` symlink switches, persistent `shared/` paths (`storage`, `.env`, `wp-content/uploads`), pre-adopt backup of unmanaged `public_html`, and PHP-FPM OPcache reload.
  - **Node.js / NestJS / Next.js SSR:** Dedicated internal loopback ports (`127.0.0.1:4100–4999`) managed by hardened per-app `systemd` units with **Blue-Green standby port cutover**, mandatory local health checks, and automatic live-traffic preservation on failure.
- **HestiaCP Upgrade-Safe Integration:** Never modifies Hestia-managed `nginx.conf` directly. Uses dedicated HestiaCP Nginx templates (`deploymgr-laravel`, `deploymgr-spa`, `deploymgr-proxy`) and per-domain `nginx.conf_deploymgr` / `nginx.ssl.conf_deploymgr` includes validated via `nginx -t` prior to reload.
- **Privilege-Separated Security Architecture:** Web API and BullMQ Workers run as an unprivileged system user (`deploymgr`). Only strictly schema-validated, allowlisted, shell-free (`execFile`) actions execute through a local Unix root socket broker (`/run/deploymgr/broker.sock`).
- **Dual Git Integrations:** Supports both **GitHub App** (organization repository picker, short-lived installation tokens, global HMAC-SHA256 webhooks) and **per-project ED25519 SSH Deploy Keys + per-project Webhooks** (works with any GitHub/GitLab/Bitbucket repository).
- **Sub-200ms Cached Dashboard & Real-Time SSE Logs:** PostgreSQL-backed inventory caching with composite indexes, BullMQ concurrency & per-project Redis mutex locking, and Redis Pub/Sub Server-Sent Events (SSE) terminal streaming.
- **Encrypted Secrets & Team RBAC:** AES-256-GCM encryption at rest for `.env` variables, GitHub App PEM keys, and SSH private keys with automatic secret redaction in build logs; role-based access control (`ADMIN`, `OPERATOR`, `DEVELOPER`, `VIEWER`) with `scrypt` password hashing, `HttpOnly` sessions, CSRF protection, and a full Audit Trail.

---

## Architecture

DeployManager is organized as a **pnpm monorepo** running as **3 lightweight isolated processes** in production:

```text
GitHub / Git Webhooks ──┐
                        ▼
React Dashboard ──► deploymgr-api (NestJS HTTP + SSE + Auth/RBAC)
                        │               │
                        ▼               ▼
                  PostgreSQL          Redis (BullMQ Queue + Pub/Sub)
                                        │
                                        ▼
                            deploymgr-worker (BullMQ Processor)
                                        │
                           Unix Socket RPC (Allowlisted)
                                        ▼
                            deploymgr-broker (Root HestiaCP Daemon)
                                        │
                                        ▼
                     HestiaCP CLI (v-*) · Nginx · PHP-FPM · systemd
```

### Monorepo Layout

```text
deployedManager/
├── packages/
│   └── shared/              # Shared TypeScript enums, Zod security validators, stack auto-detector, broker RPC protocol
├── apps/
│   ├── broker/              # Privileged Unix-socket root broker (strict allowlist, execFile-only, OOM-capped builds)
│   ├── api/                 # NestJS Control Plane API, BullMQ Worker, Prisma ORM, SSE Log Streamer, Crypto & RBAC
│   └── web/                 # React 19 + Vite + Tailwind CSS v4 Dashboard SPA
├── infra/
│   └── hestia/
│       ├── install.sh       # Automated Ubuntu + HestiaCP VPS production installer
│       ├── templates/       # Upgrade-safe HestiaCP Nginx templates (Laravel, SPA/Static, Node Proxy)
│       └── systemd/         # Hardened systemd units (broker, api, worker)
├── docker-compose.dev.yml   # Local PostgreSQL 16 (:5433) + Redis 7 (:6380) for dev/testing
├── PRODUCTION_DEPLOY.md     # Production VPS installation & operations runbook
└── pnpm-workspace.yaml
```

---

## Supported Client Tech Stacks

| Stack                       | Runtime                      | Cutover Strategy                | Key Features                                                                                                                                       |
| --------------------------- | ---------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HTML / CSS / JS**         | Nginx Static                 | Atomic `current` symlink        | Zero RAM overhead, instant rollback                                                                                                                |
| **React / Vite / SPA**      | Nginx Static                 | Atomic `current` symlink        | Auto `npm`/`pnpm` build (`dist/` / `build/`), SPA `try_files`                                                                                      |
| **Next.js (Static Export)** | Nginx Static                 | Atomic `current` symlink        | Detects `output: 'export'`, serves `out/`                                                                                                          |
| **Next.js (SSR)**           | Node `systemd` + Nginx Proxy | Blue-Green port swap            | `next start -H 127.0.0.1 -p $PORT`, health check                                                                                                   |
| **NestJS (TypeScript)**     | Node `systemd` + Nginx Proxy | Blue-Green port swap            | `nest build` → `dist/main.js`, `/health` verification                                                                                              |
| **Node.js / Express / TS**  | Node `systemd` + Nginx Proxy | Blue-Green port swap            | Auto `tsc`/build detection, auto-restart on crash                                                                                                  |
| **PHP / WordPress**         | Nginx + Hestia PHP-FPM       | Atomic symlink + PHP-FPM reload | PHP version selector, preserves `wp-content/uploads`                                                                                               |
| **Laravel**                 | Nginx + Hestia PHP-FPM       | Atomic symlink + PHP-FPM reload | Composer `--no-dev`, optional Vite build, shared `storage` & `.env`, `storage:link`, optional migrations, hardened Nginx blocking `.env`/`vendor/` |

---

## Database & Indexing Highlights

Schema defined in [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma) uses PostgreSQL with zero duplicate indexes and targeted composite indexes for every hot query:

- `projects(githubRepoFullName, branch, autoDeploy)` — `<1ms` index scan matching incoming GitHub push webhooks.
- `projects(serverId, domain)` & `projects(serverId, assignedPort)` — enforces domain uniqueness and collision-free internal port allocation per server.
- `deployments(projectId, status, createdAt DESC)` — fast active release and rollback target lookups.
- `deployments(status, createdAt DESC)` — instant dashboard capacity counters and recent deployment feeds.
- `deployments(githubDeliveryId)` — webhook delivery idempotency against retries.
- `deployment_logs(deploymentId, seq)` — ordered SSE log replay and pagination.
- `audit_logs(createdAt DESC)`, `(actorId, createdAt DESC)`, `(resourceType, resourceId, createdAt DESC)` — fast security audit filtering.

---

## Local Development Quick Start

### Prerequisites

- Node.js `>= 20.11` (tested on Node 22 & Node 24)
- `pnpm` `>= 10`
- Docker Desktop (for local PostgreSQL 16 + Redis 7)

### Setup & Run

```bash
# 1. Clone and configure local environment
cp .env.example .env

# 2. Start isolated local PostgreSQL (:5433) and Redis (:6380)
docker compose -f docker-compose.dev.yml up -d --wait

# 3. Install dependencies and generate Prisma Client
pnpm install
pnpm db:generate

# 4. Push schema and seed primary server
pnpm --filter @deploymgr/api db:push
pnpm db:seed

# 5. Start API (with embedded BullMQ worker + Mock HestiaCP Broker) and React Dashboard
pnpm dev
```

- **Dashboard:** `http://localhost:5173` (complete first-run Super Admin setup on first visit)
- **API Health Check:** `http://127.0.0.1:4000/api/health`

To stop local containers:

```bash
docker compose -f docker-compose.dev.yml down
```

---

## Production Deployment (HestiaCP VPS)

See [PRODUCTION_DEPLOY.md](PRODUCTION_DEPLOY.md) for the complete runbook. Quick install on an Ubuntu 22.04/24.04 HestiaCP VPS:

```bash
# 1. Create the manager domain with SSL in HestiaCP
v-add-web-domain admin deploy.yourdomain.com
v-add-letsencrypt-domain admin deploy.yourdomain.com
v-add-web-domain-ssl-force admin deploy.yourdomain.com

# 2. Run the idempotent production installer as root
sudo MANAGER_DOMAIN="deploy.yourdomain.com" HESTIA_USER="admin" bash infra/hestia/install.sh
```

The installer configures PostgreSQL, Redis, Node 22, `deploymgr` unprivileged user, `/etc/deploymgr/deploymgr.env` (with generated 256-bit AES master key), HestiaCP Nginx templates, reverse proxy with SSE buffering disabled, and starts `deploymgr-broker`, `deploymgr-api`, and `deploymgr-worker`.

---

## Scripts

| Command             | Description                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `pnpm dev`          | Run NestJS API (`tsc + node --watch`) and React Vite dev server in parallel                               |
| `pnpm dev:worker`   | Run standalone BullMQ worker in watch mode                                                                |
| `pnpm build`        | Build all packages (`shared` → `broker` → `api` → `web`)                                                  |
| `pnpm typecheck`    | Run strict TypeScript typechecking across all workspaces                                                  |
| `pnpm test`         | Run all Vitest unit test suites (stack detector, security validators, broker allowlist, crypto/redaction) |
| `pnpm format`       | Format entire repository with Prettier                                                                    |
| `pnpm format:check` | Verify Prettier formatting across all files                                                               |
| `pnpm db:generate`  | Generate Prisma Client from `apps/api/prisma/schema.prisma`                                               |
| `pnpm db:seed`      | Seed default local server record                                                                          |

---

## License

Private / Internal Infrastructure Platform.
