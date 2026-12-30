// @vitest-environment node
/** Words for Chute itself: which sentences are a command, and which stay a task. */
import { describe, expect, it } from 'vitest';
import { commandFor, readCommand } from '../src/shared/commands';
import { LANGUAGES, languageNamed } from '../src/shared/languages';
import { NAMES } from '../src/shared/wake';

describe('commands', () => {
  it.each<[string, object]>([
    ['Stop.', { do: 'stop' }], ['stop it now', { do: 'stop' }], ['Stop translating', { do: 'stop' }], ['stop met vertalen', { do: 'stop' }], ['Hou op!', { do: 'stop' }], ['Stop transcribing.', { do: 'stop' }],
    ['Stop listening', { do: 'stopListening' }], ['Go to sleep.', { do: 'stopListening' }], ['Stop met luisteren', { do: 'stopListening' }],
    ['Execute command, stop the music', { do: 'execute', text: 'Stop the music' }], ['execute open Safari', { do: 'execute', text: 'Open Safari' }], ['Voer uit: open Safari', { do: 'execute', text: 'Open Safari' }],
    ['Transcribe', { do: 'transcribe' }], ['Write this down.', { do: 'transcribe' }], ['Schrijf mee', { do: 'transcribe' }], ['Transcribe the video', { do: 'transcribe', from: 'computer' }], ['transcribe this computer', { do: 'transcribe', from: 'computer' }],
    ['Translate to Spanish.', { do: 'translate', to: 'es' }], ['translate into German out loud', { do: 'translate', to: 'de', aloud: true }], ['Vertaal naar het Engels', { do: 'translate', to: 'en' }], ['vertaal naar Nederlands hardop', { do: 'translate', to: 'nl', aloud: true }],
    ['Translate the video to Dutch', { do: 'translate', to: 'nl', from: 'computer' }], ['vertaal deze film naar het Nederlands', { do: 'translate', to: 'nl', from: 'computer' }], ['Translate to Dutch from the computer', { do: 'translate', to: 'nl', from: 'computer' }], ['translate everything to French from my computer out loud', { do: 'translate', to: 'fr', from: 'computer', aloud: true }],
    ['Translate', { do: 'translate' }], ['translate the call', { do: 'translate', from: 'computer' }],
    ['Original to 30%', { do: 'volume', of: 'original', to: 0.3 }], ['set the original volume to 30 percent', { do: 'volume', of: 'original', to: 0.3 }], ['original off', { do: 'volume', of: 'original', to: 0 }], ['zet het origineel zachter', { do: 'volume', of: 'original', by: -0.2 }], ['translation louder', { do: 'volume', of: 'translation', by: 0.2 }], ['turn down the original', { do: 'volume', of: 'original', by: -0.2 }],
  ])('%s', (text, command) => expect(readCommand(text)).toEqual(command));

  it.each(['Stop the music', 'Translate this email to Spanish', 'Translate to the client what I said', 'Transcribe the interview in my downloads', 'Write down the address in Notes', 'Listen to my playlist', 'Turn the volume to 30', 'Open Safari', 'Run', ''])('stays a task: %s', (text) => expect(readCommand(text)).toBeUndefined());

  it('needs the name, unless nothing else can be meant', () => {
    expect(commandFor('Chute, stop.', NAMES)).toEqual({ command: { do: 'stop' } });
    expect(commandFor('Shoot, translate to Dutch', NAMES)).toEqual({ command: { do: 'translate', to: 'nl' } });
    expect(commandFor('Hé sjoet, stop met luisteren', NAMES)).toEqual({ command: { do: 'stopListening' } });
    expect(commandFor('Translate to Dutch', NAMES)).toBeUndefined();
    expect(commandFor('Translate to Dutch', NAMES, true)).toEqual({ command: { do: 'translate', to: 'nl' } });
    for (const talk of ['Shoot the photo', 'Shoot, I forgot to stop', 'We had to stop', 'Shut the door']) expect(commandFor(talk, NAMES), talk).toBeUndefined();
  });

  // Both of these used to become tasks for a model.
  it('as people really say it: with more after it, and with what a speech engine makes of it', () => {
    expect(commandFor("Shoot. Translate to Dutch out loud. The weather isn't great today.", NAMES)).toEqual({ command: { do: 'translate', to: 'nl', aloud: true }, more: "The weather isn't great today." });
    expect(commandFor('Shoot translates to Dutch.', NAMES)).toEqual({ command: { do: 'translate', to: 'nl' } });
    expect(commandFor('Chute, transcribe. Good morning. We begin.', NAMES)).toEqual({ command: { do: 'transcribe' }, more: 'Good morning. We begin.' });
    expect(commandFor('Chute, open Safari. Stop.', NAMES)).toBeUndefined();
    expect(commandFor("Stop. I can't.", NAMES)).toBeUndefined();
  });

  it('knows a language by its English, Dutch and own name, and every code once', () => {
    expect(['Spanish', 'spaans', 'Español', 'DUTCH', 'duits'].map(languageNamed)).toEqual(['es', 'es', 'es', 'nl', 'de']);
    expect(languageNamed('klingon')).toBeUndefined();
    expect(new Set(LANGUAGES.map(([c]) => c)).size).toBe(LANGUAGES.length);
  });
});
