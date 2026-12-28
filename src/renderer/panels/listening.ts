import { Member, nameOf, OWNER } from '../../shared/people';
import { recognizes, VoiceState } from '../../shared/voice';
import type { ListenTo } from '../../shared/voiceTurn';
import { useChuteStore } from '../store/useChuteStore';
import type { Phrase } from './Sentence';

const among = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''));

/** "only you", "Anna and you", "everyone". */
export function listenLabel(listenTo: ListenTo, members: Member[]): string {
  if (listenTo === 'everyone') return 'everyone';
  if (listenTo.length === 1) return `only ${listenTo[0] === OWNER ? 'you' : nameOf(members, listenTo[0])}`;
  return among([...listenTo].sort((a, b) => Number(a === OWNER) - Number(b === OWNER)).map((id) => (id === OWNER ? 'you' : nameOf(members, id))));
}

/** The first is what Chute suggests. `also`: somebody whose voice was learned just now. */
export function useListenChoices(also?: string): Array<{ label: string; listenTo: ListenTo }> {
  const { members, voices } = useChuteStore();
  const known = members.map((m) => m.id).filter((id) => id === also || id in voices.profiles);
  const some: string[][] = [
    ...(known.length > 1 && also && also !== OWNER ? [known] : []),
    ...(known.includes(OWNER) ? [[OWNER]] : []),
    ...(known.length > 1 ? [known] : []),
    ...known.filter((id) => id !== OWNER).map((id) => [id]),
  ];
  const all = [...some, 'everyone' as const].map((listenTo) => ({ listenTo, label: listenLabel(listenTo, members) }));
  return all.filter((c, i) => all.findIndex((o) => o.label === c.label) === i);
}

/** For a sentence that begins with "Chute listens to". */
export function useListenPhrase(): Phrase {
  const { settings, members, voices, updateSettings, openAt } = useChuteStore();
  const choices = useListenChoices();
  if (!recognizes(voices)) return { name: 'Whom Chute listens to', label: 'whoever talks', onOpen: () => openAt('people', ['voices']) };
  const now = listenLabel(settings.voiceListenTo, members);
  return {
    name: 'Whom Chute listens to', label: now, value: now,
    choices: (choices.some((c) => c.label === now) ? choices : [{ label: now, listenTo: settings.voiceListenTo }, ...choices]).map((c) => ({ value: c.label, label: c.label })),
    onChange: (label) => {
      const chosen = choices.find((c) => c.label === label);
      if (chosen) void updateSettings({ voiceListenTo: chosen.listenTo });
    },
  };
}

export const listeningNote = (voices: VoiceState): string => (recognizes(voices) ? 'On' : voices.on ? 'No voice learned yet' : 'Off');
