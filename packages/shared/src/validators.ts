import { z } from 'zod';

/**
 * RFC 1123 domain validation. Rejects protocols, slashes, wildcards, whitespace, and shell characters.
 */
export const DOMAIN_REGEX = /^(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Strict HestiaCP Linux username validation (allows mixed-case HestiaCP usernames like LDMwebsite).
 */
export const HESTIA_USER_REGEX = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;

/**
 * Safe Git branch name validation (blocks leading '-', '..', whitespace, control chars, shell chars).
 */
export const GIT_BRANCH_REGEX = /^(?!-)(?!.*(?:\.\.|@\{|\/\/|\\|\s))[A-Za-z0-9._/-]{1,120}$/;

/**
 * Safe Release ID validation (alphanumeric, hyphen, underscore only).
 */
export const RELEASE_ID_REGEX = /^[a-zA-Z0-9_-]{6,64}$/;

/**
 * Safe Environment Variable Key validation.
 */
export const ENV_KEY_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;

/**
 * Safe Health Check URL path (must start with '/', no whitespace or control characters).
 */
export const HEALTH_PATH_REGEX = /^\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]{0,200}$/;

/**
 * Safe PHP version format (e.g. "8.2", "8.3", "8.4").
 */
export const PHP_VERSION_REGEX = /^\d{1,2}\.\d{1,2}$/;

/**
 * Relative subdirectory path for monorepos (no leading slash, no '..', no shell characters).
 */
export const RELATIVE_SUBDIR_REGEX = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/;

export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(DOMAIN_REGEX, 'Invalid domain name');

export const hestiaUserSchema = z
  .string()
  .trim()
  .regex(HESTIA_USER_REGEX, 'Invalid HestiaCP username');

export const gitBranchSchema = z
  .string()
  .trim()
  .regex(GIT_BRANCH_REGEX, 'Invalid Git branch name')
  .refine((val) => !val.endsWith('/') && !val.endsWith('.lock'), 'Invalid Git branch suffix');

export const releaseIdSchema = z
  .string()
  .trim()
  .regex(RELEASE_ID_REGEX, 'Invalid release identifier');

export const envKeySchema = z
  .string()
  .trim()
  .regex(ENV_KEY_REGEX, 'Invalid environment variable key');

export const healthPathSchema = z
  .string()
  .trim()
  .regex(HEALTH_PATH_REGEX, 'Health check path must start with /');

export const phpVersionSchema = z
  .string()
  .trim()
  .regex(PHP_VERSION_REGEX, 'Invalid PHP version format (expected e.g. 8.3)');

export const rootDirectorySchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/^\/+|\/+$/g, ''))
  .refine(
    (v) => v === '' || v === '.' || RELATIVE_SUBDIR_REGEX.test(v),
    'Root directory must be a safe relative path without ..',
  );

export const gitRepoUrlSchema = z
  .string()
  .trim()
  .min(10)
  .max(500)
  .refine(
    (url) =>
      /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._/-]+(?:\.git)?$/.test(url) ||
      /^git@[A-Za-z0-9.-]+:[A-Za-z0-9._/-]+(?:\.git)?$/.test(url),
    'Repository URL must be a valid HTTPS or SSH Git URL',
  );

export const portSchema = z.number().int().min(1024).max(65535);

/**
 * Validates that a resolved filesystem path stays strictly inside an expected base directory.
 */
export function isPathStrictlyInside(baseDir: string, targetPath: string): boolean {
  const normalizedBase = baseDir.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedTarget = targetPath.replace(/\\/g, '/').replace(/\/+$/, '');
  if (normalizedTarget === normalizedBase) {
    return true;
  }
  return normalizedTarget.startsWith(`${normalizedBase}/`);
}
