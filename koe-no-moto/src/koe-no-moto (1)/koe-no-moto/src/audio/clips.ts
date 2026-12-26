import { VOWELS, type ClipRange, type ClipRanges, type Sound, type VoiceClip, type VoiceProfile } from "../types";
import { measurePitch } from "./analyze";

const TARGET_LEVEL = 0.16;
const MAX_PEAK = 0.95;

/** 録音から1音を切り出し、音量をそろえて、両端のプツッという音をなくす。 */
export function cutClip({ samples, sampleRate }: Sound, range: ClipRange): VoiceClip {
  const cut = samples.slice(Math.round(range.start * sampleRate), Math.round(range.end * sampleRate));
  let sum = 0;
  let peak = 0;
  for (const value of cut) {
    sum += value ** 2;
    peak = Math.max(peak, Math.abs(value));
  }
  const level = Math.sqrt(sum / Math.max(1, cut.length));
  const gain = peak > 0 ? Math.min(TARGET_LEVEL / level, MAX_PEAK / peak) : 0;
  const fade = Math.min(cut.length / 2, sampleRate * 0.008);
  for (let i = 0; i < cut.length; i++) {
    cut[i] *= gain * Math.min(1, i / fade, (cut.length - 1 - i) / fade);
  }
  return { range, pitchHz: measurePitch({ samples: cut, sampleRate }), samples: cut };
}

export function cutClips(recording: Sound, ranges: ClipRanges): VoiceProfile["clips"] {
  const [a, i, u, e, o] = VOWELS.map((vowel) => cutClip(recording, ranges[vowel]));
  return { a, i, u, e, o };
}
