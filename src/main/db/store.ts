import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  AppSettings,
  ChuteSkill,
  ComputerAction,
  ExecutionModeId,
  InteractionRecord,
  McpServerConfig,
  McpTransportType,
  MemoryCategory,
  MemoryItem,
  ModeLatencySummary,
  NerdStatsSummary,
  ProviderId,
  ReasoningStepRecord,
  RunTelemetryRecord,
  TaskShortcut,
  SessionRecord,
  StoredActionRecord,
  LearnedTask,
} from '../../shared/types';
import { describeAction } from '../../shared/describe';
import { isLevel } from '../../shared/permissions';
import { MIC_DEFAULTS } from '../../shared/micFilters';
import { ofScope, OWNER, SHARED, UNKNOWN } from '../../shared/people';
import { BUILTIN_SKILLS } from '../skills/builtins';

export const DEFAULT_SETTINGS: AppSettings = {
  activeMode: 'hybrid',
  activeProvider: 'gemini-live',
  autoFailover: true,
  verifierEnabled: true,
  verifierProvider: 'auto',
  maxAgentSteps: 12,
  verbosity: 'normal',
  skillHubUrl: 'https://skills.chute.omnisyncfi.nl',
  shareLearnedSkills: true,
  dryRun: true,
  level: 'sensible',
  learnTasks: true,
  screenshotPolicy: 'adaptive',
  deterministicShortcuts: true,
  promptDiet: true,
  snapshotDiff: true,
  fetchCache: true,
  fetchFirst: true,
  controlWarning: true,
  backgroundWork: 'ask',
  controlIndicator: 'clear',
  readWorkers: 2,
  setupDone: false,
  tour: 'new',
  askedLater: [],
  voiceFeedback: true,
  liveCaptionsEnabled: true,
  hudLevel: 'full',
  orbStyle: 'chute-pilot',
  size: 'normal',
  autoOrbMode: false,
  barPosition: null,
  ttsProvider: 'edge-neural',
  ttsVoice: 'en-US-EmmaMultilingualNeural',
  ttsRate: 1.05,
  ttsVolume: 0.95,
  ttsPitch: 1.0,
  ttsLocalBaseUrl: 'http://localhost:8880/v1',
  ttsPiperBaseUrl: 'http://localhost:5000',
  ttsStreamSentences: true,
  voiceConversationMode: false,
  voiceBargeIn: true,
  voiceVadSensitivity: 0.045,
  voiceSilenceMs: 1300,
  voiceLanguage: 'en-US',
  voiceSttEngine: 'auto',
  voiceLocalSttBaseUrl: 'http://localhost:8000/v1',
  voiceChimesEnabled: true,
  voiceLiveTranscript: true,
  voiceRecognition: false,
  voiceListenTo: 'everyone',
  voiceLearning: true,
  voiceSeparation: false,
  wakeWord: false,
  wakeWordPaused: false,
  wakeMicrophone: 'auto',
  translateTo: 'en',
  translateAloud: false,
  mixOriginal: 0.25,
  mixTranslation: 1,
  ...MIC_DEFAULTS,
  targetFps: 2,
  globalHotkey: 'CommandOrControl+Shift+Space',
  modeCycleHotkey: 'CommandOrControl+Shift+M',
  autoUpdateEnabled: true,
  analyticsEnabled: true,
  launchAtStartup: false,
  stayAwake: false,
  mcpServerEnabled: false,
  mcpServerPort: 3847,
  vaultLockMinutes: 10,
  vaultCodeKept: true,
  vaultRestoredFrom: null,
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

export type RecordTable = 'automations' | 'automation_runs' | 'journal';

export class LocalStore {
  private db!: Database;
  private dbPath: string | null;
  private ready = false;
  private persistTimer: NodeJS.Timeout | undefined;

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

      CREATE TABLE IF NOT EXISTS memories (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        content TEXT NOT NULL,
        app_scope TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        name TEXT NOT NULL,
        app_name TEXT NOT NULL,
        platform TEXT NOT NULL,
        category TEXT NOT NULL,
        description TEXT NOT NULL,
        instructions TEXT NOT NULL,
        shortcuts_json TEXT NOT NULL,
        ui_hints_json TEXT,
        author TEXT NOT NULL,
        version TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        source TEXT NOT NULL DEFAULT 'builtin',
        downloads INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS run_telemetry (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        prompt TEXT NOT NULL,
        mode TEXT NOT NULL,
        provider_id TEXT NOT NULL,
        model TEXT NOT NULL,
        ttfa_ms INTEGER NOT NULL,
        total_ms INTEGER NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        tokens_estimated INTEGER NOT NULL DEFAULT 1,
        tokens_per_sec REAL NOT NULL DEFAULT 0,
        steps_count INTEGER NOT NULL DEFAULT 1,
        actions_count INTEGER NOT NULL DEFAULT 0,
        verified INTEGER NOT NULL DEFAULT 0,
        failover_used INTEGER NOT NULL DEFAULT 0,
        reasoning_trace_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS mcp_servers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        transport TEXT NOT NULL,
        command TEXT,
        args_json TEXT,
        env_json TEXT,
        url TEXT,
        headers_json TEXT,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automations (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        at INTEGER NOT NULL,
        json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS automation_runs (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        at INTEGER NOT NULL,
        json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS journal (
        id TEXT PRIMARY KEY,
        owner TEXT NOT NULL,
        at INTEGER NOT NULL,
        json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_automation_runs_owner
        ON automation_runs(owner, at DESC);
      CREATE INDEX IF NOT EXISTS idx_interactions_session_created
        ON interactions(session_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_actions_interaction
        ON actions(interaction_id, created_at ASC);
      CREATE INDEX IF NOT EXISTS idx_metrics_mode_created
        ON metrics(mode, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_run_telemetry_created
        ON run_telemetry(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memories_updated
        ON memories(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_skills_app
        ON skills(app_name, enabled);
    `);
    // Added later. What was there before belongs to the owner, which is what an empty one means.
    this.addColumn('memories', 'of_member');
    this.addColumn('sessions', 'asked_by');
    this.addColumn('skills', 'workflow_json');
    this.seedBuiltinSkills();
    this.persist();
  }

  private addColumn(table: string, name: string): void {
    const there = this.db.exec(`PRAGMA table_info(${table})`)[0]?.values.some((row) => row[1] === name);
    if (!there) this.db.run(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT`);
  }

  private seedBuiltinSkills(): void {
    for (const skill of BUILTIN_SKILLS) {
      this.db.run(
        `INSERT OR IGNORE INTO skills
          (id, slug, name, app_name, platform, category, description, instructions, shortcuts_json, ui_hints_json, author, version, enabled, source, downloads, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          skill.id,
          skill.slug,
          skill.name,
          skill.appName,
          skill.platform,
          skill.category,
          skill.description,
          skill.instructions,
          JSON.stringify(skill.shortcuts),
          JSON.stringify(skill.uiHints ?? []),
          skill.author,
          skill.version,
          skill.enabled ? 1 : 0,
          skill.source,
          skill.downloads ?? 0,
          skill.createdAt,
          skill.updatedAt,
        ],
      );
      // A newer Chute brings better instructions; whether the skill is on stays as it was.
      this.db.run(
        `UPDATE skills SET description = ?, instructions = ?, shortcuts_json = ?, ui_hints_json = ?, version = ? WHERE id = ? AND source = 'builtin' AND version <> ?`,
        [skill.description, skill.instructions, JSON.stringify(skill.shortcuts), JSON.stringify(skill.uiHints ?? []), skill.version, skill.id, skill.version],
      );
    }
  }

  /**
   * sql.js can only write the whole database. Doing that on every insert blocked the main process several
   * times per step, so writes are gathered for a moment and flushed on quit.
   */
  private persist(): void {
    if (!this.dbPath || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined;
      this.flush();
    }, 400);
    this.persistTimer.unref?.();
  }

  flush(): void {
    clearTimeout(this.persistTimer);
    this.persistTimer = undefined;
    if (!this.dbPath) return;
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    // Write aside and rename: a crash halfway must not leave a truncated database.
    const temp = `${this.dbPath}.tmp`;
    fs.writeFileSync(temp, Buffer.from(data));
    fs.renameSync(temp, this.dbPath);
  }

  getSettings(): AppSettings {
    const stmt = this.db.prepare('SELECT value_json FROM settings WHERE key = ?');
    stmt.bind(['app_settings']);
    let merged: AppSettings = { ...DEFAULT_SETTINGS };
    if (stmt.step()) {
      const row = stmt.getAsObject() as { value_json?: string };
      if (row.value_json) {
        try {
          const saved = JSON.parse(row.value_json) as Partial<AppSettings>;
          merged = { ...DEFAULT_SETTINGS, ...saved };
          // Up to 0.7.0 there were two switches instead of a level.
          const old = saved as { confirmRisky?: boolean; guardrailsEnabled?: boolean };
          if (saved.level === undefined && old.confirmRisky === false) merged.level = 'permissive';
          else if (!isLevel(merged.level) || (merged.level as string) === 'god') merged.level = DEFAULT_SETTINGS.level;
          for (const gone of ['confirmRisky', 'guardrailsEnabled']) delete (merged as unknown as Record<string, unknown>)[gone];
          if (saved.tour === undefined) merged.tour = saved.setupDone ? 'news' : 'new';
          // Browsing/control switches: a saved choice stands, a value that
          // makes no sense falls back to the (new-behaviour) default.
          if (!['adaptive', 'always', 'never'].includes(merged.screenshotPolicy)) merged.screenshotPolicy = DEFAULT_SETTINGS.screenshotPolicy;
          if (!['ask', 'always', 'never'].includes(merged.backgroundWork)) merged.backgroundWork = DEFAULT_SETTINGS.backgroundWork;
          if (!['clear', 'subtle'].includes(merged.controlIndicator)) merged.controlIndicator = DEFAULT_SETTINGS.controlIndicator;
          merged.readWorkers = merged.readWorkers === 1 ? 1 : DEFAULT_SETTINGS.readWorkers;
          for (const key of ['deterministicShortcuts', 'promptDiet', 'snapshotDiff', 'fetchCache', 'fetchFirst', 'controlWarning'] as const) {
            if (typeof merged[key] !== 'boolean') merged[key] = DEFAULT_SETTINGS[key];
          }
          // Up to 0.6.0 hiding the bar during a task was the default, and saved as if it had been chosen.
          if (saved.barPosition === undefined) merged.autoOrbMode = DEFAULT_SETTINGS.autoOrbMode;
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

  /** Newest first; `owner` is the automation a run or answer belongs to. */
  listRecords<T>(table: RecordTable, owner?: string): T[] {
    const stmt = this.db.prepare(`SELECT json FROM ${table} ${owner === undefined ? '' : 'WHERE owner = ?'} ORDER BY at DESC, rowid DESC`);
    if (owner !== undefined) stmt.bind([owner]);
    const rows: T[] = [];
    while (stmt.step()) rows.push(JSON.parse(String((stmt.getAsObject() as { json: string }).json)) as T);
    stmt.free();
    return rows;
  }

  putRecord(table: RecordTable, record: { id: string }, owner: string, at: number): void {
    this.db.run(
      `INSERT INTO ${table} (id, owner, at, json) VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET owner = excluded.owner, at = excluded.at, json = excluded.json`,
      [record.id, owner, at, JSON.stringify(record)],
    );
    this.persist();
  }

  dropRecords(table: RecordTable, ids: string[]): void {
    for (const id of ids) this.db.run(`DELETE FROM ${table} WHERE id = ?`, [id]);
    if (ids.length) this.persist();
  }

  listShortcuts(): TaskShortcut[] {
    return this.getSettingValue<TaskShortcut[]>('shortcuts', []);
  }

  /** One shortcut per name: saving again replaces the steps. */
  saveShortcut(input: Pick<TaskShortcut, 'name' | 'prompt' | 'steps'>): TaskShortcut[] {
    const name = input.name.trim().slice(0, 60);
    const prompt = input.prompt.trim();
    if (!name || !prompt) throw new Error('A shortcut needs a name and a task');
    const others = this.listShortcuts().filter((s) => s.name.toLowerCase() !== name.toLowerCase());
    const next = [{ id: crypto.randomUUID(), name, prompt, steps: input.steps.slice(0, 40), createdAt: Date.now(), runs: 0 }, ...others];
    this.setSettingValue('shortcuts', next);
    return next;
  }

  deleteShortcut(id: string): TaskShortcut[] {
    const next = this.listShortcuts().filter((s) => s.id !== id);
    this.setSettingValue('shortcuts', next);
    return next;
  }

  markShortcutRun(id: string): TaskShortcut | undefined {
    const all = this.listShortcuts();
    const found = all.find((s) => s.id === id);
    if (found) {
      found.runs++;
      found.lastRunAt = Date.now();
      this.setSettingValue('shortcuts', all);
    }
    return found;
  }

  /** What a run did, in plain words, without the steps that make no sense to repeat. */
  stepsOfRun(sessionId: string, prompt: string): string[] {
    const talk = this.listInteractions(sessionId);
    const from = talk.map((i) => i.role === 'user' && i.content === prompt).lastIndexOf(true);
    if (from < 0) return [];
    const next = talk.findIndex((i, at) => at > from && i.role === 'user');
    const own = new Set(talk.slice(from + 1, next < 0 ? undefined : next).map((i) => i.id));
    const skip = new Set(['wait', 'move', 'speak', 'ask_user', 'annotate', 'highlight_element']);
    return this.listActionsForSession(sessionId)
      .filter((a) => own.has(a.interactionId) && (a.status === 'executed' || a.status === 'simulated') && !skip.has(a.type))
      .map((a) => describeAction(a.payload));
  }

  updateInteraction(id: string, content: string): void {
    this.db.run('UPDATE interactions SET content = ? WHERE id = ?', [content, id]);
    this.persist();
  }

  createSession(title: string, mode: ExecutionModeId, provider: ProviderId, askedBy?: string): SessionRecord {
    const now = Date.now();
    const cleanTitle = title.trim().slice(0, 2000) || 'Untitled Session';
    const record: SessionRecord = {
      id: crypto.randomUUID(),
      title: cleanTitle,
      fullPrompt: cleanTitle,
      mode,
      provider,
      ...(askedBy && { askedBy }),
      createdAt: now,
      updatedAt: now,
    };
    this.db.run(
      'INSERT INTO sessions (id, title, mode, provider, asked_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [record.id, record.title, record.mode, record.provider, askedBy ?? null, record.createdAt, record.updatedAt],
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
        s.asked_by,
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
        ...(r.asked_by ? { askedBy: String(r.asked_by) } : {}),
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
       FROM interactions WHERE session_id = ? ORDER BY created_at ASC, rowid ASC`,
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

  listActionsForSession(sessionId: string): StoredActionRecord[] {
    const stmt = this.db.prepare(`
      SELECT a.id, a.interaction_id, a.type, a.payload_json, a.status, a.duration_ms, a.error, a.created_at
      FROM actions a
      INNER JOIN interactions i ON i.id = a.interaction_id
      WHERE i.session_id = ?
      ORDER BY a.created_at ASC, a.rowid ASC
    `);
    stmt.bind([sessionId]);
    const rows: StoredActionRecord[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      let payload: ComputerAction = { type: 'wait', ms: 0 };
      try {
        payload = JSON.parse(String(r.payload_json)) as ComputerAction;
      } catch {
        // Ignore malformed payload
      }
      rows.push({
        id: String(r.id),
        interactionId: String(r.interaction_id),
        type: String(r.type),
        payload,
        status: String(r.status),
        durationMs: Number(r.duration_ms),
        error: r.error ? String(r.error) : undefined,
        createdAt: Number(r.created_at),
      });
    }
    stmt.free();
    return rows;
  }

  deleteSession(sessionId: string): void {
    this.db.run('DELETE FROM actions WHERE interaction_id IN (SELECT id FROM interactions WHERE session_id = ?)', [
      sessionId,
    ]);
    this.db.run('DELETE FROM interactions WHERE session_id = ?', [sessionId]);
    this.db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
    this.persist();
  }

  // ---- Persistent Memory System ----

  /** Own and shared. `whose` is a member, somebody unknown, or `all` for the page that shows everything. */
  listMemories(limit = 50, whose: string = OWNER): MemoryItem[] {
    const stmt = this.db.prepare('SELECT id, category, content, app_scope, of_member, created_at, updated_at FROM memories ORDER BY updated_at DESC');
    const rows: MemoryItem[] = [];
    while (rows.length < limit && stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      const item: MemoryItem = {
        id: String(r.id),
        category: r.category as MemoryCategory,
        content: String(r.content),
        appScope: r.app_scope ? String(r.app_scope) : undefined,
        ...(r.of_member ? { of: String(r.of_member) } : {}),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      };
      if (whose === 'all' || ofScope(item, whose)) rows.push(item);
    }
    stmt.free();
    return rows;
  }

  addMemory(content: string, category: MemoryCategory = 'fact', appScope?: string, whose: string = OWNER): MemoryItem {
    if (whose === UNKNOWN) throw new Error('Chute does not know whose memory this is.');
    const clean = content.trim().slice(0, 600);
    // Avoid exact duplicates
    const existing = this.listMemories(100, whose).find(
      (m) => m.content.toLowerCase() === clean.toLowerCase(),
    );
    if (existing) return existing;

    const now = Date.now();
    const item: MemoryItem = {
      id: crypto.randomUUID(),
      category,
      content: clean,
      appScope: appScope?.trim() || undefined,
      ...(whose !== OWNER && { of: whose }),
      createdAt: now,
      updatedAt: now,
    };
    this.db.run(
      `INSERT INTO memories (id, category, content, app_scope, of_member, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [item.id, item.category, item.content, item.appScope ?? null, item.of ?? null, item.createdAt, item.updatedAt],
    );
    this.persist();
    return item;
  }

  /** For everybody, or only for the owner again. */
  shareMemory(id: string, shared: boolean): void {
    this.db.run('UPDATE memories SET of_member = ? WHERE id = ?', [shared ? SHARED : null, id]);
    this.persist();
  }

  /** Everything Chute knows from somebody who is removed. */
  forgetMember(id: string): void {
    if (id === OWNER || id === SHARED) return;
    this.db.run('DELETE FROM memories WHERE of_member = ?', [id]);
    this.setSettingValue('learned', this.getSettingValue<LearnedTask[]>('learned', []).filter((t) => t.by !== id));
  }

  deleteMemory(id: string): void {
    this.db.run('DELETE FROM memories WHERE id = ?', [id]);
    this.persist();
  }

  // ---- App Skills Library ----

  listSkills(): ChuteSkill[] {
    const stmt = this.db.prepare(
      `SELECT id, slug, name, app_name, platform, category, description, instructions,
              shortcuts_json, ui_hints_json, workflow_json, author, version, enabled, source, downloads,
              created_at, updated_at
       FROM skills ORDER BY enabled DESC, updated_at DESC`,
    );
    const rows: ChuteSkill[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      let extra: Partial<ChuteSkill> = {};
      if (r.workflow_json) {
        try {
          extra = JSON.parse(String(r.workflow_json)) as Partial<ChuteSkill>;
        } catch {
          extra = {};
        }
      }
      rows.push({
        id: String(r.id),
        slug: String(r.slug),
        name: String(r.name),
        appName: String(r.app_name),
        platform: r.platform as ChuteSkill['platform'],
        category: r.category as ChuteSkill['category'],
        description: String(r.description),
        instructions: String(r.instructions),
        shortcuts: JSON.parse(String(r.shortcuts_json || '[]')),
        uiHints: JSON.parse(String(r.ui_hints_json || '[]')),
        ...(extra.priority !== undefined ? { priority: extra.priority } : {}),
        ...(extra.triggers ? { triggers: extra.triggers } : {}),
        ...(extra.variables?.length ? { variables: extra.variables } : {}),
        ...(extra.steps?.length ? { steps: extra.steps } : {}),
        ...(extra.tags?.length ? { tags: extra.tags } : {}),
        ...(extra.authorHandle ? { authorHandle: extra.authorHandle } : {}),
        ...(extra.stars !== undefined ? { stars: extra.stars } : {}),
        ...(extra.verified !== undefined ? { verified: extra.verified } : {}),
        ...(extra.hubId ? { hubId: extra.hubId } : {}),
        author: String(r.author),
        version: String(r.version),
        enabled: Number(r.enabled) === 1,
        source: r.source as ChuteSkill['source'],
        downloads: Number(r.downloads || 0),
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }
    stmt.free();
    return rows;
  }

  saveSkill(input: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }): ChuteSkill {
    const now = Date.now();
    const id = input.id || crypto.randomUUID();
    const slug =
      input.slug ||
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      id.slice(0, 8);

    const skill: ChuteSkill = {
      id,
      slug,
      name: input.name.trim(),
      appName: input.appName.trim(),
      platform: input.platform || 'all',
      category: input.category || 'productivity',
      description: input.description?.trim() || `Skill for controlling ${input.appName}`,
      instructions: input.instructions.trim(),
      shortcuts: input.shortcuts ?? [],
      uiHints: input.uiHints ?? [],
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.triggers ? { triggers: input.triggers } : {}),
      ...(input.variables?.length ? { variables: input.variables } : {}),
      ...(input.steps?.length ? { steps: input.steps } : {}),
      ...(input.tags?.length ? { tags: input.tags } : {}),
      ...(input.authorHandle ? { authorHandle: input.authorHandle } : {}),
      ...(input.stars !== undefined ? { stars: input.stars } : {}),
      ...(input.verified !== undefined ? { verified: input.verified } : {}),
      ...(input.hubId ? { hubId: input.hubId } : {}),
      author: input.author?.trim() || 'Local User',
      version: input.version || '1.0.0',
      enabled: input.enabled ?? true,
      source: input.source || 'learned',
      downloads: input.downloads ?? 0,
      createdAt: input.createdAt ?? now,
      updatedAt: now,
    };

    const workflowJson = JSON.stringify({
      ...(skill.priority !== undefined ? { priority: skill.priority } : {}),
      ...(skill.triggers ? { triggers: skill.triggers } : {}),
      ...(skill.variables?.length ? { variables: skill.variables } : {}),
      ...(skill.steps?.length ? { steps: skill.steps } : {}),
      ...(skill.tags?.length ? { tags: skill.tags } : {}),
      ...(skill.authorHandle ? { authorHandle: skill.authorHandle } : {}),
      ...(skill.stars !== undefined ? { stars: skill.stars } : {}),
      ...(skill.verified !== undefined ? { verified: skill.verified } : {}),
      ...(skill.hubId ? { hubId: skill.hubId } : {}),
    });

    this.db.run(
      `INSERT INTO skills
        (id, slug, name, app_name, platform, category, description, instructions, shortcuts_json, ui_hints_json, workflow_json, author, version, enabled, source, downloads, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        name = excluded.name,
        app_name = excluded.app_name,
        platform = excluded.platform,
        category = excluded.category,
        description = excluded.description,
        instructions = excluded.instructions,
        shortcuts_json = excluded.shortcuts_json,
        ui_hints_json = excluded.ui_hints_json,
        workflow_json = excluded.workflow_json,
        author = excluded.author,
        version = excluded.version,
        enabled = excluded.enabled,
        source = excluded.source,
        downloads = excluded.downloads,
        updated_at = excluded.updated_at`,
      [
        skill.id,
        skill.slug,
        skill.name,
        skill.appName,
        skill.platform,
        skill.category,
        skill.description,
        skill.instructions,
        JSON.stringify(skill.shortcuts),
        JSON.stringify(skill.uiHints ?? []),
        workflowJson,
        skill.author,
        skill.version,
        skill.enabled ? 1 : 0,
        skill.source,
        skill.downloads ?? 0,
        skill.createdAt,
        skill.updatedAt,
      ],
    );
    this.persist();
    return skill;
  }

  toggleSkill(id: string, enabled: boolean): ChuteSkill | null {
    this.db.run('UPDATE skills SET enabled = ?, updated_at = ? WHERE id = ?', [
      enabled ? 1 : 0,
      Date.now(),
      id,
    ]);
    this.persist();
    return this.listSkills().find((s) => s.id === id) ?? null;
  }

  deleteSkill(id: string): void {
    this.db.run('DELETE FROM skills WHERE id = ?', [id]);
    this.persist();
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

  recordRunTelemetry(record: Omit<RunTelemetryRecord, 'id' | 'createdAt'>): RunTelemetryRecord {
    const full: RunTelemetryRecord = {
      ...record,
      id: crypto.randomUUID(),
      createdAt: Date.now(),
    };
    this.db.run(
      `INSERT INTO run_telemetry (
        id, session_id, prompt, mode, provider_id, model,
        ttfa_ms, total_ms, prompt_tokens, completion_tokens, total_tokens,
        tokens_estimated, tokens_per_sec, steps_count, actions_count,
        verified, failover_used, reasoning_trace_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        full.id,
        full.sessionId,
        full.prompt.slice(0, 1000),
        full.mode,
        full.providerId,
        full.model,
        Math.round(full.ttfaMs),
        Math.round(full.totalMs),
        Math.round(full.promptTokens),
        Math.round(full.completionTokens),
        Math.round(full.totalTokens),
        full.tokensEstimated ? 1 : 0,
        Number(full.tokensPerSec.toFixed(1)),
        full.stepsCount,
        full.actionsCount,
        full.verified ? 1 : 0,
        full.failoverUsed ? 1 : 0,
        JSON.stringify(full.reasoningTrace),
        full.createdAt,
      ],
    );
    this.persist();
    return full;
  }

  getNerdStats(limit = 30): NerdStatsSummary {
    const stmt = this.db.prepare(
      `SELECT * FROM run_telemetry ORDER BY created_at DESC LIMIT ?`,
    );
    stmt.bind([limit]);
    const recentRuns: RunTelemetryRecord[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      let reasoningTrace: ReasoningStepRecord[] = [];
      try {
        reasoningTrace = JSON.parse(String(r.reasoning_trace_json || '[]')) as ReasoningStepRecord[];
      } catch {
        reasoningTrace = [];
      }
      recentRuns.push({
        id: String(r.id),
        sessionId: String(r.session_id),
        prompt: String(r.prompt || ''),
        mode: String(r.mode) as ExecutionModeId,
        providerId: String(r.provider_id || 'unknown'),
        model: String(r.model || ''),
        ttfaMs: Number(r.ttfa_ms || 0),
        totalMs: Number(r.total_ms || 0),
        promptTokens: Number(r.prompt_tokens || 0),
        completionTokens: Number(r.completion_tokens || 0),
        totalTokens: Number(r.total_tokens || 0),
        tokensEstimated: Number(r.tokens_estimated || 0) === 1,
        tokensPerSec: Number(r.tokens_per_sec || 0),
        stepsCount: Number(r.steps_count || 1),
        actionsCount: Number(r.actions_count || 0),
        verified: Number(r.verified || 0) === 1,
        failoverUsed: Number(r.failover_used || 0) === 1,
        reasoningTrace,
        createdAt: Number(r.created_at || 0),
      });
    }
    stmt.free();

    const totalRuns = recentRuns.length;
    if (totalRuns === 0) {
      return {
        totalRuns: 0,
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        totalTokens: 0,
        avgTtfaMs: 0,
        p95TtfaMs: 0,
        avgTotalMs: 0,
        avgTokensPerSec: 0,
        verifiedRate: 0,
        failoverRate: 0,
        byProvider: [],
        recentRuns: [],
      };
    }

    const totalPromptTokens = recentRuns.reduce((s, r) => s + r.promptTokens, 0);
    const totalCompletionTokens = recentRuns.reduce((s, r) => s + r.completionTokens, 0);
    const totalTokens = recentRuns.reduce((s, r) => s + r.totalTokens, 0);
    const ttfas = recentRuns.map((r) => r.ttfaMs).sort((a, b) => a - b);
    const avgTtfaMs = Math.round(ttfas.reduce((a, b) => a + b, 0) / totalRuns);
    const p95TtfaMs = ttfas[Math.min(ttfas.length - 1, Math.floor(ttfas.length * 0.95))];
    const avgTotalMs = Math.round(recentRuns.reduce((s, r) => s + r.totalMs, 0) / totalRuns);
    const avgTokensPerSec = Number(
      (recentRuns.reduce((s, r) => s + r.tokensPerSec, 0) / totalRuns).toFixed(1),
    );
    const verifiedRate = Math.round((recentRuns.filter((r) => r.verified).length / totalRuns) * 100);
    const failoverRate = Math.round((recentRuns.filter((r) => r.failoverUsed).length / totalRuns) * 100);

    const providerMap = new Map<
      string,
      { runs: number; ttfaSum: number; totalTokens: number; tpsSum: number }
    >();
    for (const r of recentRuns) {
      const cur = providerMap.get(r.providerId) || { runs: 0, ttfaSum: 0, totalTokens: 0, tpsSum: 0 };
      cur.runs += 1;
      cur.ttfaSum += r.ttfaMs;
      cur.totalTokens += r.totalTokens;
      cur.tpsSum += r.tokensPerSec;
      providerMap.set(r.providerId, cur);
    }

    const byProvider = Array.from(providerMap.entries())
      .map(([providerId, agg]) => ({
        providerId,
        runs: agg.runs,
        avgTtfaMs: Math.round(agg.ttfaSum / agg.runs),
        totalTokens: agg.totalTokens,
        avgTokensPerSec: Number((agg.tpsSum / agg.runs).toFixed(1)),
      }))
      .sort((a, b) => b.runs - a.runs);

    return {
      totalRuns,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      avgTtfaMs,
      p95TtfaMs,
      avgTotalMs,
      avgTokensPerSec,
      verifiedRate,
      failoverRate,
      byProvider,
      recentRuns,
    };
  }

  listMcpServers(): McpServerConfig[] {
    const stmt = this.db.prepare('SELECT * FROM mcp_servers ORDER BY created_at DESC');
    const out: McpServerConfig[] = [];
    while (stmt.step()) {
      const r = stmt.getAsObject() as Record<string, unknown>;
      out.push({
        id: String(r.id),
        name: String(r.name),
        transport: (String(r.transport) === 'http' ? 'http' : 'stdio') as McpTransportType,
        command: r.command ? String(r.command) : undefined,
        args: r.args_json ? (JSON.parse(String(r.args_json)) as string[]) : undefined,
        env: r.env_json ? (JSON.parse(String(r.env_json)) as Record<string, string>) : undefined,
        url: r.url ? String(r.url) : undefined,
        headers: r.headers_json ? (JSON.parse(String(r.headers_json)) as Record<string, string>) : undefined,
        enabled: Number(r.enabled) !== 0,
        createdAt: Number(r.created_at),
        updatedAt: Number(r.updated_at),
      });
    }
    stmt.free();
    return out;
  }

  saveMcpServer(
    input: Omit<McpServerConfig, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): McpServerConfig {
    const now = Date.now();
    const record: McpServerConfig = {
      id: input.id || crypto.randomUUID(),
      name: input.name.trim() || 'MCP Server',
      transport: input.transport,
      command: input.command?.trim() || undefined,
      args: input.args && input.args.length > 0 ? input.args : undefined,
      env: input.env && Object.keys(input.env).length > 0 ? input.env : undefined,
      url: input.url?.trim() || undefined,
      headers: input.headers && Object.keys(input.headers).length > 0 ? input.headers : undefined,
      enabled: input.enabled !== false,
      createdAt: now,
      updatedAt: now,
    };
    this.db.run(
      `INSERT INTO mcp_servers (
        id, name, transport, command, args_json, env_json, url, headers_json, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        transport = excluded.transport,
        command = excluded.command,
        args_json = excluded.args_json,
        env_json = excluded.env_json,
        url = excluded.url,
        headers_json = excluded.headers_json,
        enabled = excluded.enabled,
        updated_at = excluded.updated_at`,
      [
        record.id,
        record.name,
        record.transport,
        record.command ?? null,
        record.args ? JSON.stringify(record.args) : null,
        record.env ? JSON.stringify(record.env) : null,
        record.url ?? null,
        record.headers ? JSON.stringify(record.headers) : null,
        record.enabled ? 1 : 0,
        record.createdAt,
        record.updatedAt,
      ],
    );
    this.persist();
    return record;
  }

  deleteMcpServer(id: string): void {
    this.db.run('DELETE FROM mcp_servers WHERE id = ?', [id]);
    this.persist();
  }

  close(): void {
    if (this.ready) {
      this.flush();
      this.db.close();
      this.ready = false;
    }
  }
}
