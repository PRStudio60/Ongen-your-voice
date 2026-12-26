import { TONES, type Tone } from "../config/tones";
import { VOWELS, type Sound, type ToneId, type Vowel, type VoiceProfile } from "../types";
import { CONSONANTS, isVoiceless, type Breath } from "./consonants";
import { parseKana, type Mora, type Phrase } from "./kana";
import { addGrain, createOnset, createSource, FFT_SIZE, filterShape, morph, type Onset, type Shape, type VowelSource } from "./timbre";

const START_SECONDS = 0.05;
const END_SECONDS = 0.25;
const OUTPUT_PEAK = 0.89;
const DEFAULT_PITCH = 180;
/** 母音の音源の平均の大きさ。cutClip でそろえた値に合わせる。 */
const VOWEL_LEVEL = 0.16;
/** 自然に話したときの、母音ごとの大きさの差。 */
const VOWEL_GAINS: Record<Vowel, number> = { a: 1, i: 0.9, u: 0.85, e: 0.95, o: 1 };
/** 口が次の形へ動く時間(秒)。 */
const MOVE_SECONDS = 0.032;

/** ある瞬間の口の形と声の大きさ。間はなめらかにつなぐ。 */
interface Key {
  time: number;
  shape: Shape;
  source: Vowel;
  level: number;
}

interface PitchPoint {
  time: number;
  /** 声の平均の高さからの差(半音)。 */
  semitones: number;
}

/** 録音した子音を置く場所。 */
interface OnsetPart {
  start: number;
  onset: Onset;
  gain: number;
  /** この後に続く母音の口の形。 */
  next: Shape;
}

interface NoisePart {
  start: number;
  seconds: number;
  shape: Shape;
  gain: number;
}

/** 文章を、録音した声で読み上げた音にする。読める文字がなければ null。 */
export async function synthesize(voice: VoiceProfile, text: string, toneId: ToneId): Promise<Sound | null> {
  const { phrases } = parseKana(text);
  if (phrases.length === 0) return null;
  // 計算の前に、画面の「準備中」の表示を先に出す
  await new Promise((resolve) => setTimeout(resolve));

  const { sampleRate, features } = voice;
  const tone = TONES[toneId];
  const basePitch = features.pitchHz ?? DEFAULT_PITCH;
  const [a, i, u, e, o] = VOWELS.map((vowel) => createSource(voice.clips[vowel], sampleRate, basePitch, tone.formant));
  const sources: Record<Vowel, VowelSource> = { a, i, u, e, o };

  const score = new Score(sources, sampleRate, tone, voice);
  phrases.forEach((phrase, index) => score.addPhrase(phrase, phrases[index - 1]));

  const samples = new Float32Array(Math.ceil((score.time + END_SECONDS) * sampleRate));
  renderVoice(samples, sampleRate, score, sources, basePitch * tone.pitch);
  renderNoise(samples, sampleRate, score.noises);
  for (const { start, onset, gain } of score.onsets) {
    const from = Math.round(start * sampleRate);
    onset.breath.forEach((value, i) => {
      if (from + i < samples.length) samples[from + i] += value * gain;
    });
  }
  normalize(samples);
  return { sampleRate, samples };
}

/** 文章から、口の動き・声の高さ・息の音の予定表を作る。 */
class Score {
  readonly keys: Key[] = [];
  readonly pitches: PitchPoint[] = [];
  readonly noises: NoisePart[] = [];
  readonly onsets: OnsetPart[] = [];
  time = START_SECONDS;

  /** 同じ音が何度も出てくるので、一度作ったものを使い回す。 */
  private readonly onsetCache = new Map<string, Onset | null>();

  private readonly speed: number;
  private readonly pauseScale: number;
  private readonly accent: number;
  private readonly nasal: Shape;
  private readonly bar: Shape;
  /** 文の中で何番目のまとまりか。後ろほど声を下げる。 */
  private phraseInSentence = 0;

