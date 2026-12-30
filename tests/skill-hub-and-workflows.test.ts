import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { SkillManager } from '../src/main/skills/manager';
import { scrubSkillForSharing } from '../src/main/skills/privacy';
import {
  formatSkillForPrompt,
  normalizePriority,
  normalizeSteps,
  resolveTemplate,
  scoreSkillMatch,
} from '../src/main/skills/workflow';
import type { ChuteSkill } from '../src/shared/types';
import type { OSDriver } from '../src/main/os/driver';
import type { AIProviderRegistry } from '../src/main/ai/providers';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on locked files.
    }
  }
});

describe('Extended multi-step skill engine', () => {
  it('normalizes step order, clamps waits/timeouts/retries, and formats prompt workflows', () => {
    const steps = normalizeSteps([
      {
        id: 'b',
        order: 5,
        title: 'Export asset',
        instruction: 'Save to {{output_name}}',
        actionHint: 'hotkey',
        waitBeforeMs: 50000,
        waitAfterMs: 400,
        timeoutMs: 250,
        retries: 9,
        onError: 'ask_user',
        requiresConfirm: true,
        expect: 'Dialog closes',
      },
      {
        id: 'a',
        order: 1,
        title: 'Focus app',
        instruction: 'Bring {{app}} to front',
        actionHint: 'custom',
        waitAfterMs: 200,
      },
    ]);

    expect(steps).toHaveLength(2);
    expect(steps[0].id).toBe('a');
    expect(steps[0].order).toBe(1);
    expect(steps[1].id).toBe('b');
    expect(steps[1].order).toBe(2);
    expect(steps[1].waitBeforeMs).toBe(30_000);
    expect(steps[1].timeoutMs).toBe(1_000);
    expect(steps[1].retries).toBe(5);
    expect(steps[1].requiresConfirm).toBe(true);
    expect(normalizePriority(250)).toBe(100);
    expect(normalizePriority(-10)).toBe(1);

    const skill: ChuteSkill = {
      id: 'sk-1',
      slug: 'export-assets',
      name: 'Export Assets',
      appName: 'Figma',
      platform: 'all',
      category: 'creative',
      description: 'Export layers cleanly',
      instructions: 'Select the frame first.',
      shortcuts: [{ keys: 'Cmd+Shift+E', action: 'Export' }],
      priority: 85,
      variables: [{ name: 'output_name', label: 'File name', type: 'text', defaultValue: 'hero.png' }],
      steps,
      author: 'Tester',
      version: '1.0.0',
      enabled: true,
      source: 'learned',
      createdAt: 1,
      updatedAt: 1,
    };

    expect(resolveTemplate('Export {{output_name}} to {{missing}}', skill.variables)).toBe(
      'Export hero.png to {{missing}}',
    );
    const compiled = formatSkillForPrompt(skill);
    expect(compiled).toContain('priority 85');
    expect(compiled).toContain('1. Focus app');
    expect(compiled).toContain('2. Export asset');
    expect(compiled).toContain('wait 30000ms before');
    expect(compiled).toContain('ask_user to confirm first');
    expect(compiled).toContain('verify: Dialog closes');
    expect(compiled).toContain('Save to hero.png');
  });

  it('scores matches by URL trigger, window title, keyword, and execution priority', () => {
    const lowPriority: ChuteSkill = {
      id: 'low',
      slug: 'low',
      name: 'General Browser',
      appName: 'Chrome',
      platform: 'all',
      category: 'browser',
      description: 'General',
      instructions: 'Use shortcuts.',
      shortcuts: [],
      priority: 20,
      author: 'Test',
      version: '1.0.0',
      enabled: true,
      source: 'learned',
      createdAt: 1,
      updatedAt: 1,
    };

    const highPriority: ChuteSkill = {
      ...lowPriority,
      id: 'high',
      slug: 'high',
      name: 'Linear Triage',
      priority: 90,
      triggers: { urlPatterns: ['linear.app'], keywords: ['triage'] },
    };

    const ctx = {
      prompt: 'triage incoming issues',
      activeWindowTitle: 'Inbox - Chrome',
      processName: 'Chrome',
      activeUrl: 'https://linear.app/team/inbox',
      platform: 'darwin' as const,
    };

    expect(scoreSkillMatch(highPriority, ctx)).toBeGreaterThan(scoreSkillMatch(lowPriority, ctx));
  });

  it('scrubs personal data before sharing and reports findings', () => {
    const homeSample = '/' + 'Users' + '/alex/Documents/report.pdf';
    const tokenSample = 'Bearer ' + 'a1b2c3d4e5f6g7h8i9j0';
    const skill: ChuteSkill = {
      id: 'sk-priv',
      slug: 'priv',
      name: 'Send report to alex@company.example',
      appName: 'Mail',
      platform: 'all',
      category: 'productivity',
      description: `Uploads ${homeSample} to http://192.168.1.44:8080/api?token=secret12345`,
      instructions: `Use header ${tokenSample} and send to alex@company.example.`,
      shortcuts: [],
      steps: [
        {
          id: 's1',
          order: 1,
          title: 'Open file',
          instruction: `Open ${homeSample}`,
        },
      ],
      author: 'Alex',
      version: '1.0.0',
      enabled: true,
      source: 'learned',
      createdAt: 1,
      updatedAt: 1,
    };

    const { cleaned, findings } = scrubSkillForSharing(skill);
    expect(cleaned.name).not.toContain('alex@company.example');
    expect(cleaned.name).toContain('{{email}}');
    expect(cleaned.description).toContain('~/Documents/report.pdf');
    expect(cleaned.description).toContain('{{local_host}}');
    expect(cleaned.description).not.toContain('secret12345');
    expect(cleaned.instructions).not.toContain('a1b2c3d4e5f6g7h8i9j0');
    expect(cleaned.steps?.[0].instruction).toBe('Open ~/Documents/report.pdf');
    expect(findings.length).toBeGreaterThanOrEqual(4);
  });
});

