import { useEffect, useState } from 'react';
import { WakeListener } from '../audio/wakeWord';
import type { Heard } from '../audio/voicePipeline';
import { useChuteStore } from '../store/useChuteStore';

/** A headset that is plugged in shows up as a few changes in a row. */
const SETTLES_MS = 1000;

/** Keeps the microphone open for the waking words, for as long as nothing else needs it. */
export function useWakeWord(o: { free: boolean; woke: (heard: Heard) => void }): void {
  const { settings, wake } = useChuteStore();
  const wanted = settings.wakeWord && !settings.wakeWordPaused && wake.phrase !== undefined && !wake.problem;
  const { woke } = o;
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!wanted || !navigator.mediaDevices?.addEventListener) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setRound((n) => n + 1), SETTLES_MS);
    };
    navigator.mediaDevices.addEventListener('devicechange', changed);
    return () => {
      clearTimeout(timer);
      navigator.mediaDevices.removeEventListener('devicechange', changed);
    };
  }, [wanted]);

  useEffect(() => {
    const tell = (wakeStatus: 'off' | 'waiting' | 'no-microphone') => useChuteStore.setState({ wakeStatus });
    if (!wanted || wake.away || !o.free) {
      if (!wanted || wake.away) tell('off');
      return undefined;
    }
    let again: ReturnType<typeof setTimeout> | undefined;
    const listener = new WakeListener({
      mic: useChuteStore.getState().settings,
      device: settings.wakeMicrophone,
      woke,
      lost: () => {
        tell('no-microphone');
        again = setTimeout(() => setRound((n) => n + 1), SETTLES_MS);
      },
    });
    let here = true;
    void listener.start().then((how) => {
      if (here && how !== 'stopped') tell(how === 'not-now' ? 'off' : how);
    });
    return () => {
      here = false;
      clearTimeout(again);
      listener.stop();
    };
    // Other filters mean another microphone.
  }, [wanted, wake, o.free, woke, round, settings.wakeMicrophone, settings.micFilter, settings.micFilters]);
}