  constructor(
    private readonly sources: Record<Vowel, VowelSource>,
    private readonly sampleRate: number,
    private readonly tone: Tone,
    private readonly voice: VoiceProfile,
  ) {
    const { features } = voice;
    this.speed = clamp(tone.beat / 0.132, 0.8, 1.2);
    this.pauseScale = features.pauseSeconds > 0 ? clamp(features.pauseSeconds / 0.5, 0.7, 1.4) : 1;
    // 強弱をつけて録音した声ほど、抑揚も大きくする
    this.accent = 3.6 * tone.melody * clamp(features.dynamicsDb / 12, 0.75, 1.3);
    const low = sources.u.shape;
    this.nasal = filterShape(low, sampleRate, (f) => 0.015 + 0.98 / (1 + (f / 650) ** 4) + 0.04 * Math.exp(-(((f - 2300) / 500) ** 2)));
    this.bar = filterShape(low, sampleRate, (f) => 0.004 + 1 / (1 + (f / 380) ** 5));
  }

  addPhrase({ morae, accent, pause, ending }: Phrase, previous?: Phrase): void {
    const startsFresh = !previous || previous.pause > 0;
    if (!previous || previous.ending) this.phraseInSentence = 0;
    const { beat } = this.tone;
    const begin = this.time;

    morae.forEach((mora, index) => {
      const isLast = index === morae.length - 1;
      const before = index > 0 ? morae[index - 1] : startsFresh ? null : (previous?.morae.at(-1) ?? null);
      // 間の前は、最後の音を少し伸ばして話し終える
      let seconds = beat * (isLast && pause > 0 ? 1.45 : 1) * (1 + 0.05 * Math.sin((this.keys.length + index) * 2.1));
      if (isLast && ending === "question") seconds *= 1.2;
      this.addPitch(index, morae.length, accent, seconds);
      this.addMora(mora, before, morae[index + 1] ?? null, seconds, isLast && pause > 0);
      this.time += seconds;
    });

    if (ending === "question") {
      this.pitches.push({ time: this.time - beat * 0.9, semitones: (this.pitches.at(-1)?.semitones ?? 0) + 0.5 });
      this.pitches.push({ time: this.time, semitones: 6 * Math.max(0.6, this.tone.melody) });
    }
    if (pause > 0 || ending) {
      const last = this.keys.at(-1);
      if (last && last.level > 0) {
        this.push(this.time - 0.09 * this.speed, last.shape, last.source, last.level * 0.8);
        this.push(this.time + 0.02, last.shape, last.source, 0);
      }
    }
    if (ending === "exclamation") for (const key of this.keys) if (key.time >= begin) key.level *= 1.12;
    this.time += pause * beat * this.pauseScale;
    this.phraseInSentence++;
  }

  /** 2音目で上がり、アクセントの後で下がる。文の終わりへ向けて全体も下がっていく。 */
  private addPitch(index: number, count: number, accent: number, seconds: number): void {
    const position = index + 1;
    const high = accent === 1 ? position === 1 : position > 1 && (accent === 0 || position <= accent);
    const base = 0.8 - 1.1 * this.phraseInSentence - (2 * index) / Math.max(count, 5);
    const semitones = base + (high ? this.accent * 0.75 : index === 0 ? 0 : -this.accent * 0.3);
    this.pitches.push({ time: this.time + seconds * 0.6, semitones });
  }

