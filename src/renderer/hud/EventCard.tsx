import React, { useState } from 'react';
import { Mic, X } from 'lucide-react';
import { Card, inSentence, momentText } from '../../shared/automation';
import { useChuteStore } from '../store/useChuteStore';
import { useSecondsLeft } from './useSecondsLeft';

const URGENT: Card['kind'][] = ['power', 'starting'];
/** One at a time: what is about to happen first, then the oldest. */
export const firstCard = (cards: Card[]): Card | undefined => URGENT.map((k) => cards.find((c) => c.kind === k)).find(Boolean) ?? cards[0];

const Late: React.FC<{ card: Extract<Card, { late: boolean }> }> = ({ card }) => (card.late ? <p className="text-[13px] text-slate-400">{`This was for ${inSentence(momentText(card.dueAt, new Date()))}.`}</p> : null);

/** What an automation has to say or ask. */
export const EventCard: React.FC<{ card: Card; more: number; onVoice?: () => void; listening?: boolean }> = ({ card, more, onVoice, listening }) => {
  const { answerCard } = useChuteStore();
  const [text, setText] = useState('');
  const seconds = useSecondsLeft('endsAt' in card ? card.endsAt : 0);
  const say = (value: string) => () => void answerCard(card.id, value);
  const waiting = more > 0 && <span className="mr-auto text-[13px] text-slate-400">{`${more} more after this`}</span>;

  switch (card.kind) {
    case 'reminder':
      return (
        <section role="alert" aria-label="Reminder" className="chute-card no-drag space-y-3">
          <div>
            <p className="break-words text-[17px]">{card.text}</p>
            <Late card={card} />
          </div>
          <div className="flex items-center justify-end gap-2">
            {waiting}
            <button type="button" className="btn-quiet" onClick={say('later')}>
              In 10 minutes
            </button>
            <button type="button" className="btn-primary" onClick={say('done')}>
              Done
            </button>
          </div>
        </section>
      );
    case 'question':
      return (
        <section aria-label="Question for you" className="chute-card no-drag space-y-3">
          <div>
            <p role="alert" className="break-words text-[17px]">{card.question}</p>
            <Late card={card} />
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim()) void answerCard(card.id, text);
            }}
          >
            <input
              type="text"
              aria-label="Your answer"
              placeholder={listening ? 'Listening…' : undefined}
              title="Kept on this computer"
              className="field min-w-0 flex-1"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {onVoice && (
              <button
                type="button"
                onClick={onVoice}
                aria-label={listening ? 'Stop voice answer' : 'Answer by voice'}
                title={listening ? 'Send voice answer now' : 'Answer by voice'}
                className={listening ? 'btn-primary' : 'btn-icon'}
              >
                {listening ? 'Send now' : <Mic className="h-5 w-5" />}
              </button>
            )}
            <button type="button" className="btn-quiet" onClick={say('')}>
              Skip
            </button>
            <button type="submit" className="btn-primary" disabled={!text.trim()}>
              Save
            </button>
          </form>
          {waiting}
        </section>
      );
    case 'starting':
      return (
        <section role="alert" aria-label="About to start" className="chute-card no-drag flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[17px]">{`Starting in ${seconds} s`}</p>
            <p className="truncate text-[13px] text-slate-400">{card.text}</p>
          </div>
          <button type="button" className="btn" onClick={say('wait')}>
            Wait
          </button>
          <button type="button" className="btn-quiet" onClick={say('skip')}>
            Skip
          </button>
        </section>
      );
    case 'power':
      return (
        <section role="alert" aria-label={card.text} className="chute-card no-drag flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[17px]">{`${card.text} in ${seconds} s`}</p>
            <p className="text-[13px] text-slate-400">Move the mouse or press a key to stop it.</p>
          </div>
          <button type="button" className="btn-primary" onClick={say('stop')}>
            Stop
          </button>
        </section>
      );
    default:
      return (
        <section role="status" aria-label="About an automation" className="chute-card no-drag flex flex-wrap items-center gap-2 text-[15px]">
          <p className="min-w-0 flex-1 break-words">{card.text}</p>
          {card.kind === 'paused' ? (
            <button type="button" className="btn" onClick={say('on')}>
              Switch on again
            </button>
          ) : (
            <button type="button" className="btn" onClick={say('again')}>
              Run {card.kind === 'missed' ? 'now' : 'again'}
            </button>
          )}
          <button type="button" className="btn-icon" aria-label="Close message" onClick={say('close')}>
            <X className="h-5 w-5" />
          </button>
        </section>
      );
  }
};
