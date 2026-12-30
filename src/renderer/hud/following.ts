import type { Command, Source } from '../../shared/commands';
import { commandFor } from '../../shared/commands';
import { document as documentOf, Follow, QUIET_MS } from '../../shared/follow';
import { nameOf } from '../../shared/people';
import { isOwnVoice } from '../../shared/speech';
import { recognizes } from '../../shared/voice';
import type { TtsProviderId } from '../../shared/types';
import { NAMES } from '../../shared/wake';
import { Follower } from '../audio/follower';
import { playSpeech, stopSpeechPlayback } from '../audio/ttsPlayer';
import { useChuteStore } from '../store/useChuteStore';

/** So many translations wait to be spoken; older ones are only shown, or the voice falls behind for good. */
const TO_SAY = 2;
const SAVE_MS = 20_000;

let follower: Follower | undefined;
let toSay: string[] = [];
let saying = false;
let recent = '';
/** Translations come back in the order in which things were said. */
let last: Promise<unknown> = Promise.resolve();
let saveTimer: ReturnType<typeof setInterval> | undefined;

const store = () => useChuteStore.getState();
const change = (patch: Partial<Follow>) => useChuteStore.setState((s) => ({ follow: s.follow && { ...s.follow, ...patch } }));
const goesOn = () => Boolean(store().follow && !store().follow!.endedAt);
export const phraseNames = (): string[] => [...new Set([...(store().wake.phrase?.names ?? []), ...NAMES])];

/** Without a voice over it, the original stays as it was. */
const originalFor = (aloud: boolean) => (aloud ? store().settings.mixOriginal : 1);

export async function startFollowing(mode: Follow['mode'], o: { to?: string; aloud?: boolean; source?: Source; first?: { text: string; who?: string } | '' } = {}): Promise<void> {
  const { settings, voices } = store();
  stopFollowing();
  const id = crypto.randomUUID();
  const to = o.to ?? settings.translateTo;
  const aloud = mode === 'translate' && (o.aloud ?? settings.translateAloud);
  if (mode === 'translate' && (to !== settings.translateTo || aloud !== settings.translateAloud)) void store().updateSettings({ translateTo: to, translateAloud: aloud });
  const source = o.source ?? 'microphone';
  useChuteStore.setState({ follow: { id, mode, to, aloud, source, original: originalFor(aloud), lines: [], startedAt: Date.now() }, notice: null });
  [toSay, recent, last] = [[], '', Promise.resolve()];
  const mine = () => store().follow?.id === id;
  const here = new Follower({
    source,
    mic: settings,
    engine: settings.voiceSttEngine ?? 'auto',
    volume: originalFor(aloud),
    recognizes: source === 'microphone' && recognizes(voices),
    heard: (said) => mine() && take(said),
    quiet: (ms) => {
      if (mine() && goesOn() && ms >= QUIET_MS[mode][source]) stopFollowing({ silent: true });
    },
    problem: (problem, over) => {
      if (!mine()) return;
      change({ problem });
      if (over) stopFollowing();
    },
  });
  follower = here;
  // Said in one breath with the command. A video has words of its own.
  if (o.first && source === 'microphone') take({ at: Date.now(), ...o.first });
  clearInterval(saveTimer);
  // A transcript of an hour should survive a power cut.
  saveTimer = setInterval(() => mode === 'transcribe' && void save(), SAVE_MS);
  await here.start();
}

function take({ at, text, who }: { at: number; text: string; who?: string }): void {
  const f = store().follow!;
  // Chute itself, from the loudspeaker.
  if (f.source === 'microphone' && f.aloud && recent && isOwnVoice(text, recent)) return;
  if (f.source === 'microphone' && goesOn()) {
    const command = commandFor(text, phraseNames());
    if (command) return void obey(command.command, who, command.more);
  }
  const line = { id: (f.lines.at(-1)?.id ?? 0) + 1, at, text, ...(who && { who }) };
  change({ lines: [...f.lines, line] });
  if (f.mode === 'transcribe') return;
  const before = f.lines.slice(-2).map((l) => l.text).join(' ');
  const work = window.chute!.translate({ text, to: f.to, before }).catch((err: unknown) => ({ ok: false, text: '', error: err instanceof Error ? err.message : String(err), same: false }));
  last = last.then(async () => {
    const done = await work;
    const now = store().follow;
    if (now?.id !== f.id) return;
    change({ lines: now.lines.map((l) => (l.id === line.id ? { ...l, translated: done.ok ? done.text : null } : l)), problem: done.ok ? undefined : done.error });
    if (!done.ok) return;
    if (store().settings.liveCaptionsEnabled) void window.chute?.setCaption(done.text, done.same ? undefined : text.slice(0, 160));
    // What was said in that language already, everybody understood.
    if (now.aloud && !now.endedAt && !done.same) say(done.text);
  });
}

