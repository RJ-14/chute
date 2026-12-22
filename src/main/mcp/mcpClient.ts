import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  McpServerConfig,
  McpServerRuntimeState,
  McpToolDefinition,
} from '../../shared/types';
import { LocalStore } from '../db/store';

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class StdioMcpConnection {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = '';
  private nextId = 1;
  private pending = new Map<number, PendingRpc>();
  private closed = false;

  constructor(command: string, args: string[], env?: Record<string, string>) {
    this.proc = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      env: { ...process.env, ...(env || {}) },
    });

    this.proc.stdout.setEncoding('utf-8');
    this.proc.stdout.on('data', (chunk: string) => {
      this.buffer += chunk;
      let idx: number;
      while ((idx = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, idx).trim();
        this.buffer = this.buffer.slice(idx + 1);
        if (!line) continue;
        this.handleLine(line);
      }
    });

    this.proc.on('exit', () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('MCP stdio process exited'));
      }
      this.pending.clear();
    });

    this.proc.on('error', (err) => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      this.pending.clear();
    });
  }

  private handleLine(line: string): void {
    try {
      const msg = JSON.parse(line) as {
        id?: number;
        result?: unknown;
        error?: { message?: string };
      };
      if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) {
          p.reject(new Error(msg.error.message || 'MCP error'));
        } else {
          p.resolve(msg.result);
        }
      }
    } catch {
      // Ignore non-JSON log lines emitted to stdout
    }
  }

  request(method: string, params?: Record<string, unknown>, timeoutMs = 15000): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error('MCP stdio connection is closed'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params: params || {} });
      this.proc.stdin.write(`${payload}\n`);
    });
  }

  notify(method: string, params?: Record<string, unknown>): void {
    if (this.closed) return;
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params: params || {} });
    this.proc.stdin.write(`${payload}\n`);
  }

  close(): void {
    this.closed = true;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Disconnected'));
    }
    this.pending.clear();
    try {
      this.proc.kill();
    } catch {
      // ignore
    }
  }
}

export class McpClientManager {
  private states = new Map<string, McpServerRuntimeState>();
  private stdioConnections = new Map<string, StdioMcpConnection>();
  private httpRpcId = 1;

  constructor(
    private store: LocalStore,
    private fetchFn: typeof fetch = globalThis.fetch,
  ) {
    this.syncFromStore();
  }

  private syncFromStore(): void {
    const configs = this.store.listMcpServers();
    const keepIds = new Set(configs.map((c) => c.id));
    for (const id of Array.from(this.states.keys())) {
      if (!keepIds.has(id)) {
        this.disconnectSync(id);
        this.states.delete(id);
      }
    }
    for (const cfg of configs) {
      const existing = this.states.get(cfg.id);
      if (existing) {
        existing.config = cfg;
      } else {
        this.states.set(cfg.id, {
          config: cfg,
          status: 'disconnected',
          tools: [],
        });
      }
    }
  }

  listServers(): McpServerRuntimeState[] {
    this.syncFromStore();
    return Array.from(this.states.values());
  }

  getAllTools(): McpToolDefinition[] {
    const out: McpToolDefinition[] = [];
    for (const st of this.states.values()) {
      if (st.status === 'connected') {
        out.push(...st.tools);
      }
    }
    return out;
  }

