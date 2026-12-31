import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ChuteSize, ExecutionModeId, OrbStyleId, ProviderId, VerbosityLevel } from '../../shared/types';
import { ChuteOrb, ORB_STYLES } from '../components/ChuteOrb';
import { PanelId, useChuteStore } from '../store/useChuteStore';
import { accountNote } from './accounts';
import { automationNote } from './automations';
import { extensionNote } from './extensions';
import { networkNote } from './network';
import { useListenPhrase } from './listening';
import { peopleNote } from './members';
import { ownOf } from './facts';
import { OWNER, SHARED } from '../../shared/people';
import { useLevelPhrase } from './Permissions';
import { StepsChoices, stepsWords } from './StepLimit';
import { useMicFilter } from './MicFilterPanel';
import { RuleSentences } from './RuleSentences';
import { Choice, Phrase, Sentence } from './Sentence';
import { browsingPresetOf, CLASSIC_BROWSING_SETTINGS, RECOMMENDED_BROWSING_SETTINGS } from '../../shared/browsingSettings';

/** Everything that can be changed, so it can be found by typing. A phrase name, or a place in a subject. */
const INDEX: Array<[title: string, words: string, to: string | [PanelId, ...string[]]]> = [
  ['Clicking and typing', 'preview only dry run live control', 'Clicking and typing'],
  ['How free Chute is', 'level safe sensible leash permissive god mode ask before sending paying deleting approval confirm risky dangerous commands guardrails', 'Level'],
  ['Permissions for folders, files, features and devices', 'allow block access camera microphone printer usb drive phone terminal clipboard', 'Add a rule'],
  ['What Chute looks at', 'execution mode hybrid live stream fast path screenshot', 'What Chute looks at'],
  ['Checking the result', 'verifier', 'Checking the result'],
  ['Most steps per task', 'limit maximum unlimited no limit long tasks', 'Most steps'],
  ['Detail while working', 'verbosity', 'While working'],
  ['Password managers and banks', 'app rules hidden never look privacy', 'Hidden from the start'],
  ['Orb style', 'appearance mascot character', 'Orb style'],
  ['Size', 'bigger larger smaller zoom scale text', 'Size'],
  ['Shrink to the orb while working', 'roll up hide bar', 'The bar while working'],
  ['Captions on screen', 'subtitles', 'Captions'],
  ['Speak answers', 'voice feedback silent', 'Speaking'],
  ['Talking speed', 'faster slower rate', 'Speed'],
  ['Voice, volume and pitch', 'engine text to speech tts', ['thinking', 'voice']],
  ['Speech recognition and language', 'microphone sensitivity barge-in interrupt hands-free chimes sounds transcript', ['thinking', 'voice']],
  ['Listening on this computer', 'local offline private speech recognition moonshine parakeet whisper limit 429 lokaal', ['thinking', 'voice']],
  ['Waking Chute by its name', 'hey chute wake word hotword always listening across the room wekwoord', ['thinking', 'voice']],
  ['Writing down what is said', 'transcribe transcript transcription notes meeting dictate uitschrijven notuleren', ['thinking', 'voice']],
  ['Translating what is said', 'translate translation language interpreter captions video call vertalen tolk', ['thinking', 'voice']],
  ['People', 'family person user profile somebody else add', ['people']],
  ['Recognizing voices', 'voice recognition only me everyone television speaker profile', ['people', 'voices']],
  ['Learning a voice while you talk', 'improve voice profile sample better recognition', ['people', 'voices']],
  ['Talking while a television is on', 'separate voices background noise others through each other isolate', ['people', 'voices']],
  ['Whom Chute listens to', 'only me everyone voice', 'Whom Chute listens to'],
  ['Passwords and logins', 'accounts vault sign in', ['accounts']],
  ['Master password and locking', 'vault recovery code', ['accounts', 'vault']],
  ['Identities for making accounts', 'sign up profile personal work', ['accounts', 'people']],
  ['Mailboxes for confirming accounts', 'email imap code', ['accounts', 'mailboxes']],
  ['Import or export logins', 'backup passwords csv 1password bitwarden chrome', ['accounts', 'move']],
  ['Order of models', 'failover', ['thinking', 'order']],
  ['API keys', 'choose test model provider', ['thinking', 'keys']],
  ['Models on this computer', 'ollama local', ['thinking', 'local']],
  ['Shortcuts and earlier tasks', 'history activity run again', ['did']],
  ['Automations, timers and reminders', 'schedule repeat every day idle shutdown', ['automations']],
  ['Skills', 'instructions apps', ['skills']],
  ['Find more skills', 'hub community', ['skills', 'find']],
  ['Learn an app', 'import skill', ['skills', 'learn']],
  ['Memory', 'remember knows facts', ['known']],
  ['Tasks Chute learned', 'steps workflow faster improve', ['known', 'learned']],
  ['Learning from tasks', 'remember steps workflow improve', 'Learning'],
  ['Browsing speed', 'fast browsing shortcuts screenshot adaptive prompt diet snapshot diff fetch cache read workers classic recommended defaults restore', 'Browsing speed'],
  ['Who is in control', 'control warning leave me alone take back control background work indicator border handover', 'Who is in control'],
  ['Connected tools', 'mcp servers', ['tools']],
  ['Devices on your network', 'nas printer router scan discover find ports web server database services', ['network']],
  ['Control Chute from other programs', 'mcp server port', ['tools', 'manage']],
  ['Extensions', 'extension device connect plugin', ['extensions']],
  ['Updates', 'version', ['computer', 'updates']],
  ['Keep the screen on while plugged in', 'awake sleep lock display', ['computer', 'awake']],
  ['Start at login', 'startup desktop start menu shortcuts usage statistics analytics', ['computer', 'updates']],
  ['Permissions, microphone and model', 'check test accessibility', ['computer', 'checks']],
  ['Speed and tokens', 'traces statistics', ['computer', 'stats']],
  ['What Chute sees', 'controls clear marks', ['computer', 'screen']],
  ['Quit Chute', 'close exit stop shut down turn off', 'Quit Chute'],
];

