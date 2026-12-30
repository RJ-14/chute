import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Electron's `safeStorage`, without the calls that disappear in Electron 46. */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable: () => Promise<boolean>;
  encryptStringAsync: (plainText: string) => Promise<Buffer>;
  decryptStringAsync: (encrypted: Buffer) => Promise<{ result: string; shouldReEncrypt: boolean }>;
}

/** Chute's own API keys, encrypted by the system. The user's logins are in main/identity. */
export class SecretVault {
  private cache = new Map<string, string>();
  /** As they are on disk, also the ones that cannot be read now: a keychain can be locked for a while. */
  private stored = new Map<string, string>();
  private fallbackKey: Buffer;
  private saving: Promise<void> = Promise.resolve();
  private failed?: Error;

  constructor(private filePath: string | null = null, private safeStorage?: SafeStorageLike) {
    // Machine-scoped fallback key when Electron safeStorage is unavailable (e.g. CI / unit tests)
    const seed = `${process.env.COMPUTERNAME || process.env.HOSTNAME || 'chute'}-vault-v1`;
    this.fallbackKey = crypto.createHash('sha256').update(seed).digest();
  }

  /** Before anything asks for a key. */
  async load(): Promise<void> {
    if (!this.filePath || !fs.existsSync(this.filePath)) return;
    let entries: Array<[string, unknown]>;
    try {
      entries = Object.entries(JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, unknown>);
    } catch {
      return; // Ignore corrupt vault file
    }
    for (const [key, encoded] of entries) {
      if (typeof encoded !== 'string') continue;
      this.stored.set(key, encoded);
      const value = await this.decrypt(encoded);
      if (value) this.cache.set(key, value);
    }
  }

  setSecret(key: string, value: string): void {
    const text = value.trim();
    if (!text) return this.deleteSecret(key);
    this.cache.set(key, text);
    this.save(async () => {
      const encoded = await this.encrypt(text);
      this.stored.set(key, encoded);
    });
  }

  getSecret(key: string): string | undefined {
    return this.cache.get(key);
  }

  keys(): string[] {
    return [...this.cache.keys()];
  }

  hasSecret(key: string): boolean {
    return this.cache.has(key);
  }

  deleteSecret(key: string): void {
    this.cache.delete(key);
    this.save(async () => void this.stored.delete(key));
  }

  /** Everything that was set is on disk; throws, once, when that did not work. */
  async flush(): Promise<void> {
    await this.saving;
    const { failed } = this;
    this.failed = undefined;
    if (failed) throw failed;
  }

  /** One after the other, so the last change is also the last one written. */
  private save(change: () => Promise<void>): void {
    this.saving = this.saving.then(async () => {
      await change();
      if (!this.filePath) return;
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const fresh = `${this.filePath}.new`;
      fs.writeFileSync(fresh, JSON.stringify(Object.fromEntries(this.stored), null, 2), { mode: 0o600 });
      fs.renameSync(fresh, this.filePath);
    }).catch((err: unknown) => {
      this.failed = err instanceof Error ? err : new Error(String(err));
    });
  }

  private async encrypt(plain: string): Promise<string> {
    if (await this.safeStorage?.isAsyncEncryptionAvailable()) return `os:${(await this.safeStorage!.encryptStringAsync(plain)).toString('base64')}`;
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.fallbackKey, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return `gcm:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
  }

  private async decrypt(encoded: string): Promise<string | undefined> {
    try {
      // Also reads what Electron's earlier calls wrote.
      if (encoded.startsWith('os:') && this.safeStorage) return (await this.safeStorage.decryptStringAsync(Buffer.from(encoded.slice(3), 'base64'))).result;
      if (encoded.startsWith('gcm:')) {
        const [, iv, tag, enc] = encoded.split(':').map((part) => Buffer.from(part, 'base64'));
        const decipher = crypto.createDecipheriv('aes-256-gcm', this.fallbackKey, iv);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
      }
    } catch {
      // Not now, or not on this computer.
    }
    return undefined;
  }
}
