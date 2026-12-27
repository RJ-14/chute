import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { DryRunDriver } from '../src/main/os/dryrun';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SkillManager } from '../src/main/skills/manager';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';

// No network: a model running on this computer (Ollama) must not answer for the built-in rules.
const offline = (async () => {
  throw new TypeError('fetch failed');
}) as typeof fetch;

describe('v0.2 Pro Providers, Memory, Save Document, Skills & Live Steering', () => {
  it('registers Pro & frontier providers alongside free-tier providers', async () => {
    const store = new LocalStore(null);
    await store.init();
    const reg = new AIProviderRegistry(new SecretVault(null), store);
    const ids = reg.listProviders().map((p) => p.id);

    expect(ids).toContain('gemini-pro');
    expect(ids).toContain('openai-realtime');
    expect(ids).toContain('anthropic');
    expect(ids).toContain('deepseek');
    expect(ids).toContain('xai-grok');
    expect(ids).toContain('mistral');
    expect(ids).toContain('perplexity');
    expect(ids).toContain('together');
    expect(ids).toContain('custom-openai');
  });

  it('seeds built-in skills (Logic Pro, FCPX, Browser Games), learns apps, and exports/imports JSON', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    const osDriver = new DryRunDriver();
    const providers = new AIProviderRegistry(vault, store, offline);
    const manager = new SkillManager(store, osDriver, providers);

    const skills = manager.listSkills();
    expect(skills.some((s) => s.appName === 'Logic Pro')).toBe(true);
    expect(skills.some((s) => s.appName === 'Final Cut Pro')).toBe(true);
    expect(skills.some((s) => s.category === 'game')).toBe(true);

    // Learn active app (offline fallback synthesis)
    const learned = await manager.learnActiveApp({ appName: 'Ableton Live', goalHint: 'Record clip' });
    expect(learned.appName).toBe('Ableton Live');
    expect(learned.source).toBe('learned');

    // Export and re-import portable JSON
    const json = manager.exportSkillJson(learned.id);
    const imported = manager.importSkillJson(json);
    expect(imported.name).toBe(learned.name);
    expect(imported.source).toBe('imported');
  });

  it('executes save_document, remember, and mid-flight live steering without interrupting flow', async () => {
    const tmpDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-docs-'));
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'fake-key');
    store.updateSettings({
      activeMode: 'fast-path',
      activeProvider: 'groq-free',
      autoFailover: false,
      verifierEnabled: false,
      dryRun: false,
    });

    let call = 0;
    let sawLiveSteer = false;
    let orchestrator!: SessionOrchestrator;

    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      call++;
      const bodyStr = String(init?.body || '');
      if (bodyStr.includes('Also include bounce rate')) {
        sawLiveSteer = true;
      }
      if (call === 1) {
        // Queue a live steering note while step 1 is running (without interrupting!)
        orchestrator.queueSteering('Also include bounce rate', false);
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    summary: 'Reading site metrics',
                    done: false,
                    actions: [
                      {
                        type: 'remember',
                        content: 'User tracks omnisyncfi.nl weekly',
                        category: 'preference',
                        appScope: 'chrome',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  summary: 'Saved summary with bounce rate.',
                  answer: '1,420 visits, 34% bounce rate.',
                  done: true,
                  actions: [
                    {
                      type: 'save_document',
                      filename: 'omnisyncfi-report',
                      format: 'md',
                      content: '# Report\n- Visits: 1,420\n- Bounce Rate: 34%\n',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const providers = new AIProviderRegistry(vault, store, mockFetch as unknown as typeof fetch);
    const osDriver = new DryRunDriver();
    const skills = new SkillManager(store, osDriver, providers);
    orchestrator = new SessionOrchestrator(store, osDriver, providers, { documentsDir: tmpDocs }, skills);

    const res = await orchestrator.runCommand({
      prompt: 'Summarize omnisyncfi.nl analytics and save it to a document',
      mode: 'fast-path',
    });

    expect(res.status).toBe('completed');
    expect(sawLiveSteer).toBe(true);
    expect(store.listMemories().some((m) => m.content.includes('omnisyncfi.nl'))).toBe(true);
    expect(res.savedFiles?.length).toBe(1);
    expect(fs.existsSync(res.savedFiles![0])).toBe(true);
    expect(fs.readFileSync(res.savedFiles![0], 'utf8')).toContain('Bounce Rate: 34%');

    fs.rmSync(tmpDocs, { recursive: true, force: true });
  });
});