export interface Hit {
  title: string;
  to: (typeof INDEX)[number][2];
}

/** `extension`: whether this Chute has one. */
export function findSetting(text: string, extension = false): Hit[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? INDEX.filter(([title, more, to]) => (extension || to[0] !== 'extensions') && words.every((w) => `${title} ${more}`.toLowerCase().includes(w))).map(([title, , to]) => ({ title, to })) : [];
}

const LOOKS: Array<Choice & { value: ExecutionModeId }> = [
  { value: 'hybrid', label: 'the controls and a picture of the screen', note: 'Best for most tasks.' },
  { value: 'live-stream', label: 'only a picture of the screen', note: 'For games, drawings and apps that hide their controls.' },
  { value: 'fast-path', label: 'only the names of controls', note: 'Fastest, and no picture leaves your computer.' },
];
const DETAIL: Array<Choice & { value: VerbosityLevel }> = [
  { value: 'minimal', label: 'only that it is busy' },
  { value: 'normal', label: 'the current step' },
  { value: 'detailed', label: 'every action' },
];
const SIZES: Array<Choice & { value: ChuteSize }> = [
  { value: 'small', label: 'small' },
  { value: 'normal', label: 'normal' },
  { value: 'large', label: 'large' },
  { value: 'larger', label: 'very large', note: 'As far as your screen has room.' },
];
const SPEEDS: Array<[number, string]> = [[0.8, 'slowly'], [1, 'calmly'], [1.05, 'at a normal pace'], [1.25, 'fast'], [1.5, 'very fast']];

const yesNo = (name: string, on: boolean, yes: string, no: string, onChange: (on: boolean) => void, notes: [string?, string?] = []): Phrase => ({
  name,
  label: on ? yes : no,
  value: on ? 'yes' : 'no',
  choices: [{ value: 'yes', label: yes, note: notes[0] }, { value: 'no', label: no, note: notes[1] }],
  onChange: (v) => onChange(v === 'yes'),
});

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => <h3 className="pb-1 text-[13px] font-medium text-slate-400">{children}</h3>;

