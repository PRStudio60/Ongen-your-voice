import { VOWELS, type ClipRange, type ClipRanges, type Sound, type VoiceFeatures } from "../types";

/**
 * 録音の解析。ブラウザのAPIに頼らない計算だけなので、別のアプリでもそのまま使える。
 */
export interface Analysis {
  features: VoiceFeatures;
  /** 声が出ている区間。 */
  segments: ClipRange[];
  ranges: ClipRanges;
  /** 「あいうえお」を自動で見つけられたか。false なら ranges は仮の位置。 */
  vowelsFound: boolean;
}

const HOP_SECONDS = 0.01;
const WINDOW_SECONDS = 0.02;
const MIN_SEGMENT_SECONDS = 0.07;
/** これより短い途切れは、「っ」などとみなして同じ区間につなげる。 */
const JOIN_GAP_SECONDS = 0.09;

const MIN_PITCH = 70;
const MAX_PITCH = 600;

export const MIN_CLIP_SECONDS = 0.08;
export const MAX_CLIP_SECONDS = 0.6;
const DEFAULT_CLIP_SECONDS = 0.36;

export function analyzeRecording(sound: Sound): Analysis {
  const duration = sound.samples.length / sound.sampleRate;
  const levels = measureLevels(sound);
  const segments = findSegments(levels, duration);
  const found = findVowels(segments);
  return {
    features: measureFeatures(sound, levels, segments),
    segments,
    ranges: found ?? spreadVowels(segments, duration),
    vowelsFound: found !== null,
  };
}

export function toDecibels(level: number): number {
  return 20 * Math.log10(Math.max(level, 1e-5));
}

function measureLevels({ samples, sampleRate }: Sound): number[] {
  const hop = Math.round(HOP_SECONDS * sampleRate);
  const size = Math.round(WINDOW_SECONDS * sampleRate);
  const levels: number[] = [];
  for (let start = 0; start + size <= samples.length; start += hop) {
    let sum = 0;
    for (let i = start; i < start + size; i++) sum += samples[i] ** 2;
    levels.push(Math.sqrt(sum / size));
  }
  return levels;
}

/** 周囲の雑音と声の大きさから境目を決めるので、部屋やマイクが違っても使える。 */
function findSegments(levels: number[], duration: number): ClipRange[] {
  const noise = toDecibels(percentile(levels, 0.1));
  const voice = toDecibels(percentile(levels, 0.95));
  if (voice - noise < 8) return [];
  const threshold = noise + Math.max(6, (voice - noise) * 0.35);

  const segments: ClipRange[] = [];
  let start: number | null = null;
  for (let i = 0; i <= levels.length; i++) {
    const loud = i < levels.length && toDecibels(levels[i]) >= threshold;
    if (loud) start ??= i * HOP_SECONDS;
    if (loud || start === null) continue;
    const end = Math.min(duration, i * HOP_SECONDS + WINDOW_SECONDS / 2);
    const previous = segments.at(-1);
    if (previous && start - previous.end < JOIN_GAP_SECONDS) previous.end = end;
    else segments.push({ start, end });
    start = null;
  }
  return segments.filter((segment) => segment.end - segment.start >= MIN_SEGMENT_SECONDS);
}

/** 同じくらいの長さの短い声が、間をあけて5回続くところを「あいうえお」とみなす。 */
function findVowels(segments: ClipRange[]): ClipRanges | null {
  let best: { score: number; group: ClipRange[] } | null = null;
  for (let i = 0; i + VOWELS.length <= segments.length; i++) {
    const group = segments.slice(i, i + VOWELS.length);
    const lengths = group.map(({ start, end }) => end - start);
    const gaps = group.slice(1).map(({ start }, index) => start - group[index].end);
    if (Math.max(...lengths) > 1.2 || Math.min(...gaps) < 0.1 || Math.max(...gaps) > 2.5) continue;
    const score = variation(lengths) + variation(gaps) + average(lengths) * 0.3;
    if (!best || score < best.score) best = { score, group };
  }
  return best && toRanges(best.group.map(clipWithin));
}

/** 出だしの揺れを避け、声が安定したところを使う。 */
export function clipWithin({ start, end }: ClipRange): ClipRange {
  const from = start + Math.min(0.03, (end - start) * 0.1);
  const length = Math.min(DEFAULT_CLIP_SECONDS, end - from);
  return { start: from, end: from + Math.max(MIN_CLIP_SECONDS, length) };
}