  private addMora(mora: Mora, before: Mora | null, after: Mora | null, seconds: number, isFinal: boolean): void {
    const { time } = this;
    if (mora.kind === "stop") {
      this.close(time);
      return;
    }
    if (mora.kind === "nasal") {
      if (before) this.leave(time + 0.02);
      else this.push(time, this.nasal, "u", 0);
      this.push(time + MOVE_SECONDS, this.nasal, "u", 0.75);
      this.push(time + seconds - 0.02, this.nasal, "u", 0.7);
      return;
    }

    const { vowel, consonant, glide } = mora;
    const { shape } = this.sources[vowel];
    const level = VOWEL_GAINS[vowel];
    const voicelessNext = after?.kind === "sound" ? isVoiceless(after.consonant) : after?.kind === "stop";
    const whispered = (vowel === "i" || vowel === "u") && !glide && isVoiceless(consonant) &&
      (voicelessNext || (isFinal && consonant === "s" && before !== null)) && before?.kind !== "stop";

    let onset = time;
    const recorded = consonant ? this.addRecordedConsonant(mora, before, whispered) : null;
    if (recorded !== null) {
      if (whispered) return;
      onset = recorded;
    } else if (consonant && consonant !== "y" && consonant !== "w") {
      onset = this.addConsonant(mora, consonant, before, whispered ? seconds : 0);
      if (whispered) return;
    } else if (!before) {
      this.push(time, shape, vowel, 0);
    } else if (mora.held) {
      this.push(time + seconds * 0.5, shape, vowel, level * 0.95);
      return;
    } else {
      this.leave(time - 0.02);
    }

    // 「や」「きゃ」は「い」から、「わ」は「う」から、口を動かして母音へ移る
    const from: Vowel | null = glide || (consonant === "y" && recorded === null) ? "i" : consonant === "w" && recorded === null ? "u" : null;
    if (from) {
      const start = this.sources[from].shape;
      this.push(onset + 0.015, start, from, 0.62);
      this.push(onset + 0.05 * this.speed, start, from, 0.66);
      onset += 0.062 * this.speed;
    }
    if (recorded !== null && !from) this.push(onset, shape, vowel, level);
    this.push(onset + MOVE_SECONDS * this.speed, shape, vowel, level);
    this.push(Math.max(onset + MOVE_SECONDS * this.speed + 0.005, time + seconds - 0.03), shape, vowel, level * 0.92);
  }

  /** 録音した子音があれば置き、母音の音源へ引き継ぐ時刻を返す。なければ null。 */
  private addRecordedConsonant(mora: Extract<Mora, { kind: "sound" }>, before: Mora | null, whispered: boolean): number | null {
    const samples = this.voice.syllables?.[mora.kana];
    if (!samples || !mora.consonant) return null;
    const { consonant } = mora;
    const isGlide = consonant === "y" || consonant === "w";
    const vowel = mora.glide ? "i" : mora.vowel;
    const source = this.sources[vowel];
    const settle = isGlide ? 0.1 : mora.glide ? 0.012 : "nm".includes(consonant) ? 0.075 : "gdbzj".includes(consonant) ? 0.045 : consonant === "r" ? 0.055 : 0.035;
    const shape = isGlide ? null : CONSONANTS[consonant];
    const breathSeconds = !shape || shape.voice ? 0 : (whispered ? 0.11 : shape.closure === 0 ? 0.075 : shape.burst ? 0.035 : 0.055) * this.speed;
    const pitch = this.voice.features.pitchHz ?? DEFAULT_PITCH;
    const id = `${mora.kana}${mora.glide}${whispered}`;
    let onset = this.onsetCache.get(id);
    if (onset === undefined) {
      onset = createOnset(samples, this.sampleRate, pitch, this.tone.formant, settle, breathSeconds, source.level);
      this.onsetCache.set(id, onset);
    }
    if (!onset) return null;

    const { time } = this;
    let start = time;
    if (shape && before) {
      if (shape.voice) this.leave(time - 0.012);
      else this.close(time);
      if (shape.closure > 0 && shape.voice !== "nasal" && shape.voice !== "flap") start += shape.closure * this.speed;
    } else if (before) {
      this.leave(time - 0.012);
    }
    const last = this.keys.at(-1);
    if (last && last.level > 0) this.push(start + 0.004, shape?.voice === "bar" ? this.bar : last.shape, last.source, last.level * 0.4);
    this.onsets.push({ start, onset: whispered ? { ...onset, grains: [] } : onset, gain: VOWEL_GAINS[vowel], next: source.shape });
    if (whispered) {
      this.push(start + 0.006, source.shape, vowel, 0);
      return start;
    }
    const end = start + onset.end;
    this.push(end - 0.001, source.shape, vowel, 0);
    return end;
  }

