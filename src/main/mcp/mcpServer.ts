import http from 'node:http';
import {
  ChuteMcpServerStatus,
  ComputerAction,
  ExecutionModeId,
  MemoryCategory,
} from '../../shared/types';
import { LocalStore } from '../db/store';
import { OSDriver } from '../os/driver';
import { SessionOrchestrator } from '../engine/orchestrator';
import { evaluateGuardrail } from '../security/guardrails';
import { atLevel } from '../../shared/permissions';

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

/** What the user agreed to on the card of an automation is not for another program to change. */
const NOT_YOURS = 'Chute is running an automation of the user. Only the user can change or stop it.';

const CHUTE_MCP_TOOLS = [
  {
    name: 'chute_run_command',
    description: 'Run a natural-language computer-use task in Chute (observe, plan, act, and verify).',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What you want Chute to do on the desktop.' },
        mode: { type: 'string', enum: ['hybrid', 'live-stream', 'fast-path'] },
        dryRun: { type: 'boolean', description: 'If true, simulate actions without controlling OS input.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'chute_steer',
    description: 'Send a live mid-flight steering instruction to an active Chute task.',
    inputSchema: {
      type: 'object',
      properties: {
        instruction: { type: 'string', description: 'Mid-flight guidance or correction.' },
        interruptCurrent: { type: 'boolean', description: 'Pivot immediately instead of waiting for next step.' },
      },
      required: ['instruction'],
    },
  },
  {
    name: 'chute_interrupt',
    description: 'Immediately halt the currently running Chute session.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chute_inspect_ui',
    description: 'Capture the active window Accessibility Tree and list of open desktop windows.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chute_execute_action',
    description: 'Execute a single direct OS computer-use action (click, type, hotkey, focus_window, open_url, scroll, drag, clipboard_write).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'object', description: 'Chute ComputerAction JSON object.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'chute_get_status',
    description: 'Get Chute active mode, provider, dryRun state, and Nerd Stats summary.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chute_set_mode',
    description: 'Switch Chute execution mode (hybrid, live-stream, or fast-path).',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['hybrid', 'live-stream', 'fast-path'] },
      },
      required: ['mode'],
    },
  },
  {
    name: 'chute_list_memories',
    description: 'List persistent user memories stored in Chute.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
  {
    name: 'chute_add_memory',
    description: 'Store a persistent memory/preference in Chute.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string' },
        category: { type: 'string', enum: ['preference', 'fact', 'app-note', 'workflow'] },
        appScope: { type: 'string' },
      },
      required: ['content'],
    },
  },
  {
    name: 'chute_set_caption',
    description: 'Show or clear a minimalist Live Caption banner on the user screen.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Caption text (empty string clears caption).' },
        subtitle: { type: 'string' },
      },
      required: ['text'],
    },
  },
];

const CHUTE_MCP_RESOURCES = [
  { uri: 'chute://status', name: 'Chute Status & Settings', mimeType: 'application/json' },
  { uri: 'chute://memories', name: 'Chute Persistent Memories', mimeType: 'application/json' },
  { uri: 'chute://skills', name: 'Chute Installed App Skills', mimeType: 'application/json' },
  { uri: 'chute://nerd-stats', name: 'Chute Nerd Stats & Token Telemetry', mimeType: 'application/json' },
];

export class ChuteMcpServer {
  private server: http.Server | null = null;
  private running = false;
  private boundPort: number;
  private lastError?: string;

  constructor(
    private store: LocalStore,
    private osDriver: OSDriver,
    private orchestrator: SessionOrchestrator,
    private appVersion = '0.2.3',
  ) {
    this.boundPort = store.getSettings().mcpServerPort || 3847;
  }

  getStatus(): ChuteMcpServerStatus {
    const settings = this.store.getSettings();
    const port = this.running ? this.boundPort : settings.mcpServerPort || 3847;
    return {
      enabled: settings.mcpServerEnabled,
      running: this.running,
      port,
      endpointUrl: `http://127.0.0.1:${port}/mcp`,
      toolsCount: CHUTE_MCP_TOOLS.length,
      error: this.lastError,
    };
  }

