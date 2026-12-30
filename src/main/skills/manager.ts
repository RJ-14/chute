import { ChuteSkill, SkillCategory, SkillShortcut } from '../../shared/types';
import { LocalStore } from '../db/store';
import { OSDriver } from '../os/driver';
import { AIProviderRegistry } from '../ai/providers';

export class SkillManager {
  constructor(
    private store: LocalStore,
    private osDriver: OSDriver,
    private providers: AIProviderRegistry,
    private fetchFn: typeof fetch = globalThis.fetch,
    private captureScreenshotBase64?: () => Promise<string | undefined>,
  ) {}

  listSkills(): ChuteSkill[] {
    return this.store.listSkills();
  }

  saveSkill(input: Partial<ChuteSkill> & { name: string; appName: string; instructions: string }): ChuteSkill {
    return this.store.saveSkill(input);
  }

  toggleSkill(id: string, enabled: boolean): ChuteSkill | null {
    return this.store.toggleSkill(id, enabled);
  }

  deleteSkill(id: string): void {
    this.store.deleteSkill(id);
  }

  findRelevantSkills(prompt: string, activeWindowTitle?: string, processName?: string, activeUrl?: string): ChuteSkill[] {
    const enabled = this.store.listSkills().filter((s) => s.enabled);
    const hay = `${prompt} ${activeWindowTitle || ''} ${processName || ''} ${activeUrl || ''}`.toLowerCase();

    const scored = enabled
      .map((skill) => {
        const appTokens = skill.appName
          .toLowerCase()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        const nameLow = skill.name.toLowerCase();
        // Direct app/site matches (e.g. geoguessr) rank above generic browser or game matches.
        if (appTokens.some((tok) => hay.includes(tok))) return { skill, score: skill.category === 'browser' ? 2 : 3 };
        if (
          skill.category === 'browser' &&
          /\b(browser|chrome|edge|firefox|website|dashboard|matomo|analytics|sidebar|menu|tab|url|login|cookie)\b/i.test(
            hay,
          )
        ) {
          return { skill, score: 1 };
        }
        if (skill.category === 'game' && skill.id !== 'builtin-geoguessr' && /\b(game|play|2048|snake|tetris|wordle|jump|wasd)\b/i.test(hay)) {
          return { skill, score: 1 };
        }
        if (
          skill.slug === 'web-summarize-save-doc' &&
          /\b(save|document|summarize|summary|export|report|markdown|file)\b/i.test(hay)
        ) {
          return { skill, score: 2 };
        }
        if (nameLow.split(/\s+/).some((tok) => tok.length > 4 && hay.includes(tok))) {
          return { skill, score: 2 };
        }
        return null;
      })
      .filter((x): x is { skill: ChuteSkill; score: number } => Boolean(x));

    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.skill);
  }

  exportSkillJson(id: string): string {
    const skill = this.store.listSkills().find((s) => s.id === id);
    if (!skill) throw new Error(`Skill not found: ${id}`);
    const portable = {
      schema: 'chute-skill/v1',
      name: skill.name,
      appName: skill.appName,
      platform: skill.platform,
      category: skill.category,
      description: skill.description,
      instructions: skill.instructions,
      shortcuts: skill.shortcuts,
      uiHints: skill.uiHints ?? [],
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
    return this.store.saveSkill({
      name: parsed.name,
      appName: parsed.appName,
      platform: parsed.platform || 'all',
      category: parsed.category || 'productivity',
      description: parsed.description || `Imported skill for ${parsed.appName}`,
      instructions: parsed.instructions,
      shortcuts: Array.isArray(parsed.shortcuts) ? parsed.shortcuts : [],
      uiHints: Array.isArray(parsed.uiHints) ? parsed.uiHints : [],
      author: parsed.author || 'Imported',
      version: parsed.version || '1.0.0',
      enabled: true,
      source: 'imported',
    });
  }

  /**
   * Inspects the currently open desktop app (A11y tree + optional screenshot) and uses the active AI
   * to synthesize a reusable ChuteSkill with UI landmarks, shortcuts, and workflow instructions.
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
      `Return ONLY valid JSON with: { "name": "...", "appName": "${detectedApp}", "category": "creative|browser|game|productivity|dev|other", "description": "...", "instructions": "concise step-by-step control guide", "shortcuts": [{"keys":"...","action":"..."}], "uiHints": ["landmark 1", "landmark 2"] }`,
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
        return this.store.saveSkill({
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
    return this.store.saveSkill({
      name: `${detectedApp} (Learned)`,
      appName: detectedApp,
      platform: a11y.platform,
      category: 'productivity',
      description: `Learned UI landmarks from "${a11y.windowTitle}" (${a11y.nodes.length} elements indexed).`,
      instructions: `Focus ${detectedApp} using focus_window. Target discovered UI controls via Accessibility Tree before falling back to vision coordinates.${req?.goalHint ? ` Primary workflow: ${req.goalHint}` : ''}`,
      shortcuts: [],
      uiHints: topHints,
      author: 'Learned by Chute',
      version: '1.0.0',
      enabled: true,
      source: 'learned',
    });
  }

  private getHubUrl(): string {
    return (this.store.getSettings().skillHubUrl || 'https://skills.chute.omnisyncfi.nl').replace(/\/+$/, '');
  }

  async searchHub(req?: { query?: string; category?: SkillCategory | 'all' }): Promise<{
    ok: boolean;
    skills: ChuteSkill[];
    error?: string;
  }> {
    try {
      const params = new URLSearchParams();
      if (req?.query?.trim()) params.set('q', req.query.trim());
      if (req?.category && req.category !== 'all') params.set('category', req.category);
      const url = `${this.getHubUrl()}/api/skills${params.toString() ? `?${params.toString()}` : ''}`;
      const res = await this.fetchFn(url, { method: 'GET' });
      if (!res.ok) throw new Error(`Skill Hub HTTP ${res.status}`);
      const data = (await res.json()) as { skills?: ChuteSkill[] };
      return { ok: true, skills: Array.isArray(data.skills) ? data.skills : [] };
    } catch (err) {
      return {
        ok: false,
        skills: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async publishToHub(id: string): Promise<{ ok: boolean; skill?: ChuteSkill; error?: string }> {
    const skill = this.store.listSkills().find((s) => s.id === id);
    if (!skill) return { ok: false, error: 'Skill not found locally.' };
    try {
      const res = await this.fetchFn(`${this.getHubUrl()}/api/skills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: skill.name,
          appName: skill.appName,
          platform: skill.platform,
          category: skill.category,
          description: skill.description,
          instructions: skill.instructions,
          shortcuts: skill.shortcuts,
          uiHints: skill.uiHints ?? [],
          author: skill.author || 'Community',
          version: skill.version || '1.0.0',
        }),
      });
      if (!res.ok) throw new Error(`Skill Hub publish HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
      const data = (await res.json()) as { skill?: ChuteSkill };
      return { ok: true, skill: data.skill || skill };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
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
    return this.store.saveSkill({
      ...skill,
      enabled: true,
      source: 'community',
    });
  }
}
