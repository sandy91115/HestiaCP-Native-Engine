import { describe, expect, it } from 'vitest';
import { detectStackFromSnapshot } from './stack-detector';

describe('detectStackFromSnapshot', () => {
  it('detects Laravel with Vite frontend assets', () => {
    const plan = detectStackFromSnapshot({
      files: ['artisan', 'composer.json', 'package.json', 'pnpm-lock.yaml'],
      composerJson: { require: { 'laravel/framework': '^11.0' } },
      packageJson: { scripts: { build: 'vite build' }, devDependencies: { vite: '^6.0.0' } },
    });

    expect(plan.stackType).toBe('LARAVEL');
    expect(plan.runtimeKind).toBe('php');
    expect(plan.hestiaTemplate).toBe('deploymgr-laravel');
    expect(plan.outputDirectory).toBe('public');
    expect(plan.sharedPaths).toEqual(['storage']);
    expect(plan.isHeavyBuild).toBe(true);
    expect(plan.buildCommand).toContain('pnpm run build');
  });

  it('detects NestJS TypeScript backend', () => {
    const plan = detectStackFromSnapshot({
      files: ['package.json', 'nest-cli.json', 'tsconfig.json', 'package-lock.json'],
      packageJson: {
        scripts: { build: 'nest build', 'start:prod': 'node dist/main' },
        dependencies: { '@nestjs/core': '^11.0.0' },
      },
    });

    expect(plan.stackType).toBe('NESTJS');
    expect(plan.runtimeKind).toBe('node');
    expect(plan.hestiaTemplate).toBe('deploymgr-proxy');
    expect(plan.startCommand).toBe('npm run start:prod');
    expect(plan.recommendedHealthPath).toBe('/health');
  });

  it('distinguishes Next.js Static Export vs Next.js SSR', () => {
    const staticPlan = detectStackFromSnapshot({
      files: ['package.json', 'next.config.mjs', 'pnpm-lock.yaml'],
      packageJson: { scripts: { build: 'next build' }, dependencies: { next: '15.0.0' } },
      nextConfigContent: "export default { output: 'export' };",
    });
    expect(staticPlan.stackType).toBe('NEXT_STATIC');
    expect(staticPlan.runtimeKind).toBe('static');
    expect(staticPlan.outputDirectory).toBe('out');

    const ssrPlan = detectStackFromSnapshot({
      files: ['package.json', 'next.config.ts'],
      packageJson: { scripts: { build: 'next build' }, dependencies: { next: '15.0.0' } },
      nextConfigContent: 'export default { reactStrictMode: true };',
    });
    expect(ssrPlan.stackType).toBe('NEXT_SSR');
    expect(ssrPlan.runtimeKind).toBe('node');
    expect(ssrPlan.hestiaTemplate).toBe('deploymgr-proxy');
  });

  it('detects React + Vite SPA', () => {
    const plan = detectStackFromSnapshot({
      files: ['package.json', 'vite.config.ts', 'index.html'],
      packageJson: {
        scripts: { build: 'vite build' },
        dependencies: { react: '^19.0.0' },
        devDependencies: { vite: '^6.0.0' },
      },
    });

    expect(plan.stackType).toBe('REACT_VITE');
    expect(plan.runtimeKind).toBe('static');
    expect(plan.outputDirectory).toBe('dist');
    expect(plan.hestiaTemplate).toBe('deploymgr-spa');
  });

  it('detects generic Node.js Express TypeScript API', () => {
    const plan = detectStackFromSnapshot({
      files: ['package.json', 'tsconfig.json'],
      packageJson: {
        scripts: { build: 'tsc', start: 'node dist/server.js' },
        dependencies: { express: '^5.0.0' },
      },
    });

    expect(plan.stackType).toBe('NODE_APP');
    expect(plan.runtimeKind).toBe('node');
    expect(plan.buildCommand).toBe('npm run build');
    expect(plan.startCommand).toBe('npm run start');
  });

  it('detects vanilla PHP and WordPress', () => {
    const wpPlan = detectStackFromSnapshot({
      files: ['index.php', 'wp-login.php', 'wp-config.php'],
    });
    expect(wpPlan.stackType).toBe('PHP');
    expect(wpPlan.sharedPaths).toEqual(['wp-content/uploads']);
  });

  it('detects plain HTML/CSS/JS static site', () => {
    const htmlPlan = detectStackFromSnapshot({
      files: ['index.html', 'styles.css', 'app.js'],
    });
    expect(htmlPlan.stackType).toBe('STATIC_HTML');
    expect(htmlPlan.runtimeKind).toBe('static');
    expect(htmlPlan.isHeavyBuild).toBe(false);
    expect(htmlPlan.installCommand).toBeNull();
  });
});