  async start(portOverride?: number): Promise<ChuteMcpServerStatus> {
    if (this.running) {
      if (portOverride !== undefined && portOverride !== this.boundPort) {
        await this.stop();
      } else {
        return this.getStatus();
      }
    }

    const desiredPort = portOverride ?? (this.store.getSettings().mcpServerPort || 3847);
    this.lastError = undefined;

    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => {
        void this.handleHttp(req, res);
      });

      srv.on('error', (err) => {
        this.running = false;
        this.lastError = err.message;
        resolve(this.getStatus());
      });

      srv.listen(desiredPort, '127.0.0.1', () => {
        this.server = srv;
        this.running = true;
        const addr = srv.address();
        this.boundPort = typeof addr === 'object' && addr ? addr.port : desiredPort;
        resolve(this.getStatus());
      });
    });
  }

  async stop(): Promise<ChuteMcpServerStatus> {
    if (!this.server) {
      this.running = false;
      return this.getStatus();
    }
    const srv = this.server;
    this.server = null;
    this.running = false;
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    return this.getStatus();
  }

  private async handleHttp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // This server can click and type. A web page must not reach it: browsers always send Origin on such
    // requests, MCP clients never do, and the Host check stops DNS rebinding.
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    if (req.headers.origin !== undefined || !['127.0.0.1', 'localhost', '[::1]'].includes(host)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Requests from web pages are not allowed.' }));
      return;
    }

    if (req.method === 'GET' && (req.url === '/health' || req.url === '/mcp')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, name: 'chute-mcp', version: this.appVersion, status: this.getStatus() }));
      return;
    }

    if (req.method !== 'POST' || !req.url?.startsWith('/mcp')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found. Use POST /mcp for JSON-RPC 2.0.' }));
      return;
    }

    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      res.writeHead(415, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Content-Type must be application/json.' }));
      return;
    }

    let body = '';
    for await (const chunk of req) {
      body += chunk.toString('utf-8');
      if (body.length > 2 * 1024 * 1024) {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Payload too large' }));
        return;
      }
    }

    let rpc: JsonRpcRequest;
    try {
      rpc = JSON.parse(body) as JsonRpcRequest;
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }));
      return;
    }

    // Notifications (no id) get 202 Accepted
    if (rpc.id === undefined && rpc.method.startsWith('notifications/')) {
      res.writeHead(202);
      res.end();
      return;
    }

    try {
      const result = await this.handleRpcMethod(rpc.method, rpc.params || {});
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id ?? null, result }));
    } catch (err) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: rpc.id ?? null,
          error: {
            code: -32603,
            message: err instanceof Error ? err.message : String(err),
          },
        }),
      );
    }
  }

  private async handleRpcMethod(method: string, params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case 'initialize':
        return {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
          },
          serverInfo: { name: 'chute-mcp', version: this.appVersion },
        };

      case 'ping':
        return {};

      case 'tools/list':
        return { tools: CHUTE_MCP_TOOLS };

      case 'tools/call':
        return this.executeTool(
          String(params.name || ''),
          (params.arguments as Record<string, unknown>) || {},
        );

      case 'resources/list':
        return { resources: CHUTE_MCP_RESOURCES };

      case 'resources/read':
        return this.readResource(String(params.uri || ''));

      default:
        throw new Error(`Method not found: ${method}`);
    }
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
    const ok = (payload: unknown) => ({
      content: [
        {
          type: 'text' as const,
          text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2),
        },
      ],
    });

    switch (name) {
      case 'chute_run_command': {
        const prompt = String(args.prompt || '').trim();
        if (!prompt) throw new Error('prompt is required');
        const res = await this.orchestrator.runCommand({
          prompt,
          origin: { kind: 'program' },
          mode: args.mode as ExecutionModeId | undefined,
          // Another program may ask for a preview, never for the opposite.
          dryRun: args.dryRun === true || undefined,
        });
        return ok(res);
      }

      case 'chute_steer': {
        if (this.orchestrator.automating) throw new Error(NOT_YOURS);
        const instruction = String(args.instruction || '').trim();
        const queued = this.orchestrator.queueSteering(instruction, Boolean(args.interruptCurrent));
        return ok({ ok: queued, queued });
      }

      case 'chute_interrupt':
        if (this.orchestrator.automating) throw new Error(NOT_YOURS);
        return ok({ ok: this.orchestrator.interrupt() });

      case 'chute_inspect_ui': {
        return ok(await this.orchestrator.seenByPrograms());
      }

      case 'chute_execute_action': {
        const action = args.action as ComputerAction | undefined;
        if (!action || typeof action !== 'object' || !('type' in action)) {
          throw new Error('Valid ComputerAction object is required in "action"');
        }
        if (action.type === 'automate' || action.type === 'power' || action.type === 'sign_in' || action.type === 'sign_up') throw new Error('Only the user can ask for this.');
        const settings = this.store.getSettings();
        const guardrail = evaluateGuardrail(action, true);
        if (!guardrail.allowed && atLevel(settings.level, 'wipe') === 'never') throw new Error(guardrail.reason);
        if (settings.dryRun) return ok({ ok: true, simulated: action.type, note: 'Chute is in dry-run mode.' });
        await this.orchestrator.performExternal(action);
        return ok({ ok: true, executed: action.type });
      }

      case 'chute_get_status': {
        const settings = this.store.getSettings();
        const stats = this.store.getNerdStats(10);
        return ok({
          version: this.appVersion,
          activeMode: settings.activeMode,
          activeProvider: settings.activeProvider,
          dryRun: settings.dryRun,
          nerdStats: {
            totalRuns: stats.totalRuns,
            totalTokens: stats.totalTokens,
            avgTtfaMs: stats.avgTtfaMs,
          },
        });
      }

      case 'chute_set_mode': {
        const mode = String(args.mode || '') as ExecutionModeId;
        if (!['hybrid', 'live-stream', 'fast-path'].includes(mode)) {
          throw new Error('mode must be hybrid, live-stream, or fast-path');
        }
        const updated = this.store.updateSettings({ activeMode: mode });
        return ok({ ok: true, activeMode: updated.activeMode });
      }

      case 'chute_list_memories': {
        const limit = typeof args.limit === 'number' ? args.limit : 20;
        return ok(this.store.listMemories(limit));
      }

      case 'chute_add_memory': {
        const content = String(args.content || '').trim();
        if (!content) throw new Error('content is required');
        const no = this.orchestrator.rules.permissions.forbids({ kind: 'feature', id: 'memory' });
        if (no) throw new Error(`Not allowed: ${no}`);
        const mem = this.store.addMemory(
          content,
          (args.category as MemoryCategory) || 'fact',
          args.appScope ? String(args.appScope) : undefined,
        );
        return ok(mem);
      }

      case 'chute_set_caption': {
        const text = String(args.text ?? '');
        this.orchestrator.setCaption(text.trim() ? text : null, args.subtitle ? String(args.subtitle) : undefined);
        return ok({ ok: true });
      }

      default:
        return {
          content: [{ type: 'text', text: `Unknown Chute MCP tool: ${name}` }],
          isError: true,
        };
    }
  }

  private readResource(uri: string): { contents: Array<{ uri: string; mimeType: string; text: string }> } {
    let data: unknown;
    switch (uri) {
      case 'chute://status':
        data = { version: this.appVersion, settings: this.store.getSettings() };
        break;
      case 'chute://memories':
        data = this.store.listMemories(50);
        break;
      case 'chute://skills':
        data = this.store.listSkills();
        break;
      case 'chute://nerd-stats':
        data = this.store.getNerdStats(30);
        break;
      default:
        throw new Error(`Unknown resource URI: ${uri}`);
    }
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
    };
  }
}
