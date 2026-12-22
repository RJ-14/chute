import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, Send, X } from 'lucide-react';
import { AgentQuestion } from '../../shared/types';

interface QuestionCardProps {
  question: AgentQuestion;
  onAnswer: (questionId: string, answer: string) => Promise<void>;
  compact?: boolean;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  onAnswer,
  compact = false,
}) => {
  const [customReply, setCustomReply] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const submitAnswer = async (ans: string) => {
    const clean = ans.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    try {
      await onAnswer(question.id, clean);
      setCustomReply('');
    } finally {
      setSubmitting(false);
    }
  };

  // Hotkeys: 1-4 for suggestions, Y/N for confirm questions, Esc to cancel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (e.key === 'Escape') {
        e.preventDefault();
        void submitAnswer('__cancel__');
        return;
      }
      if (isTyping) return;

      if (question.kind === 'confirm' && question.suggestions.length >= 2) {
        if (e.key.toLowerCase() === 'y') {
          e.preventDefault();
          void submitAnswer(question.suggestions[0]);
          return;
        }
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          void submitAnswer(question.suggestions[1]);
          return;
        }
      }

      const num = Number(e.key);
      if (num >= 1 && num <= question.suggestions.length) {
        e.preventDefault();
        void submitAnswer(question.suggestions[num - 1]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [question, submitting]);

  const getHotkeyBadge = (idx: number): string => {
    if (question.kind === 'confirm' && question.suggestions.length === 2) {
      return idx === 0 ? 'Y' : 'N';
    }
    return String(idx + 1);
  };

  return (
    <div
      role="dialog"
      aria-label="Chute needs your input"
      className={`no-drag chute-question-fade rounded-2xl bg-slate-950/95 backdrop-blur-2xl border border-amber-400/40 ring-1 ring-amber-400/15 shadow-[0_18px_48px_rgba(0,0,0,0.72)] ${
        compact ? 'p-3 w-[348px]' : 'p-3 mt-2 w-full'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-amber-300">
          <HelpCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{question.kind === 'confirm' ? 'Confirmation Needed' : 'Chute Has a Question'}</span>
        </div>
        <button
          type="button"
          onClick={() => void submitAnswer('__cancel__')}
          title="Dismiss & cancel (Esc)"
          className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-800"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <p className="mt-1.5 text-xs font-medium text-slate-50 leading-snug">
        {question.question}
      </p>

      {question.context && (
        <p className="mt-1 text-[10px] text-slate-400 leading-snug">
          {question.context}
        </p>
      )}

      {/* Clickable Suggested Responses with Hotkey Badges */}
      {question.suggestions.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {question.suggestions.map((sug, idx) => {
            const isConfirmYes = question.kind === 'confirm' && idx === 0;
            const isConfirmNo = question.kind === 'confirm' && idx === 1;
            const badge = getHotkeyBadge(idx);
            return (
              <button
                key={`${question.id}-sug-${idx}`}
                type="button"
                disabled={submitting}
                onClick={() => void submitAnswer(sug)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-all disabled:opacity-50 ${
                  isConfirmYes
                    ? 'bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border-emerald-400/45'
                    : isConfirmNo
                      ? 'bg-rose-500/15 hover:bg-rose-500/30 text-rose-200 border-rose-400/40'
                      : 'bg-sky-500/15 hover:bg-sky-500/30 text-sky-200 border-sky-400/35'
                }`}
              >
                <kbd className="px-1 py-0.2 rounded bg-slate-950/80 border border-white/15 font-mono text-[9px] text-slate-300">
                  {badge}
                </kbd>
                <span>{sug}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Custom typed reply */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitAnswer(customReply);
        }}
        className="mt-2 flex items-center gap-1.5"
      >
        <input
          ref={inputRef}
          type="text"
          value={customReply}
          onChange={(e) => setCustomReply(e.target.value)}
          placeholder="Or type a custom reply..."
          className="flex-1 bg-slate-900/90 border border-slate-700/80 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
        />
        <button
          type="submit"
          disabled={!customReply.trim() || submitting}
          aria-label="Send reply"
          className="p-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
