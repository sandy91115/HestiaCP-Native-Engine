import type { HestiaTemplate, PackageManager, RuntimeKind, StackType } from './enums';

export interface RepoInspectionSnapshot {
  /** Top-level file names (relative to rootDirectory), lowercase normalized */
  files: string[];
  /** Parsed package.json if present */
  packageJson?: {
    name?: string;
    main?: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  } | null;
  /** Parsed composer.json if present */
  composerJson?: {
    name?: string;
    require?: Record<string, string>;
    'require-dev'?: Record<string, string>;
  } | null;
  /** Raw contents of next.config.(js|mjs|ts) if present */
  nextConfigContent?: string | null;
}

export interface DetectedStackPlan {
  stackType: StackType;
  runtimeKind: RuntimeKind;
  packageManager: PackageManager;
  isHeavyBuild: boolean;
  installCommand: string | null;
  buildCommand: string | null;
  startCommand: string | null;
  outputDirectory: string | null;
  hestiaTemplate: HestiaTemplate;
  sharedPaths: string[];
  recommendedHealthPath: string;
  notes: string[];
}

function detectJsPackageManager(fileSet: Set<string>): 'pnpm' | 'yarn' | 'npm' {
  if (fileSet.has('pnpm-lock.yaml')) return 'pnpm';
  if (fileSet.has('yarn.lock')) return 'yarn';
  return 'npm';
}

function installCmdForJs(pm: 'pnpm' | 'yarn' | 'npm', hasLockfile: boolean): string {
  if (pm === 'pnpm') {
    return hasLockfile ? 'pnpm install --frozen-lockfile || pnpm install' : 'pnpm install';
  }
  if (pm === 'yarn') {
    return hasLockfile ? 'yarn install --frozen-lockfile || yarn install' : 'yarn install';
  }
  return hasLockfile
    ? 'npm ci --no-audit --no-fund || npm install --no-audit --no-fund --legacy-peer-deps'
    : 'npm install --no-audit --no-fund || npm install --no-audit --no-fund --legacy-peer-deps';
}

function runCmdForJs(pm: 'pnpm' | 'yarn' | 'npm', script: string): string {
  if (pm === 'pnpm') return `pnpm run ${script}`;
  if (pm === 'yarn') return `yarn ${script}`;
  return `npm run ${script}`;
}

/**
 * Pure, deterministic multi-stack auto-detector covering:
 * - Laravel
 * - PHP / WordPress
 * - NestJS (TypeScript)
 * - Next.js (Static Export vs SSR)
 * - React / Vite / Vue / Angular / CRA SPAs
 * - Generic Node.js / TypeScript backend apps
 * - Static HTML/CSS/JS websites
 */
