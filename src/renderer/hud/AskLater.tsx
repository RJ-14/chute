import React from 'react';
import { usePermissions } from '../components/usePermissions';
import { RunView, useChuteStore } from '../store/useChuteStore';

type Later = 'model' | 'access' | 'act';

/** The task the last question belonged to: one question per task is enough. */
let answeredFor: RunView | null | undefined;

/** The one thing worth asking now, if any. Never while typing or working, never again after "Not now". */
export function useAskLater(typing: boolean): Later | null {
  const { settings, run, status, pendingQuestion, expandedPanel, modelWorks } = useChuteStore();
  const permissions = usePermissions();
  const busy = status === 'thinking' || status === 'acting';
  if (typing || busy || pendingQuestion || expandedPanel !== 'none' || run?.outcome?.suggestion) return null;
  if (answeredFor !== undefined && answeredFor === run) return null;
  const open = (what: Later) => !settings.askedLater.includes(what);
  if (modelWorks === false && open('model')) return 'model';
  // The tour has the floor.
  if (!run || settings.tour === 'new') return null;
  if (permissions?.required && !(permissions.accessibility && permissions.screen) && open('access')) return 'access';
  if (settings.dryRun && run.outcome?.dryRun && open('act')) return 'act';
  return null;
}

export const AskLater: React.FC<{ what: Later }> = ({ what }) => {
  const { settings, run, updateSettings, sendCommand, openAt } = useChuteStore();
  const permissions = usePermissions();
  const answered = () => {
    answeredFor = run;
  };
  const settingsButton = (kind: 'accessibility' | 'screen', name: string) =>
    !permissions?.[kind] && (
      <button type="button" className="btn" onClick={() => void window.chute?.openPermissionSettings(kind)}>
        {name}
      </button>
    );
  const { question, note, yes } = {
    model: {
      question: 'Chute needs a model to understand you.',
      note: 'Several are free.',
      yes: (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            answered();
            openAt('thinking', ['keys']);
          }}
        >
          Choose a model
        </button>
      ),
    },
    access: {
      question: 'Your Mac has to let Chute see and click.',
      note: 'Turn on Chute in both lists. After Screen Recording, restart Chute.',
      yes: (
        <>
          {settingsButton('accessibility', 'Accessibility')}
          {settingsButton('screen', 'Screen Recording')}
        </>
      ),
    },
    act: {
      question: 'May Chute click and type?',
      note: `So far it only showed what it would do.${settings.confirmRisky ? ' It still asks before sending, paying or deleting.' : ''}`,
      yes: (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            answered();
            void updateSettings({ dryRun: false }).then(() => run && sendCommand(run.prompt));
          }}
        >
          Yes, do it
        </button>
      ),
    },
  }[what];

  return (
    <section aria-label="Question" className="chute-card no-drag flex flex-wrap items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="text-[17px]">{question}</p>
        <p className="text-[13px] text-slate-400">{note}</p>
      </div>
      {yes}
      <button
        type="button"
        className="btn-quiet"
        onClick={() => {
          answered();
          void updateSettings({ askedLater: [...settings.askedLater, what] });
        }}
      >
        Not now
      </button>
    </section>
  );
};
