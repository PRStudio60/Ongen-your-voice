import type { VoiceClip } from "../types";
import { measurePitch } from "./analyze";
import { fft } from "./fft";

/**
 * 声の「音色」を扱う。声を1周期ずつの波(grain)に分け、口の形にあたる周波数の分布(shape)だけを
 * 変えて並べ直すので、高さや言葉を変えても、録音した人の声質が残る。
 */
export const FFT_SIZE = 2048;
const BINS = FFT_SIZE / 2 + 1;

/** 周波数ごとの大きさ。 */
export type Shape = Float64Array;

export interface VowelSource {
  /** 1周期ごとの波。長さは FFT_SIZE で、中央が声帯の閉じる瞬間。 */
  grains: Float64Array[];
  shape: Shape;
  /** 1周期の波の大きさ。 */
  level: number;
}

/**
 * 母音の音を、1周期ずつの波に分ける。
 * formant を1より大きくすると、体の小さい人のような声質になる。
 */
export function createSource(clip: VoiceClip, sampleRate: number, fallbackPitch: number, formant: number): VowelSource {
  const { samples } = clip;
  const period = sampleRate / (clip.pitchHz ?? fallbackPitch);
  const marks = findMarks(samples, period);
  const grains = cutGrains(samples, marks, period, formant);

  // 録音の途中で声が弱まっていても、伸ばしたときに波打たないよう大きさをそろえる
  const levels = grains.map(measureLevel);
  const middle = median(levels);
  grains.forEach((grain, index) => {
    const gain = (middle / levels[index]) ** 0.8;
    for (let i = 0; i < grain.length; i++) grain[i] *= gain;
  });
  return { grains, shape: measureShape(grains, period / formant), level: middle };
}

function measureLevel(grain: Float64Array): number {
  return Math.sqrt(grain.reduce((sum, value) => sum + value ** 2, 0)) || 1;
}

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[values.length >> 1];
}

function cutGrains(samples: Float32Array, marks: number[], period: number, formant: number): Float64Array[] {
  return marks.map((mark, index) => {
    const before = index > 0 ? mark - marks[index - 1] : period;
    const after = index < marks.length - 1 ? marks[index + 1] - mark : period;
    const grain = new Float64Array(FFT_SIZE);
    const center = FFT_SIZE / 2;
    for (let i = 0; i < FFT_SIZE; i++) {
      const offset = (i - center) * formant;
      const reach = offset < 0 ? before : after;
      if (Math.abs(offset) >= reach) continue;
      const at = mark + offset;
      const left = Math.floor(at);
      const value = (samples[left] ?? 0) * (left + 1 - at) + (samples[left + 1] ?? 0) * (at - left);
      grain[i] = value * (0.5 + 0.5 * Math.cos((Math.PI * offset) / reach));
    }
    return grain;
  });
}

/** 録音した「か」などの、子音から母音に変わるまでの部分。時刻は子音の始まりを0とした秒。 */
export interface Onset {
  /** 声になる前の、息や破裂の音。 */
  breath: Float32Array;
  /** 声になってからの、1周期ごとの波。 */
  grains: { time: number; wave: Float64Array }[];
  /** 母音の音源へ引き継ぐ時刻と、そのときの口の形。 */
  end: number;
  shape: Shape;
}

const MAX_MURMUR_SECONDS = 0.045;

/**
 * settle は、口が開いてから母音の音源へ引き継ぐまでの秒数。
 * breathSeconds は、声になる前の息の長さの上限。0 なら「な」のように、はじめから声の出る音として扱う。
 * target は、母音の音源の1周期の大きさ。録音ごとの声の大きさの差をなくすために使う。
 */
