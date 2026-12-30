import React, { useEffect, useState } from 'react';
import { Mic, X } from 'lucide-react';
import { APPROVE, CANCEL, EDIT_PREFIX } from '../../shared/approval';
import { AgentQuestion } from '../../shared/types';

interface QuestionCardProps {
  question: AgentQuestion;
  onAnswer: (questionId: string, answer: string) => Promise<void>;
  onVoice?: () => void;
  listening?: boolean;
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  onAnswer,
  onVoice,
  listening,
}) => {
  const [customReply, setCustomReply] = useState('');
  const [submitting, setSubmitting] = useState(false);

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
        void submitAnswer(CANCEL);
        return;
      }
      // Something is about to be sent or deleted: that takes a deliberate click, not a stray key.
      if (isTyping || question.approval) return;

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

  if (question.approval) return <ApprovalCard question={question} submitting={submitting} onAnswer={submitAnswer} onVoice={onVoice} listening={listening} />;

  return (
    <div role="dialog" aria-label="Chute needs your input" className="chute-card no-drag chute-question-fade">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[17px] leading-snug">{question.question}</p>
        <button type="button" onClick={() => void submitAnswer(CANCEL)} aria-label="Dismiss" title="Dismiss and stop (Esc)" className="btn-icon -mr-2 -mt-2">
          <X className="h-5 w-5" />
        </button>
      </div>
      {question.context && <p className="pt-1 text-sm text-slate-400">{question.context}</p>}
      {question.suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-3">
          {question.suggestions.map((sug, idx) => (
            <button
              key={sug}
              type="button"
              disabled={submitting}
              onClick={() => void submitAnswer(sug)}
              title={`Press ${getHotkeyBadge(idx)}`}
              className={idx === 0 && question.kind === 'confirm' ? 'btn-primary' : 'btn'}
            >
              {sug}
            </button>
          ))}
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitAnswer(customReply);
        }}
        className="flex items-center gap-2 pt-3"
      >
        <input
          type="text"
          value={customReply}
          onChange={(e) => setCustomReply(e.target.value)}
          aria-label="Your answer"
          placeholder={listening ? 'Listening…' : question.suggestions.length > 0 ? 'Or answer in your own words' : 'Your answer'}
          className="field flex-1"
        />
        {onVoice && (
          <button
            type="button"
            disabled={submitting}
            onClick={onVoice}
            aria-label={listening ? 'Stop voice answer' : 'Answer by voice'}
            title={listening ? 'Send voice answer now' : 'Answer by voice'}
            className={listening ? 'btn-primary' : 'btn-icon'}
          >
            {listening ? 'Send now' : <Mic className="h-5 w-5" />}
          </button>
        )}
        {customReply.trim() && (
          <button type="submit" disabled={submitting} className="btn">
            Answer
          </button>
        )}
      </form>
    </div>
  );
};

const YES: Record<NonNullable<AgentQuestion['approval']>['risk'], string> = { send: 'Send', publish: 'Go ahead', pay: 'Pay', delete: 'Delete', signin: 'Sign in', act: 'Yes' };
const NO: typeof YES = { send: 'Don’t send', publish: 'Cancel', pay: 'Don’t pay', delete: 'Keep it', signin: 'Not now', act: 'No' };

/** The last look before something leaves the computer or disappears. Text that goes out can be changed here. */
const ApprovalCard: React.FC<{
  question: AgentQuestion;
  submitting: boolean;
  onAnswer: (answer: string) => Promise<void>;
  onVoice?: () => void;
  listening?: boolean;
}> = ({ question, submitting, onAnswer, onVoice, listening }) => {
  const { risk, draft, app } = question.approval!;
  const [text, setText] = useState(draft ?? '');
  const changed = draft !== undefined && text !== draft;
  return (
    <div role="dialog" aria-label="Chute asks for your approval" className="chute-card no-drag chute-question-fade space-y-3">
      <div>
        <p className="text-[17px] leading-snug">{question.question}</p>
        {question.context && <p className="text-[13px] text-slate-400">{question.context}</p>}
        {app && <p className="text-[13px] text-slate-400">In {app}</p>}
      </div>
      {draft !== undefined && (
        <textarea
          aria-label="Text that will be sent"
          value={text}
          rows={Math.min(8, Math.max(2, text.split('\n').length + Math.floor(text.length / 80)))}
          onChange={(e) => setText(e.target.value)}
          className="field w-full resize-none text-[15px] leading-relaxed"
        />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onVoice && (
          <button
            type="button"
            disabled={submitting}
            onClick={onVoice}
            aria-label={listening ? 'Stop voice answer' : 'Answer by voice'}
            title={listening ? 'Send voice answer now' : 'Say yes, no, or your answer'}
            className={`${listening ? 'btn-primary' : 'btn-icon'} mr-auto`}
          >
            {listening ? 'Send now' : <Mic className="h-5 w-5" />}
          </button>
        )}
        <button type="button" className="btn" disabled={submitting} onClick={() => void onAnswer(CANCEL)}>
          {NO[risk]}
        </button>
        {!changed &&
          question.suggestions.map((s) => (
            <button key={s} type="button" className="btn" disabled={submitting} onClick={() => void onAnswer(s)}>
              {s}
            </button>
          ))}
        <button
          type="button"
          className="btn-primary"
          disabled={submitting || (draft !== undefined && !text.trim())}
          onClick={() => void onAnswer(changed ? `${EDIT_PREFIX}${text}` : APPROVE)}
        >
          {changed && risk === 'send' ? 'Send my version' : YES[risk]}
        </button>
      </div>
    </div>
  );
};
