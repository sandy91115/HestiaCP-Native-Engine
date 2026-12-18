import * as dns from 'node:dns/promises';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  type HestiaDomainInfo,
  type HestiaTemplate,
  isPathStrictlyInside,
} from '@deploymgr/shared';
import { execFileSafe } from './exec';

const HESTIA_BIN = '/usr/local/hestia/bin';

async function runHestiaCmd(cmd: string, args: string[], timeoutMs = 120_000): Promise<string> {
  const binPath = path.posix.join(HESTIA_BIN, cmd);
  const res = await execFileSafe(binPath, args, { timeoutMs });
  if (res.exitCode !== 0) {
    throw new Error(`HestiaCP ${cmd} failed (exit ${res.exitCode}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

export async function listHestiaUsers(): Promise<string[]> {
  const raw = await runHestiaCmd('v-list-users', ['json']);
  const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
  return Object.keys(parsed);
}

export async function listHestiaDomains(): Promise<HestiaDomainInfo[]> {
  const users = await listHestiaUsers();
  const domains: HestiaDomainInfo[] = [];

  for (const hestiaUser of users) {
    const raw = await runHestiaCmd('v-list-web-domains', [hestiaUser, 'json']);
    const parsed = JSON.parse(raw || '{}') as Record<string, Record<string, string>>;

    for (const [domain, meta] of Object.entries(parsed)) {
      const publicHtml = `/home/${hestiaUser}/web/${domain}/public_html`;
      let hasExistingContent = false;
      try {
        const entries = await fs.readdir(publicHtml);
        hasExistingContent = entries.length > 0;
      } catch {
        hasExistingContent = false;
      }

      domains.push({
        domain,
        hestiaUser,
        ip: meta['IP'] ?? '',
        sslEnabled: meta['SSL'] === 'yes',
        sslForce: meta['SSL_FORCE'] === 'yes',
        webTemplate: meta['TPL'] ?? 'default',
        backendTemplate: meta['BACKEND'] ?? 'default',
        proxyTemplate: meta['PROXY'] ?? 'default',
        diskUsageMb: Number.parseInt(meta['U_DISK'] ?? '0', 10) || 0,
        suspended: meta['SUSPENDED'] === 'yes',
        hasExistingContent,
      });
    }
  }

  return domains;
}

export async function provisionHestiaDomain(params: {
  hestiaUser: string;
  domain: string;
  enableSsl: boolean;
  phpVersion?: string;
}): Promise<{ created: boolean; sslEnabled: boolean }> {
  const { hestiaUser, domain, enableSsl, phpVersion } = params;
  await runHestiaCmd('v-add-web-domain', [hestiaUser, domain]);

  if (phpVersion) {
    const backendTpl = `PHP-${phpVersion.replace('.', '_')}`;
    await runHestiaCmd('v-change-web-domain-backend-tpl', [hestiaUser, domain, backendTpl]).catch(
      () => undefined,
    );
  }

  let sslEnabled = false;
  if (enableSsl) {
    try {
      await runHestiaCmd('v-add-letsencrypt-domain', [hestiaUser, domain], 180_000);
      await runHestiaCmd('v-add-web-domain-ssl-force', [hestiaUser, domain]).catch(() => undefined);
      sslEnabled = true;
    } catch {
      sslEnabled = false;
    }
  }

  return { created: true, sslEnabled };
}

export async function enableHestiaSsl(hestiaUser: string, domain: string): Promise<void> {
  await runHestiaCmd('v-add-letsencrypt-domain', [hestiaUser, domain], 180_000);
  await runHestiaCmd('v-add-web-domain-ssl-force', [hestiaUser, domain]).catch(() => undefined);
}

export async function applyHestiaWebTemplate(
  hestiaUser: string,
  domain: string,
  template: HestiaTemplate,
): Promise<void> {
  const nginxTplDir = '/usr/local/hestia/data/templates/web/nginx';
  let resolvedTemplate: string = template;
  const tplFile = path.posix.join(nginxTplDir, `${template}.tpl`);
  try {
    await fs.access(tplFile);
  } catch {
    // Fall back to Hestia's built-in "default" template for plain PHP so static templates don't stick
    if (template === 'deploymgr-php') {
      resolvedTemplate = 'default';
    } else {
      return;
    }
  }

  // Try proxy template first (Nginx+Apache hybrid), fall back to pure Nginx web template
  const resProxy = await execFileSafe(
    path.posix.join(HESTIA_BIN, 'v-change-web-domain-proxy-tpl'),
    [hestiaUser, domain, resolvedTemplate, 'yes'],
  );
  if (resProxy.exitCode !== 0) {
    await runHestiaCmd('v-change-web-domain-tpl', [
      hestiaUser,
      domain,
      resolvedTemplate,
      'yes',
    ]).catch(() => undefined);
  }
}

/**
 * Writes Hestia-upgrade-safe per-domain Nginx include files pointing to an internal Node/NestJS/Next port.
 * Tests Nginx configuration before reload and automatically reverts on syntax error.
 */
export async function writeNodeProxyInclude(
  hestiaUser: string,
  domain: string,
  port: number,
): Promise<void> {
  const confDir = `/home/${hestiaUser}/conf/web/${domain}`;
  const httpInclude = path.posix.join(confDir, 'nginx.conf_deploymgr');
  const sslInclude = path.posix.join(confDir, 'nginx.ssl.conf_deploymgr');

  if (!isPathStrictlyInside(`/home/${hestiaUser}/conf/web`, confDir)) {
    throw new Error('Refused Nginx include path outside Hestia conf directory');
  }

  const snippet = [
    '# Managed by DeployManager — do not edit manually',
    'location / {',
    `    proxy_pass http://127.0.0.1:${port};`,
    '    proxy_http_version 1.1;',
    '    proxy_set_header Upgrade $http_upgrade;',
    '    proxy_set_header Connection "upgrade";',
    '    proxy_set_header Host $host;',
    '    proxy_set_header X-Real-IP $remote_addr;',
    '    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;',
    '    proxy_set_header X-Forwarded-Proto $scheme;',
    '    proxy_read_timeout 120s;',
    '    proxy_connect_timeout 15s;',
    '}',
    '',
  ].join('\n');

  const prevHttp = await fs.readFile(httpInclude, 'utf8').catch(() => null);
  const prevSsl = await fs.readFile(sslInclude, 'utf8').catch(() => null);

  await fs.mkdir(confDir, { recursive: true });
  await fs.writeFile(httpInclude, snippet, { mode: 0o644 });
  await fs.writeFile(sslInclude, snippet, { mode: 0o644 });

  const testRes = await execFileSafe('nginx', ['-t']);
  if (testRes.exitCode !== 0) {
    // Rollback Nginx includes immediately so live server stays healthy
    if (prevHttp !== null) await fs.writeFile(httpInclude, prevHttp, { mode: 0o644 });
    else await fs.unlink(httpInclude).catch(() => undefined);

    if (prevSsl !== null) await fs.writeFile(sslInclude, prevSsl, { mode: 0o644 });
    else await fs.unlink(sslInclude).catch(() => undefined);

    throw new Error(`Nginx configuration test failed: ${testRes.stderr}`);
  }

  const reloadRes = await execFileSafe('systemctl', ['reload', 'nginx']);
  if (reloadRes.exitCode !== 0) {
    throw new Error(`Nginx reload failed: ${reloadRes.stderr}`);
  }
}

/**
 * Ensures HestiaCP PHP-FPM pool configs for a domain include its `deploymgr` directory in
 * `open_basedir`, allowing atomic symlinked releases (Laravel vendor/, storage/, .env) to boot.
 * Returns the list of PHP versions whose pool files exist for this domain.
 */
export async function ensurePhpFpmOpenBasedir(
  hestiaUser: string,
  domain: string,
): Promise<{ updatedVersions: string[]; activeVersions: string[] }> {
  const deployBase = `/home/${hestiaUser}/web/${domain}/deploymgr`;
  const updatedVersions: string[] = [];
  const activeVersions: string[] = [];

  let phpDirs: string[] = [];
  try {
    phpDirs = await fs.readdir('/etc/php');
  } catch {
    return { updatedVersions, activeVersions };
  }

  for (const ver of phpDirs) {
    if (!/^\d+\.\d+$/.test(ver)) continue;
    const poolFile = path.posix.join('/etc/php', ver, 'fpm', 'pool.d', `${domain}.conf`);
    let content: string;
    try {
      content = await fs.readFile(poolFile, 'utf8');
    } catch {
      continue;
    }

    activeVersions.push(ver);

    const updated = content.replace(
      /^(php_admin_value\[open_basedir\]\s*=\s*)(.+)$/gm,
      (fullLine, prefix: string, pathsStr: string) => {
        const trimmed = pathsStr.trim();
        const isQuoted =
          (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
          (trimmed.startsWith("'") && trimmed.endsWith("'"));
        const quote = isQuoted ? trimmed[0] : '';
        const inner = isQuoted ? trimmed.slice(1, -1) : trimmed;
        if (inner === 'none' || inner.split(':').includes(deployBase)) {
          return fullLine;
        }
        return `${prefix}${quote}${inner}:${deployBase}${quote}`;
      },
    );

    if (updated !== content) {
      await fs.writeFile(poolFile, updated, { mode: 0o644 });
      updatedVersions.push(ver);
    }
  }

  return { updatedVersions, activeVersions };
}

export async function reloadPhpFpm(
  phpVersion: string | null,
  extraVersions: string[] = [],
): Promise<void> {
  const versions = new Set<string>(extraVersions);
  if (phpVersion) versions.add(phpVersion);
  if (versions.size === 0) {
    for (const ver of ['8.4', '8.3', '8.2', '8.1']) versions.add(ver);
  }
  for (const ver of versions) {
    await execFileSafe('systemctl', ['reload', `php${ver}-fpm`]).catch(() => undefined);
  }
}

export async function checkDomainDns(domain: string): Promise<{
  domain: string;
  resolvedIpv4: string[];
  serverIpv4: string[];
  pointsToServer: boolean;
}> {
  let resolvedIpv4: string[] = [];
  try {
    resolvedIpv4 = await dns.resolve4(domain);
  } catch {
    resolvedIpv4 = [];
  }

  const serverIpv4: string[] = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const addr of entries ?? []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        serverIpv4.push(addr.address);
      }
    }
  }

  const pointsToServer = resolvedIpv4.some((ip) => serverIpv4.includes(ip));
  return { domain, resolvedIpv4, serverIpv4, pointsToServer };
}