  async addServer(
    input: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<McpServerRuntimeState> {
    const saved = this.store.saveMcpServer(input);
    this.syncFromStore();
    if (saved.enabled) {
      return this.connectServer(saved.id);
    }
    return this.states.get(saved.id)!;
  }

  async deleteServer(id: string): Promise<{ ok: boolean }> {
    this.disconnectSync(id);
    this.states.delete(id);
    this.store.deleteMcpServer(id);
    return { ok: true };
  }

  async connectEnabledServers(): Promise<void> {
    this.syncFromStore();
    const enabled = Array.from(this.states.values()).filter((s) => s.config.enabled);
    await Promise.allSettled(enabled.map((s) => this.connectServer(s.config.id)));
  }

  private async httpRequest(
    cfg: McpServerConfig,
    method: string,
    params?: Record<string, unknown>,
    isNotification = false,
  ): Promise<unknown> {
    if (!cfg.url) throw new Error('MCP HTTP server URL is required');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const payload = isNotification
        ? { jsonrpc: '2.0', method, params: params || {} }
        : { jsonrpc: '2.0', id: this.httpRpcId++, method, params: params || {} };

      const res = await this.fetchFn(cfg.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(cfg.headers || {}),
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (isNotification) return undefined;
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`);
      }
      const json = (await res.json()) as { result?: unknown; error?: { message?: string } };
      if (json.error) throw new Error(json.error.message || 'MCP HTTP error');
      return json.result;
    } finally {
      clearTimeout(timer);
    }
  }

  async connectServer(id: string): Promise<McpServerRuntimeState> {
    this.syncFromStore();
    const state = this.states.get(id);
    if (!state) throw new Error(`MCP server not found: ${id}`);
    const cfg = state.config;

    this.disconnectSync(id);
    state.status = 'connecting';
    state.error = undefined;

    try {
      let toolsRaw: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> = [];

      if (cfg.transport === 'stdio') {
        if (!cfg.command) throw new Error('Command is required for stdio MCP server');
        const conn = new StdioMcpConnection(cfg.command, cfg.args || [], cfg.env);
        this.stdioConnections.set(id, conn);
        await conn.request('initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'chute', version: '0.2.3' },
        });
        conn.notify('notifications/initialized');
        const listRes = (await conn.request('tools/list', {})) as {
          tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>;
        };
        toolsRaw = listRes?.tools || [];
      } else {
        await this.httpRequest(cfg, 'initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'chute', version: '0.2.3' },
        });
        await this.httpRequest(cfg, 'notifications/initialized', {}, true).catch(() => {});
        const listRes = (await this.httpRequest(cfg, 'tools/list', {})) as {
          tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>;
        };
        toolsRaw = listRes?.tools || [];
      }

      state.status = 'connected';
      state.lastConnectedAt = Date.now();
      state.tools = toolsRaw.map((t) => ({
        serverId: cfg.id,
        serverName: cfg.name,
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      }));
      return { ...state };
    } catch (err) {
      this.disconnectSync(id);
      state.status = 'error';
      state.tools = [];
      state.error = err instanceof Error ? err.message : String(err);
      return { ...state };
    }
  }

  private disconnectSync(id: string): void {
    const conn = this.stdioConnections.get(id);
    if (conn) {
      conn.close();
      this.stdioConnections.delete(id);
    }
  }

  async disconnectServer(id: string): Promise<McpServerRuntimeState> {
    this.disconnectSync(id);
    const state = this.states.get(id);
    if (!state) throw new Error(`MCP server not found: ${id}`);
    state.status = 'disconnected';
    state.tools = [];
    state.error = undefined;
    return { ...state };
  }

  async callTool(
    serverId: string,
    toolName: string,
    args?: Record<string, unknown>,
  ): Promise<{ ok: boolean; content?: string; error?: string }> {
    const state = this.states.get(serverId);
    if (!state) return { ok: false, error: `MCP server not found: ${serverId}` };

    if (state.status !== 'connected') {
      const reconnected = await this.connectServer(serverId);
      if (reconnected.status !== 'connected') {
        return { ok: false, error: reconnected.error || 'Could not connect to MCP server' };
      }
    }

    try {
      let raw: unknown;
      if (state.config.transport === 'stdio') {
        const conn = this.stdioConnections.get(serverId);
        if (!conn) return { ok: false, error: 'MCP stdio process not connected' };
        raw = await conn.request('tools/call', { name: toolName, arguments: args || {} });
      } else {
        raw = await this.httpRequest(state.config, 'tools/call', {
          name: toolName,
          arguments: args || {},
        });
      }

      const res = raw as {
        content?: Array<{ type?: string; text?: string }>;
        isError?: boolean;
      };
      const text =
        res?.content
          ?.map((c) => (typeof c.text === 'string' ? c.text : JSON.stringify(c)))
          .join('\n') || JSON.stringify(raw);

      if (res?.isError) {
        return { ok: false, content: text, error: text };
      }
      return { ok: true, content: text };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  disposeAll(): void {
    for (const id of Array.from(this.stdioConnections.keys())) {
      this.disconnectSync(id);
    }
  }
}
