import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  AppSettings,
  ComputerAction,
  ExecutionModeId,
  InteractionRecord,
  ModeLatencySummary,
  ProviderId,
  SessionRecord,
} from '../../shared/types';

export const DEFAULT_SETTINGS: AppSettings = {
  activeMode: 'hybrid',
  activeProvider: 'gemini-live',
  autoFailover: true,
  verifierEnabled: true,
  verifierProvider: 'auto',
  maxAgentSteps: 12,
  dryRun: true,
  guardrailsEnabled: true,
  voiceFeedback: true,
  liveCaptionsEnabled: true,
  hudLevel: 'full',
  ttsProvider: 'edge-neural',
  ttsVoice: 'en-US-AvaMultilingualNeural',
  ttsRate: 1.05,
  ttsLocalBaseUrl: 'http://localhost:8880/v1',
  targetFps: 2,
  globalHotkey: 'CommandOrControl+Shift+Space',
  modeCycleHotkey: 'CommandOrControl+Shift+M',
};

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs({
      locateFile: (file: string) => require.resolve(`sql.js/dist/${file}`),
    });
  }
  return sqlJsPromise!;
}

export class LocalStore {
  private db!: Database;
  private dbPath: string | null;
  private ready = false;

  constructor(dbPath: string | null = null) {
    this.dbPath = dbPath;
  }

  async init(): Promise<void> {
    if (this.ready) return;
    const SQL = await getSqlJs();
    if (this.dbPath && fs.existsSync(this.dbPath)) {
      const buffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(buffer);
    } else {
      this.db = new SQL.Database();
    }
    this.migrate();
    this.ready = true;
  }

