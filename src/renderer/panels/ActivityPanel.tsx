import React, { useState } from 'react';
import { describeAction } from '../../shared/describe';
import { InteractionRecord, SessionRecord, StoredActionRecord } from '../../shared/types';
import { useChuteStore } from '../store/useChuteStore';
import { SaveShortcut } from '../hud/SaveShortcut';

const when = (at: number): string => {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
};

const STATUS_NOTE: Record<string, string> = { failed: 'did not work', blocked: 'blocked', simulated: 'preview' };

const Trace: React.FC<{ interactions: InteractionRecord[]; actions: StoredActionRecord[] }> = ({ interactions, actions }) => (
  <ol className="space-y-3 pb-2 pt-1 text-[13px]">
    {interactions.map((i) => (
      <li key={i.id}>
        <p className={i.role === 'user' ? 'text-slate-400' : 'text-slate-100'}>{i.role === 'user' ? `You: ${i.content}` : i.content}</p>
        <ul className="space-y-0.5 pt-0.5 text-slate-400">
          {actions
            .filter((a) => a.interactionId === i.id)
            .map((a) => (
              <li key={a.id} title={a.error} className={a.status === 'failed' || a.status === 'blocked' ? 'text-amber-300' : undefined}>
                {describeAction(a.payload)}
                {STATUS_NOTE[a.status] && ` (${STATUS_NOTE[a.status]}${a.error ? `: ${a.error}` : ''})`}
              </li>
            ))}
        </ul>
      </li>
    ))}
  </ol>
);

/** What Chute did before, in plain words, and the tasks worth repeating. */
export const ActivityPanel: React.FC<{ onEdit: (prompt: string) => void }> = ({ onEdit }) => {
  const { sessions, sessionDetails, shortcuts, sendCommand, deleteSession, deleteShortcut, loadSessionDetails, setExpandedPanel } = useChuteStore();
  const [openId, setOpenId] = useState<string | null>(null);

  const again = (prompt: string, shortcutId?: string) => {
    setExpandedPanel('none');
    void sendCommand(prompt, { shortcutId });
  };
  const toggle = (s: SessionRecord) => {
    setOpenId(openId === s.id ? null : s.id);
    if (openId !== s.id) void loadSessionDetails(s.id);
  };

  return (
    <div className="panel-stack">
      {shortcuts.length > 0 && (
        <section className="panel-group">
          <h3 className="text-[13px] font-medium text-slate-400">Shortcuts</h3>
          {shortcuts.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate text-sm">{s.name}</span>
                <span className="block truncate text-[13px] text-slate-400">{s.prompt}</span>
              </span>
              <span className="flex shrink-0 gap-1">
                <button type="button" className="btn-quiet" aria-label={`Remove shortcut ${s.name}`} onClick={() => void deleteShortcut(s.id)}>
                  Remove
                </button>
                <button type="button" className="btn" aria-label={`Run ${s.name}`} onClick={() => again(s.prompt, s.id)}>
                  Run
                </button>
              </span>
            </div>
          ))}
        </section>
      )}
      <section className="panel-group">
        <h3 className="text-[13px] font-medium text-slate-400">Earlier</h3>
        {sessions.length === 0 && <p className="py-3 text-sm text-slate-400">Your tasks will be listed here.</p>}
        {sessions.map((s) => {
          const prompt = s.fullPrompt || s.title;
          const open = openId === s.id;
          return (
            <div key={s.id} className="border-b border-slate-800 last:border-0">
              <button type="button" aria-expanded={open} onClick={() => toggle(s)} className="flex w-full items-baseline justify-between gap-4 py-2.5 text-left hover:text-white">
                <span className={`min-w-0 text-sm ${open ? 'whitespace-pre-wrap break-words' : 'truncate'}`}>{prompt}</span>
                <time className="shrink-0 text-[13px] text-slate-400">{when(s.updatedAt)}</time>
              </button>
              {open && (
                <div className="pb-3">
                  {sessionDetails[s.id] && <Trace {...sessionDetails[s.id]} />}
                  <div className="flex flex-wrap items-center gap-1">
                    <button type="button" className="btn" onClick={() => again(prompt)}>
                      Run again
                    </button>
                    <button type="button" className="btn-quiet" onClick={() => onEdit(prompt)}>
                      Edit first
                    </button>
                    <SaveShortcut run={{ sessionId: s.id, prompt }} />
                    <button type="button" className="btn-quiet" onClick={() => void deleteSession(s.id)}>
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};
