import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  type BrokerDeployResult,
  type BrokerExecuteDeployPayload,
  type BrokerLaravelActionPayload,
  type BrokerLaravelActionResult,
  type BrokerRollbackPayload,
  detectStackFromSnapshot,
  isPathStrictlyInside,
} from '@deploymgr/shared';
import { execFileSafe, resolveLinuxUserIds, runCappedUserBuildStep } from './exec';
import {
  applyHestiaWebTemplate,
  ensurePhpFpmOpenBasedir,
  reloadPhpFpm,
  writeNodeProxyInclude,
} from './hestia';

interface LogEntry {
  stage: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  ts: string;
}

function serializeEnvFile(envVars: Record<string, string>): string {
  return (
    Object.entries(envVars)
      .map(([k, v]) => {
        const needsQuotes = /[\s"'`\\#$]/.test(v);
        const escaped = v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
        return needsQuotes ? `${k}="${escaped}"` : `${k}=${v}`;
      })
      .join('\n') + '\n'
  );
}

function sanitizeUnitName(domain: string, port: number): string {
  const safeDomain = domain.replace(/[^a-z0-9.-]/gi, '-').toLowerCase();
  return `deploymgr-app-${safeDomain}-${port}.service`;
}

async function pollLocalHealth(
  port: number,
  healthPath: string,
  timeoutSec: number,
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const deadline = Date.now() + Math.max(5, timeoutSec) * 1000;
  let lastError = 'No response';

  while (Date.now() < deadline) {
    const result = await new Promise<{ ok: boolean; statusCode?: number; error?: string }>(
      (resolve) => {
        const req = http.get(
          {
            hostname: '127.0.0.1',
            port,
            path: healthPath,
            timeout: 3000,
          },
          (res) => {
            res.resume();
            const code = res.statusCode ?? 500;
            // Any non-5xx HTTP response proves the app booted and is serving traffic
            resolve({ ok: code >= 200 && code < 500, statusCode: code });
          },
        );
        req.on('error', (err) => resolve({ ok: false, error: err.message }));
        req.on('timeout', () => {
          req.destroy();
          resolve({ ok: false, error: 'Health check request timed out' });
        });
      },
    );

    if (result.ok) return result;
    lastError = result.statusCode ? `HTTP ${result.statusCode}` : (result.error ?? 'Failed');
    await new Promise((r) => setTimeout(r, 1000));
  }

  return { ok: false, error: lastError };
}

async function startNodeSystemdUnit(params: {
  domain: string;
  hestiaUser: string;
  workDir: string;
  startCommand: string;
  port: number;
  envFilePath: string;
}): Promise<string> {
  const unitName = sanitizeUnitName(params.domain, params.port);
  const unitPath = `/etc/systemd/system/${unitName}`;

  const unitContent = [
    '[Unit]',
    `Description=DeployManager App (${params.domain} on port ${params.port})`,
    'After=network.target',
    '',
    '[Service]',
    'Type=simple',
    `User=${params.hestiaUser}`,
    `Group=${params.hestiaUser}`,
    `WorkingDirectory=${params.workDir}`,
    `EnvironmentFile=-${params.envFilePath}`,
    'Environment=NODE_ENV=production',
    `Environment=PORT=${params.port}`,
    'Environment=HOST=127.0.0.1',
    `ExecStart=/bin/bash -lc '${params.startCommand.replace(/'/g, `'\\''`)}'`,
    'Restart=always',
    'RestartSec=3',
    'MemoryMax=768M',
    'NoNewPrivileges=true',
    'PrivateTmp=true',
    'StandardOutput=journal',
    'StandardError=journal',
    '',
    '[Install]',
    'WantedBy=multi-user.target',
    '',
  ].join('\n');

  await fs.writeFile(unitPath, unitContent, { mode: 0o644 });
  await execFileSafe('systemctl', ['daemon-reload']);
  await execFileSafe('systemctl', ['enable', unitName]);
  const restartRes = await execFileSafe('systemctl', ['restart', unitName]);
  if (restartRes.exitCode !== 0) {
    throw new Error(`Failed to start ${unitName}: ${restartRes.stderr}`);
  }
  return unitName;
}

async function stopNodeSystemdUnit(domain: string, port: number): Promise<void> {
  const unitName = sanitizeUnitName(domain, port);
  await execFileSafe('systemctl', ['stop', unitName]).catch(() => undefined);
  await execFileSafe('systemctl', ['disable', unitName]).catch(() => undefined);
  await fs.unlink(`/etc/systemd/system/${unitName}`).catch(() => undefined);
  await execFileSafe('systemctl', ['daemon-reload']).catch(() => undefined);
}

async function atomicSymlink(
  target: string,
  linkPath: string,
  owner?: { uid: number; gid: number },
): Promise<void> {
  const tmpLink = `${linkPath}.tmp.${Date.now()}`;
  await fs.symlink(target, tmpLink);
  if (owner) {
    await execFileSafe('chown', ['-h', `${owner.uid}:${owner.gid}`, tmpLink]).catch(
      () => undefined,
    );
  }
  const mvRes = await execFileSafe('mv', ['-Tf', tmpLink, linkPath]);
  if (mvRes.exitCode !== 0) {
    await fs.unlink(tmpLink).catch(() => undefined);
    throw new Error(`Atomic symlink switch failed: ${mvRes.stderr}`);
  }
}

export async function executeHestiaDeploy(
  payload: BrokerExecuteDeployPayload,
): Promise<BrokerDeployResult> {
  const logs: LogEntry[] = [];
  const stageTimingsMs: Record<string, number> = {};
  const log = (stage: string, level: 'info' | 'warn' | 'error', message: string) => {
    logs.push({ stage, level, message, ts: new Date().toISOString() });
  };

  const timeStage = async <T>(stage: string, fn: () => Promise<T>): Promise<T> => {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      stageTimingsMs[stage] = Date.now() - start;
    }
  };

  const domainBase = `/home/${payload.hestiaUser}/web/${payload.domain}`;
  const deployBase = path.posix.join(domainBase, 'deploymgr');
  const releasesDir = path.posix.join(deployBase, 'releases');
  const sharedDir = path.posix.join(deployBase, 'shared');
  const backupsDir = path.posix.join(deployBase, 'backups');
  const releaseDir = path.posix.join(releasesDir, payload.releaseId);

  if (!isPathStrictlyInside(releasesDir, releaseDir)) {
    throw new Error('Invalid release path rejected by broker confinement check');
  }

  const { uid, gid } = await resolveLinuxUserIds(payload.hestiaUser);

  // 1. PREFLIGHT
  await timeStage('PREFLIGHT', async () => {
    log('PREFLIGHT', 'info', `Verifying domain workspace ${domainBase}`);
    await fs.access(domainBase);
    await fs.mkdir(releasesDir, { recursive: true });
    await fs.mkdir(sharedDir, { recursive: true });
    await fs.mkdir(backupsDir, { recursive: true });
    await fs.chmod(deployBase, 0o755).catch(() => undefined);
    await fs.chmod(releasesDir, 0o755).catch(() => undefined);
    await execFileSafe('chown', ['-R', `${uid}:${gid}`, deployBase]);
  });

  // 2. CLONING
  let commitSha = 'unknown';
  let commitMessage = '';
  let commitAuthor = '';

  await timeStage('CLONING', async () => {
    log('CLONING', 'info', `Cloning ${payload.repoUrl} (branch: ${payload.branch})`);
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deploymgr-cred-'));
    await fs.chown(tempDir, uid, gid).catch(() => undefined);
    await fs.chmod(tempDir, 0o700).catch(() => undefined);
    const userHome = `/home/${payload.hestiaUser}`;
    const gitEnv: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: userHome,
      GIT_TERMINAL_PROMPT: '0',
    };
    const cloneUrl = payload.repoUrl;

    try {
      if (payload.sshPrivateKey) {
        const keyFile = path.join(tempDir, 'id_ed25519');
        const knownHosts = path.join(tempDir, 'known_hosts');
        await fs.writeFile(keyFile, `${payload.sshPrivateKey.trim()}\n`, { mode: 0o600 });
        await fs.chown(keyFile, uid, gid).catch(() => undefined);
        gitEnv['GIT_SSH_COMMAND'] =
          `ssh -i ${keyFile} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=${knownHosts}`;
      } else if (payload.httpAuthToken && cloneUrl.startsWith('https://')) {
        const repoOrigin = new URL(cloneUrl).origin;
        const basicAuth = Buffer.from(`x-access-token:${payload.httpAuthToken}`).toString('base64');
        gitEnv['GIT_CONFIG_COUNT'] = '1';
        gitEnv['GIT_CONFIG_KEY_0'] = `http.${repoOrigin}/.extraheader`;
        gitEnv['GIT_CONFIG_VALUE_0'] = `Authorization: Basic ${basicAuth}`;
      }

      const cloneRes = await execFileSafe(
        'git',
        [
          'clone',
          '--depth=1',
          '--single-branch',
          '--branch',
          payload.branch,
          '--',
          cloneUrl,
          releaseDir,
        ],
        { env: gitEnv, timeoutMs: 180_000, uid, gid },
      );

      if (cloneRes.exitCode !== 0) {
        throw new Error(`Git clone failed: ${cloneRes.stderr}`);
      }

      await fs.chmod(releaseDir, 0o755).catch(() => undefined);

      const metaEnv: NodeJS.ProcessEnv = { ...process.env, HOME: userHome };
      const shaRes = await execFileSafe('git', ['-C', releaseDir, 'rev-parse', 'HEAD'], {
        env: metaEnv,
        uid,
        gid,
      });
      const msgRes = await execFileSafe('git', ['-C', releaseDir, 'log', '-1', '--pretty=%s'], {
        env: metaEnv,
        uid,
        gid,
      });
      const authRes = await execFileSafe('git', ['-C', releaseDir, 'log', '-1', '--pretty=%an'], {
        env: metaEnv,
        uid,
        gid,
      });

      commitSha = shaRes.stdout.trim() || 'unknown';
      commitMessage = msgRes.stdout.trim();
      commitAuthor = authRes.stdout.trim();
      log('CLONING', 'info', `Checked out commit ${commitSha.slice(0, 12)} — ${commitMessage}`);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  const workDir = payload.rootDirectory
    ? path.posix.join(releaseDir, payload.rootDirectory)
    : releaseDir;

  if (!isPathStrictlyInside(releaseDir, workDir)) {
    throw new Error('Monorepo rootDirectory escaped release directory');
  }

  // 3. DETECTING (and zero-config auto-adoption for newly imported STATIC_HTML defaults)
  let detectedStack = payload.stackType;
  let effectiveStack = payload.stackType;
  let effectiveRuntime = payload.runtimeKind;
  let effectiveTemplate = payload.hestiaTemplate;
  let effectiveInstall = payload.installCommand;
  let effectiveBuild = payload.buildCommand;
  let effectiveStart = payload.startCommand;
  let effectiveOutput = payload.outputDirectory;
  let effectiveSharedPaths = [...payload.sharedPaths];
  let adoptedPlan: BrokerDeployResult['adoptedPlan'];

  await timeStage('DETECTING', async () => {
    const files = await fs.readdir(workDir);
    const readJson = async <T>(name: string): Promise<T | null> => {
      try {
        return JSON.parse(await fs.readFile(path.posix.join(workDir, name), 'utf8')) as T;
      } catch {
        return null;
      }
    };
    const nextCfgName = files.find((f) => /^next\.config\.(js|mjs|ts|cjs)$/.test(f));
    const nextConfigContent = nextCfgName
      ? await fs.readFile(path.posix.join(workDir, nextCfgName), 'utf8').catch(() => null)
      : null;

    const detected = detectStackFromSnapshot({
      files,
      packageJson: await readJson('package.json'),
      composerJson: await readJson('composer.json'),
      nextConfigContent,
    });
    detectedStack = detected.stackType;
    log('DETECTING', 'info', `Detected stack: ${detected.stackType} (${detected.notes.join(' ')})`);

    const isUnconfiguredDefault =
      payload.stackType === 'STATIC_HTML' &&
      !payload.installCommand &&
      !payload.buildCommand &&
      !payload.startCommand &&
      !payload.outputDirectory;

    if (isUnconfiguredDefault && detected.stackType !== 'STATIC_HTML') {
      effectiveStack = detected.stackType;
      effectiveRuntime = detected.runtimeKind;
      effectiveTemplate = detected.hestiaTemplate;
      effectiveInstall = detected.installCommand;
      effectiveBuild = detected.buildCommand;
      effectiveStart = detected.startCommand;
      effectiveOutput = detected.outputDirectory;
      effectiveSharedPaths = [...detected.sharedPaths];
      adoptedPlan = {
        stackType: effectiveStack,
        runtimeKind: effectiveRuntime,
        hestiaTemplate: effectiveTemplate,
        installCommand: effectiveInstall,
        buildCommand: effectiveBuild,
        startCommand: effectiveStart,
        outputDirectory: effectiveOutput,
        sharedPaths: effectiveSharedPaths,
      };
      log(
        'DETECTING',
        'info',
        `Auto-adopted ${effectiveStack} pipeline (output: ${effectiveOutput ?? '/'}, template: ${effectiveTemplate})`,
      );
    }
  });

  // 4. PREPARING_RELEASE (Env & Shared Symlinks)
  const sharedEnvFile = path.posix.join(sharedDir, '.env');
  await timeStage('PREPARING_RELEASE', async () => {
    const envContent = serializeEnvFile(payload.envVars);
    await fs.writeFile(sharedEnvFile, envContent, { mode: 0o600 });
    await fs.chown(sharedEnvFile, uid, gid);
    if (Object.keys(payload.envVars).length > 0 || effectiveRuntime !== 'static') {
      await atomicSymlink(sharedEnvFile, path.posix.join(workDir, '.env'), { uid, gid });
    }

    if (effectiveStack === 'LARAVEL') {
      const bootstrapCache = path.posix.join(workDir, 'bootstrap', 'cache');
      await fs.mkdir(bootstrapCache, { recursive: true });
      await execFileSafe('chown', ['-R', `${uid}:${gid}`, bootstrapCache]);
      await execFileSafe('chmod', ['-R', '775', bootstrapCache]);
    }

    for (const relShared of effectiveSharedPaths) {
      if (relShared.includes('..') || path.posix.isAbsolute(relShared)) continue;
      const sharedTarget = path.posix.join(sharedDir, relShared);
      const releaseTarget = path.posix.join(workDir, relShared);
      await fs.mkdir(sharedTarget, { recursive: true });
      if (relShared === 'storage' && effectiveStack === 'LARAVEL') {
        for (const sub of [
          'app/public',
          'framework/cache/data',
          'framework/sessions',
          'framework/views',
          'logs',
        ]) {
          await fs.mkdir(path.posix.join(sharedTarget, sub), { recursive: true });
        }
      }
      await execFileSafe('chown', ['-R', `${uid}:${gid}`, sharedTarget]);
      await execFileSafe('chmod', ['-R', '775', sharedTarget]);
      await fs.rm(releaseTarget, { recursive: true, force: true });
      await fs.mkdir(path.posix.dirname(releaseTarget), { recursive: true });
      await fs.symlink(sharedTarget, releaseTarget);
      await execFileSafe('chown', ['-h', `${uid}:${gid}`, releaseTarget]).catch(() => undefined);
    }
    log('PREPARING_RELEASE', 'info', 'Injected encrypted .env and linked persistent shared paths.');
  });

  // 5. INSTALLING
  if (effectiveInstall) {
    await timeStage('INSTALLING', async () => {
      log('INSTALLING', 'info', `Running install: ${effectiveInstall}`);
      const res = await runCappedUserBuildStep(effectiveInstall!, {
        cwd: workDir,
        uid,
        gid,
        env: payload.envVars,
        memoryLimitMb: payload.buildMemoryMb,
        timeoutMs: payload.buildTimeoutMs,
        onLog: (level, line) => log('INSTALLING', level, line),
      });
      if (res.exitCode !== 0) {
        const detail = (res.stderr || res.stdout).trim().slice(-1500);
        throw new Error(
          `Install command failed (exit ${res.exitCode})${detail ? `:\n${detail}` : ''}`,
        );
      }
    });
  }

  // 6. BUILDING
  if (effectiveBuild) {
    await timeStage('BUILDING', async () => {
      log('BUILDING', 'info', `Running build: ${effectiveBuild}`);
      const res = await runCappedUserBuildStep(effectiveBuild!, {
        cwd: workDir,
        uid,
        gid,
        env: payload.envVars,
        memoryLimitMb: payload.buildMemoryMb,
        timeoutMs: payload.buildTimeoutMs,
        onLog: (level, line) => log('BUILDING', level, line),
      });
      if (res.exitCode !== 0) {
        const detail = (res.stderr || res.stdout).trim().slice(-1500);
        throw new Error(
          `Build command failed (exit ${res.exitCode})${detail ? `:\n${detail}` : ''}`,
        );
      }
    });
  }

  // Laravel-specific post-build optimization
  if (effectiveStack === 'LARAVEL') {
    const phpLookup = payload.phpVersion
      ? `PHP_BIN="$(command -v php${payload.phpVersion} || command -v php)"`
      : 'PHP_BIN="$(command -v php)"';
    await timeStage('PREPARING_RELEASE', async () => {
      const artisanSteps = [
        phpLookup,
        '"$PHP_BIN" artisan package:discover --ansi || true',
        '"$PHP_BIN" artisan storage:link --force || true',
        '"$PHP_BIN" artisan config:cache',
        '"$PHP_BIN" artisan route:cache || true',
        '"$PHP_BIN" artisan view:cache || true',
      ];
      if (payload.runLaravelMigrations) {
        artisanSteps.push('"$PHP_BIN" artisan migrate --force');
      }
      const res = await runCappedUserBuildStep(artisanSteps.join(' && '), {
        cwd: workDir,
        uid,
        gid,
        env: payload.envVars,
        memoryLimitMb: 512,
        timeoutMs: 120_000,
        onLog: (level, line) => log('PREPARING_RELEASE', level, line),
      });
      if (res.exitCode !== 0) {
        const detail = (res.stderr || res.stdout).trim().slice(-1500);
        throw new Error(
          `Laravel optimization failed (exit ${res.exitCode})${detail ? `:\n${detail}` : ''}`,
        );
      }
    });
  }

  // Prune build-only node_modules for PHP/Static apps with an output directory (saves ~150-300MB/release)
  if ((effectiveRuntime === 'php' || effectiveRuntime === 'static') && effectiveOutput) {
    const nmDir = path.posix.join(workDir, 'node_modules');
    const nmStat = await fs.lstat(nmDir).catch(() => null);
    if (nmStat) {
      await fs.rm(nmDir, { recursive: true, force: true }).catch(() => undefined);
      log('BUILDING', 'info', 'Pruned build-only node_modules to conserve VPS disk space.');
    }
  }

  // 7. STARTING_APP + HEALTH_CHECK + SWITCHING_TRAFFIC
  let activePort: number | null = payload.assignedPort;

  if (effectiveRuntime === 'node') {
    const targetPort = payload.standbyPort ?? payload.assignedPort;
    if (!targetPort || !effectiveStart) {
      throw new Error('Node/NestJS/Next SSR runtime requires an assigned port and startCommand');
    }

    await timeStage('STARTING_APP', async () => {
      log('STARTING_APP', 'info', `Starting standby systemd unit on 127.0.0.1:${targetPort}`);
      await startNodeSystemdUnit({
        domain: payload.domain,
        hestiaUser: payload.hestiaUser,
        workDir,
        startCommand: effectiveStart!,
        port: targetPort,
        envFilePath: sharedEnvFile,
      });
    });

    await timeStage('HEALTH_CHECK', async () => {
      log(
        'HEALTH_CHECK',
        'info',
        `Checking http://127.0.0.1:${targetPort}${payload.healthCheckPath} (timeout ${payload.healthCheckTimeoutSec}s)`,
      );
      const health = await pollLocalHealth(
        targetPort,
        payload.healthCheckPath,
        payload.healthCheckTimeoutSec,
      );
      if (!health.ok) {
        const unitName = sanitizeUnitName(payload.domain, targetPort);
        const tail = await execFileSafe('journalctl', ['-u', unitName, '-n', '30', '--no-pager']);
        if (tail.stdout) log('HEALTH_CHECK', 'error', tail.stdout.slice(0, 3000));
        await stopNodeSystemdUnit(payload.domain, targetPort);
        throw new Error(
          `Health check failed on port ${targetPort}: ${health.error}. Live traffic untouched.`,
        );
      }
      log('HEALTH_CHECK', 'info', `Health check passed (HTTP ${health.statusCode})`);
    });

    await timeStage('SWITCHING_TRAFFIC', async () => {
      await atomicSymlink(workDir, path.posix.join(deployBase, 'app'), { uid, gid });
      await atomicSymlink(workDir, path.posix.join(deployBase, 'current'), { uid, gid });
      await applyHestiaWebTemplate(payload.hestiaUser, payload.domain, 'deploymgr-proxy');
      await writeNodeProxyInclude(payload.hestiaUser, payload.domain, targetPort);
      log(
        'SWITCHING_TRAFFIC',
        'info',
        `Nginx reloaded — live traffic routed to port ${targetPort}`,
      );
      if (payload.assignedPort && payload.assignedPort !== targetPort) {
        await stopNodeSystemdUnit(payload.domain, payload.assignedPort);
        log(
          'SWITCHING_TRAFFIC',
          'info',
          `Drained previous release on port ${payload.assignedPort}`,
        );
      }
      activePort = targetPort;
    });
  } else {
    // Static / SPA / PHP / Laravel zero-downtime atomic symlink switch
    await timeStage('SWITCHING_TRAFFIC', async () => {
      let serveRoot = effectiveOutput ? path.posix.join(workDir, effectiveOutput) : workDir;

      if (!isPathStrictlyInside(workDir, serveRoot)) {
        throw new Error('outputDirectory escaped release working directory');
      }

      try {
        await fs.access(serveRoot);
      } catch {
        if (effectiveRuntime === 'static' && effectiveOutput) {
          let found: string | null = null;
          for (const candidate of ['dist', 'build', 'out']) {
            const p = path.posix.join(workDir, candidate);
            try {
              await fs.access(p);
              found = p;
              break;
            } catch {
              // continue
            }
          }
          if (found) {
            serveRoot = found;
            log(
              'SWITCHING_TRAFFIC',
              'warn',
              `Output directory "${effectiveOutput}" not found; serving "${path.posix.basename(found)}" instead.`,
            );
          } else {
            throw new Error(
              `Build output directory "${effectiveOutput}" was not created by the build command.`,
            );
          }
        } else {
          throw new Error(`Expected serve directory "${serveRoot}" does not exist.`);
        }
      }

      const currentLink = path.posix.join(deployBase, 'current');
      await execFileSafe('chmod', ['-R', 'a+rX', serveRoot]).catch(() => undefined);
      await fs.chmod(sharedEnvFile, 0o600).catch(() => undefined);
      await atomicSymlink(workDir, path.posix.join(deployBase, 'app'), { uid, gid });
      await atomicSymlink(serveRoot, currentLink, { uid, gid });

      // Protect pre-existing unmanaged public_html before first takeover
      const publicHtml = path.posix.join(domainBase, 'public_html');
      const stat = await fs.lstat(publicHtml).catch(() => null);
      if (stat && !stat.isSymbolicLink()) {
        const backupPath = path.posix.join(backupsDir, `pre-adopt-${Date.now()}`);
        await fs.rename(publicHtml, backupPath);
        log('SWITCHING_TRAFFIC', 'warn', `Backed up pre-existing public_html to ${backupPath}`);
        await fs.symlink(currentLink, publicHtml);
        await execFileSafe('chown', ['-h', `${uid}:${gid}`, publicHtml]).catch(() => undefined);
      } else if (!stat) {
        await fs.symlink(currentLink, publicHtml);
        await execFileSafe('chown', ['-h', `${uid}:${gid}`, publicHtml]).catch(() => undefined);
      } else {
        await execFileSafe('chown', ['-h', `${uid}:${gid}`, publicHtml]).catch(() => undefined);
      }

      await applyHestiaWebTemplate(payload.hestiaUser, payload.domain, effectiveTemplate);
      if (effectiveRuntime === 'php') {
        const fpm = await ensurePhpFpmOpenBasedir(payload.hestiaUser, payload.domain);
        if (fpm.updatedVersions.length > 0) {
          log(
            'SWITCHING_TRAFFIC',
            'info',
            `Added deploymgr release path to PHP-FPM open_basedir (PHP ${fpm.updatedVersions.join(', ')}).`,
          );
        }
        await reloadPhpFpm(payload.phpVersion, fpm.activeVersions);
        log('SWITCHING_TRAFFIC', 'info', 'Reloaded PHP-FPM to flush OPcache cleanly.');
      }
      log('SWITCHING_TRAFFIC', 'info', `Atomic symlink switched to release ${payload.releaseId}`);
    });
  }

  // 8. CLEANUP (Keep last N releases for instant rollback)
  await timeStage('CLEANUP', async () => {
    const entries = await fs.readdir(releasesDir);
    const withMtime = await Promise.all(
      entries.map(async (name) => {
        const full = path.posix.join(releasesDir, name);
        const s = await fs.stat(full);
        return { name, full, mtime: s.mtimeMs };
      }),
    );
    withMtime.sort((a, b) => b.mtime - a.mtime);
    const toRemove = withMtime.slice(Math.max(2, payload.keepReleases));
    for (const old of toRemove) {
      if (old.name === payload.releaseId) continue;
      await fs.rm(old.full, { recursive: true, force: true });
    }
    if (toRemove.length > 0) {
      log('CLEANUP', 'info', `Pruned ${toRemove.length} old release(s).`);
    }
  });

  return {
    commitSha,
    commitMessage,
    commitAuthor,
    releasePath: releaseDir,
    activePort,
    detectedStack,
    adoptedPlan,
    stageTimingsMs,
    logs,
  };
}

