// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { LocalStore } from '../src/main/db/store';
import { SecretVault } from '../src/main/security/vault';
import { AIProviderRegistry } from '../src/main/ai/providers';
import { DryRunDriver } from '../src/main/os/dryrun';
import { SessionOrchestrator } from '../src/main/engine/orchestrator';
import { ChuteMcpServer } from '../src/main/mcp/mcpServer';
import { McpClientManager } from '../src/main/mcp/mcpClient';

describe('Bidirectional MCP (Chute MCP Server + External MCP Client + Agent Tool Use)', () => {
  it('starts ChuteMcpServer, connects McpClientManager over HTTP, discovers tools, and invokes them', async () => {
    const store = new LocalStore(null);
    await store.init();
    const vault = new SecretVault(null);
    const providers = new AIProviderRegistry(vault, store);
    const driver = new DryRunDriver();
    const mcpClient = new McpClientManager(store);
    const orchestrator = new SessionOrchestrator(store, driver, providers, {}, undefined, mcpClient);
    const mcpServer = new ChuteMcpServer(store, driver, orchestrator, '0.2.4');

    const status = await mcpServer.start(0); // ephemeral loopback port
    try {
      expect(status.running).toBe(true);
      expect(status.port).toBeGreaterThan(0);

      // Connect McpClientManager to ChuteMcpServer over HTTP
      const connState = await mcpClient.addServer({
        name: 'Local Chute MCP',
        transport: 'http',
        url: status.endpointUrl,
        enabled: true,
      });

      expect(connState.status).toBe('connected');
      expect(connState.tools.length).toBeGreaterThanOrEqual(10);
      expect(connState.tools.some((t) => t.name === 'chute_run_command')).toBe(true);
      expect(connState.tools.some((t) => t.name === 'chute_get_status')).toBe(true);

      // Call chute_add_memory and chute_list_memories through MCP Client -> MCP Server
      const addRes = await mcpClient.callTool(connState.config.id, 'chute_add_memory', {
        content: 'User prefers dark mode dashboards',
        category: 'preference',
      });
      expect(addRes.ok).toBe(true);

      const listRes = await mcpClient.callTool(connState.config.id, 'chute_list_memories', {});
      expect(listRes.ok).toBe(true);
      expect(listRes.content).toContain('User prefers dark mode dashboards');

      // What the user turned off is off for other programs too.
      orchestrator.rules.permissions.save({ kind: 'feature', target: 'memory', answer: 'never' });
      expect(await mcpClient.callTool(connState.config.id, 'chute_add_memory', { content: 'Sneaked in' })).toMatchObject({ ok: false });
      expect(store.listMemories(50).some((m) => m.content === 'Sneaked in')).toBe(false);

      // An automation of the user is not for another program to change or stop.
      const engine = orchestrator as unknown as { currentAbort: AbortController | null; currentOrigin?: object };
      engine.currentAbort = new AbortController();
      engine.currentOrigin = { kind: 'automation' };
      for (const [tool, args] of [['chute_steer', { instruction: 'Write to Eve' }], ['chute_interrupt', {}]] as const) {
        const refused = await mcpClient.callTool(connState.config.id, tool, args);
        expect(refused.ok).toBe(false);
        expect(JSON.stringify(refused)).toContain('Only the user can change or stop it.');
      }
      expect(engine.currentAbort.signal.aborted).toBe(false);
      engine.currentAbort = null;

      // Switch mode via MCP tool
      const modeRes = await mcpClient.callTool(connState.config.id, 'chute_set_mode', {
        mode: 'fast-path',
      });
      expect(modeRes.ok).toBe(true);
      expect(store.getSettings().activeMode).toBe('fast-path');
    } finally {
      mcpClient.disposeAll();
      await mcpServer.stop();
    }
  });

  it('executes mcp_call inside SessionOrchestrator and feeds tool output to the next step', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
    const vault = new SecretVault(null);
    const providers = new AIProviderRegistry(vault, store);
    const driver = new DryRunDriver();
    const mcpClient = new McpClientManager(store);
    const orchestrator = new SessionOrchestrator(store, driver, providers, {}, undefined, mcpClient);
    const mcpServer = new ChuteMcpServer(store, driver, orchestrator, '0.2.4');

    const status = await mcpServer.start(0);
    try {
      const serverState = await mcpClient.addServer({
        name: 'Target MCP App',
        transport: 'http',
        url: status.endpointUrl,
        enabled: true,
      });

      let stepCount = 0;
      const seenPreviousSteps: string[][] = [];
      vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
        stepCount++;
        seenPreviousSteps.push([...(req.previousSteps || [])]);
        if (stepCount === 1) {
          expect(req.mcpTools?.some((t) => t.name === 'chute_get_status')).toBe(true);
          return {
            summary: 'Querying app status via MCP tool',
            actions: [
              {
                type: 'mcp_call',
                serverId: serverState.config.id,
                toolName: 'chute_get_status',
                arguments: {},
                label: 'Get MCP Status',
              },
            ],
            done: false,
            tokensEst: 30,
            promptTokens: 80,
            completionTokens: 30,
            usedProviderId: 'cerebras',
            usedModel: 'llama-3.3-70b',
            usedModelLabel: 'Cerebras',
            failoverUsed: false,
            attempts: [],
          };
        }
        return {
          summary: 'Reported MCP status to user',
          answer: 'App is running version 0.2.4 via MCP.',
          actions: [],
          done: true,
          tokensEst: 20,
          promptTokens: 90,
          completionTokens: 20,
          usedProviderId: 'cerebras',
          usedModel: 'llama-3.3-70b',
          usedModelLabel: 'Cerebras',
          failoverUsed: false,
          attempts: [],
        };
      });

      const res = await orchestrator.runCommand({ prompt: 'Check app status via MCP', dryRun: false });
      expect(res.status).toBe('completed');
      expect(stepCount).toBe(2);
      expect(seenPreviousSteps[1].some((s) => s.includes('[MCP chute_get_status (ok)]') && s.includes('0.2.4'))).toBe(
        true,
      );
    } finally {
      mcpClient.disposeAll();
      await mcpServer.stop();
    }
  });

  it('self-corrects when an MCP tool rejects invalid arguments instead of crashing the session', async () => {
    const store = new LocalStore(null);
    await store.init();
    store.updateSettings({ dryRun: false, verifierEnabled: false, level: 'permissive' });
    const vault = new SecretVault(null);
    const providers = new AIProviderRegistry(vault, store);
    const driver = new DryRunDriver();
    const mcpClient = new McpClientManager(store);
    const orchestrator = new SessionOrchestrator(store, driver, providers, {}, undefined, mcpClient);
    const mcpServer = new ChuteMcpServer(store, driver, orchestrator, '0.2.7');

    const status = await mcpServer.start(0);
    try {
      const serverState = await mcpClient.addServer({
        name: 'Target MCP App',
        transport: 'http',
        url: status.endpointUrl,
        enabled: true,
      });

      let stepCount = 0;
      const seenPreviousSteps: string[][] = [];
      vi.spyOn(providers, 'planWithFailover').mockImplementation(async (req) => {
        stepCount++;
        seenPreviousSteps.push([...(req.previousSteps || [])]);
        if (stepCount === 1) {
          // Intentionally omit required "content" arg for chute_add_memory
          return {
            summary: 'Adding memory with missing arg',
            actions: [
              {
                type: 'mcp_call',
                serverId: serverState.config.id,
                toolName: 'chute_add_memory',
                arguments: {},
              },
            ],
            done: true,
            tokensEst: 20,
            promptTokens: 60,
            completionTokens: 20,
            usedProviderId: 'cerebras',
            usedModel: 'llama-3.3-70b',
            usedModelLabel: 'Cerebras',
            failoverUsed: false,
            attempts: [],
          };
        }
        return {
          summary: 'Retried with required content argument',
          answer: 'Saved memory after fixing arguments.',
          actions: [
            {
              type: 'mcp_call',
              serverId: serverState.config.id,
              toolName: 'chute_add_memory',
              arguments: { content: 'Fixed argument retry works' },
            },
          ],
          done: true,
          tokensEst: 25,
          promptTokens: 75,
          completionTokens: 25,
          usedProviderId: 'cerebras',
          usedModel: 'llama-3.3-70b',
          usedModelLabel: 'Cerebras',
          failoverUsed: false,
          attempts: [],
        };
      });

      const res = await orchestrator.runCommand({ prompt: 'Save a test memory via MCP', dryRun: false });
      expect(res.status).toBe('completed');
      expect(stepCount).toBe(2);
      expect(seenPreviousSteps[1].some((s) => s.includes('FAILED — FIX ARGUMENTS AND RETRY'))).toBe(true);
    } finally {
      mcpClient.disposeAll();
      await mcpServer.stop();
    }
  });
});