describe('SkillManager store persistence, sharing, and Skill Hub auth', () => {
  const fakeDriver = {
    platform: 'darwin',
    inspectA11yTree: vi.fn(async () => ({
      platform: 'darwin',
      windowTitle: 'Figma - Design',
      processName: 'Figma',
      nodes: [{ role: 'button', name: 'Export' }],
    })),
  } as unknown as OSDriver;

  const fakeProviders = {
    synthesizeSkillJson: vi.fn(async () => null),
  } as unknown as AIProviderRegistry;

  it('persists multi-step workflows in SQLite and supports v2 export/import + share preview', async () => {
    const dir = makeTempDir('chute-skills-');
    const store = new LocalStore(path.join(dir, 'chute.db'));
    await store.init();
    const vault = new SecretVault(dir);
    const mgr = new SkillManager(store, fakeDriver, fakeProviders, vi.fn(), undefined, vault);

    const saved = mgr.saveSkill({
      name: 'Release Checklist',
      appName: 'Code',
      category: 'dev',
      description: 'Run checks in order',
      instructions: 'Execute each step carefully.',
      priority: 82,
      tags: ['release', 'ci'],
      triggers: { keywords: ['release checklist'] },
      variables: [{ name: 'branch', label: 'Branch', type: 'text', defaultValue: 'main' }],
      steps: [
        { id: 's1', order: 1, title: 'Run tests', instruction: 'Run tests on {{branch}}', waitAfterMs: 500, retries: 2, onError: 'retry' },
        { id: 's2', order: 2, title: 'Tag release', instruction: 'Create tag', requiresConfirm: true },
      ],
    });

    const reloaded = mgr.listSkills().find((s) => s.id === saved.id)!;
    expect(reloaded.priority).toBe(82);
    expect(reloaded.steps).toHaveLength(2);
    expect(reloaded.steps?.[0].waitAfterMs).toBe(500);
    expect(reloaded.steps?.[1].requiresConfirm).toBe(true);
    expect(reloaded.variables?.[0].defaultValue).toBe('main');
    expect(reloaded.tags).toEqual(['release', 'ci']);

    const exported = mgr.exportSkillJson(saved.id);
    expect(exported).toContain('"schema": "chute-skill/v2"');
    const imported = mgr.importSkillJson(exported);
    expect(imported.steps).toHaveLength(2);
    expect(imported.priority).toBe(82);

    const preview = mgr.prepareSharePreview(saved.id);
    expect(preview.defaultShare).toBe(true);
    expect(preview.findings).toEqual([]);
    store.close();
  });

  it('handles in-app login, device browser login, search, star, and scrubbed publish', async () => {
    const dir = makeTempDir('chute-hub-auth-');
    const store = new LocalStore(path.join(dir, 'chute.db'));
    await store.init();
    store.updateSettings({ skillHubUrl: 'http://hub.local' });
    const vault = new SecretVault(dir);

    const calls: Array<{ url: string; method: string; auth?: string; body?: Record<string, unknown> }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      const headers = (init?.headers || {}) as Record<string, string>;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ url, method, auth: headers.Authorization, body });

      if (url.endsWith('/api/auth/login')) {
        return new Response(
          JSON.stringify({
            token: 'app_tok_12345678901234567890',
            user: { id: 'u1', handle: 'rj', displayName: 'RJ', email: 'rj@example.com' },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            user: headers.Authorization ? { id: 'u1', handle: 'rj', displayName: 'RJ' } : null,
            githubEnabled: true,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/auth/device/start')) {
        return new Response(
          JSON.stringify({ code: 'ABCD-2345', pollToken: 'poll_1234567890', verificationUrl: 'http://hub.local/connect?code=ABCD-2345', expiresAt: Date.now() + 60000 }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/auth/device/poll')) {
        return new Response(
          JSON.stringify({
            status: 'approved',
            token: 'device_tok_12345678901234567890',
            user: { id: 'u1', handle: 'rj', displayName: 'RJ' },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/skills?')) {
        return new Response(JSON.stringify({ skills: [{ id: 'hub-1', name: 'GeoGuessr', appName: 'Chrome' }], total: 1 }), { status: 200 });
      }
      if (url.endsWith('/api/skills/hub-1/star')) {
        return new Response(JSON.stringify({ ok: true, starred: true, stars: 12 }), { status: 200 });
      }
      if (url.endsWith('/api/skills') && method === 'POST') {
        return new Response(
          JSON.stringify({ skill: { ...(body || {}), id: 'hub-new', authorHandle: 'rj' } }),
          { status: 201 },
        );
      }
      if (url.endsWith('/api/auth/logout')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const mgr = new SkillManager(store, fakeDriver, fakeProviders, mockFetch as unknown as typeof fetch, undefined, vault);

    const loginRes = await mgr.hubLogin('rj', 'password123');
    expect(loginRes.ok).toBe(true);
    expect(vault.getSecret('skillHub:token')).toBe('app_tok_12345678901234567890');

    const acct = await mgr.hubAccount();
    expect(acct.signedIn).toBe(true);
    expect(acct.githubEnabled).toBe(true);

    const searchRes = await mgr.searchHub({ query: 'geo', category: 'game', platform: 'darwin', sort: 'stars' });
    expect(searchRes.ok).toBe(true);
    expect(searchRes.skills).toHaveLength(1);

    const starRes = await mgr.starHubSkill('hub-1');
    expect(starRes.ok).toBe(true);
    expect(starRes.stars).toBe(12);

    const local = mgr.saveSkill({
      name: 'Email bob@example.com workflow',
      appName: 'Mail',
      instructions: 'Send email to bob@example.com',
      steps: [{ id: 's1', order: 1, title: 'Compose', instruction: 'Write message', waitAfterMs: 300 }],
    });
    const pubRes = await mgr.publishToHub(local.id);
    expect(pubRes.ok).toBe(true);
    const postCall = calls.find((c) => c.url.endsWith('/api/skills') && c.method === 'POST')!;
    expect(postCall.auth).toBe('Bearer app_tok_12345678901234567890');
    expect(String(postCall.body?.instructions)).toContain('{{email}}');
    expect(String(postCall.body?.instructions)).not.toContain('bob@example.com');

    await mgr.hubLogout();
    expect(vault.getSecret('skillHub:token')).toBeUndefined();

    const devStart = await mgr.hubStartBrowserLogin();
    expect(devStart.ok).toBe(true);
    const devPoll = await mgr.hubPollBrowserLogin(devStart.code!, devStart.pollToken!);
    expect(devPoll.status).toBe('approved');
    expect(vault.getSecret('skillHub:token')).toBe('device_tok_12345678901234567890');
    store.close();
  });
});