export async function executeHestiaRollback(payload: BrokerRollbackPayload): Promise<{
  rolledBackTo: string;
  activePort: number | null;
}> {
  const domainBase = `/home/${payload.hestiaUser}/web/${payload.domain}`;
  const deployBase = path.posix.join(domainBase, 'deploymgr');
  const targetReleaseDir = path.posix.join(deployBase, 'releases', payload.targetReleaseId);

  if (!isPathStrictlyInside(path.posix.join(deployBase, 'releases'), targetReleaseDir)) {
    throw new Error('Invalid rollback target release path');
  }
  await fs.access(targetReleaseDir);
  const { uid, gid } = await resolveLinuxUserIds(payload.hestiaUser);

  if (payload.runtimeKind === 'node') {
    if (!payload.assignedPort || !payload.startCommand) {
      throw new Error('Node rollback requires assignedPort and startCommand');
    }
    const envFilePath = path.posix.join(deployBase, 'shared', '.env');
    await startNodeSystemdUnit({
      domain: payload.domain,
      hestiaUser: payload.hestiaUser,
      workDir: targetReleaseDir,
      startCommand: payload.startCommand,
      port: payload.assignedPort,
      envFilePath,
    });
    const health = await pollLocalHealth(payload.assignedPort, payload.healthCheckPath, 30);
    if (!health.ok) {
      throw new Error(`Rollback health check failed: ${health.error}`);
    }
    await writeNodeProxyInclude(payload.hestiaUser, payload.domain, payload.assignedPort);
    await atomicSymlink(targetReleaseDir, path.posix.join(deployBase, 'app'), { uid, gid });
    await atomicSymlink(targetReleaseDir, path.posix.join(deployBase, 'current'), { uid, gid });
    return { rolledBackTo: payload.targetReleaseId, activePort: payload.assignedPort };
  }

  const serveRoot = payload.outputDirectory
    ? path.posix.join(targetReleaseDir, payload.outputDirectory)
    : targetReleaseDir;
  await fs.access(serveRoot);
  await atomicSymlink(targetReleaseDir, path.posix.join(deployBase, 'app'), { uid, gid });
  await atomicSymlink(serveRoot, path.posix.join(deployBase, 'current'), { uid, gid });
  if (payload.runtimeKind === 'php') {
    const fpm = await ensurePhpFpmOpenBasedir(payload.hestiaUser, payload.domain);
    await reloadPhpFpm(payload.phpVersion, fpm.activeVersions);
  }
  return { rolledBackTo: payload.targetReleaseId, activePort: null };
}

