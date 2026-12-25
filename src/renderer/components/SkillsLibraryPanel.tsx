import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Download,
  Search,
  FileDown,
} from 'lucide-react';
import { ChuteSkill, SkillCategory } from '../../shared/types';

interface SkillsLibraryPanelProps {
  only: 'hub' | 'learn';
  hubSkills: ChuteSkill[];
  hubLoading: boolean;
  learningApp: boolean;
  onLearnApp: (appName?: string, goalHint?: string) => Promise<void>;
  onImportSkill: (jsonText: string) => Promise<void>;
  onSearchHub: (query?: string, category?: SkillCategory | 'all') => Promise<void>;
  onInstallHubSkill: (skill: ChuteSkill) => Promise<void>;
}

export const SkillsLibraryPanel: React.FC<SkillsLibraryPanelProps> = ({
  only,
  hubSkills,
  hubLoading,
  learningApp,
  onLearnApp,
  onImportSkill,
  onSearchHub,
  onInstallHubSkill,
}) => {
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<SkillCategory | 'all'>('all');
  const [appNameInput, setAppNameInput] = useState('');
  const [goalHintInput, setGoalHintInput] = useState('');
  const [importJson, setImportJson] = useState('');
  const hubAutoFetchedRef = useRef(false);

  useEffect(() => {
    if (only === 'hub' && !hubAutoFetchedRef.current && hubSkills.length === 0) {
      hubAutoFetchedRef.current = true;
      void onSearchHub('', 'all');
    }
  }, [only, hubSkills.length, onSearchHub]);

  const handleLearnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLearnApp(appNameInput.trim() || undefined, goalHintInput.trim() || undefined);
    setAppNameInput('');
    setGoalHintInput('');
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importJson.trim()) return;
    await onImportSkill(importJson.trim());
    setImportJson('');
  };

  return (
    <div className="panel-stack">
      {/* Community Skill Hub Discovery (Cloudflare D1) */}
      {only === 'hub' && (
        <div className="space-y-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onSearchHub(hubQuery, hubCategory);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={hubQuery}
              onChange={(e) => setHubQuery(e.target.value)}
              placeholder="Search"
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
            />
            <select
              aria-label="Filter skill category"
              value={hubCategory}
              onChange={(e) => {
                const next = e.target.value as SkillCategory | 'all';
                setHubCategory(next);
                void onSearchHub(hubQuery, next);
              }}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-slate-200"
            >
              <option value="all">All</option>
              <option value="creative">Creative</option>
              <option value="game">Games</option>
              <option value="productivity">Productivity</option>
              <option value="dev">Dev</option>
              <option value="browser">Browser</option>
            </select>
            <button
              type="submit"
              className="px-2.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-600 text-white font-semibold flex items-center gap-1"
            >
              <Search className="w-3 h-3" />
              Go
            </button>
          </form>

          {hubLoading ? (
            <div className="text-center text-slate-400 py-4">Loading</div>
          ) : hubSkills.length === 0 ? (
            <div className="text-center text-slate-400 py-4">No matching community skills found.</div>
          ) : (
            <div className="space-y-1.5">
              {hubSkills.map((sk) => (
                <div
                  key={sk.id}
                  className="bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-slate-100 truncate">{sk.name}</span>
                      <span className="text-xs font-mono px-1.5 rounded bg-slate-800 text-emerald-300">
                        {sk.appName}
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        {sk.downloads ?? 0} installs
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 truncate">{sk.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInstallHubSkill(sk)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold text-[13px]"
                  >
                    <Download className="w-3 h-3" />
                    Install
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Learn Active App & Import JSON */}
      {only === 'learn' && (
        <div className="grid grid-cols-2 gap-2.5">
          <form onSubmit={handleLearnSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-400" />
              Learn an app
            </div>
            <p className="text-xs text-slate-400 leading-snug">
              Chute looks at the app in front and writes down how it works.
            </p>
            <input
              type="text"
              value={appNameInput}
              onChange={(e) => setAppNameInput(e.target.value)}
              placeholder="App (empty: the one in front)"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
            />
            <input
              type="text"
              value={goalHintInput}
              onChange={(e) => setGoalHintInput(e.target.value)}
              placeholder="What you use it for"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={learningApp}
              className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-white font-semibold"
            >
              {learningApp ? 'Learning' : 'Learn this app'}
            </button>
          </form>

          <form onSubmit={handleImportSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <FileDown className="w-3.5 h-3.5 text-slate-400" />
              Import a skill
            </div>
            <textarea
              rows={4}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder='Paste an exported skill'
              className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-xs font-mono text-slate-100 placeholder:text-slate-400 resize-none"
            />
            <button
              type="submit"
              className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-semibold"
            >
              Import
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
