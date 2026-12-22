import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Globe,
  Sparkles,
  Download,
  Upload,
  Copy,
  Trash2,
  Search,
  Check,
  FileDown,
} from 'lucide-react';
import { ChuteSkill, SkillCategory } from '../../shared/types';

interface SkillsLibraryPanelProps {
  skills: ChuteSkill[];
  hubSkills: ChuteSkill[];
  hubLoading: boolean;
  learningApp: boolean;
  onToggleSkill: (id: string, enabled: boolean) => void;
  onDeleteSkill: (id: string) => void;
  onLearnApp: (appName?: string, goalHint?: string) => Promise<void>;
  onExportSkill: (id: string) => Promise<string>;
  onImportSkill: (jsonText: string) => Promise<void>;
  onSearchHub: (query?: string, category?: SkillCategory | 'all') => Promise<void>;
  onPublishToHub: (id: string) => Promise<void>;
  onInstallHubSkill: (skill: ChuteSkill) => Promise<void>;
}

export const SkillsLibraryPanel: React.FC<SkillsLibraryPanelProps> = ({
  skills,
  hubSkills,
  hubLoading,
  learningApp,
  onToggleSkill,
  onDeleteSkill,
  onLearnApp,
  onExportSkill,
  onImportSkill,
  onSearchHub,
  onPublishToHub,
  onInstallHubSkill,
}) => {
  const [subTab, setSubTab] = useState<'local' | 'hub' | 'learn'>('local');
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<SkillCategory | 'all'>('all');
  const [appNameInput, setAppNameInput] = useState('');
  const [goalHintInput, setGoalHintInput] = useState('');
  const [importJson, setImportJson] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [publishedId, setPublishedId] = useState<string | null>(null);
  const hubAutoFetchedRef = useRef(false);

  useEffect(() => {
    if (subTab === 'hub' && !hubAutoFetchedRef.current && hubSkills.length === 0) {
      hubAutoFetchedRef.current = true;
      void onSearchHub('', 'all');
    }
  }, [subTab, hubSkills.length, onSearchHub]);

  const handleCopyExport = async (id: string) => {
    const json = await onExportSkill(id);
    if (json && navigator.clipboard) {
      await navigator.clipboard.writeText(json).catch(() => {});
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handlePublish = async (id: string) => {
    await onPublishToHub(id);
    setPublishedId(id);
    setTimeout(() => setPublishedId(null), 1800);
  };

  const handleLearnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLearnApp(appNameInput.trim() || undefined, goalHintInput.trim() || undefined);
    setAppNameInput('');
    setGoalHintInput('');
    setSubTab('local');
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importJson.trim()) return;
    await onImportSkill(importJson.trim());
    setImportJson('');
    setSubTab('local');
  };

  return (
    <div className="space-y-2.5 text-xs">
      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSubTab('local')}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium ${
            subTab === 'local'
              ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
              : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          <BookOpen className="w-3 h-3" />
          My Skills ({skills.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('hub')}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium ${
            subTab === 'hub'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
              : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          <Globe className="w-3 h-3" />
          Discover Hub
        </button>
        <button
          type="button"
          onClick={() => setSubTab('learn')}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border font-medium ${
            subTab === 'learn'
              ? 'bg-violet-500/20 text-violet-300 border-violet-400/40'
              : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          Learn App / Import
        </button>
      </div>

      {/* Local Skills Library */}
      {subTab === 'local' && (
        <div className="space-y-1.5">
          {skills.map((skill) => (
            <div
              key={skill.id}
              className={`bg-slate-900/80 border rounded-xl px-3 py-2 space-y-1 transition-opacity ${
                skill.enabled ? 'border-slate-800' : 'border-slate-900 opacity-55'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    aria-label={`Enable ${skill.name}`}
                    checked={skill.enabled}
                    onChange={(e) => onToggleSkill(skill.id, e.target.checked)}
                    className="accent-sky-400 cursor-pointer"
                  />
                  <span className="font-semibold text-slate-100 truncate">{skill.name}</span>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-sky-300">
                    {skill.appName}
                  </span>
                  <span className="text-[9px] font-mono px-1 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800">
                    {skill.category}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Copy portable Skill JSON"
                    onClick={() => handleCopyExport(skill.id)}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    {copiedId === skill.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    title="Share this skill to the Community Skill Hub"
                    onClick={() => handlePublish(skill.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-1 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[10px]"
                  >
                    {publishedId === skill.id ? <Check className="w-3 h-3" /> : <Upload className="w-3 h-3" />}
                    {publishedId === skill.id ? 'Shared' : 'Share'}
                  </button>
                  {skill.source !== 'builtin' && (
                    <button
                      type="button"
                      title="Delete skill"
                      onClick={() => onDeleteSkill(skill.id)}
                      className="p-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="text-[10px] text-slate-400 leading-snug">{skill.description}</div>
              {skill.shortcuts.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {skill.shortcuts.slice(0, 5).map((sc, i) => (
                    <span
                      key={i}
                      className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-800 text-slate-300"
                    >
                      {sc.keys}: {sc.action}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Community Skill Hub Discovery (Cloudflare D1) */}
      {subTab === 'hub' && (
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
              placeholder="Search community skills (Logic Pro, Blender, 2048, VS Code...)"
              className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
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
              className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center gap-1"
            >
              <Search className="w-3 h-3" />
              Go
            </button>
          </form>

          {hubLoading ? (
            <div className="text-center text-slate-400 py-4">Loading skills from skills.chute.omnisyncfi.nl...</div>
          ) : hubSkills.length === 0 ? (
            <div className="text-center text-slate-500 py-4">No matching community skills found.</div>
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
                      <span className="text-[9px] font-mono px-1.5 rounded bg-slate-800 text-emerald-300">
                        {sk.appName}
                      </span>
                      <span className="text-[9px] font-mono text-slate-500">
                        {sk.downloads ?? 0} installs
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">{sk.description}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInstallHubSkill(sk)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px]"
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
      {subTab === 'learn' && (
        <div className="grid grid-cols-2 gap-2.5">
          <form onSubmit={handleLearnSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              Learn Active Desktop App
            </div>
            <p className="text-[10px] text-slate-400 leading-snug">
              Inspects the active window's UI tree &amp; screen to synthesize a reusable skill with shortcuts &amp; landmarks.
            </p>
            <input
              type="text"
              value={appNameInput}
              onChange={(e) => setAppNameInput(e.target.value)}
              placeholder="App name (optional — auto-detects active app)"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
            />
            <input
              type="text"
              value={goalHintInput}
              onChange={(e) => setGoalHintInput(e.target.value)}
              placeholder="Workflow focus (e.g. mix & bounce, play 2048)"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={learningApp}
              className="w-full py-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 disabled:opacity-60 text-white font-semibold"
            >
              {learningApp ? 'Learning App UI...' : 'Learn & Save Skill'}
            </button>
          </form>

          <form onSubmit={handleImportSubmit} className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-2">
            <div className="font-semibold text-slate-100 flex items-center gap-1.5">
              <FileDown className="w-3.5 h-3.5 text-sky-400" />
              Import Skill JSON
            </div>
            <textarea
              rows={4}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder='Paste exported Chute skill JSON here...'
              className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2 text-[10px] font-mono text-slate-100 placeholder:text-slate-500 resize-none"
            />
            <button
              type="submit"
              className="w-full py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
            >
              Import Skill
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