export async function getSystemdAppLogs(
  domain: string,
  port: number,
  lines = 150,
): Promise<string> {
  const unitName = sanitizeUnitName(domain, port);
  const res = await execFileSafe('journalctl', [
    '-u',
    unitName,
    '-n',
    String(Math.min(500, Math.max(10, lines))),
    '--no-pager',
  ]);
  return res.stdout || res.stderr || 'No logs available for this service.';
}

export async function getDomainWebLogs(
  domain: string,
  hestiaUser?: string,
  lines = 80,
): Promise<string> {
  const count = String(Math.min(300, Math.max(10, lines)));
  const candidates: Array<{ label: string; file: string }> = [
    { label: 'Apache / PHP Error Log', file: `/var/log/apache2/domains/${domain}.error.log` },
    { label: 'Nginx Error Log', file: `/var/log/nginx/domains/${domain}.error.log` },
  ];
  if (hestiaUser) {
    candidates.push({
      label: 'Laravel Application Log',
      file: `/home/${hestiaUser}/web/${domain}/deploymgr/shared/storage/logs/laravel.log`,
    });
  }

  const sections: string[] = [];
  for (const c of candidates) {
    try {
      await fs.access(c.file);
      const res = await execFileSafe('tail', ['-n', count, c.file]);
      const out = res.stdout.trim();
      if (out) {
        sections.push(`=== ${c.label} (${c.file}) ===\n${out}`);
      }
    } catch {
      // Log file does not exist yet
    }
  }

  return sections.length > 0
    ? sections.join('\n\n')
    : `No Apache, Nginx, or Laravel error logs recorded yet for ${domain}.`;
}

