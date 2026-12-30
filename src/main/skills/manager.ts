import {
  ChuteSkill,
  SkillCategory,
  SkillHubAccountState,
  SkillHubUser,
  SkillSharePreview,
  SkillShortcut,
} from '../../shared/types';
import { LocalStore } from '../db/store';
import { OSDriver } from '../os/driver';
import { AIProviderRegistry } from '../ai/providers';
import { SecretVault } from '../security/vault';
import { scrubSkillForSharing } from './privacy';
import {
  normalizePriority,
  normalizeSteps,
  normalizeTags,
  normalizeTriggers,
  normalizeVariables,
  scoreSkillMatch,
} from './workflow';

const HUB_TOKEN_KEY = 'skillHub:token';

export interface HubSearchRequest {
  query?: string;
  category?: SkillCategory | 'all';
  platform?: 'all' | 'darwin' | 'win32' | 'linux';
  sort?: 'popular' | 'stars' | 'newest';
  tag?: string;
}

export class SkillManager {
  constructor(
    private store: LocalStore,
    private osDriver: OSDriver,
    private providers: AIProviderRegistry,
    private fetchFn: typeof fetch = globalThis.fetch,
    private captureScreenshotBase64?: () => Promise<string | undefined>,
    private vault?: SecretVault,
  ) {}

  listSkills(): ChuteSkill[] {
    return this.store.listSkills();
  }

