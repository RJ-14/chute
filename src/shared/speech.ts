/** What Whisper writes when it hears silence or noise. Sent as a command, these start pointless runs. */
const HALLUCINATIONS = [
  /^(thank you|thanks)( so much| very much)?( for (watching|listening))?$/,
  /^(please )?(like and )?subscribe.*$/,
  /^(you|bye|bye bye|okay|ok|hmm+|uh+|um+|mm+|ah+|oh)$/,
  /^(subtitles|captions|transcribed|translated|transcript) by .*$/,
  /^(ondertitel(s|d|ing)|ondertiteling door|tv gelderland|bedankt voor het kijken).*$/,
  /^(untertitel|vielen dank furs zuschauen|vielen dank fürs zuschauen).*$/,
  /^(sous-titres|merci d'avoir regardé).*$/,
  /^(subtítulos|gracias por ver).*$/,
];

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[.,!?…"“”♪]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The spoken words, or an empty string when the engine only heard noise. */
export function cleanTranscript(raw: string): string {
  const text = raw
    .replace(/[[(](music|muziek|applause|silence|blank_audio|noise|laughter|inaudible)[\])]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const plain = normalize(text);
  if (!/[\p{L}\p{N}]/u.test(plain)) return '';
  return HALLUCINATIONS.some((p) => p.test(plain)) ? '' : text;
}

/** Whether these words are Chute's own, heard back from the loudspeaker. Speech engines get a word wrong here and there. */
export function isOwnVoice(heard: string, spoken: string): boolean {
  const words = (text: string) => normalize(text).split(/[^\p{L}\p{N}'’]+/u).filter(Boolean);
  const mine = ` ${words(spoken).join(' ')} `;
  const said = words(heard);
  if (said.length === 0) return false;
  if (said.length < 3) return mine.includes(` ${said.join(' ')} `);
  const own = said.filter((w, i) => mine.includes(` ${w} ${said[i + 1]} `) || mine.includes(` ${said[i - 1]} ${w} `));
  return own.length / said.length >= 0.7;
}

/** "Stop" said during a run must stop it, not become a note for the model. */
export function isStopPhrase(text: string): boolean {
  return /^(please )?(stop|cancel|abort|halt|quit|never ?mind|stoppen|annuleer|annuleren|hou op|stopp|abbrechen|arrête|arrete|para|detente)( (it|that|this|now|please|chute|maar|nu|alles|everything))*$/.test(
    normalize(text),
  );
}