  /** 子音を置き、母音が始まる時刻を返す。whisper は、母音まで息だけで話すときの長さ。 */
  private addConsonant(mora: Extract<Mora, { kind: "sound" }>, id: keyof typeof CONSONANTS, before: Mora | null, whisper: number): number {
    const consonant = CONSONANTS[id];
    const { time, speed } = this;
    const vowel = mora.glide ? "i" : mora.vowel;
    const mouth = this.sources[vowel].shape;
    const front = vowel === "i" || vowel === "e";
    const place = consonant.toward === "tongue" ? (front ? "i" : "u") : consonant.toward;
    const between = morph(mouth, this.sources[place].shape, 0.25);
    const closure = (before || consonant.voice ? consonant.closure : 0.01) * speed;

    if (consonant.voice) {
      const shape = consonant.voice === "nasal" ? this.nasal : consonant.voice === "bar" ? this.bar : between;
      const level = consonant.voice === "nasal" ? 0.7 : consonant.voice === "bar" ? 0.25 : 0.28;
      if (before) this.leave(time - 0.015);
      else this.push(time - 0.01, shape, vowel, 0);
      this.push(time + 0.012, shape, vowel, level);
      this.push(time + Math.max(0.014, closure - 0.004), shape, vowel, level);
    } else if (before) {
      // 「っ」の後の「さ」行は、息を出したまま待つ
      this.close(time);
      if (before.kind === "stop" && consonant.closure === 0 && consonant.breath) {
        this.addBreath(consonant.breath, time - this.tone.beat * 0.75, this.tone.beat * 0.8, mouth);
      }
    }

    let onset = time + closure;
    if (consonant.burst) {
      this.addBreath(consonant.burst, onset, consonant.burst.seconds, mouth);
      onset += consonant.burst.seconds;
    }
    if (consonant.breath) {
      const seconds = whisper > 0 ? Math.max(0.03, time + whisper - onset) : consonant.breath.seconds * speed;
      this.addBreath(consonant.breath, onset - 0.004, seconds + 0.012, mouth);
      onset += seconds;
    }
    if (whisper === 0) {
      if (!consonant.voice) this.push(onset - 0.006, between, vowel, 0);
      this.push(onset + 0.008, between, vowel, VOWEL_GAINS[vowel] * 0.65);
    }
    return onset;
  }

  private addBreath({ shape, gain }: Breath, start: number, seconds: number, mouth: Shape): void {
    // 息は喉の奥の響きが弱いので、口の形で出すときも低い音を抑える
    const target = shape === "mouth"
      ? filterShape(mouth, this.sampleRate, (f) => f / (f + 900))
      : filterShape(new Float64Array(mouth.length).fill(1), this.sampleRate, shape);
    this.noises.push({ start, seconds, shape: target, gain });
  }

  /** 前の音を time まで続ける。 */
  private leave(time: number): void {
    const last = this.keys.at(-1);
    if (last && last.level > 0) this.push(time, last.shape, last.source, last.level);
  }

  /** 前の音を time で止める。 */
  private close(time: number): void {
    const last = this.keys.at(-1);
    if (!last || last.level === 0) return;
    this.push(time - 0.022, last.shape, last.source, last.level * 0.9);
    this.push(time + 0.006, last.shape, last.source, 0);
  }

  private push(time: number, shape: Shape, source: Vowel, level: number): void {
    const previous = this.keys.at(-1)?.time ?? 0;
    this.keys.push({ time: Math.max(time, previous + 0.001), shape, source, level });
  }
}

