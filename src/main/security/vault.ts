import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface SafeStorageLike {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

export class SecretVault {
  private filePath: string | null;
  private cache = new Map<string, string>();
  private safeStorage?: SafeStorageLike;
  private fallbackKey: Buffer;

  constructor(filePath: string | null = null, safeStorage?: SafeStorageLike) {
    this.filePath = filePath;
    this.safeStorage = safeStorage;
    // Machine-scoped fallback key when Electron safeStorage is unavailable (e.g. CI / unit tests)
    const seed = `${process.env.COMPUTERNAME || process.env.HOSTNAME || 'freefall'}-vault-v1`;
    this.fallbackKey = crypto.createHash('sha256').update(seed).digest();
    this.load();
  }

  setSecret(key: string, value: string): void {
    if (!value.trim()) {
      this.cache.delete(key);
    } else {
      this.cache.set(key, value.trim());
    }
    this.save();
  }

  getSecret(key: string): string | undefined {
    return this.cache.get(key);
  }

  hasSecret(key: string): boolean {
    const val = this.cache.get(key);
    return typeof val === 'string' && val.length > 0;
  }

  deleteSecret(key: string): void {
    this.cache.delete(key);
    this.save();
  }

  private encrypt(plain: string): string {
    if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      return `os:${this.safeStorage.encryptString(plain).toString('base64')}`;
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.fallbackKey, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `gcm:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  private decrypt(encoded: string): string | undefined {
    try {
      if (encoded.startsWith('os:') && this.safeStorage?.isEncryptionAvailable()) {
        const buf = Buffer.from(encoded.slice(3), 'base64');
        return this.safeStorage.decryptString(buf);
      }
      if (encoded.startsWith('gcm:')) {
        const [, ivB64, tagB64, encB64] = encoded.split(':');
        const decipher = crypto.createDecipheriv(
          'aes-256-gcm',
          this.fallbackKey,
          Buffer.from(ivB64, 'base64'),
        );
        decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
        const dec = Buffer.concat([
          decipher.update(Buffer.from(encB64, 'base64')),
          decipher.final(),
        ]);
        return dec.toString('utf8');
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private load(): void {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, string>;
      for (const [k, v] of Object.entries(raw)) {
        const dec = this.decrypt(v);
        if (dec) this.cache.set(k, dec);
      }
    } catch {
      // Ignore corrupt vault file
    }
  }

  private save(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const out: Record<string, string> = {};
    for (const [k, v] of this.cache.entries()) {
      out[k] = this.encrypt(v);
    }
    fs.writeFileSync(this.filePath, JSON.stringify(out, null, 2), { mode: 0o600 });
  }
}
