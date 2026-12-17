import * as crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };

@Injectable()
export class CryptoService {
  private readonly masterKey: Buffer;

  constructor(private readonly config: ConfigService) {
    const rawHex = this.config.get<string>('MASTER_ENCRYPTION_KEY') ?? '';
    if (!/^[0-9a-fA-F]{64}$/.test(rawHex)) {
      throw new Error(
        'MASTER_ENCRYPTION_KEY must be a 64-character hex string (32 bytes for AES-256-GCM)',
      );
    }
    this.masterKey = Buffer.from(rawHex, 'hex');
  }

  /**
   * Encrypts sensitive data (env values, PEM keys, tokens) using AES-256-GCM.
   * Output format: v1:<iv_b64>:<tag_b64>:<ciphertext_b64>
   */
  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 4 || parts[0] !== 'v1') {
      throw new Error('Unsupported encrypted payload format');
    }
    const iv = Buffer.from(parts[1]!, 'base64');
    const tag = Buffer.from(parts[2]!, 'base64');
    const ciphertext = Buffer.from(parts[3]!, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }

  /**
   * OWASP-grade password hashing using Node.js native OpenSSL scrypt (zero native C++ addon ABI issues).
   */
  async hashPassword(password: string): Promise<string> {
    const salt = crypto.randomBytes(16);
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, buf) => {
        if (err) reject(err);
        else resolve(buf);
      });
    });
    return `scrypt$${SCRYPT_PARAMS.N}$${SCRYPT_PARAMS.r}$${SCRYPT_PARAMS.p}$${salt.toString('base64')}$${derived.toString('base64')}`;
  }

  async verifyPassword(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number.parseInt(parts[1]!, 10);
    const r = Number.parseInt(parts[2]!, 10);
    const p = Number.parseInt(parts[3]!, 10);
    const salt = Buffer.from(parts[4]!, 'base64');
    const expected = Buffer.from(parts[5]!, 'base64');

    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, expected.length, { N, r, p }, (err, buf) => {
        if (err) reject(err);
        else resolve(buf);
      });
    });

    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  sha256Hex(value: string): string {
    return crypto.createHash('sha256').update(value).digest('hex');
  }

  randomTokenHex(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  }

  /**
   * Verifies GitHub X-Hub-Signature-256 header using constant-time comparison.
   */
  verifyGitHubSignature(rawBody: Buffer, secret: string, signatureHeader: string): boolean {
    if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
    const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signatureHeader, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  /**
   * Generates an ED25519 SSH key pair in OpenSSH format for per-project Git Deploy Keys.
   */
  generateSshDeployKeyPair(comment: string): { publicKey: string; privateKey: string } {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'der' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    // Extract raw 32-byte ED25519 public key from ASN.1 SPKI DER (last 32 bytes)
    const rawPub = publicKey.subarray(publicKey.length - 32);
    const keyType = Buffer.from('ssh-ed25519');
    const lenBuf = (b: Buffer) => {
      const l = Buffer.alloc(4);
      l.writeUInt32BE(b.length, 0);
      return l;
    };
    const opensshBlob = Buffer.concat([lenBuf(keyType), keyType, lenBuf(rawPub), rawPub]);
    const formattedPub = `ssh-ed25519 ${opensshBlob.toString('base64')} ${comment}`;

    return { publicKey: formattedPub, privateKey };
  }

  /**
   * Redacts known secret values from build/deployment log lines so secrets never leak to UI or DB.
   */
  redactSecrets(line: string, secrets: string[]): string {
    let out = line;
    for (const secret of secrets) {
      if (secret && secret.length >= 6) {
        out = out.split(secret).join('***REDACTED***');
      }
    }
    // Also scrub embedded https://user:token@ URLs
    out = out.replace(/(https?:\/\/)([^:@\s]+):([^@\s]+)@/gi, '$1***:***@');
    return out;
  }
}
