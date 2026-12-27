import React from 'react';
import { usePermissions } from '../components/usePermissions';
import { RunView, useChuteStore } from '../store/useChuteStore';

type Later = 'model' | 'access' | 'act' | 'startup';

/** The task the last question belonged to: one question per task is enough. */
let answeredFor: RunView | null | undefined;

const HOURS_3 = 3 * 60 * 60_000;

/** The one thing worth asking now, if any. Never while typing or working, never again after "Not now". */
export function useAskLater(typing: boolean): Later | null {
  const { settings, run, status, pendingQuestion, expandedPanel, modelWorks, automations, proposals, cards } = useChuteStore();
  const permissions = usePermissions();
  const busy = status === 'thinking' || status === 'acting';
  if (typing || busy || pendingQuestion || proposals.length > 0 || cards.length > 0 || expandedPanel !== 'none' || run?.outcome?.suggestion) return null;
  if (answeredFor !== undefined && answeredFor === run) return null;
  const open = (what: Later) => !settings.askedLater.includes(what);
  if (modelWorks === false && open('model')) return 'model';
  // The tour has the floor.
  if (settings.tour === 'new') return null;
  const lasting = automations.some((a) => a.state === 'on' && (!a.oneTime || (a.nextAt ?? 0) - Date.now() > HOURS_3));
  if (lasting && !settings.launchAtStartup && open('startup')) return 'startup';
  if (!run) return null;
  if (permissions?.required && !(permissions.accessibility && permissions.screen) && open('access')) return 'access';
  if (settings.dryRun && run.outcome?.dryRun && open('act')) return 'act';
  return null;
}

export const AskLater: React.FC<{ what: Later }> = ({ what }) => {
  const { settings, run, updateSettings, sendCommand, openAt, setLaunchAtStartup } = useChuteStore();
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
    startup: {
      question: 'Start Chute with the computer?',
      note: 'What you planned only happens while Chute is running.',
      yes: (
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            answered();
            void setLaunchAtStartup(true);
          }}
        >
          Yes
        </button>
      ),
    },
    act: {
      question: 'May Chute click and type?',
      note: `So far it only showed what it would do.${settings.level !== 'permissive' ? ' It still asks before sending, paying or deleting.' : ''}`,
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
