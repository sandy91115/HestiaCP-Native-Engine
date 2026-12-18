import { describe, expect, it } from 'vitest';
import {
  domainSchema,
  gitBranchSchema,
  gitRepoUrlSchema,
  hestiaUserSchema,
  isPathStrictlyInside,
  rootDirectorySchema,
} from './validators';

describe('Security Validators', () => {
  it('accepts valid domains and rejects injection payloads', () => {
    expect(domainSchema.safeParse('api.client-site.co.in').success).toBe(true);
    expect(domainSchema.safeParse('evil.com; rm -rf /').success).toBe(false);
    expect(domainSchema.safeParse('https://example.com').success).toBe(false);
    expect(domainSchema.safeParse('../etc/passwd').success).toBe(false);
  });

  it('prevents git flag injection on branch names', () => {
    expect(gitBranchSchema.safeParse('main').success).toBe(true);
    expect(gitBranchSchema.safeParse('release/v2.1').success).toBe(true);
    expect(gitBranchSchema.safeParse('--upload-pack=evil').success).toBe(false);
    expect(gitBranchSchema.safeParse('feat..bad').success).toBe(false);
  });

  it('validates Hestia usernames and repo URLs strictly', () => {
    expect(hestiaUserSchema.safeParse('client_web1').success).toBe(true);
    expect(hestiaUserSchema.safeParse('LDMwebsite').success).toBe(true);
    expect(hestiaUserSchema.safeParse('root;id').success).toBe(false);
    expect(gitRepoUrlSchema.safeParse('https://github.com/org/my-app.git').success).toBe(true);
    expect(gitRepoUrlSchema.safeParse('git@github.com:org/my-app.git').success).toBe(true);
    expect(gitRepoUrlSchema.safeParse('file:///etc/passwd').success).toBe(false);
  });

  it('prevents path traversal in rootDirectory and path confinement check', () => {
    expect(rootDirectorySchema.safeParse('apps/api').success).toBe(true);
    expect(rootDirectorySchema.safeParse('').success).toBe(true);
    expect(rootDirectorySchema.safeParse('../../etc').success).toBe(false);

    expect(isPathStrictlyInside('/home/user/web/a.com', '/home/user/web/a.com/releases/r1')).toBe(
      true,
    );
    expect(isPathStrictlyInside('/home/user/web/a.com', '/home/user/web/a.com-evil/x')).toBe(false);
  });
});