/** 見つからないときの仮の位置。いちばん長い声を5等分する(続けて「あいうえお」と読んだ場合に近い)。 */
function spreadVowels(segments: ClipRange[], duration: number): ClipRanges {
  const longest = segments.reduce<ClipRange>(
    (best, segment) => (segment.end - segment.start > best.end - best.start ? segment : best),
    segments[0] ?? { start: 0, end: duration },
  );
  const step = (longest.end - longest.start) / VOWELS.length;
  const length = Math.min(DEFAULT_CLIP_SECONDS, Math.max(MIN_CLIP_SECONDS, step * 0.9));
  return toRanges(
    VOWELS.map((_, index) => {
      const start = Math.max(0, Math.min(duration - length, longest.start + step * index));
      return { start, end: start + length };
    }),
  );
}

function toRanges([a, i, u, e, o]: ClipRange[]): ClipRanges {
  return { a, i, u, e, o };
}

function measureFeatures(sound: Sound, levels: number[], segments: ClipRange[]): VoiceFeatures {
  const spoken = segments.flatMap(({ start, end }) =>
    levels.slice(Math.round(start / HOP_SECONDS), Math.round(end / HOP_SECONDS)),
  );
  const pauses = segments
    .slice(1)
    .map(({ start }, index) => start - segments[index].end)
    .filter((pause) => pause < 3);
  const pitches = segments.flatMap(({ start, end }) => trackPitch(sound, start, end));
  return {
    pitchHz: pitches.length > 0 ? percentile(pitches, 0.5) : null,
    volumeDb: spoken.length > 0 ? toDecibels(Math.sqrt(average(spoken.map((level) => level ** 2)))) : toDecibels(0),
    dynamicsDb: spoken.length > 0 ? toDecibels(percentile(spoken, 0.9)) - toDecibels(percentile(spoken, 0.2)) : 0,
    pauseSeconds: pauses.length > 0 ? average(pauses) : 0,
  };
}

export function measurePitch(sound: Sound): number | null {
  const pitches = trackPitch(sound, 0, sound.samples.length / sound.sampleRate);
  return pitches.length > 0 ? percentile(pitches, 0.5) : null;
}

/** 20ミリ秒ごとの声の高さ。高さのない音(「さ」の子音など)は含めない。 */
function trackPitch({ samples, sampleRate }: Sound, start: number, end: number): number[] {
  // 声の高さを調べるには11kHzほどで十分なので、間引いて計算を軽くする
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const rate = sampleRate / factor;
  const from = Math.round(start * sampleRate);
  const data = new Float32Array(Math.max(0, Math.floor((end - start) * rate)));
  for (let i = 0; i < data.length; i++) {
    let sum = 0;
    for (let k = 0; k < factor; k++) sum += samples[from + i * factor + k] ?? 0;
    data[i] = sum / factor;
  }

  const size = Math.round(rate * 0.03);
  const minLag = Math.floor(rate / MAX_PITCH);
  const maxLag = Math.ceil(rate / MIN_PITCH);
  const pitches: number[] = [];
  for (let at = 0; at + size + maxLag < data.length; at += Math.round(rate * 0.02)) {
    const lag = findPeriod(data, at, size, minLag, maxLag);
    if (lag !== null) pitches.push(rate / lag);
  }
  return pitches;
}

/** 波形を少しずつずらして重ね、いちばんよく重なるずれ(= 1周期)を探す。 */
function findPeriod(data: Float32Array, at: number, size: number, minLag: number, maxLag: number): number | null {
  const scores = new Float32Array(maxLag + 1);
  let energy = 0;
  for (let i = 0; i < size; i++) energy += data[at + i] ** 2;
  if (energy / size < 1e-7) return null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let product = 0;
    let shifted = 0;
    for (let i = 0; i < size; i++) {
      product += data[at + i] * data[at + i + lag];
      shifted += data[at + i + lag] ** 2;
    }
    scores[lag] = product / Math.sqrt(energy * shifted + 1e-12);
  }
  const best = scores.reduce((max, score) => Math.max(max, score), 0);
  if (best < 0.75) return null;
  // 2周期分のずれもよく重なるため、十分に高い山のうち最初のものを選ぶ
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    const [left, center, right] = [scores[lag - 1], scores[lag], scores[lag + 1]];
    if (center < best * 0.92 || center < left || center < right) continue;
    const curve = left - 2 * center + right;
    return curve === 0 ? lag : lag + (left - right) / (2 * curve);
  }
  return null;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** ばらつきの大きさ(平均に対する割合)。 */
function variation(values: number[]): number {
  const mean = average(values);
  return Math.sqrt(average(values.map((value) => (value - mean) ** 2))) / mean;
}

function percentile(values: number[], ratio: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))] ?? 0;
}
