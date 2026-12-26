import type { Vowel } from "../types";
import type { Consonant } from "./kana";

/** 息や破裂の音。shape は周波数(Hz)ごとの強さ、"mouth" は続く母音の口の形で出す息。 */
export interface Breath {
  shape: ((frequency: number) => number) | "mouth";
  /** 母音の大きさに対する強さ。 */
  gain: number;
  seconds: number;
}

export interface ConsonantShape {
  /** 声を出したまま発音する子音の、口の中の響き。省くと声が止まる。 */
  voice?: "nasal" | "bar" | "flap";
  /** 口を閉じている長さ(秒)。 */
  closure: number;
  burst?: Breath;
  breath?: Breath;
  /** 口の形。母音との境目で、この母音の形へ少し寄せる。 */
  toward: Vowel | "tongue";
}

const band = (low: number, high: number) => (frequency: number) =>
  1 / (1 + (low / Math.max(frequency, 1)) ** 6) / (1 + (frequency / high) ** 6);

const S = band(4800, 11000);
const SH = band(2600, 7000);
const SOFT = band(400, 3000);

export const CONSONANTS: Record<Exclude<Consonant, "y" | "w">, ConsonantShape> = {
  k: { closure: 0.04, burst: { shape: band(1300, 3200), gain: 0.5, seconds: 0.014 }, breath: { shape: "mouth", gain: 0.2, seconds: 0.026 }, toward: "tongue" },
  t: { closure: 0.042, burst: { shape: band(2800, 8000), gain: 0.5, seconds: 0.01 }, breath: { shape: "mouth", gain: 0.16, seconds: 0.014 }, toward: "e" },
  p: { closure: 0.045, burst: { shape: band(300, 2500), gain: 0.4, seconds: 0.01 }, breath: { shape: "mouth", gain: 0.14, seconds: 0.014 }, toward: "o" },
  ch: { closure: 0.034, breath: { shape: SH, gain: 0.34, seconds: 0.055 }, toward: "i" },
  ts: { closure: 0.034, breath: { shape: S, gain: 0.26, seconds: 0.05 }, toward: "e" },
  s: { closure: 0, breath: { shape: S, gain: 0.24, seconds: 0.085 }, toward: "e" },
  sh: { closure: 0, breath: { shape: SH, gain: 0.32, seconds: 0.085 }, toward: "i" },
  h: { closure: 0, breath: { shape: "mouth", gain: 0.24, seconds: 0.06 }, toward: "tongue" },
  f: { closure: 0, breath: { shape: SOFT, gain: 0.18, seconds: 0.06 }, toward: "u" },
  g: { voice: "bar", closure: 0.036, burst: { shape: band(1200, 3000), gain: 0.25, seconds: 0.012 }, toward: "tongue" },
  d: { voice: "bar", closure: 0.034, burst: { shape: band(2500, 7000), gain: 0.25, seconds: 0.01 }, toward: "e" },
  b: { voice: "bar", closure: 0.04, burst: { shape: band(300, 2000), gain: 0.2, seconds: 0.01 }, toward: "o" },
  z: { voice: "bar", closure: 0.02, breath: { shape: S, gain: 0.16, seconds: 0.045 }, toward: "e" },
  j: { voice: "bar", closure: 0.02, breath: { shape: SH, gain: 0.2, seconds: 0.045 }, toward: "i" },
  n: { voice: "nasal", closure: 0.05, toward: "e" },
  m: { voice: "nasal", closure: 0.055, toward: "o" },
  r: { voice: "flap", closure: 0.022, toward: "e" },
};

/** 声が止まる子音か。「し」「く」などの母音が息だけになるかどうかの判定にも使う。 */
export function isVoiceless(consonant: Consonant | null): boolean {
  return consonant !== null && "kstpfh".includes(consonant[0]);
}
