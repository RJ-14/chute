import {
  AppSettings,
  FailoverChainEntry,
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
} from '../../shared/types';
import { LocalStore } from '../db/store';
import { AIProviderRegistry } from './providers';

export const CURATED_LOCAL_MODELS: LocalModelCatalogItem[] = [
  {
    tag: 'qwen2.5vl:3b',
    name: 'Qwen 2.5 VL 3B (Vision)',
    sizeLabel: '3.2 GB',
    competenceTier: 'vision',
    supportsVision: true,
    description: 'Fast local multimodal vision model — reads screens, dashboards & analytics offline.',
  },
  {
    tag: 'qwen2.5:14b',
    name: 'Qwen 2.5 14B',
    sizeLabel: '9.0 GB',
    competenceTier: 'high',
    supportsVision: false,
    description: 'Highest local reasoning & JSON tool-calling competence (16GB+ RAM recommended).',
  },
  {
    tag: 'llama3.2-vision:11b',
    name: 'Llama 3.2 Vision 11B',
    sizeLabel: '7.9 GB',
    competenceTier: 'vision',
    supportsVision: true,
    description: 'Local multimodal vision model for Hybrid & Live Stream desktop understanding.',
  },
  {
    tag: 'qwen2.5:7b',
    name: 'Qwen 2.5 7B',
    sizeLabel: '4.7 GB',
    competenceTier: 'balanced',
    supportsVision: false,
    description: 'Best speed-to-competence balance for Fast-Path and Hybrid A11y routing.',
  },
  {
    tag: 'llama3.2:3b',
    name: 'Llama 3.2 3B',
    sizeLabel: '2.0 GB',
    competenceTier: 'fast',
    supportsVision: false,
    description: 'Sub-second local command dispatch with low memory footprint.',
  },
  {
    tag: 'qwen2.5:1.5b',
    name: 'Qwen 2.5 1.5B',
    sizeLabel: '1.0 GB',
    competenceTier: 'ultra-light',
    supportsVision: false,
    description: 'Featherweight instant local model for laptops and low-RAM environments.',
  },
];

function toOllamaRootUrl(baseUrl?: string): string {
  const raw = (baseUrl || 'http://localhost:11434/v1').trim().replace(/\/+$/, '');
  return raw.replace(/\/v1$/i, '');
}

export class LocalModelManager {
  private activeDownloads = new Map<string, AbortController>();

  constructor(
    private store: LocalStore,
    private providers: AIProviderRegistry,
    private fetchFn: typeof fetch = globalThis.fetch,
  ) {}

  private getOllamaConfig(): { rootUrl: string; activeModel: string } {
    const cfg = this.providers.listProviders().find((p) => p.id === 'ollama-local');
    return {
      rootUrl: toOllamaRootUrl(cfg?.baseUrl),
      activeModel: cfg?.model || 'qwen2.5:7b',
    };
  }

  async getStatus(): Promise<LocalModelRuntimeStatus> {
    const { rootUrl, activeModel } = this.getOllamaConfig();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);

    try {
      const res = await this.fetchFn(`${rootUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        return {
          available: false,
          baseUrl: rootUrl,
          installedModels: [],
          activeLocalModel: activeModel,
          error: `Ollama returned HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as {
        models?: Array<{ name: string; size?: number; modified_at?: string }>;
      };
      const installedModels = (data.models || []).map((m) => ({
        name: m.name,
        sizeBytes: m.size || 0,
        modifiedAt: m.modified_at,
      }));
      return {
        available: true,
        baseUrl: rootUrl,
        installedModels,
        activeLocalModel: activeModel,
      };
    } catch (err) {
      clearTimeout(timer);
      return {
        available: false,
        baseUrl: rootUrl,
        installedModels: [],
        activeLocalModel: activeModel,
        error:
          err instanceof Error && err.name === 'AbortError'
            ? `Ollama timed out at ${rootUrl}`
            : `Ollama not detected at ${rootUrl}. Install & start Ollama to download and run local models.`,
      };
    }
  }

  async getCatalog(): Promise<LocalModelCatalogItem[]> {
    const status = await this.getStatus();
    const installedMap = new Map(status.installedModels.map((m) => [m.name, m]));

    const merged: LocalModelCatalogItem[] = CURATED_LOCAL_MODELS.map((item) => {
      const match =
        installedMap.get(item.tag) ||
        installedMap.get(`${item.tag}:latest`) ||
        status.installedModels.find((m) => m.name.startsWith(`${item.tag}`));
      return {
        ...item,
        installed: Boolean(match),
        sizeBytes: match?.sizeBytes,
      };
    });

    // Include any extra custom local models already installed in Ollama
    const knownTags = new Set(merged.map((m) => m.tag));
    for (const inst of status.installedModels) {
      const normalized = inst.name.replace(/:latest$/, '');
      if (!knownTags.has(inst.name) && !knownTags.has(normalized)) {
        const gb = inst.sizeBytes > 0 ? `${(inst.sizeBytes / (1024 ** 3)).toFixed(1)} GB` : 'Installed';
        merged.push({
          tag: inst.name,
          name: inst.name,
          sizeLabel: gb,
          competenceTier: 'balanced',
          supportsVision: /vision|llava|moondream/i.test(inst.name),
          description: 'Custom model installed in your local Ollama runtime.',
          installed: true,
          sizeBytes: inst.sizeBytes,
        });
      }
    }

    return merged;
  }

