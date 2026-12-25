// @vitest-environment node
import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChuteMcpServer } from '../../src/main/mcp/mcpServer';
import { LocalStore } from '../../src/main/db/store';
import { SessionOrchestrator } from '../../src/main/engine/orchestrator';
import { AIProviderRegistry } from '../../src/main/ai/providers';
import { SimDesktop } from './simDesktop';

let server: ChuteMcpServer;
let store: LocalStore;
let desktop: SimDesktop;
let port = 0;

const call = (headers: Record<string, string>, action: unknown = { type: 'hotkey', keys: ['a'] }) =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'chute_execute_action', arguments: { action } } }));
  });
const json = { 'content-type': 'application/json' };

beforeEach(async () => {
  store = new LocalStore(null);
  await store.init();
  store.updateSettings({ dryRun: false });
  desktop = new SimDesktop([{ app: 'A', title: 'A', controls: [] }]);
  server = new ChuteMcpServer(store, desktop, new SessionOrchestrator(store, desktop, {} as AIProviderRegistry));
  port = (await server.start(0)).port;
});
afterEach(() => server.stop());

describe('Local control server', () => {
  it('serves MCP clients', async () => {
    expect((await call(json)).status).toBe(200);
    expect(desktop.executed).toHaveLength(1);
  });

  it('refuses web pages, rebound host names and simple-form requests', async () => {
    const fromPage = await call({ ...json, origin: 'https://evil.example' });
    expect(fromPage.status).toBe(403);
    expect(fromPage.headers['access-control-allow-origin']).toBeUndefined();
    expect((await call({ ...json, host: 'evil.example:3847' })).status).toBe(403);
    expect((await call({ 'content-type': 'text/plain' })).status).toBe(415);
    expect(desktop.executed).toEqual([]);
  });

  it('honours dry-run and the guardrails', async () => {
    expect((await call(json, { type: 'hotkey', keys: ['cmd', 'q'] })).body).toContain('Blocked');
    store.updateSettings({ dryRun: true });
    expect((await call(json)).body).toContain('simulated');
    expect(desktop.executed).toEqual([]);
  });
});

describe('Database', () => {
  it('gathers writes and is complete on disk after closing', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chute-db-'));
    const file = path.join(dir, 'chute.sqlite');
    const db = new LocalStore(file);
    await db.init();
    for (let i = 0; i < 50; i++) db.addMemory(`fact ${i}`, 'fact');
    db.close();
    const again = new LocalStore(file);
    await again.init();
    expect(again.listMemories(100)).toHaveLength(50);
    again.close();
    expect(fs.readdirSync(dir)).toEqual(['chute.sqlite']);
    fs.rmSync(dir, { recursive: true });
  });
});
