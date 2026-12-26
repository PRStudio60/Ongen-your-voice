import type { ToneId } from "../types";

export interface Tone {
  label: string;
  /** 元の声に対する高さ。少し高めにすると、小さなキャラクターらしく聞こえる。 */
  pitch: number;
  /** 1音の長さ(秒)。 */
  beat: number;
  /** 抑揚の大きさ(1 = 標準)。 */
  melody: number;
  /** これより高い音を弱める(Hz)。こもった声にするときに下げる。 */
  brightness: number;
}

export const TONES: Record<ToneId, Tone> = {
  normal: { label: "ふつう", pitch: 1.3, beat: 0.12, melody: 1, brightness: 12000 },
  lively: { label: "元気", pitch: 1.45, beat: 0.095, melody: 1.9, brightness: 14000 },
  sleepy: { label: "ねむい", pitch: 1.05, beat: 0.19, melody: 0.5, brightness: 2400 },
  high: { label: "高め", pitch: 1.75, beat: 0.115, melody: 1, brightness: 14000 },
  low: { label: "低め", pitch: 0.92, beat: 0.13, melody: 0.8, brightness: 7000 },
};
export const TONE_IDS = ["normal", "lively", "sleepy", "high", "low"] as const satisfies readonly ToneId[];
