import React from 'react';
import { OWNER, SHARED } from '../../shared/people';
import { MemoryCategory, MemoryItem } from '../../shared/types';
import { useChuteStore } from '../store/useChuteStore';
import type { Stop } from './Descent';

export const SORT: Record<MemoryCategory, string> = { preference: 'a preference', fact: 'a fact', 'app-note': 'a note about an app', workflow: 'a way of working' };
export const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });

const Fact: React.FC<{ memory: MemoryItem }> = ({ memory: m }) => {
  const { deleteMemory, shareMemory, members } = useChuteStore();
  const shared = m.of === SHARED;
  return (
    <div className="space-y-3">
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>
      <p className="text-[13px] text-slate-400">
        Saved on {day(m.createdAt)} as {SORT[m.category] ?? m.category}
        {m.appScope && `, only for ${m.appScope}`}.{shared && ' Chute uses it for everybody.'}
      </p>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn" onClick={() => void deleteMemory(m.id)}>
          Forget this
        </button>
        {(shared || (m.of === undefined && members.length > 1)) && (
          <button type="button" className="btn-quiet" onClick={() => void shareMemory(m.id, !shared)}>
            {shared ? 'Only for me' : 'Use it for everybody'}
          </button>
        )}
      </div>
    </div>
  );
};

export const factStop = (m: MemoryItem): Stop => ({ id: m.id, title: m.content, note: m.of === SHARED ? `${day(m.createdAt)}, for everybody` : day(m.createdAt), body: <Fact memory={m} /> });
/** What only this person has. */
export const ownOf = (memories: MemoryItem[], id: string): MemoryItem[] => memories.filter((m) => (m.of ?? OWNER) === id);