/** Quits at once, unless something would stop with it: that is said first. */
const Quit: React.FC<{ found: boolean }> = ({ found }) => {
  const busy = useChuteStore((s) => s.status === 'thinking' || s.status === 'acting');
  const waiting = useChuteStore((s) => s.automations.some((a) => a.state === 'on'));
  const [asked, setAsked] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (found) button.current?.focus();
  }, [found]);
  const stops = [busy && 'The task stops.', waiting && 'Your automations and reminders wait until you open Chute again.'].filter(Boolean).join(' ');
  const quit = () => void window.chute?.quitChute();

  if (asked && stops) {
    return (
      <section className="flex items-center gap-1">
        <p role="status" className="min-w-0 flex-1 text-sm text-slate-300">{stops}</p>
        <button type="button" className="btn-quiet" onClick={() => setAsked(false)}>
          Stay
        </button>
        <button type="button" className="btn" autoFocus onClick={quit}>
          Quit Chute
        </button>
      </section>
    );
  }
  return (
    <section>
      <button ref={button} type="button" className="btn" onClick={() => (stops ? setAsked(true) : quit())}>
        Quit Chute
      </button>
    </section>
  );
};

/** The settings, to be read. Below them the ways down to everything that is more than a sentence. */
export const HomePanel: React.FC<{ hits: Hit[] | null; onHit: (hit: Hit) => void; openPhrase?: string }> = ({ hits, onHit, openPhrase }) => {
  const s = useChuteStore();
  const { settings } = s;
  const save = s.updateSettings;
  const level = useLevelPhrase();
  const { phrase: hearing } = useMicFilter();
  const listening = useListenPhrase();
  // Only while the panel is open: what was unfolded for you, not a setting.
  const [wanted] = useState(openPhrase);

  if (hits) {
    return (
      <div className="px-5 py-4">
        {hits.map((h) => (
          <button key={h.title} type="button" data-stop={h.title} className="stop" onClick={() => onHit(h)}>
            <span className="stop-title min-w-0 flex-1 truncate text-[15px]">{h.title}</span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-slate-400" />
          </button>
        ))}
        {hits.length === 0 && <p className="py-3 text-sm text-slate-400">No setting matches this. Press Enter to make it a task.</p>}
      </div>
    );
  }

  const providers = s.providers.filter((p) => p.id !== 'demo-instant').map((p) => ({ value: p.id, label: p.name.replace(/\s*\(.*?\)/g, '') }));
  const count = (n: number, one: string, many: string) => (n === 0 ? undefined : `${n} ${n === 1 ? one : many}`);
  const mine = [...ownOf(s.memories, OWNER), ...s.memories.filter((m) => m.of === SHARED), ...s.learnedTasks.filter((t) => !t.by)];
  const facts = count(mine.length, 'thing', 'things');
  const down: Array<[PanelId, string, string | undefined]> = [
    ['did', 'What Chute did', count(s.sessions.length, 'task', 'tasks') ?? 'Nothing yet'],
    ['automations', 'Automations', automationNote(s)],
    ['people', 'People', peopleNote(s)],
    ['accounts', 'Accounts', accountNote(s)],
    ['skills', 'Skills', count(s.skills.filter((k) => k.enabled).length, 'skill in use', 'skills in use')],
    ['known', 'What Chute knows', facts ?? 'Nothing yet'],
    ['tools', 'Connected tools', count(s.mcpServers.filter((m) => m.status === 'connected').length, 'connected', 'connected') ?? 'None connected'],
    ['network', 'My network', networkNote(s.network)],
    ...(s.extension ? [['extensions', 'Extensions', extensionNote(s)] as [PanelId, string, string | undefined]] : []),
    ['thinking', 'Thinking and voice', s.failoverChain.find((e) => e.enabled)?.label],
    ['computer', 'This computer', s.updateState?.currentVersion && `Version ${s.updateState.currentVersion}`],
  ];
  const speed = SPEEDS.reduce((a, b) => (Math.abs(b[0] - settings.ttsRate) < Math.abs(a[0] - settings.ttsRate) ? b : a));

  return (
    <div className="space-y-6 px-6 py-5">
      <section>
        <Heading>Safety</Heading>
        <Sentence
          openName={wanted}
          parts={[
            'Chute ',
            yesNo('Clicking and typing', !settings.dryRun, 'clicks and types for you', 'only shows what it would do', (on) => void save({ dryRun: !on })),
            ', and works at ',
            level,
            '.',
          ]}
        />
      </section>
      <section>
        <Heading>Permissions</Heading>
        <RuleSentences openPhrase={wanted} />
      </section>
      <section>
        <Heading>How it works</Heading>
        <Sentence
          openName={wanted}
          parts={[
            'It looks at ',
            { name: 'What Chute looks at', label: LOOKS.find((l) => l.value === settings.activeMode)!.label, value: settings.activeMode, choices: LOOKS, onChange: (m) => void s.setMode(m as ExecutionModeId) },
            '. When a task seems done, it ',
            yesNo('Checking the result', settings.verifierEnabled, 'checks the result', 'does not check', (verifierEnabled) => void save({ verifierEnabled })),
            settings.verifierEnabled && ' with ',
            settings.verifierEnabled && {
              name: 'Model that checks',
              label: providers.find((p) => p.value === settings.verifierProvider)?.label ?? 'a model it picks itself',
              value: settings.verifierProvider,
              choices: [{ value: 'auto', label: 'a model it picks itself' }, ...providers],
              onChange: (v) => void save({ verifierProvider: v as ProviderId | 'auto' }),
            },
            settings.maxAgentSteps === 0 ? '. It ' : '. It stops after ',
            {
              name: 'Most steps',
              label: stepsWords(settings.maxAgentSteps),
              body: (close) => <StepsChoices steps={settings.maxAgentSteps} onPick={(maxAgentSteps) => void save({ maxAgentSteps })} onDone={close} />,
            },
            '. When a task worked, it ',
            yesNo('Learning', settings.learnTasks !== false, 'remembers the steps', 'forgets the steps', (learnTasks) => void save({ learnTasks }), ['The next time it goes without the detours.']),
            '.',
          ]}
        />
      </section>
      <section>
        <Heading>Browsing and control</Heading>
        <Sentence
          openName={wanted}
          parts={[
            'Browsing speed uses ',
            {
              name: 'Browsing speed',
              label:
                browsingPresetOf(settings) === 'recommended'
                  ? 'the recommended settings'
                  : browsingPresetOf(settings) === 'classic'
                    ? 'the classic settings'
                    : 'my own mix',
              value: browsingPresetOf(settings),
              choices: [
                { value: 'recommended', label: 'the recommended settings', note: 'The faster, clearer way below. This is the default.' },
                { value: 'classic', label: 'the classic settings', note: 'Every switch below set to how it worked before. You can still change each one after.' },
                ...(browsingPresetOf(settings) === 'custom'
                  ? [{ value: 'custom', label: 'my own mix', note: 'The switches below, as you set them.' }]
                  : []),
              ],
              onChange: (v) =>
                void save(v === 'classic' ? CLASSIC_BROWSING_SETTINGS : v === 'recommended' ? RECOMMENDED_BROWSING_SETTINGS : {}),
            },
            '. A literal ask like “open example.com” ',
            yesNo('Literal asks', settings.deterministicShortcuts !== false, 'runs at once', 'goes to the model first', (deterministicShortcuts) => void save({ deterministicShortcuts }), [
              'No waiting for the model. Rules and approvals still apply, and anything sensitive still goes through the model.',
              'How it worked before: the model decides every step.',
            ]),
            '. Pictures of the screen are ',
            {
              name: 'Pictures of the screen',
              label: settings.screenshotPolicy === 'always' ? 'sent every step' : settings.screenshotPolicy === 'never' ? 'never sent' : 'sent only when they help',
              value: settings.screenshotPolicy ?? 'adaptive',
              choices: [
                { value: 'adaptive', label: 'sent only when they help', note: 'Skipped or smaller when the list of controls is rich; a full picture when it is sparse or a step failed. The default.' },
                { value: 'always', label: 'sent every step', note: 'How it worked before: a full picture with every step.' },
                { value: 'never', label: 'never sent', note: 'Only the names of controls. Fastest, blind to images.' },
              ],
              onChange: (v) => void save({ screenshotPolicy: v as typeof settings.screenshotPolicy }),
            },
            '. What is sent to the model is ',
            yesNo('What is sent to the model', settings.promptDiet !== false, 'only what fits the task', 'everything, every step', (promptDiet) => void save({ promptDiet }), [
              'Relevant memories, skills and tools, and shorter history. Cheaper and faster per step.',
              'How it worked before, at higher cost per step.',
            ]),
            ', and the list of controls ',
            yesNo('List of controls', settings.snapshotDiff !== false, 'only says what changed', 'is sent in full every step', (snapshotDiff) => void save({ snapshotDiff }), [
              'Unchanged controls keep their names from the last step. The model can ask for the full list.',
              'How it worked before.',
            ]),
            '. Pages it reads ',
            yesNo('Pages it reads', settings.fetchFirst !== false, 'are read directly when that is enough', 'are opened and scrolled', (fetchFirst) => void save({ fetchFirst }), [
              'Reading public information without opening the page, and going straight to search or deep links.',
              'How it worked before: open the page and look at it.',
            ]),
            ', and a page read a moment ago ',
            yesNo('Reading a page again', settings.fetchCache !== false, 'is remembered briefly', 'is fetched again', (fetchCache) => void save({ fetchCache }), [
              'Kept for five minutes, so reading the same page twice is instant.',
              'How it worked before: every read goes to the network.',
            ]),
            '. Looking at the screen happens ',
            {
              name: 'Looking at the screen',
              label: settings.readWorkers === 1 ? 'one look at a time' : 'with two looks at once',
              value: String(settings.readWorkers ?? 2),
              choices: [
                { value: '2', label: 'with two looks at once', note: 'Inspecting, fingerprints and pictures overlap. Clicks and typing still happen one at a time, in order. The default.' },
                { value: '1', label: 'one look at a time', note: 'How it worked before: one helper does everything in turn.' },
              ],
              onChange: (v) => void save({ readWorkers: Number(v) }),
            },
            '.',
          ]}
        />
        <Sentence
          openName={wanted}
          parts={[
            'While Chute controls this computer, that is shown ',
            {
              name: 'Who is in control',
              label: settings.controlIndicator === 'subtle' ? 'with a faint border' : 'clearly, with a border and a label',
              value: settings.controlIndicator ?? 'clear',
              choices: [
                { value: 'clear', label: 'clearly, with a border and a label', note: '“Chute is controlling this PC”, so nobody has to guess. The default.' },
                { value: 'subtle', label: 'with a faint border', note: 'Quieter, like before. Warnings and “you have control” still show clearly either way.' },
              ],
              onChange: (v) => void save({ controlIndicator: v as typeof settings.controlIndicator }),
            },
            '. If you touch the mouse or keyboard meanwhile, Chute ',
            yesNo('Touching the mouse meanwhile', settings.controlWarning !== false, 'says “I’m working” and keeps going', 'says nothing and keeps going', (controlWarning) => void save({ controlWarning }), [
              'With a “Take back control” button in the bar. Only that button pauses it.',
              'No warning. “Take back control” is still in the bar, and Esc still stops everything.',
            ]),
            '. When you take control back, background work that cannot interfere ',
            {
              name: 'Background work',
              label: settings.backgroundWork === 'always' ? 'just goes on' : settings.backgroundWork === 'never' ? 'stops too' : 'is asked about first',
              value: settings.backgroundWork ?? 'ask',
              choices: [
                { value: 'ask', label: 'is asked about first', note: '“Should it keep working in the background on things that won’t interfere with you?” The default.' },
                { value: 'always', label: 'just goes on', note: 'Thinking, fetching and reading continue; mouse, keyboard and windows are never touched.' },
                { value: 'never', label: 'stops too', note: 'How it worked before: everything waits until you give control back.' },
              ],
              onChange: (v) => void save({ backgroundWork: v as typeof settings.backgroundWork }),
            },
            '.',
          ]}
        />
        <p className="pt-1 text-[13px] leading-snug text-slate-400">
          Changes count from the next step of a task, except literal asks, which count from the next task. Esc and approvals cannot be switched off.
        </p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button type="button" className="btn" onClick={() => void save(RECOMMENDED_BROWSING_SETTINGS)}>
            Restore defaults
          </button>
          <button type="button" className="btn" onClick={() => void save(CLASSIC_BROWSING_SETTINGS)}>
            Classic behaviour
          </button>
        </div>
      </section>
      <section>
        <Heading>How it looks and sounds</Heading>
        <Sentence
          openName={wanted}
          parts={[
            'It looks like ',
            {
              name: 'Orb style',
              label: ORB_STYLES.find((o) => o.id === settings.orbStyle)?.name ?? 'Chute Pilot',
              value: settings.orbStyle,
              choices: ORB_STYLES.map((o) => ({ value: o.id, label: o.name, picture: <ChuteOrb status="idle" style={o.id} preview /> })),
              onChange: (id) => void save({ orbStyle: id as OrbStyleId }),
            },
            ' and its size is ',
            { name: 'Size', label: SIZES.find((o) => o.value === settings.size)?.label ?? 'normal', value: settings.size, choices: SIZES, onChange: (v) => void save({ size: v as ChuteSize }) },
            '. During a task the bar ',
            yesNo('The bar while working', settings.autoOrbMode, 'rolls up into the orb', 'stays in view', (autoOrbMode) => void save({ autoOrbMode })),
            ' and shows ',
            { name: 'While working', label: DETAIL.find((d) => d.value === settings.verbosity)!.label, value: settings.verbosity, choices: DETAIL, onChange: (v) => void save({ verbosity: v as VerbosityLevel }) },
            '. As an orb it gives answers with ',
            yesNo('Captions', settings.liveCaptionsEnabled, 'captions on screen', 'no captions', (liveCaptionsEnabled) => void save({ liveCaptionsEnabled })),
            '.',
          ]}
        />
        <Sentence
          openName={wanted}
          parts={[
            'It ',
            yesNo('Speaking', settings.voiceFeedback, 'speaks its answers', 'stays silent', (voiceFeedback) => void save({ voiceFeedback })),
            settings.voiceFeedback && ' ',
            settings.voiceFeedback && {
              name: 'Speed',
              label: speed[1],
              value: String(speed[0]),
              choices: SPEEDS.map(([v, label]) => ({ value: String(v), label })),
              onChange: (v) => void save({ ttsRate: Number(v) }),
            },
            settings.voiceFeedback && ', with ',
            settings.voiceFeedback && { name: 'Voice', label: 'this voice', onOpen: () => s.openAt('thinking', ['voice']) },
            '. It hears you through ',
            hearing,
            ', and listens to ',
            listening,
            '.',
          ]}
        />
      </section>
      <section>
        {down.map(([id, title, note]) => (
          <button key={id} type="button" data-stop={id} className="stop" onClick={() => s.openAt(id)}>
            <span className="stop-title min-w-0 flex-1 truncate text-[15px]">{title}</span>
            {note && <span className="truncate text-[13px] text-slate-400">{note}</span>}
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
        ))}
      </section>
      <Quit found={wanted === 'Quit Chute'} />
    </div>
  );
};
