import React from 'react';
import { startFollowing } from '../hud/following';
import { useChuteStore } from '../store/useChuteStore';

const SAY: Array<[say: string, does: string]> = [
  ['Chute, stop', 'Stops what it does now: talking, a task, writing down, translating'],
  ['Chute, stop listening', 'Closes the microphone, until you let it listen again'],
  ['Chute, transcribe', 'Writes down everything it hears. “Transcribe the video” takes the sound of this computer'],
  ['Chute, translate to Spanish', 'Translates everything it hears. Add “out loud” to hear it'],
  ['Chute, original to 30%', 'Turns the video down under the translation'],
  ['Chute, execute …', 'What follows is always a task'],
];

/** What people can say to Chute itself, and two of those as a button. */
export const VoiceCommands: React.FC = () => {
  const close = useChuteStore((s) => s.setExpandedPanel);
  const start = (mode: 'transcribe' | 'translate') => () => {
    close('none');
    void startFollowing(mode);
  };
  return (
    <details className="py-1.5">
      <summary className="cursor-pointer font-medium text-slate-200">What you can say to Chute itself</summary>
      <dl className="space-y-1.5 px-1 pt-2">
        {SAY.map(([say, does]) => (
          <div key={say}>
            <dt className="text-[13px] text-slate-200">{`“${say}”`}</dt>
            <dd className="text-xs text-slate-400">{does}</dd>
          </div>
        ))}
      </dl>
      <p className="px-1 pt-2 text-xs text-slate-400">While Chute sleeps, say “Hey Chute” first. In Dutch it works too: “Chute, vertaal naar het Engels”.</p>
      <div className="flex gap-2 px-1 pt-2">
        <button type="button" className="btn" onClick={start('transcribe')}>Write down now</button>
        <button type="button" className="btn" onClick={start('translate')}>Translate now</button>
      </div>
    </details>
  );
};