/** 声の波を、予定の高さの間隔で並べる。 */
function renderVoice(output: Float32Array, sampleRate: number, score: Score, sources: Record<Vowel, VowelSource>, pitch: number): void {
  const { keys, onsets } = score;
  let part = 0;
  const random = createRandom(11);
  const steps: Partial<Record<Vowel, number>> = {};
  let next = 0;
  let time = keys[0]?.time ?? 0;
  while (next < keys.length) {
    while (next < keys.length && keys[next].time <= time) next++;
    if (next === 0 || next >= keys.length) break;
    const frequencyAt = () => {
      // 人の声はいつも少し揺れているので、高さにゆっくりした揺れと、わずかな乱れを足す
      const drift = 0.18 * Math.sin(time * 9.1) + 0.12 * Math.sin(time * 23.7 + 1) + 0.12 * (random() - 0.5);
      return pitch * 2 ** ((pitchAt(score.pitches, time) + drift) / 12);
    };

    while (part < onsets.length && time >= onsets[part].start + onsets[part].onset.end) part++;
    const current = onsets[part];
    const voiced = current?.onset.grains;
    if (voiced?.length && time >= current.start + voiced[0].time) {
      // 録音した子音は、もとの速さのまま高さだけを変え、最後に母音の音源の声へ寄せる
      const at = time - current.start;
      const grain = voiced.reduce((best, item) => (Math.abs(item.time - at) < Math.abs(best.time - at) ? item : best));
      const blend = clamp(1 - (current.onset.end - at) / 0.05, 0, 1);
      const shape = morph(current.onset.shape, current.next, blend);
      addGrain(output, time * sampleRate, grain.wave, current.onset.shape, shape, current.gain);
      time += 1 / frequencyAt();
      continue;
    }

    const [from, to] = [keys[next - 1], keys[next]];
    const progress = (time - from.time) / (to.time - from.time);
    const level = from.level + (to.level - from.level) * progress;
    if (level <= 0.001) {
      time += 0.002;
      continue;
    }
    const eased = progress * progress * (3 - 2 * progress);
    // 声が始まる・終わるだけのときは、口の形を途中で変えない
    const shape = from.level === 0 ? to.shape : to.level === 0 ? from.shape : morph(from.shape, to.shape, eased);
    const vowel = from.level === 0 || (to.level > 0 && eased > 0.5) ? to.source : from.source;
    const { grains, shape: base } = sources[vowel];
    const step = steps[vowel] ?? 0;
    steps[vowel] = step + 1;
    // 録音の波を順に使い、端まで来たら折り返す
    const cycle = Math.max(1, grains.length * 2 - 2);
    const at = step % cycle;
    const grain = grains[at < grains.length ? at : cycle - at];
    addGrain(output, time * sampleRate, grain, base, shape, level * (1 + 0.06 * (random() - 0.5)));
    time += 1 / frequencyAt();
  }
}

/** 点と点の間を、丸みのある線でつないだ高さ。 */
function pitchAt(points: PitchPoint[], time: number): number {
  const next = points.findIndex((point) => point.time > time);
  if (next === 0) return points[0].semitones;
  if (next < 0) return points.at(-1)?.semitones ?? 0;
  const [from, to] = [points[next - 1], points[next]];
  const progress = (time - from.time) / (to.time - from.time);
  return from.semitones + (to.semitones - from.semitones) * (0.5 - 0.5 * Math.cos(Math.PI * progress));
}

/** 息や破裂の音。毎回同じ音になるよう、決まった順番の乱数で作る。 */
function renderNoise(output: Float32Array, sampleRate: number, noises: NoisePart[]): void {
  const random = createRandom(7);
  for (const { start, seconds, shape, gain } of noises) {
    const wave = new Float32Array(Math.ceil(seconds * sampleRate) + FFT_SIZE);
    const hop = 256;
    for (let at = FFT_SIZE / 2 - hop; at < wave.length - FFT_SIZE / 2 + hop; at += hop) {
      const grain = new Float64Array(FFT_SIZE);
      for (let i = -hop; i < hop; i++) grain[FFT_SIZE / 2 + i] = (random() * 2 - 1) * Math.cos((Math.PI * i) / (2 * hop));
      addGrain(wave, at, grain, null, shape, 1);
    }
    const body = wave.subarray(FFT_SIZE / 2, wave.length - FFT_SIZE / 2);
    const level = Math.sqrt(body.reduce((sum, value) => sum + value ** 2, 0) / body.length) || 1;
    const attack = Math.min(seconds * 0.35, 0.03) * sampleRate;
    const release = Math.min(seconds * 0.5, 0.03) * sampleRate;
    const from = Math.round(start * sampleRate);
    for (let i = 0; i < body.length; i++) {
      const at = from + i;
      if (at < 0 || at >= output.length) continue;
      output[at] += (body[i] / level) * gain * VOWEL_LEVEL * Math.min(1, i / attack, (body.length - i) / release);
    }
  }
}

function createRandom(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

function normalize(samples: Float32Array): void {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  if (peak === 0) return;
  for (let i = 0; i < samples.length; i++) samples[i] *= OUTPUT_PEAK / peak;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
