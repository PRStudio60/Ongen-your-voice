import type { ToneId } from "../types";

export interface Tone {
  label: string;
  /** 元の声に対する高さ。 */
  pitch: number;
  /** 声質。1より大きいと小さな子ども、小さいと大人の体つきの声に近づく。 */
  formant: number;
  /** 1音の長さ(秒)。 */
  beat: number;
  /** 抑揚の大きさ(1 = 標準)。 */
  melody: number;
}

export const TONES: Record<ToneId, Tone> = {
  normal: { label: "ふつう", pitch: 1.06, formant: 1, beat: 0.132, melody: 1 },
  lively: { label: "元気", pitch: 1.24, formant: 1.04, beat: 0.112, melody: 1.5 },
  sleepy: { label: "ねむい", pitch: 0.88, formant: 0.98, beat: 0.195, melody: 0.5 },
  high: { label: "高め", pitch: 1.4, formant: 1.1, beat: 0.126, melody: 1 },
  low: { label: "低め", pitch: 0.8, formant: 0.92, beat: 0.14, melody: 0.8 },
};
export const TONE_IDS = ["normal", "lively", "sleepy", "high", "low"] as const satisfies readonly ToneId[];