export function detectStackFromSnapshot(snapshot: RepoInspectionSnapshot): DetectedStackPlan {
  const fileSet = new Set(snapshot.files.map((f) => f.toLowerCase()));
  const notes: string[] = [];

  const pkg = snapshot.packageJson ?? null;
  const allJsDeps: Record<string, string> = {
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
  };
  const scripts = pkg?.scripts ?? {};

  const composer = snapshot.composerJson ?? null;
  const composerRequire = composer?.require ?? {};

  // 1. Laravel Detection (artisan + composer.json or laravel/framework)
  if (fileSet.has('artisan') || 'laravel/framework' in composerRequire) {
    const hasFrontendBuild = Boolean(pkg && scripts['build']);
    const jsPm = detectJsPackageManager(fileSet);
    const hasJsLock =
      fileSet.has('pnpm-lock.yaml') || fileSet.has('yarn.lock') || fileSet.has('package-lock.json');

    notes.push('Detected Laravel application (artisan / laravel/framework).');
    if (hasFrontendBuild) {
      notes.push(`Detected frontend build script; will run ${jsPm} asset build after Composer.`);
    }

    const installCommand =
      'composer install --no-dev --optimize-autoloader --no-interaction --no-scripts';
    const buildCommand = hasFrontendBuild
      ? `${installCmdForJs(jsPm, hasJsLock)} && ${runCmdForJs(jsPm, 'build')}`
      : null;

    return {
      stackType: 'LARAVEL',
      runtimeKind: 'php',
      packageManager: 'composer',
      isHeavyBuild: hasFrontendBuild,
      installCommand,
      buildCommand,
      startCommand: null,
      outputDirectory: 'public',
      hestiaTemplate: 'deploymgr-laravel',
      sharedPaths: ['storage'],
      recommendedHealthPath: '/',
      notes,
    };
  }

  // 2. NestJS Detection (@nestjs/core or nest-cli.json)
  if (fileSet.has('nest-cli.json') || '@nestjs/core' in allJsDeps) {
    const pm = detectJsPackageManager(fileSet);
    const hasLock =
      fileSet.has('pnpm-lock.yaml') || fileSet.has('yarn.lock') || fileSet.has('package-lock.json');
    const buildScript = scripts['build'] ? runCmdForJs(pm, 'build') : 'npx nest build';
    const startCommand = scripts['start:prod']
      ? runCmdForJs(pm, 'start:prod')
      : 'node dist/main.js';

    notes.push('Detected NestJS TypeScript backend (@nestjs/core / nest-cli.json).');
    notes.push(`Will build via "${buildScript}" and run via systemd with Nginx reverse proxy.`);

    return {
      stackType: 'NESTJS',
      runtimeKind: 'node',
      packageManager: pm,
      isHeavyBuild: true,
      installCommand: installCmdForJs(pm, hasLock),
      buildCommand: buildScript,
      startCommand,
      outputDirectory: 'dist',
      hestiaTemplate: 'deploymgr-proxy',
      sharedPaths: [],
      recommendedHealthPath: '/health',
      notes,
    };
  }

  // 3. Next.js Detection (Static Export vs SSR)
  if ('next' in allJsDeps) {
    const pm = detectJsPackageManager(fileSet);
    const hasLock =
      fileSet.has('pnpm-lock.yaml') || fileSet.has('yarn.lock') || fileSet.has('package-lock.json');
    const nextCfg = snapshot.nextConfigContent ?? '';
    const isStaticExport = /output\s*:\s*['"]export['"]/.test(nextCfg);

    if (isStaticExport) {
      notes.push('Detected Next.js Static Export (output: "export"). Will serve out/ via Nginx.');
      return {
        stackType: 'NEXT_STATIC',
        runtimeKind: 'static',
        packageManager: pm,
        isHeavyBuild: true,
        installCommand: installCmdForJs(pm, hasLock),
        buildCommand: runCmdForJs(pm, 'build'),
        startCommand: null,
        outputDirectory: 'out',
        hestiaTemplate: 'deploymgr-spa',
        sharedPaths: [],
        recommendedHealthPath: '/',
        notes,
      };
    }

    notes.push('Detected Next.js SSR application. Will run next start behind Nginx proxy.');
    return {
      stackType: 'NEXT_SSR',
      runtimeKind: 'node',
      packageManager: pm,
      isHeavyBuild: true,
      installCommand: installCmdForJs(pm, hasLock),
      buildCommand: runCmdForJs(pm, 'build'),
      startCommand: 'npx next start -H 127.0.0.1 -p $PORT',
      outputDirectory: '.next',
      hestiaTemplate: 'deploymgr-proxy',
      sharedPaths: [],
      recommendedHealthPath: '/',
      notes,
    };
  }

  // 4. React / Vite / Vue / Svelte / SPA Frontend Detection
  const isVite =
    'vite' in allJsDeps ||
    fileSet.has('vite.config.ts') ||
    fileSet.has('vite.config.js') ||
    fileSet.has('vite.config.mjs');
  const isCra = 'react-scripts' in allJsDeps;
  const isSpaFramework =
    isVite ||
    isCra ||
    '@angular/core' in allJsDeps ||
    'astro' in allJsDeps ||
    (('react' in allJsDeps || 'vue' in allJsDeps || 'svelte' in allJsDeps) &&
      !(
        'express' in allJsDeps ||
        'fastify' in allJsDeps ||
        'koa' in allJsDeps ||
        'hono' in allJsDeps
      ));

  if (pkg && isSpaFramework && scripts['build']) {
    const pm = detectJsPackageManager(fileSet);
    const hasLock =
      fileSet.has('pnpm-lock.yaml') || fileSet.has('yarn.lock') || fileSet.has('package-lock.json');
    const outputDirectory = isCra ? 'build' : 'dist';

    notes.push(
      isVite
        ? 'Detected Vite frontend project; will build static bundle to dist/ and serve via Nginx.'
        : `Detected SPA frontend project; will build to ${outputDirectory}/ and serve via Nginx.`,
    );

    return {
      stackType: 'REACT_VITE',
      runtimeKind: 'static',
      packageManager: pm,
      isHeavyBuild: true,
      installCommand: installCmdForJs(pm, hasLock),
      buildCommand: runCmdForJs(pm, 'build'),
      startCommand: null,
      outputDirectory,
      hestiaTemplate: 'deploymgr-spa',
      sharedPaths: [],
      recommendedHealthPath: '/',
      notes,
    };
  }

  // 5. Generic Node.js / TypeScript Server Application
  if (
    pkg &&
    (scripts['start'] ||
      pkg.main ||
      'express' in allJsDeps ||
      'fastify' in allJsDeps ||
      'hono' in allJsDeps ||
      'typescript' in allJsDeps)
  ) {
    const pm = detectJsPackageManager(fileSet);
    const hasLock =
      fileSet.has('pnpm-lock.yaml') || fileSet.has('yarn.lock') || fileSet.has('package-lock.json');
    const hasTsOrBuild = Boolean(scripts['build'] || fileSet.has('tsconfig.json'));
    const buildCommand = scripts['build']
      ? runCmdForJs(pm, 'build')
      : fileSet.has('tsconfig.json')
        ? 'npx tsc'
        : null;
    const startCommand = scripts['start:prod']
      ? runCmdForJs(pm, 'start:prod')
      : scripts['start']
        ? runCmdForJs(pm, 'start')
        : pkg.main
          ? `node ${pkg.main}`
          : 'node dist/index.js';

    notes.push(
      hasTsOrBuild
        ? 'Detected Node.js / TypeScript backend service. Will compile and run via systemd behind Nginx proxy.'
        : 'Detected Node.js backend service. Will run via systemd behind Nginx proxy.',
    );

    return {
      stackType: 'NODE_APP',
      runtimeKind: 'node',
      packageManager: pm,
      isHeavyBuild: hasTsOrBuild,
      installCommand: installCmdForJs(pm, hasLock),
      buildCommand,
      startCommand,
      outputDirectory: hasTsOrBuild ? 'dist' : null,
      hestiaTemplate: 'deploymgr-proxy',
      sharedPaths: [],
      recommendedHealthPath: '/',
      notes,
    };
  }

  // 6. PHP / WordPress Application
  const hasPhpFiles =
    fileSet.has('index.php') ||
    fileSet.has('composer.json') ||
    fileSet.has('wp-config.php') ||
    fileSet.has('wp-login.php') ||
    snapshot.files.some((f) => f.toLowerCase().endsWith('.php'));

  if (hasPhpFiles) {
    const isWordPress =
      fileSet.has('wp-login.php') || fileSet.has('wp-content') || fileSet.has('wp-config.php');
    const hasComposer = fileSet.has('composer.json');

    notes.push(
      isWordPress
        ? 'Detected WordPress PHP site. Will preserve wp-content/uploads across releases.'
        : 'Detected PHP application. Will serve via HestiaCP Nginx + PHP-FPM.',
    );

    return {
      stackType: 'PHP',
      runtimeKind: 'php',
      packageManager: hasComposer ? 'composer' : 'none',
      isHeavyBuild: false,
      installCommand: hasComposer
        ? 'composer install --no-dev --optimize-autoloader --no-interaction --no-scripts'
        : null,
      buildCommand: null,
      startCommand: null,
      outputDirectory: null,
      hestiaTemplate: 'deploymgr-php',
      sharedPaths: isWordPress ? ['wp-content/uploads'] : [],
      recommendedHealthPath: '/',
      notes,
    };
  }

  // 7. Static HTML/CSS/JS fallback
  notes.push(
    'Detected Static HTML/CSS/JS site. Will serve directly via Nginx with zero RAM overhead.',
  );
  return {
    stackType: 'STATIC_HTML',
    runtimeKind: 'static',
    packageManager: 'none',
    isHeavyBuild: false,
    installCommand: null,
    buildCommand: null,
    startCommand: null,
    outputDirectory: null,
    hestiaTemplate: 'deploymgr-static',
    sharedPaths: [],
    recommendedHealthPath: '/',
    notes,
  };
}
