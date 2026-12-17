import { describe, expect, it } from 'vitest';
import * as crypto from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';

describe('CryptoService', () => {
  const testKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const service = new CryptoService(new ConfigService({ MASTER_ENCRYPTION_KEY: testKey }));

  it('encrypts and decrypts secrets cleanly with AES-256-GCM', () => {
    const plain = 'DATABASE_URL=postgres://user:supersecret@db:5432/prod';
    const enc = service.encrypt(plain);
    expect(enc.startsWith('v1:')).toBe(true);
    expect(enc).not.toContain('supersecret');
    expect(service.decrypt(enc)).toBe(plain);
  });

  it('hashes and verifies passwords via scrypt', async () => {
    const hash = await service.hashPassword('StrongPass!2026');
    expect(await service.verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await service.verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('verifies GitHub HMAC-SHA256 signatures accurately', () => {
    const body = Buffer.from('{"ref":"refs/heads/main"}');
    const secret = 'my_webhook_secret';
    const sig = `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`;
    expect(service.verifyGitHubSignature(body, secret, sig)).toBe(true);
    expect(service.verifyGitHubSignature(body, 'wrong', sig)).toBe(false);
  });

  it('generates valid OpenSSH ED25519 deploy key pair', () => {
    const pair = service.generateSshDeployKeyPair('deploymgr@api.example.com');
    expect(pair.publicKey.startsWith('ssh-ed25519 ')).toBe(true);
    expect(pair.privateKey).toContain('BEGIN PRIVATE KEY');
  });

  it('redacts secret values and inline git credentials from logs', () => {
    const line =
      'Cloning https://x-access-token:ghs_secret12345@github.com/org/app.git with API_KEY=super_secret_token_99';
    const masked = service.redactSecrets(line, ['super_secret_token_99', 'short']);
    expect(masked).not.toContain('ghs_secret12345');
    expect(masked).not.toContain('super_secret_token_99');
    expect(masked).toContain('***REDACTED***');
  });
});
