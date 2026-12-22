import React, { useState } from 'react';
import { Brain, Plus, Trash2 } from 'lucide-react';
import { MemoryCategory, MemoryItem } from '../../shared/types';

interface MemoryPanelProps {
  memories: MemoryItem[];
  onAdd: (content: string, category: MemoryCategory, appScope?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const CAT_COLORS: Record<MemoryCategory, string> = {
  preference: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  fact: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  'app-note': 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  workflow: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
};

export const MemoryPanel: React.FC<MemoryPanelProps> = ({ memories, onAdd, onDelete }) => {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('preference');
  const [appScope, setAppScope] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    await onAdd(content.trim(), category, appScope.trim() || undefined);
    setContent('');
    setAppScope('');
  };

  return (
    <div className="space-y-2.5 text-xs">
      <div className="flex items-center justify-between bg-slate-900/70 px-3 py-2 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2">
          <Brain className="w-3.5 h-3.5 text-violet-400" />
          <div>
            <div className="font-semibold text-slate-200">Persistent Memory</div>
            <div className="text-[10px] text-slate-400">
              Injected into every session so Chute remembers your domains, preferences, and app habits.
            </div>
          </div>
        </div>
        <span className="font-mono text-[10px] text-slate-400">{memories.length} saved</span>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-12 gap-1.5">
        <select
          aria-label="Memory category"
          value={category}
          onChange={(e) => setCategory(e.target.value as MemoryCategory)}
          className="col-span-3 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100"
        >
          <option value="preference">Preference</option>
          <option value="fact">Fact</option>
          <option value="app-note">App Note</option>
          <option value="workflow">Workflow</option>
        </select>
        <input
          type="text"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="e.g. My main analytics domain is omnisyncfi.nl"
          className="col-span-6 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
        />
        <input
          type="text"
          value={appScope}
          onChange={(e) => setAppScope(e.target.value)}
          placeholder="App (opt)"
          className="col-span-2 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-100 placeholder:text-slate-500"
        />
        <button
          type="submit"
          title="Save memory"
          className="col-span-1 flex items-center justify-center bg-violet-500 hover:bg-violet-400 text-white rounded-lg"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </form>

      <div className="space-y-1.5">
        {memories.length === 0 ? (
          <div className="text-center text-slate-500 py-4">
            No memories saved yet. Add one above, or tell Chute to remember something!
          </div>
        ) : (
          memories.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between gap-2 bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${CAT_COLORS[m.category]}`}>
                  {m.category}
                </span>
                {m.appScope && (
                  <span className="text-[9px] font-mono px-1 rounded bg-slate-800 text-slate-300">{m.appScope}</span>
                )}
                <span className="text-slate-200 truncate">{m.content}</span>
              </div>
              <button
                type="button"
                aria-label="Delete memory"
                onClick={() => onDelete(m.id)}
                className="p-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 shrink-0"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