export async function restartSystemdApp(domain: string, port: number): Promise<void> {
  const unitName = sanitizeUnitName(domain, port);
  const res = await execFileSafe('systemctl', ['restart', unitName]);
  if (res.exitCode !== 0) {
    throw new Error(`Failed to restart ${unitName}: ${res.stderr}`);
  }
}

/**
 * Executes a strictly allowlisted Laravel artisan maintenance command inside the live release root
 * as the unprivileged HestiaCP user (never as root).
 */
export async function runLaravelMaintenanceAction(
  payload: BrokerLaravelActionPayload,
): Promise<BrokerLaravelActionResult> {
  const domainBase = `/home/${payload.hestiaUser}/web/${payload.domain}`;
  const deployBase = path.posix.join(domainBase, 'deploymgr');
  const appLink = path.posix.join(deployBase, 'app');
  const currentLink = path.posix.join(deployBase, 'current');

  // Prefer the dedicated deploymgr/app symlink; fall back to resolving current/.. for older releases
  let appDir: string;
  try {
    appDir = await fs.realpath(appLink);
  } catch {
    const resolvedCurrent = await fs.realpath(currentLink);
    const parentCandidate = path.posix.dirname(resolvedCurrent);
    const hasArtisanInCurrent = await fs
      .access(path.posix.join(resolvedCurrent, 'artisan'))
      .then(() => true)
      .catch(() => false);
    appDir = hasArtisanInCurrent ? resolvedCurrent : parentCandidate;
  }

  if (!isPathStrictlyInside(deployBase, appDir)) {
    throw new Error('Resolved Laravel app root escaped domain deploymgr directory');
  }

  try {
    await fs.access(path.posix.join(appDir, 'artisan'));
  } catch {
    throw new Error(`artisan file was not found in active release root (${appDir})`);
  }

  const { uid, gid } = await resolveLinuxUserIds(payload.hestiaUser);
  const phpLookup = payload.phpVersion
    ? `PHP_BIN="$(command -v php${payload.phpVersion} || command -v php)"`
    : 'PHP_BIN="$(command -v php)"';

  let cmdSteps: string[];
  switch (payload.action) {
    case 'migrate':
      cmdSteps = [phpLookup, '"$PHP_BIN" artisan migrate --force --no-interaction'];
      break;
    case 'seed':
      cmdSteps = [phpLookup, '"$PHP_BIN" artisan db:seed --force --no-interaction'];
      break;
    case 'storage_link':
      cmdSteps = [phpLookup, '"$PHP_BIN" artisan storage:link --force'];
      break;
    case 'cache_clear':
      cmdSteps = [
        phpLookup,
        '"$PHP_BIN" artisan optimize:clear',
        '"$PHP_BIN" artisan config:cache',
        '"$PHP_BIN" artisan route:cache || true',
        '"$PHP_BIN" artisan view:cache || true',
      ];
      break;
  }

  const res = await runCappedUserBuildStep(cmdSteps.join(' && '), {
    cwd: appDir,
    uid,
    gid,
    env: {},
    memoryLimitMb: 512,
    timeoutMs: 120_000,
  });

  if (payload.action === 'cache_clear' && res.exitCode === 0) {
    const fpm = await ensurePhpFpmOpenBasedir(payload.hestiaUser, payload.domain);
    await reloadPhpFpm(payload.phpVersion, fpm.activeVersions);
  }

  const combined = [res.stdout.trim(), res.stderr.trim()].filter(Boolean).join('\n');
  return {
    action: payload.action,
    exitCode: res.exitCode,
    output:
      combined || (res.exitCode === 0 ? 'Completed cleanly with no output.' : 'Action failed.'),
  };
}
