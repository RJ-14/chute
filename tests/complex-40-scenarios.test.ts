// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import { nextExecutionMode, EXECUTION_MODES } from '../src/shared/modes';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { SkillManager } from '../src/main/skills/manager';
import { DryRunDriver } from '../src/main/os/dryrun';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { ChuteMcpServer } from '../src/main/mcp/mcpServer';
import { McpClientManager } from '../src/main/mcp/mcpClient';
import { TelemetryService } from '../src/main/analytics/telemetry';
import { evaluateGuardrail } from '../src/main/security/guardrails';
import { A11ySnapshot, ComputerAction, SessionStreamEvent } from '../src/shared/types';

class RecordingOSDriver extends DryRunDriver {
  executed: ComputerAction[] = [];
  snapshot: A11ySnapshot = {
    platform: 'win32',
    windowTitle: 'Google Analytics - Chute - Google Chrome',
    processName: 'chrome',
    capturedAt: Date.now(),
    captureDurationMs: 5,
    openWindows: [
      { title: 'Google Analytics - Chute - Google Chrome', processName: 'chrome' },
      { title: 'Logic Pro', processName: 'Logic Pro' },
    ],
    nodes: [
      { id: 'btn-1', role: 'Button', name: 'Reports', bounds: { x: 40, y: 120, width: 100, height: 32 } },
    ],
  };

  override async inspectA11yTree(): Promise<A11ySnapshot> {
    return this.snapshot;
  }

  override async execute(action: ComputerAction): Promise<void> {
    this.executed.push(action);
  }
}

