import { encodeWav } from "../audio/wav";
import { VOWELS, type ClipRange, type VoiceFeatures, type VoiceProfile, type Vowel } from "../types";

/** 別のアプリへ渡すためのファイル。読む側が困らないよう、形を変えるときは version を上げる。 */
export interface VoiceFile {
  format: "koe-no-moto.voice";
  version: 1;
  name: string;
  createdAt: string;
  sampleRate: number;
  features: VoiceFeatures;
  /** wavBase64 は、そのまま鳴らせる16bitモノラルWAV。元の録音は含めない。 */
  clips: Record<Vowel, { range: ClipRange; pitchHz: number | null; wavBase64: string }>;
  /** 追加で録音した「か」などの音(WAV)。鍵はひらがな1文字。 */
  syllables: Record<string, string>;
}

export function toVoiceFile(voice: VoiceProfile): VoiceFile {
  const [a, i, u, e, o] = VOWELS.map((vowel) => {
    const { range, pitchHz, samples } = voice.clips[vowel];
    return { range, pitchHz, wavBase64: toBase64(encodeWav({ samples, sampleRate: voice.sampleRate })) };
  });
  const syllables = Object.fromEntries(
    Object.entries(voice.syllables ?? {}).map(([kana, samples]) => [
      kana,
      toBase64(encodeWav({ samples, sampleRate: voice.sampleRate })),
    ]),
  );
  const { name, createdAt, sampleRate, features } = voice;
  return { format: "koe-no-moto.voice", version: 1, name, createdAt, sampleRate, features, clips: { a, i, u, e, o }, syllables };
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}
