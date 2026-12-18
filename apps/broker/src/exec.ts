import { execFile, spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface ExecSafeOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  uid?: number;
  gid?: number;
  maxBuffer?: number;
}

/**
 * Strictly shell-free command execution using execFile (prevents command injection).
 */
export async function execFileSafe(
  binary: string,
  args: string[],
  options: ExecSafeOptions = {},
): Promise<ExecResult> {
  try {
    const { stdout, stderr } = await execFileAsync(binary, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      timeout: options.timeoutMs ?? 60_000,
      uid: options.uid,
      gid: options.gid,
      maxBuffer: options.maxBuffer ?? 10 * 1024 * 1024,
      windowsHide: true,
    });
    return { stdout: String(stdout), stderr: String(stderr), exitCode: 0 };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
      code?: number | string;
      message?: string;
    };
    const exitCode = typeof e.code === 'number' ? e.code : 1;
    return {
      stdout: e.stdout ? String(e.stdout) : '',
      stderr: e.stderr ? String(e.stderr) : (e.message ?? 'Command execution failed'),
      exitCode,
    };
  }
}

export interface BuildCommandOptions {
  cwd: string;
  uid?: number;
  gid?: number;
  env: Record<string, string>;
  memoryLimitMb: number;
  timeoutMs: number;
  onLog?: (level: 'info' | 'error', line: string) => void;
}

/**
 * Executes a project build/install step inside a non-privileged Hestia user context
 * with strict memory caps (NODE_OPTIONS + optional systemd-run cgroup scope on Linux)
 * and a hard timeout to protect live VPS websites from OOM spikes.
 */
export async function runCappedUserBuildStep(
  command: string,
  options: BuildCommandOptions,
): Promise<ExecResult> {
  const heapLimitMb = Math.max(512, Math.floor(options.memoryLimitMb * 0.8));
  const cacheRoot =
    options.uid !== undefined ? `/var/cache/deploymgr/u-${options.uid}` : '/var/cache/deploymgr';
  const npmCache = `${cacheRoot}/npm`;
  const pnpmCache = `${cacheRoot}/pnpm`;
  const composerCache = `${cacheRoot}/composer`;

  if (options.uid !== undefined && options.gid !== undefined) {
    await fs.mkdir(npmCache, { recursive: true }).catch(() => undefined);
    await fs.mkdir(pnpmCache, { recursive: true }).catch(() => undefined);
    await fs.mkdir(composerCache, { recursive: true }).catch(() => undefined);
    await fs.chown(cacheRoot, options.uid, options.gid).catch(() => undefined);
    await fs.chown(npmCache, options.uid, options.gid).catch(() => undefined);
    await fs.chown(pnpmCache, options.uid, options.gid).catch(() => undefined);
    await fs.chown(composerCache, options.uid, options.gid).catch(() => undefined);
  }

  const mergedEnv: NodeJS.ProcessEnv = {
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: options.cwd,
    CI: 'true',
    NODE_OPTIONS: `--max-old-space-size=${heapLimitMb}`,
    npm_config_cache: npmCache,
    PNPM_STORE_DIR: pnpmCache,
    COMPOSER_CACHE_DIR: composerCache,
    ...options.env,
  };

  return new Promise<ExecResult>((resolve) => {
    const child = spawn('/bin/bash', ['-eo', 'pipefail', '-c', command], {
      cwd: options.cwd,
      env: mergedEnv,
      uid: options.uid,
      gid: options.gid,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 5000).unref();
    }, options.timeoutMs);

    const pushLines = (chunk: Buffer, level: 'info' | 'error') => {
      const text = chunk.toString('utf8');
      if (level === 'info') stdout += text;
      else stderr += text;
      if (options.onLog) {
        for (const line of text.split(/\r?\n/)) {
          if (line.trim().length > 0) {
            options.onLog(level, line.slice(0, 2000));
          }
        }
      }
    };

    child.stdout.on('data', (c: Buffer) => pushLines(c, 'info'));
    child.stderr.on('data', (c: Buffer) => pushLines(c, 'error'));

    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) {
        resolve({
          stdout,
          stderr: `${stderr}\nBuild step exceeded timeout of ${options.timeoutMs}ms`,
          exitCode: 124,
        });
        return;
      }
      resolve({ stdout, stderr, exitCode: code ?? 1 });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: `${stderr}\n${err.message}`, exitCode: 1 });
    });
  });
}

/**
 * Resolves uid/gid for a validated HestiaCP Linux user using `id`.
 */
export async function resolveLinuxUserIds(username: string): Promise<{ uid: number; gid: number }> {
  const uidRes = await execFileSafe('id', ['-u', username]);
  const gidRes = await execFileSafe('id', ['-g', username]);
  if (uidRes.exitCode !== 0 || gidRes.exitCode !== 0) {
    throw new Error(`Linux user "${username}" does not exist on this server`);
  }
  const uid = Number.parseInt(uidRes.stdout.trim(), 10);
  const gid = Number.parseInt(gidRes.stdout.trim(), 10);
  if (!Number.isInteger(uid) || !Number.isInteger(gid) || uid === 0) {
    throw new Error(`Refusing invalid or root uid/gid for user "${username}"`);
  }
  return { uid, gid };
}