describe('Chute 40 Progressive-Complexity Verification Suite', () => {
  // =========================================================================
  // TIER 1: Core Foundations, Persistence & Config (Tests 1–8)
  // =========================================================================
  it('T01: cycles execution modes cleanly and preserves mode definitions', () => {
    expect(nextExecutionMode('hybrid')).toBe('live-stream');
    expect(nextExecutionMode('live-stream')).toBe('fast-path');
    expect(nextExecutionMode('fast-path')).toBe('hybrid');
    expect(EXECUTION_MODES['fast-path'].usesVideoStream).toBe(false);
    expect(EXECUTION_MODES['hybrid'].usesAccessibilityTree).toBe(true);
  });

  it('T02: persists all v0.2 settings across SQLite reload', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t02-'));
    try {
      const dbPath = path.join(tmpDir, 'chute.sqlite');
      const s1 = new LocalStore(dbPath);
      await s1.init();
      s1.updateSettings({
        autoOrbMode: false,
        orbStyle: 'skydive-drop',
        mcpServerPort: 4999,
        analyticsEnabled: false,
      });
      s1.close();

      const s2 = new LocalStore(dbPath);
      await s2.init();
      const loaded = s2.getSettings();
      expect(loaded.autoOrbMode).toBe(false);
      expect(loaded.orbStyle).toBe('skydive-drop');
      expect(loaded.mcpServerPort).toBe(4999);
      expect(loaded.analyticsEnabled).toBe(false);
      s2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T03: SecretVault stores, retrieves, detects, and clears secrets safely', () => {
    const vault = new SecretVault(null);
    expect(vault.hasSecret('apiKey:cerebras')).toBe(false);
    vault.setSecret('apiKey:cerebras', 'csk-test-123456');
    expect(vault.hasSecret('apiKey:cerebras')).toBe(true);
    expect(vault.getSecret('apiKey:cerebras')).toBe('csk-test-123456');
    vault.setSecret('apiKey:cerebras', '');
    expect(vault.hasSecret('apiKey:cerebras')).toBe(false);
  });

  it('T04: registers 21 AI providers with valid https Get Key URLs', async () => {
    const store = new LocalStore(null);
    await store.init();
    const reg = new AIProviderRegistry(new SecretVault(null), store);
    const list = reg.listProviders();
    expect(list.length).toBeGreaterThanOrEqual(20);
    for (const p of list) {
      if (p.requiresApiKey) {
        expect(p.apiKeyUrl, `missing apiKeyUrl for ${p.id}`).toMatch(/^https:\/\//);
      }
    }
  });

  it('T05: performs persistent memory CRUD with category and appScope', async () => {
    const store = new LocalStore(null);
    await store.init();
    const m1 = store.addMemory('Prefer 7-day GA window', 'preference', 'chrome');
    const m2 = store.addMemory('Uses Logic Pro 11', 'app-note', 'Logic Pro');
    const all = store.listMemories(10);
    expect(all.length).toBe(2);
    expect(all.some((m) => m.id === m1.id && m.appScope === 'chrome')).toBe(true);
    store.deleteMemory(m2.id);
    expect(store.listMemories(10).length).toBe(1);
  });

  it('T06: seeds built-in skills and supports toggling and deleting', async () => {
    const store = new LocalStore(null);
    await store.init();
    const skills = store.listSkills();
    expect(skills.some((s) => /logic pro/i.test(s.name))).toBe(true);
    expect(skills.some((s) => /final cut/i.test(s.name))).toBe(true);
    const first = skills[0];
    store.toggleSkill(first.id, false);
    expect(store.listSkills().find((s) => s.id === first.id)?.enabled).toBe(false);
    store.deleteSkill(first.id);
    expect(store.listSkills().find((s) => s.id === first.id)).toBeUndefined();
  });

  it('T07: exports and re-imports portable Skill JSON cleanly', async () => {
    const store = new LocalStore(null);
    await store.init();
    const mgr = new SkillManager(store, new RecordingOSDriver(), new AIProviderRegistry(new SecretVault(null), store));
    const builtin = store.listSkills()[0];
    const json = mgr.exportSkillJson(builtin.id);
    const imported = mgr.importSkillJson(json);
    expect(imported.name).toBe(builtin.name);
    expect(imported.source).toBe('imported');
  });

  it('T08: tracks sessions, interactions, and actions and cascades session delete', async () => {
    const store = new LocalStore(null);
    await store.init();
    const sess = store.createSession('Test cascade', 'hybrid', 'groq-free');
    const inter = store.recordInteraction(sess.id, 'user', 'Hello', 'hybrid', 12);
    store.recordAction(inter.id, { type: 'wait', ms: 100 }, 'executed', 100);
    expect(store.listActionsForSession(sess.id).length).toBe(1);
    store.deleteSession(sess.id);
    expect(store.listSessions(10).find((s) => s.id === sess.id)).toBeUndefined();
  });

  // =========================================================================
  // TIER 2: Document I/O, Safety Guardrails & Heuristic Edge Cases (Tests 9–16)
  // =========================================================================
  it('T09: save_document writes Markdown and neutralizes path traversal (../)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t09-'));
    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Saved file',
        actions: [{ type: 'save_document', filename: '../../evil_escape.md', content: '# Safe Content', format: 'md' }],
        done: true,
        tokensEst: 20,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, { documentsDir: tmpDir });
      await orch.runCommand({ prompt: 'save', dryRun: false });
      expect(fs.existsSync(path.join(tmpDir, 'evil_escape.md'))).toBe(true);
      expect(fs.existsSync(path.resolve(tmpDir, '../../evil_escape.md'))).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T10: save_document with openAfterSave: true opens the saved file immediately', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t10-'));
    try {
      const opened: string[] = [];
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Saved and opened',
        actions: [{ type: 'save_document', filename: 'notes.md', content: '# Notes', openAfterSave: true }],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, {
        documentsDir: tmpDir,
        openFile: async (p) => { opened.push(p); },
      });
      await orch.runCommand({ prompt: 'save and open', dryRun: false });
      expect(opened).toEqual([path.join(tmpDir, 'notes.md')]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T11: open_file resolves bare filename inside documentsDir', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t11-'));
    try {
      const target = path.join(tmpDir, 'report.md');
      fs.writeFileSync(target, '# Report', 'utf8');
      const opened: string[] = [];
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Opening report',
        actions: [{ type: 'open_file', path: 'report.md' }],
        done: true,
        tokensEst: 10,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, {
        documentsDir: tmpDir,
        openFile: async (p) => { opened.push(p); },
      });
      await orch.runCommand({ prompt: 'open report.md', dryRun: false });
      expect(opened).toEqual([target]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T12: open_file handles missing file gracefully without throwing', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t12-'));
    try {
      const opened: string[] = [];
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Trying to open missing file',
        actions: [{ type: 'open_file', path: 'does_not_exist.md' }],
        done: true,
        tokensEst: 10,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, {
        documentsDir: tmpDir,
        openFile: async (p) => { opened.push(p); },
      });
      const res = await orch.runCommand({ prompt: 'open missing', dryRun: false });
      expect(res.status).toBe('completed');
      expect(opened.length).toBe(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T13: save_document writes valid JSON with .json extension', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t13-'));
    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Saved JSON',
        actions: [{ type: 'save_document', filename: 'cfg', content: '{"theme":"dark"}', format: 'json' }],
        done: true,
        tokensEst: 12,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, { documentsDir: tmpDir });
      await orch.runCommand({ prompt: 'save json', dryRun: false });
      const raw = fs.readFileSync(path.join(tmpDir, 'cfg.json'), 'utf8');
      expect(JSON.parse(raw)).toEqual({ theme: 'dark' });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T14: safety guardrails block dangerous typing/hotkeys when enabled', () => {
    const badType = evaluateGuardrail({ type: 'type', text: 'rm -rf /' }, true);
    expect(badType.allowed).toBe(false);
    const safeType = evaluateGuardrail({ type: 'type', text: 'hello world' }, true);
    expect(safeType.allowed).toBe(true);
    const bypassed = evaluateGuardrail({ type: 'type', text: 'rm -rf /' }, false);
    expect(bypassed.allowed).toBe(true);
  });

  it('T15: offline heuristic never mistakes version strings or .json filenames for URLs', async () => {
    const store = new LocalStore(null);
    await store.init();
    const reg = new AIProviderRegistry(new SecretVault(null), store);
    const p1 = await reg.plan('demo-instant', {
      prompt: 'Save config.json with version 0.2.11 and v0.2',
      mode: 'fast-path',
      signal: new AbortController().signal,
    });
    expect(p1.actions.some((a) => a.type === 'open_url')).toBe(false);
  });

  it('T16: offline heuristic extracts real domains and scroll intents cleanly', async () => {
    const store = new LocalStore(null);
    await store.init();
    const reg = new AIProviderRegistry(new SecretVault(null), store);
    const p1 = await reg.plan('demo-instant', {
      prompt: 'Open omnisyncfi.nl in Chrome',
      mode: 'fast-path',
      signal: new AbortController().signal,
    });
    expect(p1.actions.some((a) => a.type === 'open_url' && a.url.includes('omnisyncfi.nl'))).toBe(true);

    const p2 = await reg.plan('demo-instant', {
      prompt: 'Scroll down please',
      mode: 'fast-path',
      signal: new AbortController().signal,
    });
    expect(p2.actions.some((a) => a.type === 'scroll' && a.deltaY > 0)).toBe(true);
  });

  // =========================================================================
  // TIER 3: Multi-Step Loops, Live Steering & Interactive Questions (Tests 17–24)
  // =========================================================================
  it('T17: chains 3 multi-step Observe -> Plan -> Act cycles until done: true', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    let step = 0;
    vi.spyOn(providers, 'planWithFailover').mockImplementation(async () => {
      step++;
      return {
        summary: `Step ${step}`,
        answer: step === 3 ? 'All 3 steps complete' : undefined,
        actions: [{ type: 'scroll', x: 500, y: 500, deltaY: 120 }],
        done: step === 3,
        tokensEst: 20,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      };
    });
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
    const res = await orch.runCommand({ prompt: '3-step scroll', dryRun: false });
    expect(res.stepsExecuted).toBe(3);
    expect(res.answerText).toBe('All 3 steps complete');
  });

  it('T18: applies mid-flight live steering without interrupting current step', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    let calls = 0;
    let receivedSteering: string[] = [];
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);

    vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
      calls++;
      if (calls === 1) {
        orch.queueSteering('Switch to 7-day range', false);
        return {
          summary: 'Step 1',
          actions: [{ type: 'scroll', x: 100, y: 100, deltaY: 80 }],
          done: true,
          tokensEst: 15,
          usedProviderId: 'groq-free',
          usedModel: 'gpt-oss',
          usedModelLabel: 'Groq',
          failoverUsed: false,
          attempts: [],
        };
      }
      receivedSteering = req.liveSteering || [];
      return {
        summary: 'Applied steering',
        answer: 'Switched to 7-day range',
        actions: [],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      };
    });

    const res = await orch.runCommand({ prompt: 'Check stats', dryRun: false });
    expect(calls).toBe(2);
    expect(receivedSteering).toContain('Switch to 7-day range');
    expect(res.answerText).toBe('Switched to 7-day range');
  });

  it('T19: immediate live steering pivot aborts slow in-flight step and pivots cleanly', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);

    let calls = 0;
    vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
      calls++;
      if (calls === 1) {
        return new Promise((_resolve, reject) => {
          req.signal.addEventListener('abort', () => reject(new Error('Aborted for pivot')));
          setTimeout(() => orch.queueSteering('Pivot to Matomo instead', true), 15);
        });
      }
      return {
        summary: 'Pivoted to Matomo',
        answer: `Pivoted: ${(req.liveSteering || []).join(', ')}`,
        actions: [],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      };
    });

    const res = await orch.runCommand({ prompt: 'Check GA', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.answerText).toContain('Pivot to Matomo instead');
  });

  it('T20: ask_user pauses execution and resumes with user confirmation answer', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    let step = 0;
    vi.spyOn(providers, 'planWithFailover').mockImplementation(async () => {
      step++;
      if (step === 1) {
        return {
          summary: 'Confirming send',
          actions: [{ type: 'ask_user', question: 'Send email?', kind: 'confirm', suggestions: ['Yes, send', 'No, cancel'] }],
          done: false,
          tokensEst: 20,
          usedProviderId: 'groq-free',
          usedModel: 'gpt-oss',
          usedModelLabel: 'Groq',
          failoverUsed: false,
          attempts: [],
        };
      }
      return {
        summary: 'Sent email',
        answer: 'Email sent.',
        actions: [],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      };
    });

    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, {
      onSessionEvent: (ev) => {
        if (ev.pendingQuestion) {
          setTimeout(() => orch.answerQuestion(ev.pendingQuestion!.id, 'Yes, send'), 10);
        }
      },
    });
    const res = await orch.runCommand({ prompt: 'Send email', dryRun: false });
    expect(res.status).toBe('completed');
    expect(res.answerText).toBe('Email sent.');
    expect(step).toBe(2);
  });

  it('T21: ask_user cancellation stops immediately without running follow-up actions', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    const driver = new RecordingOSDriver();
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Asking before delete',
      actions: [
        { type: 'ask_user', question: 'Delete everything?', kind: 'confirm', suggestions: ['Yes', 'No, cancel'] },
        { type: 'hotkey', keys: ['ctrl', 'a'] },
      ],
      done: false,
      tokensEst: 20,
      usedProviderId: 'groq-free',
      usedModel: 'gpt-oss',
      usedModelLabel: 'Groq',
      failoverUsed: false,
      attempts: [],
    });

    const orch = new SessionOrchestrator(store, driver, providers, {
      onSessionEvent: (ev) => {
        if (ev.pendingQuestion) {
          setTimeout(() => orch.answerQuestion(ev.pendingQuestion!.id, 'No, cancel'), 10);
        }
      },
    });
    const res = await orch.runCommand({ prompt: 'Delete files', dryRun: false });
    expect(res.answerText).toContain('Cancelled');
    expect(driver.executed.length).toBe(0);
  });

  it('T22: interrupt() while waiting on ask_user aborts cleanly and clears question', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Asking question',
      actions: [{ type: 'ask_user', question: 'Continue?', kind: 'confirm' }],
      done: false,
      tokensEst: 10,
      usedProviderId: 'groq-free',
      usedModel: 'gpt-oss',
      usedModelLabel: 'Groq',
      failoverUsed: false,
      attempts: [],
    });
    const events: SessionStreamEvent[] = [];
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, {
      onSessionEvent: (ev) => {
        events.push(ev);
        if (ev.pendingQuestion) {
          setTimeout(() => orch.interrupt(), 10);
        }
      },
    });
    const res = await orch.runCommand({ prompt: 'Ask and interrupt', dryRun: false });
    expect(res.status).toBe('interrupted');
    expect(events.some((e) => e.pendingQuestion === null)).toBe(true);
  });

  it('T23: caps wait action at <= 1000ms even if model asks for 9000ms', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Waiting',
      actions: [{ type: 'wait', ms: 9000 }],
      done: true,
      tokensEst: 10,
      usedProviderId: 'groq-free',
      usedModel: 'gpt-oss',
      usedModelLabel: 'Groq',
      failoverUsed: false,
      attempts: [],
    });
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
    const t0 = Date.now();
    await orch.runCommand({ prompt: 'wait', dryRun: false });
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(2500);
  });

  it('T24: skips redundant focus_window when active foreground window already matches', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const driver = new RecordingOSDriver();
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Focusing Chrome',
      actions: [{ type: 'focus_window', appName: 'chrome', titleContains: 'Analytics' }],
      done: true,
      tokensEst: 10,
      usedProviderId: 'groq-free',
      usedModel: 'gpt-oss',
      usedModelLabel: 'Groq',
      failoverUsed: false,
      attempts: [],
    });
    const orch = new SessionOrchestrator(store, driver, providers);
    await orch.runCommand({ prompt: 'focus chrome', dryRun: false });
    expect(driver.executed.filter((a) => a.type === 'focus_window').length).toBe(0);
  });

  // =========================================================================
  // TIER 4: Bidirectional MCP Server, Client, Shorthand & Self-Correction (Tests 25–32)
  // =========================================================================
  it('T25: ChuteMcpServer serves /health, initialize, and ping over loopback HTTP', async () => {
    const store = new LocalStore(null);
    await store.init();
    const driver = new RecordingOSDriver();
    const orch = new SessionOrchestrator(store, driver, new AIProviderRegistry(new SecretVault(null), store));
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      const h = await fetch(`http://127.0.0.1:${st.port}/health`);
      expect(h.ok).toBe(true);
      const ping = await fetch(st.endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      const pj = (await ping.json()) as { result?: Record<string, unknown> };
      expect(pj.result).toEqual({});
    } finally {
      await srv.stop();
    }
  });

  it('T26: ChuteMcpServer tools/list exposes all 10 Chute tools with schemas', async () => {
    const store = new LocalStore(null);
    await store.init();
    const driver = new RecordingOSDriver();
    const orch = new SessionOrchestrator(store, driver, new AIProviderRegistry(new SecretVault(null), store));
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      const res = await fetch(st.endpointUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
      });
      const json = (await res.json()) as { result: { tools: Array<{ name: string }> } };
      expect(json.result.tools.length).toBe(10);
      expect(json.result.tools.some((t) => t.name === 'chute_inspect_ui')).toBe(true);
    } finally {
      await srv.stop();
    }
  });

  it('T27: ChuteMcpServer serves resources/list and resources/read for all 4 URIs', async () => {
    const store = new LocalStore(null);
    await store.init();
    const driver = new RecordingOSDriver();
    const orch = new SessionOrchestrator(store, driver, new AIProviderRegistry(new SecretVault(null), store));
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      for (const uri of ['chute://status', 'chute://memories', 'chute://skills', 'chute://nerd-stats']) {
        const res = await fetch(st.endpointUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri } }),
        });
        const json = (await res.json()) as { result: { contents: Array<{ text: string }> } };
        expect(JSON.parse(json.result.contents[0].text)).toBeDefined();
      }
    } finally {
      await srv.stop();
    }
  });

  it('T28: McpClientManager connects to ChuteMcpServer and invokes chute_set_caption', async () => {
    const store = new LocalStore(null);
    await store.init();
    const driver = new RecordingOSDriver();
    const orch = new SessionOrchestrator(store, driver, new AIProviderRegistry(new SecretVault(null), store));
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const client = new McpClientManager(store);
    const st = await srv.start(0);
    try {
      const conn = await client.addServer({ name: 'Self', transport: 'http', url: st.endpointUrl, enabled: true });
      const res = await client.callTool(conn.config.id, 'chute_set_caption', { text: 'Live from MCP' });
      expect(res.ok).toBe(true);
      expect(orch.getOverlayState().caption?.text).toBe('Live from MCP');
    } finally {
      client.disposeAll();
      await srv.stop();
    }
  });

  it('T29: SessionOrchestrator accepts mcp_call with "args" alias instead of "arguments"', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
    const driver = new RecordingOSDriver();
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    const client = new McpClientManager(store);
    const orch = new SessionOrchestrator(store, driver, providers, {}, undefined, client);
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      const conn = await client.addServer({ name: 'Self', transport: 'http', url: st.endpointUrl, enabled: true });
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Setting mode via args alias',
        actions: [
          {
            type: 'mcp_call',
            serverId: conn.config.id,
            toolName: 'chute_set_mode',
            args: { mode: 'live-stream' },
          } as unknown as ComputerAction,
        ],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      await orch.runCommand({ prompt: 'switch mode', dryRun: false });
      expect(store.getSettings().activeMode).toBe('live-stream');
    } finally {
      client.disposeAll();
      await srv.stop();
    }
  });

  it('T30: SessionOrchestrator auto-normalizes MCP tool name emitted directly as action.type', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
    const driver = new RecordingOSDriver();
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    const client = new McpClientManager(store);
    const orch = new SessionOrchestrator(store, driver, providers, {}, undefined, client);
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      await client.addServer({ name: 'Self', transport: 'http', url: st.endpointUrl, enabled: true });
      vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
        summary: 'Shorthand MCP memory call',
        actions: [
          { type: 'chute_add_memory', content: 'Shorthand MCP works!', category: 'fact' } as unknown as ComputerAction,
        ],
        done: true,
        tokensEst: 15,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      });
      await orch.runCommand({ prompt: 'remember shorthand', dryRun: false });
      expect(store.listMemories(10).some((m) => m.content === 'Shorthand MCP works!')).toBe(true);
    } finally {
      client.disposeAll();
      await srv.stop();
    }
  });

  it('T31: MCP validation error feeds schema hint back to LLM for automatic step-2 self-correction', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
    const driver = new RecordingOSDriver();
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    const client = new McpClientManager(store);
    const orch = new SessionOrchestrator(store, driver, providers, {}, undefined, client);
    const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
    const st = await srv.start(0);
    try {
      const conn = await client.addServer({ name: 'Self', transport: 'http', url: st.endpointUrl, enabled: true });
      let step = 0;
      vi.spyOn(providers, 'planWithFailover').mockImplementation(async () => {
        step++;
        if (step === 1) {
          return {
            summary: 'Missing mode arg',
            actions: [{ type: 'mcp_call', serverId: conn.config.id, toolName: 'chute_set_mode', arguments: {} }],
            done: true,
            tokensEst: 15,
            usedProviderId: 'groq-free',
            usedModel: 'gpt-oss',
            usedModelLabel: 'Groq',
            failoverUsed: false,
            attempts: [],
          };
        }
        return {
          summary: 'Fixed mode arg',
          actions: [{ type: 'mcp_call', serverId: conn.config.id, toolName: 'chute_set_mode', arguments: { mode: 'fast-path' } }],
          done: true,
          tokensEst: 15,
          usedProviderId: 'groq-free',
          usedModel: 'gpt-oss',
          usedModelLabel: 'Groq',
          failoverUsed: false,
          attempts: [],
        };
      });
      const res = await orch.runCommand({ prompt: 'set fast-path', dryRun: false });
      expect(res.status).toBe('completed');
      expect(step).toBe(2);
      expect(store.getSettings().activeMode).toBe('fast-path');
    } finally {
      client.disposeAll();
      await srv.stop();
    }
  });

  it('T32: McpClientManager handles unreachable HTTP server gracefully and supports delete', async () => {
    const store = new LocalStore(null);
    await store.init();
    const client = new McpClientManager(store, vi.fn(async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch);
    const st = await client.addServer({ name: 'Dead Server', transport: 'http', url: 'http://127.0.0.1:1/mcp', enabled: true });
    expect(st.status).toBe('error');
    expect(st.error).toContain('ECONNREFUSED');
    await client.deleteServer(st.config.id);
    expect(client.listServers().length).toBe(0);
  });

  // =========================================================================
  // TIER 5: Failover, Cooldowns, Nerd Stats, Telemetry & Composite Flow (Tests 33–40)
  // =========================================================================
  it('T33: failover chain skips unconfigured keys and recovers from HTTP 500 to next provider', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    vault.setSecret('apiKey:openrouter-free', 'or-test');
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      const s = String(url);
      if (s.includes('groq.com')) {
        return new Response('Internal Error', { status: 500 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ summary: 'Recovered via OpenRouter', actions: [], done: true }) } }],
          usage: { prompt_tokens: 111, completion_tokens: 22 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const reg = new AIProviderRegistry(vault, store, mockFetch);
    const res = await reg.planWithFailover({
      prompt: 'test failover',
      mode: 'fast-path',
      signal: new AbortController().signal,
    });
    expect(res.usedProviderId).toBe('openrouter-free');
    expect(res.failoverUsed).toBe(true);
    expect(res.promptTokens).toBe(111);
    expect(res.completionTokens).toBe(22);
  });

  it('T34: per-provider cooldown fast-skips a 429 provider on subsequent requests', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    vault.setSecret('apiKey:openrouter-free', 'or-test');
    let groqHits = 0;
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('groq.com')) {
        groqHits++;
        return new Response('Rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ summary: 'OK', actions: [], done: true }) } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const reg = new AIProviderRegistry(vault, store, mockFetch);
    await reg.planWithFailover({ prompt: 'q1', mode: 'fast-path', signal: new AbortController().signal });
    await reg.planWithFailover({ prompt: 'q2', mode: 'fast-path', signal: new AbortController().signal });
    expect(groqHits).toBe(1); // Second call skipped Groq immediately via cooldown!
  });

  it('T35: retries transient 429 once before dropping to offline heuristic', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    vault.setSecret('apiKey:groq-free', 'gsk-test');
    let groqHits = 0;
    const mockFetch = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('groq.com')) {
        groqHits++;
        if (groqHits === 1) return new Response('Rate limited', { status: 429 });
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ summary: 'Succeeded on retry!', actions: [], done: true }) } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error('offline');
    }) as unknown as typeof fetch;

    const reg = new AIProviderRegistry(vault, store, mockFetch);
    const res = await reg.planWithFailover({ prompt: 'retry test', mode: 'fast-path', signal: new AbortController().signal });
    expect(groqHits).toBe(2);
    expect(res.usedProviderId).toBe('groq-free');
    expect(res.summary).toBe('Succeeded on retry!');
  });

  it('T36: records real prompt/completion tokens and tok/s into Nerd Stats', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Token tracked run',
      actions: [],
      done: true,
      tokensEst: 350,
      promptTokens: 250,
      completionTokens: 100,
      tokensEstimated: false,
      usedProviderId: 'cerebras',
      usedModel: 'llama-3.3-70b',
      usedModelLabel: 'Cerebras',
      failoverUsed: false,
      attempts: [],
    });
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
    await orch.runCommand({ prompt: 'measure tokens', dryRun: false });
    const stats = store.getNerdStats(10);
    expect(stats.totalRuns).toBe(1);
    expect(stats.totalPromptTokens).toBe(250);
    expect(stats.totalCompletionTokens).toBe(100);
    expect(stats.recentRuns[0].tokensEstimated).toBe(false);
  });

  it('T37: records Verifier steering notes inside reasoningTrace', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: true });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    let step = 0;
    vi.spyOn(providers, 'planWithFailover').mockImplementation(async () => {
      step++;
      return {
        summary: `Actor step ${step}`,
        answer: step === 2 ? 'Verified 142 users' : undefined,
        actions: [],
        done: true,
        tokensEst: 25,
        promptTokens: 50,
        completionTokens: 25,
        usedProviderId: 'groq-free',
        usedModel: 'gpt-oss',
        usedModelLabel: 'Groq',
        failoverUsed: false,
        attempts: [],
      };
    });
    let verifyCalls = 0;
    vi.spyOn(providers, 'verifyGoalCompletion').mockImplementation(async () => {
      verifyCalls++;
      if (verifyCalls === 1) {
        return { achieved: false, confidence: 0.9, steering: 'Extract exact user count', verifierModelLabel: 'Gemini Critic' };
      }
      return { achieved: true, confidence: 0.98, answer: 'Verified 142 users', verifierModelLabel: 'Gemini Critic' };
    });

    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
    const res = await orch.runCommand({ prompt: 'check users', dryRun: false });
    expect(res.verified).toBe(true);
    const trace = store.getNerdStats(5).recentRuns[0].reasoningTrace;
    expect(trace.length).toBe(2);
    expect(trace[0].verifierNote).toContain('Extract exact user count');
  });

  it('T38: Supervisor Verifier extracts authoritative answer when achieved: true', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: true });
    const providers = new AIProviderRegistry(new SecretVault(null), store);
    vi.spyOn(providers, 'planWithFailover').mockResolvedValue({
      summary: 'Checked screen',
      actions: [],
      done: true,
      tokensEst: 20,
      usedProviderId: 'groq-free',
      usedModel: 'gpt-oss',
      usedModelLabel: 'Groq',
      failoverUsed: false,
      attempts: [],
    });
    vi.spyOn(providers, 'verifyGoalCompletion').mockResolvedValue({
      achieved: true,
      confidence: 0.99,
      answer: 'Exact count: 418 views',
      verifierModelLabel: 'Critic',
    });
    const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
    const res = await orch.runCommand({ prompt: 'how many views', dryRun: false });
    expect(res.answerText).toBe('Exact count: 418 views');
    expect(res.verified).toBe(true);
  });

  it('T39: TelemetryService strictly honors opt-out and sends zero requests when disabled', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ analyticsEnabled: false });
    const spyFetch = vi.fn() as unknown as typeof fetch;
    const tel = new TelemetryService(
      store,
      { appVersion: '0.2.11', platform: 'win32', arch: 'x64', isPackaged: true },
      spyFetch,
    );
    await tel.trackStartupAndInstallerSummary(false);
    await tel.trackSessionCompleted({ mode: 'hybrid', actionsCount: 3, dryRun: false });
    expect(spyFetch).not.toHaveBeenCalled();
  });

  it('T40: Full composite workflow (Memory + Skill + MCP + Save + Confirm + Open + Nerd Stats)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t40-'));
    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
      store.addMemory('Save reports as Markdown', 'preference');

      const driver = new RecordingOSDriver();
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      const skills = new SkillManager(store, driver, providers);
      const client = new McpClientManager(store);
      const opened: string[] = [];

      const orch = new SessionOrchestrator(
        store,
        driver,
        providers,
        {
          documentsDir: tmpDir,
          openFile: async (p) => { opened.push(p); },
          onSessionEvent: (ev) => {
            if (ev.pendingQuestion) {
              setTimeout(() => orch.answerQuestion(ev.pendingQuestion!.id, 'Yes, open it'), 10);
            }
          },
        },
        skills,
        client,
      );

      const srv = new ChuteMcpServer(store, driver, orch, '0.2.11');
      const st = await srv.start(0);
      try {
        const conn = await client.addServer({ name: 'Chute MCP', transport: 'http', url: st.endpointUrl, enabled: true });

        let step = 0;
        vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
          step++;
          if (step === 1) {
            expect(req.memories?.some((m) => m.content.includes('Markdown'))).toBe(true);
            expect(req.mcpTools?.some((t) => t.name === 'chute_get_status')).toBe(true);
            return {
              summary: 'Fetching status via MCP',
              actions: [{ type: 'mcp_call', serverId: conn.config.id, toolName: 'chute_get_status', arguments: {} }],
              done: false,
              tokensEst: 40,
              promptTokens: 120,
              completionTokens: 40,
              usedProviderId: 'groq-free',
              usedModel: 'gpt-oss',
              usedModelLabel: 'Groq',
              failoverUsed: false,
              attempts: [],
            };
          }
          if (step === 2) {
            return {
              summary: 'Saving report and asking to open',
              actions: [
                { type: 'save_document', filename: 'composite_report.md', content: '# Chute Status 0.2.11', format: 'md' },
                { type: 'ask_user', question: 'Open composite_report.md?', kind: 'confirm', suggestions: ['Yes, open it', 'No, cancel'] },
              ],
              done: false,
              tokensEst: 50,
              promptTokens: 140,
              completionTokens: 50,
              usedProviderId: 'groq-free',
              usedModel: 'gpt-oss',
              usedModelLabel: 'Groq',
              failoverUsed: false,
              attempts: [],
            };
          }
          return {
            summary: 'Opening composite_report.md',
            answer: 'Composite report saved and opened.',
            actions: [{ type: 'open_file', path: 'composite_report.md' }],
            done: true,
            tokensEst: 25,
            promptTokens: 160,
            completionTokens: 25,
            usedProviderId: 'groq-free',
            usedModel: 'gpt-oss',
            usedModelLabel: 'Groq',
            failoverUsed: false,
            attempts: [],
          };
        });

        const res = await orch.runCommand({ prompt: 'Run full composite workflow', dryRun: false });
        expect(res.status).toBe('completed');
        expect(step).toBe(3);
        expect(fs.existsSync(path.join(tmpDir, 'composite_report.md'))).toBe(true);
        expect(opened).toEqual([path.join(tmpDir, 'composite_report.md')]);
        const stats = store.getNerdStats(5);
        expect(stats.totalPromptTokens).toBe(420);
        expect(stats.totalCompletionTokens).toBe(115);
        expect(stats.recentRuns[0].reasoningTrace.length).toBe(3);
      } finally {
        client.disposeAll();
        await srv.stop();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T41: rejects save_document containing {{placeholder}} templates and auto-retries with real content', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-t41-'));
    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);
      let step = 0;
      vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
        step++;
        if (step === 1) {
          return {
            summary: 'Trying to save template placeholders',
            actions: [
              {
                type: 'save_document',
                filename: 'blog_summary.md',
                content: '1. **{{title1}}** - {{excerpt1}}',
                format: 'md',
              },
            ],
            done: true,
            tokensEst: 20,
            usedProviderId: 'groq-free',
            usedModel: 'gpt-oss',
            usedModelLabel: 'Groq',
            failoverUsed: false,
            attempts: [],
          };
        }
        expect(req.previousSteps?.some((s) => s.includes('UNRESOLVED PLACEHOLDERS'))).toBe(true);
        return {
          summary: 'Saved real blog summary',
          answer: 'Saved real summary.',
          actions: [
            {
              type: 'save_document',
              filename: 'blog_summary.md',
              content: '# OmniSyncFi Blog\n1. **Multi-Room Audio Sync** - Sub-millisecond playback across devices.',
              format: 'md',
            },
          ],
          done: true,
          tokensEst: 30,
          usedProviderId: 'groq-free',
          usedModel: 'gpt-oss',
          usedModelLabel: 'Groq',
          failoverUsed: false,
          attempts: [],
        };
      });

      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers, { documentsDir: tmpDir });
      const res = await orch.runCommand({ prompt: 'Summarize blog posts', dryRun: false });
      expect(res.status).toBe('completed');
      expect(step).toBe(2);
      const saved = fs.readFileSync(path.join(tmpDir, 'blog_summary.md'), 'utf8');
      expect(saved).not.toContain('{{title1}}');
      expect(saved).toContain('Multi-Room Audio Sync');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('T42: fetch_url extracts clean readable blog text & links and feeds it to Step 2 for summary', async () => {
    const http = await import('node:http');
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`
        <html><head><script>console.log("ignore me")</script></head>
        <body>
          <article>
            <h2><a href="/blog/synced-audio">Whole-Home Multi-Room Synced Audio</a></h2>
            <p>How OmniSyncFi aligns PC, Mac, and turntable playback to sub-millisecond accuracy.</p>
          </article>
        </body></html>
      `);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;

    try {
      const store = new LocalStore(null);
      await store.init();
      store.updateSettings({ dryRun: false, verifierEnabled: false });
      const providers = new AIProviderRegistry(new SecretVault(null), store);

      let step = 0;
      let sawBlogText = false;
      vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
        step++;
        if (step === 1) {
          return {
            summary: 'Fetching blog index',
            actions: [{ type: 'fetch_url', url: `http://127.0.0.1:${port}/blog` }],
            done: false,
            tokensEst: 20,
            usedProviderId: 'groq-free',
            usedModel: 'gpt-oss',
            usedModelLabel: 'Groq',
            failoverUsed: false,
            attempts: [],
          };
        }
        sawBlogText = Boolean(
          req.previousSteps?.some(
            (s) => s.includes('Whole-Home Multi-Room Synced Audio') && !s.includes('ignore me'),
          ),
        );
        return {
          summary: 'Summarized blog',
          answer: 'The blog covers whole-home multi-room synced audio to sub-millisecond accuracy.',
          actions: [],
          done: true,
          tokensEst: 25,
          usedProviderId: 'groq-free',
          usedModel: 'gpt-oss',
          usedModelLabel: 'Groq',
          failoverUsed: false,
          attempts: [],
        };
      });

      const orch = new SessionOrchestrator(store, new RecordingOSDriver(), providers);
      const res = await orch.runCommand({ prompt: 'Summarize the blog', dryRun: false });
      expect(res.status).toBe('completed');
      expect(step).toBe(2);
      expect(sawBlogText).toBe(true);
      expect(res.answerText).toContain('sub-millisecond');
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });
});