  async downloadModel(
    tag: string,
    onProgress?: (progress: LocalModelDownloadProgress) => void,
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanTag = tag.trim();
    if (!cleanTag) return { ok: false, error: 'Model tag is required' };

    // Cancel any existing pull for the same tag
    this.cancelDownload(cleanTag);
    const controller = new AbortController();
    this.activeDownloads.set(cleanTag, controller);

    const { rootUrl } = this.getOllamaConfig();
    onProgress?.({
      tag: cleanTag,
      status: 'starting',
      message: `Connecting to Ollama at ${rootUrl}...`,
      percent: 0,
    });

    try {
      const res = await this.fetchFn(`${rootUrl}/api/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanTag, stream: true }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const msg = `Ollama pull failed (HTTP ${res.status}): ${(await res.text()).slice(0, 140)}`;
        onProgress?.({ tag: cleanTag, status: 'error', message: msg, percent: 0 });
        return { ok: false, error: msg };
      }

      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const evt = JSON.parse(trimmed) as {
                status?: string;
                completed?: number;
                total?: number;
                error?: string;
              };
              if (evt.error) {
                onProgress?.({ tag: cleanTag, status: 'error', message: evt.error, percent: 0 });
                return { ok: false, error: evt.error };
              }
              const pct =
                evt.total && evt.total > 0 && typeof evt.completed === 'number'
                  ? Math.min(100, Math.round((evt.completed / evt.total) * 100))
                  : evt.status === 'success'
                    ? 100
                    : 0;
              onProgress?.({
                tag: cleanTag,
                status:
                  evt.status === 'success'
                    ? 'completed'
                    : evt.status?.includes('verify')
                      ? 'verifying'
                      : 'downloading',
                message: evt.status || 'Downloading...',
                completedBytes: evt.completed,
                totalBytes: evt.total,
                percent: pct,
              });
            } catch {
              // Ignore malformed NDJSON chunk
            }
          }
        }
      }

      onProgress?.({
        tag: cleanTag,
        status: 'completed',
        message: `${cleanTag} ready to use locally.`,
        percent: 100,
      });
      return { ok: true };
    } catch (err) {
      const isCancelled = controller.signal.aborted;
      const msg = isCancelled
        ? 'Download cancelled.'
        : err instanceof Error
          ? err.message
          : String(err);
      onProgress?.({
        tag: cleanTag,
        status: isCancelled ? 'cancelled' : 'error',
        message: msg,
        percent: 0,
      });
      return { ok: false, error: msg };
    } finally {
      this.activeDownloads.delete(cleanTag);
    }
  }

  cancelDownload(tag: string): boolean {
    const existing = this.activeDownloads.get(tag);
    if (!existing) return false;
    existing.abort();
    this.activeDownloads.delete(tag);
    return true;
  }

  async deleteModel(tag: string): Promise<{ ok: boolean; error?: string }> {
    const { rootUrl } = this.getOllamaConfig();
    try {
      const res = await this.fetchFn(`${rootUrl}/api/delete`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: tag }),
      });
      if (!res.ok) {
        return { ok: false, error: `Failed to delete ${tag} (HTTP ${res.status})` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  useModel(tag: string): { ok: boolean; settings: AppSettings; chain: FailoverChainEntry[] } {
    const cleanTag = tag.trim();
    this.providers.configureProvider('ollama-local', { model: cleanTag });
    const settings = this.store.updateSettings({ activeProvider: 'ollama-local' });

    const chain = this.providers.getFailoverChain();
    const existingIdx = chain.findIndex((e) => e.providerId === 'ollama-local');
    if (existingIdx >= 0) {
      chain[existingIdx] = {
        ...chain[existingIdx],
        model: cleanTag,
        label: `Local Ollama (${cleanTag})`,
        enabled: true,
      };
    } else {
      chain.unshift({
        id: `local-${Date.now()}`,
        providerId: 'ollama-local',
        model: cleanTag,
        label: `Local Ollama (${cleanTag})`,
        tier: 'local',
        competenceRank: 1,
        enabled: true,
      });
    }
    const updatedChain = this.providers.setFailoverChain(chain);
    return { ok: true, settings, chain: updatedChain };
  }
}