/** A voice that speaks this language, from the chosen maker when it has one. */
function voiceFor(to: string): { provider: TtsProviderId; voice: string } {
  const { settings, ttsVoices } = store();
  const speaks = (v: (typeof ttsVoices)[number]) => v.locale.toLowerCase().startsWith(to) || /multi/i.test(`${v.id} ${v.locale}`);
  const chosen = ttsVoices.find((v) => v.id === settings.ttsVoice);
  if (chosen && speaks(chosen)) return { provider: settings.ttsProvider, voice: chosen.id };
  const other = ttsVoices.find((v) => v.provider === settings.ttsProvider && speaks(v)) ?? ttsVoices.find((v) => v.provider === 'edge-neural' && speaks(v));
  return other ? { provider: other.provider, voice: other.id } : { provider: settings.ttsProvider, voice: settings.ttsVoice };
}

function say(text: string): void {
  toSay = [...toSay, text].slice(-TO_SAY);
  if (!saying) void speak();
}
async function speak(): Promise<void> {
  saying = true;
  try {
    for (let text = toSay.shift(); text !== undefined; text = toSay.shift()) {
      const f = store().follow;
      if (!f || f.endedAt || !f.aloud) return;
      const { settings } = store();
      recent = `${recent} ${text}`.slice(-600);
      await playSpeech(text, { ...voiceFor(f.to), rate: settings.ttsRate * (toSay.length > 0 ? 1.2 : 1), volume: settings.mixTranslation });
    }
  } finally {
    saying = false;
  }
}

async function save(): Promise<void> {
  const f = store().follow;
  if (!f || f.lines.length === 0 || !window.chute?.saveFollow) return;
  const { members } = store();
  const { path, error } = await window.chute.saveFollow({ mode: f.mode, startedAt: f.startedAt }, documentOf(f, (id) => nameOf(members, id)));
  if (store().follow?.id === f.id) change(path ? { saved: path } : { problem: error });
}
export const saveFollowing = save;

export function stopFollowing(o: { silent?: boolean } = {}): void {
  const f = store().follow;
  const old = follower;
  follower = undefined;
  clearInterval(saveTimer);
  if (!f || f.endedAt) return;
  toSay = [];
  if (saying) stopSpeechPlayback();
  change({ endedAt: Date.now(), ...(o.silent && { silent: true }) });
  old?.close();
  // The last sentence still comes in, and then it is complete.
  if (f.mode === 'transcribe') void old?.finished.then(() => {
    if (store().follow?.id === f.id) void save();
  });
}

export function closeFollowing(): void {
  stopFollowing();
  useChuteStore.setState({ follow: null });
  void window.chute?.setCaption(null);
}

export function setAloud(aloud: boolean): void {
  const original = originalFor(aloud);
  change({ aloud, original });
  if (!aloud) {
    toSay = [];
    if (saying) stopSpeechPlayback();
  }
  void store().updateSettings({ translateAloud: aloud });
  follower?.setVolume(original);
}
export function setLanguage(to: string): void {
  change({ to });
  void store().updateSettings({ translateTo: to });
}
export function setMix(of: 'original' | 'translation', to: number): void {
  const level = Math.round(Math.min(1, Math.max(0, to)) * 100) / 100;
  if (of === 'translation') return void store().updateSettings({ mixTranslation: level });
  change({ original: level });
  follower?.setVolume(level);
  // For the next time there is a voice over it.
  if (!store().follow || store().follow!.aloud) void store().updateSettings({ mixOriginal: level });
}

/** Does what was asked of Chute itself. */
export async function obey(command: Command, who?: string, more?: string): Promise<void> {
  const s = store();
  switch (command.do) {
    case 'stop': {
      const busy = s.status === 'thinking' || s.status === 'acting' || s.status === 'question';
      if (goesOn()) return stopFollowing();
      stopSpeechPlayback();
      if (busy) await s.interrupt();
      return;
    }
    case 'stopListening': {
      if (goesOn()) stopFollowing();
      stopSpeechPlayback();
      if (!s.settings.wakeWord) return useChuteStore.setState({ notice: { text: 'Chute only listens when you press the microphone.' } });
      await s.updateSettings({ wakeWordPaused: true });
      const again = () => (useChuteStore.setState({ notice: null }), void store().updateSettings({ wakeWordPaused: false }));
      return useChuteStore.setState({ notice: { text: 'Chute no longer listens for its name.', choices: [{ label: 'Listen again', go: again }] } });
    }
    case 'execute':
      return s.sendCommand(command.text, who ? { who } : undefined);
    case 'transcribe':
      return startFollowing('transcribe', { source: command.from, first: more && { text: more, who } });
    case 'translate':
      return startFollowing('translate', { to: command.to, aloud: command.aloud, source: command.from, first: more && { text: more, who } });
    case 'volume': {
      const now = command.of === 'original' ? (s.follow?.original ?? s.settings.mixOriginal) : s.settings.mixTranslation;
      return setMix(command.of, command.to ?? now + (command.by ?? 0));
    }
  }
}
