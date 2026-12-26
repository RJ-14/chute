import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useChuteStore } from '../store/useChuteStore';

const EXAMPLES = ['What is on my screen?', 'What can you do?', 'Remember that I like short answers'];

const Card: React.FC<{ text: string; onSkip: () => void; children: React.ReactNode }> = ({ text, onSkip, children }) => (
  <section aria-label="Tour" className="chute-card no-drag space-y-3">
    <p className="text-[17px]">{text}</p>
    <div className="flex flex-wrap items-center gap-2">
      {children}
      <button type="button" className="btn-quiet" onClick={onSkip}>
        Skip
      </button>
    </div>
  </section>
);

/** At most three steps, in the bar itself. The first is a real task, the second its result. Leaving is final. */
export const Tour: React.FC<{ edge: 'top' | 'bottom' }> = ({ edge }) => {
  const { settings, run, heights, updateSettings, sendCommand, openAt, setExpandedPanel, applyIntent } = useChuteStore();
  // Remembered outside the card, which makes room while a task runs.
  const [showed, setShowed] = useState(false);
  const done = run?.outcome?.ok ? run.outcome.sessionId : undefined;
  const isNew = settings.tour === 'new';
  const leave = () => void updateSettings({ tour: 'done', setupDone: true });

  useEffect(() => {
    if (!isNew || !done || showed) return;
    openAt('did', [done]);
  }, [isNew, done, showed, openAt]);

  if (!isNew) {
    return (
      <section aria-label="What is new" className="chute-card no-drag flex items-center gap-2 text-[15px]">
        <p className="min-w-0 flex-1">New: type what you want to change, like “captions off”. The menu now reads as sentences.</p>
        <button type="button" className="btn" onClick={() => void applyIntent({ kind: 'tour', label: '' })}>
          Show me around
        </button>
        <button type="button" className="btn-icon" aria-label="Close" onClick={leave}>
          <X className="h-5 w-5" />
        </button>
      </section>
    );
  }
  if (showed) {
    return (
      <Card text={`Say or type anything. I stay here at the ${edge}.`} onSkip={leave}>
        <button type="button" className="btn-primary" onClick={leave}>
          Done
        </button>
      </Card>
    );
  }
  if (done && heights.did) {
    return (
      <Card text="This is what I did. The parachute on the left takes you up to everything, or down to the details." onSkip={leave}>
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            setShowed(true);
            setExpandedPanel('none');
          }}
        >
          Next
        </button>
      </Card>
    );
  }
  return (
    <Card text="Hi, I’m Chute. Try one:" onSkip={leave}>
      {EXAMPLES.map((e) => (
        <button key={e} type="button" className="btn" onClick={() => void sendCommand(e)}>
          {e}
        </button>
      ))}
    </Card>
  );
};
