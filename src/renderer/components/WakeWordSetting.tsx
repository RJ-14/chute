import React, { useEffect, useState } from 'react';
import { AudioLines } from 'lucide-react';
import { ownModel } from '../../shared/listening';
import { AUTO, microphones } from '../audio/wakeMicrophone';
import { useChuteStore } from '../store/useChuteStore';

/** Waking Chute by its name. Not there in a copy of Chute without a model for it. */
export const WakeWordSetting: React.FC = () => {
  const { settings, wake, wakeStatus, updateSettings } = useChuteStore();
  const [all, setAll] = useState<string[]>([]);
  const on = settings.wakeWord;
  useEffect(() => {
    if (!on) return undefined;
    let here = true;
    const look = () => void microphones().then((m) => here && setAll([...new Set(m.map((x) => x.name))]));
    look();
    navigator.mediaDevices?.addEventListener?.('devicechange', look);
    return () => {
      here = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', look);
    };
    // Names are only there once a microphone was opened.
  }, [on, wakeStatus]);
  if (!wake.phrase) return null;
  const { say } = wake.phrase;
  const chosen = settings.wakeMicrophone;
  const problem = wake.problem ?? (wakeStatus === 'no-microphone' ? 'Chute cannot open a microphone to wait with. Check that one is connected, and that Chute may use it in your system settings.' : undefined);

  return (
    <div className="space-y-1.5">
      <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5">
        <div>
          <div className="font-medium text-slate-200 flex items-center gap-1">
            <AudioLines className="w-3 h-3 text-slate-400" />
            {`Wake up when you say “${say}”`}
          </div>
          <div className="text-xs text-slate-400">{`Works from across the room: “${say}, what is on my calendar?”`}</div>
        </div>
        <input type="checkbox" checked={on} onChange={(e) => void updateSettings({ wakeWord: e.target.checked, wakeWordPaused: false })} className="accent-sky-500 ml-2" />
      </label>
      {on && (
        <div className="space-y-1.5 px-1">
          <p className="text-xs text-slate-400">
            The microphone is open while Chute waits, so your system shows that it is in use. The sound stays on this computer until Chute hears the words. What you say after them goes to your speech engine
            {ownModel(settings.voiceSttEngine) ? ', which runs on this computer.' : settings.voiceSttEngine === 'local-whisper' ? ', which runs on your own server.' : ', also when Chute heard them by mistake.'}
          </p>
          {problem && <p role="alert" className="text-[13px] text-amber-300">{problem}</p>}
          <label className="flex items-center justify-between cursor-pointer text-slate-300 py-1.5 text-xs">
            <span>Pause this for now</span>
            <input type="checkbox" checked={settings.wakeWordPaused} onChange={(e) => void updateSettings({ wakeWordPaused: e.target.checked })} className="accent-sky-500" />
          </label>
          <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
            <span className="shrink-0">Microphone while it waits</span>
            <select
              value={chosen}
              onChange={(e) => void updateSettings({ wakeMicrophone: e.target.value })}
              title="A wireless headset sounds worse while its microphone is open, so Chute then takes another one by itself."
              className="min-w-0 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-[13px] text-slate-100"
            >
              <option value={AUTO}>Automatic, not a wireless headset</option>
              {[...new Set([...all, ...(chosen === AUTO ? [] : [chosen])])].map((name) => (
                <option key={name} value={name}>{all.includes(name) ? name : `${name} (not connected)`}</option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
};
