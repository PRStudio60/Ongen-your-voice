export const VOWELS = ["a", "i", "u", "e", "o"] as const;
export type Vowel = (typeof VOWELS)[number];
export const VOWEL_LABELS: Record<Vowel, string> = { a: "あ", i: "い", u: "う", e: "え", o: "お" };

/** 録音の中の区間(秒)。 */
export interface ClipRange {
  start: number;
  end: number;
}
export type ClipRanges = Record<Vowel, ClipRange>;

/** モノラルの音声。値は -1〜1。 */
export interface Sound {
  sampleRate: number;
  samples: Float32Array;
}

/** 声の特徴。 */
export interface VoiceFeatures {
  /** 声の高さの中央値。声として聞き取れる部分がなければ null。 */
  pitchHz: number | null;
  /** 話している部分の平均音量(dBFS、0が最大)。 */
  volumeDb: number;
  /** 強い部分と弱い部分の差(dB)。 */
  dynamicsDb: number;
  /** 言葉と言葉の間の平均(秒)。 */
  pauseSeconds: number;
}

export interface VoiceClip {
  range: ClipRange;
  pitchHz: number | null;
  /** 音量をそろえ、両端をなめらかにした音。 */
  samples: Float32Array;
}

export interface VoiceProfile {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: string; // ISO8601
  updatedAt: string;
  sampleRate: number;
  features: VoiceFeatures;
  clips: Record<Vowel, VoiceClip>;
  /** 追加で録音した「か」「さ」などの音。鍵はひらがな1文字。録音していない音は、母音から作る。 */
  syllables?: Record<string, Float32Array>;
  /** 元の録音。あとから切り出し直すために残す。 */
  recording: Float32Array;
}

export type ToneId = "normal" | "lively" | "sleepy" | "high" | "low";

export interface Settings {
  voiceId: string | null;
  tone: ToneId;
  text: string;
  /** day は端末の日付(YYYY-MM-DD)。 */
  wavDownloads: { day: string; count: number };
}
