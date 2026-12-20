import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FailoverChainPanel } from '../src/renderer/components/FailoverChainPanel';
import { LocalModelsPanel } from '../src/renderer/components/LocalModelsPanel';
import { FailoverChainEntry, LocalModelCatalogItem, ProviderConfig } from '../src/shared/types';

describe('FailoverChainPanel UI', () => {
  it('reorders failover entries and toggles enabled state', () => {
    const onUpdateChain = vi.fn();
    const chain: FailoverChainEntry[] = [
      {
        id: '1',
        providerId: 'gemini-live',
        model: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        tier: 'free-cloud',
        competenceRank: 1,
        enabled: true,
      },
      {
        id: '2',
        providerId: 'ollama-local',
        model: 'qwen2.5:7b',
        label: 'Local Ollama',
        tier: 'local',
        competenceRank: 2,
        enabled: true,
      },
    ];
    const providers: ProviderConfig[] = [
      {
        id: 'gemini-live',
        name: 'Gemini',
        model: 'gemini-2.5-flash',
        hasApiKey: true,
        isFreeTier: true,
        requiresApiKey: true,
        supportsLiveAudioVideo: true,
        supportsFastPath: true,
      },
      {
        id: 'ollama-local',
        name: 'Local Ollama',
        model: 'qwen2.5:7b',
        hasApiKey: true,
        isFreeTier: true,
        requiresApiKey: false,
        supportsLiveAudioVideo: false,
        supportsFastPath: true,
      },
    ];

    render(
      <FailoverChainPanel
        chain={chain}
        providers={providers}
        autoFailover={true}
        onToggleAutoFailover={vi.fn()}
        onUpdateChain={onUpdateChain}
        onResetChain={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move Local Ollama up' }));
    expect(onUpdateChain).toHaveBeenCalledTimes(1);
    const updated = onUpdateChain.mock.calls[0][0] as FailoverChainEntry[];
    expect(updated[0].id).toBe('2');
    expect(updated[1].id).toBe('1');
  });
});

describe('LocalModelsPanel UI', () => {
  it('triggers download for uninstalled models and use for installed models', () => {
    const onDownload = vi.fn();
    const onUse = vi.fn();
    const catalog: LocalModelCatalogItem[] = [
      {
        tag: 'qwen2.5:7b',
        name: 'Qwen 2.5 7B',
        sizeLabel: '4.7 GB',
        competenceTier: 'balanced',
        supportsVision: false,
        description: 'Fast local model',
        installed: true,
      },
      {
        tag: 'llama3.2:3b',
        name: 'Llama 3.2 3B',
        sizeLabel: '2.0 GB',
        competenceTier: 'fast',
        supportsVision: false,
        description: 'Lightweight local model',
        installed: false,
      },
    ];

    render(
      <LocalModelsPanel
        status={{
          available: true,
          baseUrl: 'http://localhost:11434',
          installedModels: [{ name: 'qwen2.5:7b', sizeBytes: 4_700_000_000 }],
          activeLocalModel: 'other',
        }}
        catalog={catalog}
        downloadProgress={{}}
        onRefresh={vi.fn()}
        onDownload={onDownload}
        onCancelDownload={vi.fn()}
        onDelete={vi.fn()}
        onUse={onUse}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Use/i }));
    expect(onUse).toHaveBeenCalledWith('qwen2.5:7b');

    fireEvent.click(screen.getByRole('button', { name: /Download/i }));
    expect(onDownload).toHaveBeenCalledWith('llama3.2:3b');
  });
});