export function createOnset(
  samples: Float32Array,
  sampleRate: number,
  pitch: number,
  formant: number,
  settle: number,
  breathSeconds: number,
  target: number,
): Onset | null {
  const period = sampleRate / (measurePitch({ samples, sampleRate }) ?? pitch);
  const marks = findMarks(samples, period, breathSeconds > 0 ? 0.4 : 0.2);
  if (marks.length < 6) return null;
  const waves = cutGrains(samples, marks, period, formant);
  const levels = waves.map(measureLevel);
  const loud = median(levels);
  const opened = levels.findIndex((level) => level > loud * 0.6);
  const first = Math.max(0, marks.findIndex((mark) => mark > marks[opened] - MAX_MURMUR_SECONDS * sampleRate));
  const last = marks.findIndex((mark) => mark > marks[opened] + settle * sampleRate);
  if (last < 0) return null;

  const gain = target / median(levels.slice(opened, last + 3));
  const breathStart = findBreath(samples, Math.round(marks[0]), sampleRate, breathSeconds);
  const breath = first > 0 || breathSeconds === 0 ? new Float32Array(0) : samples.slice(breathStart, Math.round(marks[0]));
  const fadeIn = Math.min(breath.length / 4, sampleRate * 0.012);
  const fadeOut = Math.min(breath.length / 2, period);
  for (let i = 0; i < breath.length; i++) {
    breath[i] *= gain * Math.min(1, i / fadeIn || 0, (breath.length - i) / fadeOut);
  }
  const lead = breath.length === 0 ? 0 : (marks[0] - breathStart) / sampleRate;
  const grains = waves.slice(first, last + 1).map((wave, index) => ({
    time: lead + (marks[first + index] - marks[first]) / sampleRate,
    wave: wave.map((value) => value * gain),
  }));
  return {
    breath,
    grains,
    end: grains[grains.length - 1].time,
    shape: measureShape(grains.slice(-4).map(({ wave }) => wave), period / formant),
  };
}

/** 声になる前の息や破裂の音が始まる位置。その前の無音は含めない。 */
function findBreath(samples: Float32Array, end: number, sampleRate: number, longest: number): number {
  const size = Math.round(sampleRate * 0.004);
  const levels: number[] = [];
  for (let at = end - size; at >= Math.max(0, end - longest * sampleRate); at -= size) {
    levels.push(Math.sqrt(samples.subarray(at, at + size).reduce((sum, value) => sum + value ** 2, 0) / size));
  }
  const threshold = Math.max(...levels.slice(1), 0) * 0.16;
  // levels は後ろから順に入っているので、いちばん離れた「息のある場所」までを数える
  let count = levels.length;
  while (count > 0 && levels[count - 1] <= threshold) count--;
  return Math.max(0, end - count * size);
}

/**
 * 周期ごとの目印。隣の周期といちばん似た場所をたどるので、声の揺れにもついていける。
 * clarity(0〜1)を渡すと、それより似ていないところ(息だけの音)で止まる。
 */
function findMarks(samples: Float32Array, period: number, clarity = 0): number[] {
  const margin = Math.ceil(period);
  let first = samples.length >> 1;
  for (let i = Math.max(margin, first - margin); i < Math.min(samples.length - margin, first + margin); i++) {
    if (Math.abs(samples[i]) > Math.abs(samples[first])) first = i;
  }
  const marks = [first];
  for (const direction of [-1, 1]) {
    let mark = first;
    // 話す間に高さが変わっていくので、直前の周期のまわりを探す。最初だけは広めに探す
    let shortest = period * (clarity > 0 ? 0.7 : 0.85);
    let longest = period * (clarity > 0 ? 1.45 : 1.18);
    for (;;) {
      let best = -Infinity;
      let own = 1e-9;
      for (let i = -(margin >> 1); i < margin >> 1; i++) own += (samples[mark + i] ?? 0) ** 2;
      let next = 0;
      for (let lag = Math.floor(shortest); lag <= longest; lag++) {
        const at = mark + direction * lag;
        let product = 0;
        let energy = 1e-9;
        for (let i = -(margin >> 1); i < margin >> 1; i++) {
          const value = samples[at + i] ?? 0;
          product += value * (samples[mark + i] ?? 0);
          energy += value ** 2;
        }
        const score = product / Math.sqrt(energy);
        if (score > best) [best, next] = [score, at];
      }
      if (clarity > 0 && best / Math.sqrt(own) < clarity) break;
      if (next < margin * 1.5 || next > samples.length - margin * 1.5) break;
      if (direction < 0) marks.unshift(next);
      else marks.push(next);
      const lag = Math.abs(next - mark);
      if (clarity > 0) [shortest, longest] = [lag * 0.87, lag * 1.15];
      mark = next;
    }
  }
  return marks;
}

