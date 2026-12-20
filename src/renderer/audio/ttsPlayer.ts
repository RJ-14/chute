import { TtsProviderId } from '../../shared/types';

let activeAudio: HTMLAudioElement | null = null;

export function stopSpeechPlayback(): void {
  if (activeAudio) {
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore cleanup errors
    }
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore TTS cancel errors
    }
  }
}

function pickBestSystemVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  // Prefer realistic Neural / Natural OS voices over legacy robotic voices
  const preferredPatterns = [
    /natural/i,
    /neural/i,
    /ava|aria|jenny|andrew|sonia|fenna/i,
    /samantha|zoe|allison|google us english/i,
  ];
  for (const rx of preferredPatterns) {
    const match = voices.find((v) => rx.test(v.name));
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('en')) || voices[0];
}

function speakWithSystemVoice(text: string, rate = 1.05): void {
  if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voice = pickBestSystemVoice();
    if (voice) utter.voice = voice;
    utter.rate = Math.max(0.7, Math.min(1.5, rate));
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser speech errors
  }
}

export async function playSpeech(
  text: string,
  opts?: { provider?: TtsProviderId; voice?: string; rate?: number },
): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  stopSpeechPlayback();

  const api = window.freefall;
  if (!api?.synthesizeSpeech) {
    speakWithSystemVoice(clean, opts?.rate ?? 1.05);
    return;
  }

  try {
    const res = await api.synthesizeSpeech({
      text: clean,
      provider: opts?.provider,
      voice: opts?.voice,
      rate: opts?.rate,
    });

    if (res.ok && res.audioBase64 && !res.fallbackToSystem) {
      const mime = res.mimeType || 'audio/mpeg';
      const audio = new Audio(`data:${mime};base64,${res.audioBase64}`);
      activeAudio = audio;
      await audio.play().catch(() => {
        speakWithSystemVoice(clean, opts?.rate ?? 1.05);
      });
      return;
    }

    speakWithSystemVoice(clean, opts?.rate ?? 1.05);
  } catch {
    speakWithSystemVoice(clean, opts?.rate ?? 1.05);
  }
}
