import * as Speech from 'expo-speech';

export interface VoiceChoice {
  /** Voice identifier for Indonesian, or null to let the system pick. */
  voice: string | null;
  hasIndonesian: boolean;
}

let cached: VoiceChoice | null = null;

export async function findIndonesianVoice(): Promise<VoiceChoice> {
  if (cached) return cached;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const indonesian = voices.filter((v) => /^(id|in)([-_]|$)/i.test(v.language));
    const best = indonesian.find((v) => v.quality === 'Enhanced') ?? indonesian[0];
    cached = { voice: best?.identifier ?? null, hasIndonesian: indonesian.length > 0 };
  } catch {
    cached = { voice: null, hasIndonesian: false };
  }
  return cached;
}

export async function speakIndonesian(
  text: string,
  callbacks: { onDone: () => void; onError: () => void },
): Promise<void> {
  const choice = await findIndonesianVoice();
  await Speech.stop();
  Speech.speak(text.slice(0, Math.max(0, Speech.maxSpeechInputLength - 1)), {
    language: 'id-ID',
    voice: choice.voice ?? undefined,
    rate: 0.95,
    onDone: callbacks.onDone,
    onStopped: callbacks.onDone,
    onError: callbacks.onError,
  });
}

export function stopSpeaking(): void {
  void Speech.stop();
}