  saveSkill(input: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }): ChuteSkill {
    const steps = normalizeSteps(input.steps);
    const variables = normalizeVariables(input.variables);
    const triggers = normalizeTriggers(input.triggers);
    const tags = normalizeTags(input.tags);
    return this.store.saveSkill({
      ...input,
      priority: normalizePriority(input.priority),
      ...(triggers ? { triggers } : { triggers: undefined }),
      variables,
      steps,
      tags,
    });
  }

  toggleSkill(id: string, enabled: boolean): ChuteSkill | null {
    return this.store.toggleSkill(id, enabled);
  }

  deleteSkill(id: string): void {
    this.store.deleteSkill(id);
  }

  findRelevantSkills(
    prompt: string,
    activeWindowTitle?: string,
    processName?: string,
    activeUrl?: string,
  ): ChuteSkill[] {
    const enabled = this.store.listSkills().filter((s) => s.enabled);
    const ctx = {
      prompt,
      activeWindowTitle,
      processName,
      activeUrl,
      platform: this.osDriver.platform,
    };

    return enabled
      .map((skill) => ({ skill, score: scoreSkillMatch(skill, ctx) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || b.skill.updatedAt - a.skill.updatedAt)
      .slice(0, 3)
      .map((x) => x.skill);
  }

  exportSkillJson(id: string): string {
    const skill = this.store.listSkills().find((s) => s.id === id);
    if (!skill) throw new Error(`Skill not found: ${id}`);
    const portable = {
      schema: 'chute-skill/v2',
      name: skill.name,
      appName: skill.appName,
      platform: skill.platform,
      category: skill.category,
      description: skill.description,
      instructions: skill.instructions,
      shortcuts: skill.shortcuts,
      uiHints: skill.uiHints ?? [],
      priority: normalizePriority(skill.priority),
      ...(skill.triggers ? { triggers: skill.triggers } : {}),
      ...(skill.variables?.length ? { variables: skill.variables } : {}),
      ...(skill.steps?.length ? { steps: skill.steps } : {}),
      ...(skill.tags?.length ? { tags: skill.tags } : {}),
      author: skill.author,
      version: skill.version,
    };
    return JSON.stringify(portable, null, 2);
  }

  importSkillJson(jsonText: string): ChuteSkill {
    const parsed = JSON.parse(jsonText) as Partial<ChuteSkill>;
    if (!parsed.name || !parsed.appName || !parsed.instructions) {
      throw new Error('Invalid Chute skill JSON: requires name, appName, and instructions.');
    }
    return this.saveSkill({
      name: parsed.name,
      appName: parsed.appName,
      platform: parsed.platform || 'all',
      category: parsed.category || 'productivity',
      description: parsed.description || `Imported skill for ${parsed.appName}`,
      instructions: parsed.instructions,
      shortcuts: Array.isArray(parsed.shortcuts) ? parsed.shortcuts : [],
      uiHints: Array.isArray(parsed.uiHints) ? parsed.uiHints : [],
      priority: parsed.priority,
      triggers: parsed.triggers,
      variables: parsed.variables,
      steps: parsed.steps,
      tags: parsed.tags,
      author: parsed.author || 'Imported',
      version: parsed.version || '1.0.0',
      enabled: true,
      source: 'imported',
    });
  }

  prepareSharePreview(id: string): SkillSharePreview {
    const skill = this.store.listSkills().find((s) => s.id === id);
    if (!skill) throw new Error(`Skill not found: ${id}`);
    const { cleaned, findings } = scrubSkillForSharing(skill);
    const defaultShare = this.store.getSettings().shareLearnedSkills !== false;
    return { skillId: id, cleaned, findings, defaultShare };
  }

  /**
   * Inspects the currently open desktop app (A11y tree + optional screenshot) and uses the active AI
   * to synthesize a reusable ChuteSkill with structured multi-step workflows, variables, and shortcuts.
   */
  async learnActiveApp(req?: { appName?: string; goalHint?: string }): Promise<ChuteSkill> {
    const a11y = await this.osDriver.inspectA11yTree();
    if (a11y.hidden) throw new Error(`Your rules say that Chute never looks at ${a11y.processName}.`);
    const screenshotBase64 = await this.captureScreenshotBase64?.();

    const detectedApp = req?.appName?.trim() || a11y.processName || a11y.windowTitle || 'Desktop App';
    const settings = this.store.getSettings();

    const learnPrompt = [
      `Learn how to control the application "${detectedApp}" (window: "${a11y.windowTitle}").`,
      req?.goalHint ? `Focus especially on: ${req.goalHint}` : '',
      `Visible UI controls (${a11y.nodes.length}): ${JSON.stringify(a11y.nodes.slice(0, 35).map((n) => ({ role: n.role, name: n.name })))}`,
      `Never include personal data (emails, usernames, private file paths, or secrets); use {{variable}} placeholders instead.`,
      `Return ONLY valid JSON with: { "name": "...", "appName": "${detectedApp}", "category": "creative|browser|game|productivity|dev|other", "description": "...", "instructions": "concise overview", "priority": 60, "tags": ["..."], "variables": [{"name":"target","label":"Target","type":"text"}], "steps": [{"order":1,"title":"...","instruction":"...","actionHint":"click|type|hotkey|wait|verify","waitAfterMs":300,"retries":1,"onError":"retry","expect":"..."}], "shortcuts": [{"keys":"...","action":"..."}], "uiHints": ["landmark 1"] }`,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const synthesized = await this.providers.synthesizeSkillJson(
        learnPrompt,
        screenshotBase64,
        settings.autoFailover,
        settings.activeProvider,
      );
      if (synthesized) {
        return this.saveSkill({
          name: typeof synthesized.name === 'string' && synthesized.name ? synthesized.name : `${detectedApp} Skill`,
          appName: typeof synthesized.appName === 'string' && synthesized.appName ? synthesized.appName : detectedApp,
          platform: a11y.platform,
          category: (typeof synthesized.category === 'string' ? synthesized.category : 'productivity') as SkillCategory,
          description:
            typeof synthesized.description === 'string' && synthesized.description
              ? synthesized.description
              : `Learned UI & control skill for ${detectedApp}`,
          instructions:
            typeof synthesized.instructions === 'string' && synthesized.instructions
              ? synthesized.instructions
              : `Focus ${detectedApp} and interact with its visible UI controls.`,
          shortcuts: Array.isArray(synthesized.shortcuts) ? (synthesized.shortcuts as SkillShortcut[]) : [],
          uiHints: Array.isArray(synthesized.uiHints) ? synthesized.uiHints.map(String) : [],
          priority: typeof synthesized.priority === 'number' ? synthesized.priority : 60,
          triggers: synthesized.triggers as ChuteSkill['triggers'],
          variables: synthesized.variables as ChuteSkill['variables'],
          steps: synthesized.steps as ChuteSkill['steps'],
          tags: Array.isArray(synthesized.tags) ? synthesized.tags.map(String) : [],
          author: 'Learned by Chute',
          version: '1.0.0',
          enabled: true,
          source: 'learned',
        });
      }
    } catch {
      // Fallback to deterministic UI-tree skill synthesis if all cloud/local LLMs are offline
    }

    const topHints = a11y.nodes.slice(0, 8).map((n) => `${n.role}: ${n.name}`);
    return this.saveSkill({
      name: `${detectedApp} (Learned)`,
      appName: detectedApp,
      platform: a11y.platform,
      category: 'productivity',
      description: `Learned UI landmarks from "${a11y.windowTitle}" (${a11y.nodes.length} elements indexed).`,
      instructions: `Focus ${detectedApp} using focus_window. Target discovered UI controls via Accessibility Tree before falling back to vision coordinates.${req?.goalHint ? ` Primary workflow: ${req.goalHint}` : ''}`,
      steps: [
        {
          id: 'step-focus',
          order: 1,
          title: `Switch to ${detectedApp}`,
          instruction: `Focus the ${detectedApp} window before clicking or typing.`,
          actionHint: 'custom',
          waitAfterMs: 250,
          expect: `${detectedApp} is in front.`,
        },
      ],
      shortcuts: [],
      uiHints: topHints,
      author: 'Learned by Chute',
      version: '1.0.0',
      enabled: true,
      source: 'learned',
    });
  }

  getHubUrl(): string {
    return (this.store.getSettings().skillHubUrl || '').replace(/\/+$/, '');
  }

  private getHubToken(): string | undefined {
    return this.vault?.getSecret(HUB_TOKEN_KEY);
  }

  private setHubToken(token: string | null): void {
    if (!this.vault) return;
    if (token) this.vault.setSecret(HUB_TOKEN_KEY, token);
    else this.vault.deleteSecret(HUB_TOKEN_KEY);
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const token = this.getHubToken();
    return token ? { Authorization: `Bearer ${token}`, ...extra } : extra;
  }

  async hubAccount(): Promise<SkillHubAccountState> {
    const hubUrl = this.getHubUrl();
    try {
      const res = await this.fetchFn(`${hubUrl}/api/auth/me`, {
        headers: this.authHeaders(),
      });
      if (!res.ok) return { signedIn: false, user: null, githubEnabled: false, hubUrl };
      const data = (await res.json()) as { user?: SkillHubUser | null; githubEnabled?: boolean };
      if (!data.user && this.getHubToken()) {
        // Stored token expired or was revoked.
        this.setHubToken(null);
      }
      return {
        signedIn: Boolean(data.user),
        user: data.user ?? null,
        githubEnabled: Boolean(data.githubEnabled),
        hubUrl,
      };
    } catch {
      return { signedIn: false, user: null, githubEnabled: false, hubUrl };
    }
  }

  async hubLogin(identifier: string, password: string): Promise<{ ok: boolean; user?: SkillHubUser; error?: string }> {
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: identifier.trim(), password, client: 'app' }),
      });
      const data = (await res.json()) as { user?: SkillHubUser; token?: string; error?: string };
      if (!res.ok || !data.token || !data.user) {
        return { ok: false, error: data.error || `Sign in failed (${res.status}).` };
      }
      this.setHubToken(data.token);
      return { ok: true, user: data.user };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async hubSignup(
    email: string,
    handle: string,
    displayName: string,
    password: string,
  ): Promise<{ ok: boolean; user?: SkillHubUser; error?: string }> {
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          handle: handle.trim(),
          displayName: displayName.trim(),
          password,
          client: 'app',
        }),
      });
      const data = (await res.json()) as { user?: SkillHubUser; token?: string; error?: string };
      if (!res.ok || !data.token || !data.user) {
        return { ok: false, error: data.error || `Sign up failed (${res.status}).` };
      }
      this.setHubToken(data.token);
      return { ok: true, user: data.user };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async hubLogout(): Promise<{ ok: boolean }> {
    const token = this.getHubToken();
    this.setHubToken(null);
    if (token) {
      try {
        await this.fetchFn(`${this.getHubUrl()}/api/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Local sign-out already succeeded.
      }
    }
    return { ok: true };
  }

  async hubStartBrowserLogin(): Promise<{
    ok: boolean;
    code?: string;
    pollToken?: string;
    verificationUrl?: string;
    expiresAt?: number;
    error?: string;
  }> {
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/auth/device/start`, { method: 'POST' });
      const data = (await res.json()) as {
        code?: string;
        pollToken?: string;
        verificationUrl?: string;
        expiresAt?: number;
        error?: string;
      };
      if (!res.ok || !data.code || !data.pollToken || !data.verificationUrl) {
        return { ok: false, error: data.error || `Could not start sign-in (${res.status}).` };
      }
      return { ok: true, ...data };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async hubPollBrowserLogin(
    code: string,
    pollToken: string,
  ): Promise<{ ok: boolean; status: 'pending' | 'approved' | 'expired'; user?: SkillHubUser; error?: string }> {
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/auth/device/poll`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, pollToken }),
      });
      const data = (await res.json()) as {
        status?: 'pending' | 'approved' | 'expired';
        token?: string;
        user?: SkillHubUser;
        error?: string;
      };
      if (!res.ok) return { ok: false, status: 'expired', error: data.error || `Sign-in failed (${res.status}).` };
      if (data.status === 'approved' && data.token && data.user) {
        this.setHubToken(data.token);
        return { ok: true, status: 'approved', user: data.user };
      }
      return { ok: true, status: data.status || 'pending' };
    } catch (err) {
      return { ok: false, status: 'pending', error: err instanceof Error ? err.message : String(err) };
    }
  }

  async searchHub(req?: HubSearchRequest): Promise<{
    ok: boolean;
    skills: ChuteSkill[];
    total?: number;
    error?: string;
  }> {
    try {
      const params = new URLSearchParams();
      if (req?.query?.trim()) params.set('q', req.query.trim());
      if (req?.category && req.category !== 'all') params.set('category', req.category);
      if (req?.platform && req.platform !== 'all') params.set('platform', req.platform);
      if (req?.sort) params.set('sort', req.sort);
      if (req?.tag?.trim()) params.set('tag', req.tag.trim());
      const url = `${this.getHubUrl()}/api/skills${params.toString() ? `?${params.toString()}` : ''}`;
      const res = await this.fetchFn(url, { method: 'GET', headers: this.authHeaders() });
      if (!res.ok) throw new Error(`Skill Hub HTTP ${res.status}`);
      const data = (await res.json()) as { skills?: ChuteSkill[]; total?: number };
      return { ok: true, skills: Array.isArray(data.skills) ? data.skills : [], total: data.total };
    } catch (err) {
      return {
        ok: false,
        skills: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async starHubSkill(id: string): Promise<{ ok: boolean; starred?: boolean; stars?: number; needsAuth?: boolean; error?: string }> {
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/skills/${encodeURIComponent(id)}/star`, {
        method: 'POST',
        headers: this.authHeaders(),
      });
      if (res.status === 401) return { ok: false, needsAuth: true, error: 'Sign in to Skill Hub to star skills.' };
      const data = (await res.json()) as { starred?: boolean; stars?: number; error?: string };
      if (!res.ok) return { ok: false, error: data.error || `Could not star (${res.status}).` };
      return { ok: true, starred: data.starred, stars: data.stars };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async publishToHub(
    id: string,
    overrides?: Partial<Pick<ChuteSkill, 'name' | 'description' | 'category' | 'tags'>>,
  ): Promise<{ ok: boolean; skill?: ChuteSkill; needsAuth?: boolean; findings?: string[]; error?: string }> {
    const raw = this.store.listSkills().find((s) => s.id === id);
    if (!raw) return { ok: false, error: 'Skill not found locally.' };
    const merged: ChuteSkill = {
      ...raw,
      ...(overrides?.name?.trim() ? { name: overrides.name.trim() } : {}),
      ...(overrides?.description?.trim() ? { description: overrides.description.trim() } : {}),
      ...(overrides?.category ? { category: overrides.category } : {}),
      ...(overrides?.tags ? { tags: normalizeTags(overrides.tags) } : {}),
    };
    const { cleaned, findings } = scrubSkillForSharing(merged);

    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/skills`, {
        method: 'POST',
        headers: this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          name: cleaned.name,
          appName: cleaned.appName,
          platform: cleaned.platform,
          category: cleaned.category,
          description: cleaned.description,
          instructions: cleaned.instructions,
          shortcuts: cleaned.shortcuts,
          uiHints: cleaned.uiHints ?? [],
          priority: normalizePriority(cleaned.priority),
          triggers: cleaned.triggers,
          variables: cleaned.variables ?? [],
          steps: cleaned.steps ?? [],
          tags: cleaned.tags ?? [],
          author: cleaned.author || 'Community',
          version: cleaned.version || '1.0.0',
        }),
      });
      if (res.status === 401) {
        return { ok: false, needsAuth: true, findings, error: 'Sign in to Skill Hub to share skills.' };
      }
      if (!res.ok) {
        const text = await res.text();
        let msg = text.slice(0, 140);
        try {
          msg = (JSON.parse(text) as { error?: string }).error || msg;
        } catch {
          // Keep plain text error.
        }
        throw new Error(`Skill Hub publish HTTP ${res.status}: ${msg}`);
      }
      const data = (await res.json()) as { skill?: ChuteSkill };
      if (data.skill?.id) {
        this.saveSkill({ ...raw, hubId: data.skill.id, authorHandle: data.skill.authorHandle });
      }
      return { ok: true, skill: data.skill || cleaned, findings };
    } catch (err) {
      return { ok: false, findings, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async installFromHub(skill: ChuteSkill): Promise<ChuteSkill> {
    // Best-effort download counter increment on hub
    try {
      await this.fetchFn(`${this.getHubUrl()}/api/skills/${encodeURIComponent(skill.id)}/install`, {
        method: 'POST',
      });
    } catch {
      // Offline install still succeeds
    }
    return this.saveSkill({
      ...skill,
      hubId: skill.id,
      enabled: true,
      source: 'community',
    });
  }
}
