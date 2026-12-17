import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import type { ServerTelemetry } from '@deploymgr/shared';
import { execFileSafe } from './exec';

async function getCommandVersion(bin: string, args: string[]): Promise<string | null> {
  const res = await execFileSafe(bin, args, { timeoutMs: 5000 });
  if (res.exitCode !== 0) return null;
  const line = (res.stdout || res.stderr).trim().split(/\r?\n/)[0] ?? '';
  return line || null;
}

async function getServiceState(unit: string): Promise<'active' | 'inactive' | 'unknown'> {
  const res = await execFileSafe('systemctl', ['is-active', unit], { timeoutMs: 3000 });
  const out = res.stdout.trim();
  if (out === 'active') return 'active';
  if (out === 'inactive' || out === 'failed' || out === 'dead') return 'inactive';
  return 'unknown';
}

async function detectPhpVersions(): Promise<string[]> {
  const candidates = ['8.4', '8.3', '8.2', '8.1', '8.0', '7.4'];
  const found: string[] = [];
  for (const v of candidates) {
    const res = await execFileSafe(`php${v}`, ['-v'], { timeoutMs: 3000 });
    if (res.exitCode === 0) found.push(v);
  }
  return found;
}

async function getOsPrettyName(): Promise<string> {
  try {
    const content = await fs.readFile('/etc/os-release', 'utf8');
    const match = content.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
    if (match?.[1]) return match[1];
  } catch {
    // ignore
  }
  return `${os.type()} ${os.release()}`;
}

async function getHestiaVersion(): Promise<string> {
  try {
    const conf = await fs.readFile('/usr/local/hestia/conf/hestia.conf', 'utf8');
    const match = conf.match(/^VERSION='?([^'\n]+)'?/m);
    if (match?.[1]) return match[1];
  } catch {
    // ignore
  }
  return 'unknown';
}

async function getDiskStatsMb(): Promise<{ totalMb: number; freeMb: number; usagePct: number }> {
  const res = await execFileSafe('df', ['-BM', '--output=size,avail,pcent', '/home'], {
    timeoutMs: 5000,
  });
  if (res.exitCode === 0) {
    const lines = res.stdout.trim().split(/\r?\n/);
    const row = lines[lines.length - 1]?.trim().split(/\s+/);
    if (row && row.length >= 3) {
      const totalMb = Number.parseInt(row[0]!.replace(/\D/g, ''), 10) || 0;
      const freeMb = Number.parseInt(row[1]!.replace(/\D/g, ''), 10) || 0;
      const usagePct = Number.parseInt(row[2]!.replace(/\D/g, ''), 10) || 0;
      return { totalMb, freeMb, usagePct };
    }
  }
  return { totalMb: 0, freeMb: 0, usagePct: 0 };
}

export async function collectServerTelemetry(): Promise<ServerTelemetry> {
  const [
    osName,
    hestiaVersion,
    disk,
    phpVersions,
    nodeVersion,
    npmVersion,
    pnpmVersion,
    composerVersion,
    gitVersion,
    pythonVersion,
    nginx,
    apache2,
    mariadb,
    postgresql,
    redisServer,
    hestia,
  ] = await Promise.all([
    getOsPrettyName(),
    getHestiaVersion(),
    getDiskStatsMb(),
    detectPhpVersions(),
    getCommandVersion('node', ['-v']),
    getCommandVersion('npm', ['-v']),
    getCommandVersion('pnpm', ['-v']),
    getCommandVersion('composer', ['--version']),
    getCommandVersion('git', ['--version']),
    getCommandVersion('python3', ['--version']),
    getServiceState('nginx'),
    getServiceState('apache2'),
    getServiceState('mariadb'),
    getServiceState('postgresql'),
    getServiceState('redis-server'),
    getServiceState('hestia'),
  ]);

  const [load1 = 0, load5 = 0, load15 = 0] = os.loadavg();

  return {
    hostname: os.hostname(),
    osName,
    hestiaVersion,
    cpuCores: os.cpus().length,
    loadAvg1m: Number(load1.toFixed(2)),
    loadAvg5m: Number(load5.toFixed(2)),
    loadAvg15m: Number(load15.toFixed(2)),
    memoryTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
    memoryFreeMb: Math.round(os.freemem() / (1024 * 1024)),
    diskTotalMb: disk.totalMb,
    diskFreeMb: disk.freeMb,
    diskUsagePercent: disk.usagePct,
    uptimeSeconds: Math.floor(os.uptime()),
    runtimes: {
      phpVersions,
      nodeVersion,
      npmVersion,
      pnpmVersion,
      composerVersion,
      gitVersion,
      pythonVersion,
    },
    services: {
      nginx,
      apache2,
      mariadb,
      postgresql,
      'redis-server': redisServer,
      hestia,
    },
  };
}