  private migrate(): void {
    this.db.run(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        mode TEXT NOT NULL,
        provider TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS interactions (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        mode_used TEXT NOT NULL,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS actions (
        id TEXT PRIMARY KEY,
        interaction_id TEXT NOT NULL,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (interaction_id) REFERENCES interactions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS metrics (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        ttfa_ms INTEGER NOT NULL,
        total_ms INTEGER NOT NULL,
        tokens_est INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_interactions_session_created
        ON interactions(session_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_actions_interaction
        ON actions(interaction_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_metrics_mode_created
        ON metrics(mode, created_at DESC);
    `);
    this.persist();
  }

  private persist(): void {
    if (!this.dbPath) return;
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    fs.writeFileSync(this.dbPath, Buffer.from(data));
  }

  getSettings(): AppSettings {
    const stmt = this.db.prepare('SELECT value_json FROM settings WHERE key = ?');
    stmt.bind(['app_settings']);
    let merged: AppSettings = { ...DEFAULT_SETTINGS };
    if (stmt.step()) {
      const row = stmt.getAsObject() as { value_json?: string };
      if (row.value_json) {
        try {
          merged = { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
        } catch {
          merged = { ...DEFAULT_SETTINGS };
        }
      }
    }
    stmt.free();
    return merged;
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = { ...this.getSettings(), ...patch };
    const now = Date.now();
    this.db.run(
      `INSERT INTO settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ['app_settings', JSON.stringify(next), now],
    );
    this.persist();
    return next;
  }

  getSettingValue<T>(key: string, fallback: T): T {
    const stmt = this.db.prepare('SELECT value_json FROM settings WHERE key = ?');
    stmt.bind([key]);
    let result = fallback;
    if (stmt.step()) {
      const row = stmt.getAsObject() as { value_json?: string };
      if (row.value_json) {
        try {
          result = JSON.parse(row.value_json) as T;
        } catch {
          result = fallback;
        }
      }
    }
    stmt.free();
    return result;
  }

  setSettingValue<T>(key: string, value: T): void {
    this.db.run(
      `INSERT INTO settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), Date.now()],
    );
    this.persist();
  }

  createSession(title: string, mode: ExecutionModeId, provider: ProviderId): SessionRecord {
    const now = Date.now();
    const cleanTitle = title.trim().slice(0, 2000) || 'Untitled Session';
    const record: SessionRecord = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      fullPrompt: cleanTitle,
      mode,
      provider,
      createdAt: now,
      updatedAt: now,
    };
    this.db.run(
      'INSERT INTO sessions (id, title, mode, provider, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      [record.id, record.title, record.mode, record.provider, record.createdAt, record.updatedAt],
    );
    this.persist();
    return record;
  }

  listSessions(limit = 20): SessionRecord[] {
    const stmt = this.db.prepare(`
      SELECT
        s.id,
        s.title,
        s.mode,
        s.provider,
        s.created_at,
        s.updated_at,
        (
          SELECT i.content
          FROM interactions i
          WHERE i.session_id = s.id AND i.role = 'user'
          ORDER BY i.created_at DESC
          LIMIT 1
        ) AS full_prompt
      FROM sessions s
      ORDER BY s.updated_at DESC
      LIMIT ?
    `);
    stmt.bind([limit]);
    const rows: SessionRecord[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      const title = String(r.title);
      const fullPrompt = r.full_prompt ? String(r.full_prompt) : title;
      rows.push({
        id: String(r.id),
        title,
        fullPrompt,
        mode: r.mode as ExecutionModeId,
        provider: r.provider as ProviderId,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }
    stmt.free();
    return rows;
  }

  recordInteraction(
    sessionId: string,
    role: 'user' | 'assistant' | 'system',
    content: string,
    modeUsed: ExecutionModeId,
    latencyMs = 0,
  ): InteractionRecord {
    const now = Date.now();
    const record: InteractionRecord = {
      id: crypto.randomUUID(),
      sessionId,
      role,
      content,
      modeUsed,
      latencyMs,
      createdAt: now,
    };
    this.db.run(
      `INSERT INTO interactions (id, session_id, role, content, mode_used, latency_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.sessionId,
        record.role,
        record.content,
        record.modeUsed,
        record.latencyMs,
        record.createdAt,
      ],
    );
    this.db.run('UPDATE sessions SET updated_at = ?, mode = ? WHERE id = ?', [now, modeUsed, sessionId]);
    this.persist();
    return record;
  }

  listInteractions(sessionId: string): InteractionRecord[] {
    const stmt = this.db.prepare(
      `SELECT id, session_id, role, content, mode_used, latency_ms, created_at
       FROM interactions WHERE session_id = ? ORDER BY created_at ASC`,
    );
    stmt.bind([sessionId]);
    const rows: InteractionRecord[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      rows.push({
        id: String(r.id),
        sessionId: String(r.session_id),
        role: r.role as 'user' | 'assistant' | 'system',
        content: String(r.content),
        modeUsed: r.mode_used as ExecutionModeId,
        latencyMs: Number(r.latency_ms),
        createdAt: Number(r.created_at),
      });
    }
    stmt.free();
    return rows;
  }

  recordAction(
    interactionId: string,
    action: ComputerAction,
    status: string,
    durationMs: number,
    error?: string,
  ): string {
    const id = crypto.randomUUID();
    this.db.run(
      `INSERT INTO actions (id, interaction_id, type, payload_json, status, duration_ms, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, interactionId, action.type, JSON.stringify(action), status, durationMs, error ?? null, Date.now()],
    );
    this.persist();
    return id;
  }

  recordMetric(
    sessionId: string,
    mode: ExecutionModeId,
    ttfaMs: number,
    totalMs: number,
    tokensEst = 0,
  ): void {
    this.db.run(
      `INSERT INTO metrics (id, session_id, mode, ttfa_ms, total_ms, tokens_est, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), sessionId, mode, Math.round(ttfaMs), Math.round(totalMs), tokensEst, Date.now()],
    );
    this.persist();
  }

  getMetricsSummary(): ModeLatencySummary[] {
    const modes: ExecutionModeId[] = ['hybrid', 'live-stream', 'fast-path'];
    return modes.map((mode) => {
      const stmt = this.db.prepare('SELECT ttfa_ms, total_ms FROM metrics WHERE mode = ? ORDER BY ttfa_ms ASC');
      stmt.bind([mode]);
      const ttfas: number[] = [];
      const totals: number[] = [];
      while (stmt.step()) {
        const r = stmt.getAsObject() as Record<string, unknown>;
        ttfas.push(Number(r.ttfa_ms));
        totals.push(Number(r.total_ms));
      }
      stmt.free();

      if (ttfas.length === 0) {
        return { mode, runs: 0, avgTtfaMs: 0, avgTotalMs: 0, p95TtfaMs: 0 };
      }
      const avgTtfaMs = Math.round(ttfas.reduce((a, b) => a + b, 0) / ttfas.length);
      const avgTotalMs = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length);
      const p95Idx = Math.min(ttfas.length - 1, Math.floor(ttfas.length * 0.95));
      return {
        mode,
        runs: ttfas.length,
        avgTtfaMs,
        avgTotalMs,
        p95TtfaMs: ttfas[p95Idx],
      };
    });
  }

  close(): void {
    if (this.ready) {
      this.persist();
      this.db.close();
      this.ready = false;
    }
  }
}
