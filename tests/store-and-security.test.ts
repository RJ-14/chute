import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { evaluateGuardrail } from '../src/main/security/guardrails';

const tempFiles: string[] = [];

afterEach(() => {
  while (tempFiles.length > 0) {
    const f = tempFiles.pop()!;
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }
});

describe('LocalStore (SQLite)', () => {
  it('persists settings, sessions, interactions, and per-mode latency metrics', async () => {
    const dbPath = path.join(os.tmpdir(), `chute-test-${Date.now()}.sqlite`);
    tempFiles.push(dbPath);

    const store = new LocalStore(dbPath);
    await store.init();

    const updated = store.updateSettings({ activeMode: 'fast-path', dryRun: false });
    expect(updated.activeMode).toBe('fast-path');
    expect(updated.dryRun).toBe(false);

    const session = store.createSession('Click Save', 'fast-path', 'demo-instant');
    store.recordInteraction(session.id, 'user', 'Click Save', 'fast-path', 0);
    store.recordInteraction(session.id, 'assistant', 'Clicked Save', 'fast-path', 42);
    store.recordMetric(session.id, 'fast-path', 42, 65, 25);
    store.recordMetric(session.id, 'fast-path', 88, 120, 30);

    const summary = store.getMetricsSummary();
    const fast = summary.find((m) => m.mode === 'fast-path')!;
    expect(fast.runs).toBe(2);
    expect(fast.avgTtfaMs).toBe(65);
    expect(fast.p95TtfaMs).toBe(88);

    store.close();

    // Reload from disk to verify persistence
    const reloaded = new LocalStore(dbPath);
    await reloaded.init();
    expect(reloaded.getSettings().activeMode).toBe('fast-path');
    expect(reloaded.listSessions().length).toBe(1);
    reloaded.close();
  });
});

describe('SecretVault', () => {
  it('encrypts secrets on disk and decrypts them cleanly', async () => {
    const vaultPath = path.join(os.tmpdir(), `chute-vault-${Date.now()}.json`);
    tempFiles.push(vaultPath);

    const v1 = new SecretVault(vaultPath);
    v1.setSecret('apiKey:gemini-live', 'sk-secret-test-value');
    expect(v1.hasSecret('apiKey:gemini-live')).toBe(true);

    await v1.flush();
    // Ensure plaintext is never written to disk
    const rawOnDisk = fs.readFileSync(vaultPath, 'utf8');
    expect(rawOnDisk).not.toContain('sk-secret-test-value');

    const v2 = new SecretVault(vaultPath);
    await v2.load();
    expect(v2.getSecret('apiKey:gemini-live')).toBe('sk-secret-test-value');
  });

  /** The system's encryption: here only the wrong way round, and sometimes locked. */
  const system = { locked: false, isAsyncEncryptionAvailable: async () => true, encryptStringAsync: async (t: string) => Buffer.from([...t].reverse().join('')), decryptStringAsync: async (b: Buffer) => {
    if (system.locked) throw new Error('locked');
    return { result: [...b.toString()].reverse().join(''), shouldReEncrypt: false };
  } };
  const open = async (file: string) => {
    const v = new SecretVault(file, system);
    await v.load();
    return v;
  };
  const file = () => {
    const f = path.join(os.tmpdir(), `chute-vault-${Math.random()}.json`);
    tempFiles.push(f);
    return f;
  };

  it('keeps every one of several quick changes, the last one of each', async () => {
    const f = file();
    const v = await open(f);
    v.setSecret('a', 'one');
    v.setSecret('b', 'two');
    v.setSecret('a', 'three');
    v.setSecret('c', 'four');
    v.deleteSecret('c');
    await v.flush();
    const again = await open(f);
    expect(['a', 'b', 'c'].map((k) => again.getSecret(k))).toEqual(['three', 'two', undefined]);
  });

  it('says so when a key could not be saved', async () => {
    const f = file();
    const v = new SecretVault(f, { ...system, encryptStringAsync: async () => { throw new Error('no keychain'); } });
    v.setSecret('a', 'one');
    await expect(v.flush()).rejects.toThrow('no keychain');
    await v.flush();
  });

  it.each(['null', '[]', '{"a":1}', 'x'])('starts with a file that holds %s', async (text) => {
    const f = file();
    fs.writeFileSync(f, text);
    expect((await open(f)).hasSecret('a')).toBe(false);
  });

  it('does not lose keys while the system keeps them locked', async () => {
    const f = file();
    const v = await open(f);
    v.setSecret('a', 'one');
    v.setSecret('b', 'two');
    await v.flush();
    system.locked = true;
    const shut = await open(f);
    expect(shut.hasSecret('a')).toBe(false);
    shut.setSecret('b', 'new');
    await shut.flush();
    system.locked = false;
    const again = await open(f);
    expect([again.getSecret('a'), again.getSecret('b')]).toEqual(['one', 'new']);
  });
});

describe('Security Guardrails', () => {
  it('blocks destructive shell text and dangerous system hotkeys when enabled', () => {
    expect(evaluateGuardrail({ type: 'type', text: 'rm -rf /tmp/foo' }, true).allowed).toBe(false);
    expect(evaluateGuardrail({ type: 'hotkey', keys: ['Alt', 'F4'] }, true).allowed).toBe(false);
    expect(evaluateGuardrail({ type: 'type', text: 'hello world' }, true).allowed).toBe(true);
    expect(evaluateGuardrail({ type: 'hotkey', keys: ['Ctrl', 'S'] }, true).allowed).toBe(true);
  });

  it('allows actions when guardrails are explicitly disabled', () => {
    expect(evaluateGuardrail({ type: 'hotkey', keys: ['Alt', 'F4'] }, false).allowed).toBe(true);
  });
});
