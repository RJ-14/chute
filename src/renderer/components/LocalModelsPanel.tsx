import React, { useState } from 'react';
import { Download, CheckCircle2, Trash2, RefreshCw, Play, X, HardDrive, ExternalLink } from 'lucide-react';
import {
  LocalModelCatalogItem,
  LocalModelDownloadProgress,
  LocalModelRuntimeStatus,
} from '../../shared/types';

interface LocalModelsPanelProps {
  status: LocalModelRuntimeStatus | null;
  catalog: LocalModelCatalogItem[];
  downloadProgress: Record<string, LocalModelDownloadProgress>;
  onRefresh: () => void;
  onDownload: (tag: string) => void;
  onCancelDownload: (tag: string) => void;
  onDelete: (tag: string) => void;
  onUse: (tag: string) => void;
}

export const LocalModelsPanel: React.FC<LocalModelsPanelProps> = ({
  status,
  catalog,
  downloadProgress,
  onRefresh,
  onDownload,
  onCancelDownload,
  onDelete,
  onUse,
}) => {
  const [customTag, setCustomTag] = useState('');

  const handlePullCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTag.trim()) return;
    onDownload(customTag.trim());
    setCustomTag('');
  };

  return (
    <div className="panel-stack">
      {/* Ollama Runtime Banner */}
      <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900">
        <div className="flex items-center gap-2">
          <HardDrive className={`w-4 h-4 ${status?.available ? 'text-emerald-400' : 'text-amber-400'}`} />
          <div>
            <div className="font-semibold text-slate-200 flex items-center gap-2">
              <span>Ollama</span>
              <span
                className={`text-xs font-mono px-1.5 py-0.5 rounded border ${
                  status?.available
                    ? 'bg-slate-800 text-emerald-300 border-transparent'
                    : 'bg-slate-800 text-amber-300 border-transparent'
                }`}
              >
                {status?.available ? 'running' : 'NOT DETECTED'}
              </span>
            </div>
            <div className="text-xs text-slate-400">
              {status?.available
                ? `${status.installedModels.length} local model(s) installed · Active: ${status.activeLocalModel}`
                : status?.error || 'Start Ollama locally (ollama serve) to download & run free offline models.'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {!status?.available && (
            <button
              type="button"
              onClick={() => window.chute?.openExternal('https://ollama.com/download')}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[13px] font-medium"
            >
              Install Ollama
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh local models"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Custom Tag Download */}
      <form onSubmit={handlePullCustom} className="flex items-center gap-1.5">
        <input
          type="text"
          placeholder="Another model, such as gemma3:4b"
          value={customTag}
          onChange={(e) => setCustomTag(e.target.value)}
          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-400"
        />
        <button
          type="submit"
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold"
        >
          <Download className="w-3.5 h-3.5" />
          Pull
        </button>
      </form>

      {/* Curated & Installed Model List */}
      <div className="space-y-1.5">
        {catalog.map((item) => {
          const prog = downloadProgress[item.tag];
          const isDownloading = prog && (prog.status === 'starting' || prog.status === 'downloading' || prog.status === 'verifying');
          const isActive = status?.activeLocalModel === item.tag;

          return (
            <div
              key={item.tag}
              className="bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-100">{item.name}</span>
                    <span className="font-mono text-xs text-slate-400">{item.sizeLabel}</span>
                    {item.supportsVision && (
                      <span className="text-xs font-mono px-1 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                        sees images
                      </span>
                    )}
                    {isActive && (
                      <span className="text-xs font-mono px-1.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                        in use
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 truncate">{item.description}</div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isDownloading ? (
                    <button
                      type="button"
                      onClick={() => onCancelDownload(item.tag)}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-[13px]"
                    >
                      <X className="w-3 h-3" />
                      Cancel
                    </button>
                  ) : item.installed ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onUse(item.tag)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[13px] font-semibold ${
                          isActive
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-sky-500 hover:bg-sky-400 text-white'
                        }`}
                      >
                        {isActive ? <CheckCircle2 className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {isActive ? 'In Use' : 'Use'}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.tag}`}
                        onClick={() => onDelete(item.tag)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDownload(item.tag)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[13px] font-medium transition-colors"
                    >
                      <Download className="w-3 h-3" />
                      Download
                    </button>
                  )}
                </div>
              </div>

              {/* Live Streaming Progress Bar */}
              {isDownloading && prog && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono text-sky-300">
                    <span className="truncate">{prog.message}</span>
                    <span>{prog.percent}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-sky-400 transition-all duration-200"
                      style={{ width: `${Math.max(4, prog.percent)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