/** 声の高さによる細かい凹凸をならした、周波数の分布。 */
function measureShape(grains: Float64Array[], period: number): Shape {
  const power = new Float64Array(FFT_SIZE);
  for (const grain of grains) {
    const real = Float64Array.from(grain);
    const imaginary = new Float64Array(FFT_SIZE);
    fft(real, imaginary);
    for (let i = 0; i < FFT_SIZE; i++) power[i] += (real[i] ** 2 + imaginary[i] ** 2) / grains.length;
  }
  const highest = power.reduce((max, value) => Math.max(max, value), 1e-12);
  const real = power.map((value) => 0.5 * Math.log(value + highest * 1e-8));
  const imaginary = new Float64Array(FFT_SIZE);
  fft(real, imaginary, true);
  const keep = period * 0.8;
  for (let i = 0; i < FFT_SIZE; i++) {
    const distance = Math.min(i, FFT_SIZE - i) / keep;
    real[i] *= distance < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * distance ** 3) : 0;
  }
  imaginary.fill(0);
  fft(real, imaginary);
  return real.slice(0, BINS).map(Math.exp);
}

/**
 * 2つの分布の間。音量の山を横に動かしてつなぐので、口がなめらかに動いたように聞こえる
 * (2つを重ねるだけだと、2人の声が混ざったようになる)。
 */
export function morph(from: Shape, to: Shape, ratio: number): Shape {
  if (ratio <= 0 || from === to) return from;
  if (ratio >= 1) return to;
  const a = accumulate(from);
  const b = accumulate(to);
  const result = new Float64Array(BINS);
  let i = 0;
  let j = 0;
  let previousAt = 0;
  let previousSum = 0;
  // 両方の累積を同じ割合だけ進めながら、対応する周波数の中間へ量を置いていく
  while (i < BINS && j < BINS) {
    const sum = Math.min(a.sums[i + 1], b.sums[j + 1]);
    const atA = i + (sum - a.sums[i]) / (a.sums[i + 1] - a.sums[i]);
    const atB = j + (sum - b.sums[j]) / (b.sums[j + 1] - b.sums[j]);
    const at = atA + (atB - atA) * ratio;
    deposit(result, previousAt, at, sum - previousSum);
    [previousAt, previousSum] = [at, sum];
    if (a.sums[i + 1] <= sum) i++;
    if (b.sums[j + 1] <= sum) j++;
  }
  const total = a.total ** (1 - ratio) * b.total ** ratio;
  return result.map((value) => (value * total) ** 2);
}

/** 山と谷の差が大きすぎると谷が動かなくなるため、平方根にして足し上げる。 */
function accumulate(shape: Shape): { sums: Float64Array; total: number } {
  const sums = new Float64Array(BINS + 1);
  for (let i = 0; i < BINS; i++) sums[i + 1] = sums[i] + Math.sqrt(shape[i]) + 1e-9;
  const total = sums[BINS];
  for (let i = 0; i <= BINS; i++) sums[i] /= total;
  sums[BINS] = 1;
  return { sums, total };
}

function deposit(target: Shape, start: number, end: number, amount: number): void {
  const width = Math.max(end - start, 1e-9);
  for (let bin = Math.floor(start); bin < Math.min(BINS, end); bin++) {
    target[bin] += (amount * Math.max(0, Math.min(end, bin + 1) - Math.max(start, bin))) / width;
  }
}

/** 分布の、周波数(Hz)ごとの強さを変える。 */
export function filterShape(shape: Shape, sampleRate: number, gain: (frequency: number) => number): Shape {
  return shape.map((value, bin) => value * gain((bin * sampleRate) / FFT_SIZE));
}

/** 波の分布を shape / base 倍して、output の at を中心に足す。 */
export function addGrain(output: Float32Array, at: number, grain: Float64Array, base: Shape | null, shape: Shape, gain: number): void {
  let wave = grain;
  if (base !== shape) {
    const real = Float64Array.from(grain);
    const imaginary = new Float64Array(FFT_SIZE);
    fft(real, imaginary);
    for (let i = 0; i < FFT_SIZE; i++) {
      const bin = Math.min(i, FFT_SIZE - i);
      const change = base ? Math.min(30, shape[bin] / base[bin]) : shape[bin];
      real[i] *= change;
      imaginary[i] *= change;
    }
    fft(real, imaginary, true);
    wave = real;
  }
  const start = Math.round(at) - FFT_SIZE / 2;
  for (let i = Math.max(0, -start); i < FFT_SIZE && start + i < output.length; i++) output[start + i] += wave[i] * gain;
}
