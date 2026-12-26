import { TONES } from "../config/tones";
import { VOWELS, type Sound, type ToneId, type Vowel, type VoiceProfile } from "../types";
import { parseKana, type Consonant, type Mora } from "./kana";

/**
 * 子音の作り方。録音から取るのは母音だけなので、子音は短い雑音や、こもった母音で表す。
 * noise = 息や破裂の音、muffle = 口を閉じた音から母音へ開く動き。
 */
interface ConsonantShape {
  /** 母音が始まるまでの長さ(秒)。 */
  lead: number;
  noise?: { frequency: number; q: number; seconds: number; gain: number };
  muffle?: { frequency: number; seconds: number };
}

const CONSONANTS: Record<Consonant, ConsonantShape> = {
  k: { lead: 0.022, noise: { frequency: 2200, q: 1.6, seconds: 0.022, gain: 0.5 } },
  s: { lead: 0.05, noise: { frequency: 7000, q: 1.2, seconds: 0.065, gain: 0.32 } },
  sh: { lead: 0.05, noise: { frequency: 3600, q: 1.5, seconds: 0.065, gain: 0.36 } },
  t: { lead: 0.014, noise: { frequency: 4200, q: 1, seconds: 0.014, gain: 0.55 } },
  ch: { lead: 0.034, noise: { frequency: 3800, q: 1.4, seconds: 0.042, gain: 0.45 } },
  ts: { lead: 0.034, noise: { frequency: 6200, q: 1.2, seconds: 0.042, gain: 0.42 } },
  h: { lead: 0.035, noise: { frequency: 1500, q: 0.6, seconds: 0.055, gain: 0.24 } },
  f: { lead: 0.035, noise: { frequency: 1000, q: 0.6, seconds: 0.05, gain: 0.24 } },
  p: { lead: 0.012, noise: { frequency: 900, q: 0.8, seconds: 0.014, gain: 0.7 } },
  z: { lead: 0.012, noise: { frequency: 6000, q: 1.2, seconds: 0.04, gain: 0.2 }, muffle: { frequency: 500, seconds: 0.04 } },
  j: { lead: 0.012, noise: { frequency: 3400, q: 1.4, seconds: 0.04, gain: 0.24 }, muffle: { frequency: 500, seconds: 0.04 } },
  d: { lead: 0, noise: { frequency: 3600, q: 1, seconds: 0.01, gain: 0.3 }, muffle: { frequency: 420, seconds: 0.026 } },
  g: { lead: 0, noise: { frequency: 1800, q: 1.4, seconds: 0.014, gain: 0.3 }, muffle: { frequency: 420, seconds: 0.028 } },
  b: { lead: 0, noise: { frequency: 700, q: 0.8, seconds: 0.01, gain: 0.35 }, muffle: { frequency: 320, seconds: 0.028 } },
  n: { lead: 0, muffle: { frequency: 420, seconds: 0.05 } },
  m: { lead: 0, muffle: { frequency: 280, seconds: 0.055 } },
  r: { lead: 0, muffle: { frequency: 800, seconds: 0.022 } },
  y: { lead: 0 },
  w: { lead: 0 },
};

const OPEN_FREQUENCY = 16000;
const GLIDE_SECONDS = 0.04;
const START_SECONDS = 0.05;
const END_SECONDS = 0.25;
const OUTPUT_PEAK = 0.89;

interface Note {
  mora: Exclude<Mora, { kind: "rest" }>;
  time: number;
  /** 声の高さと大きさの倍率。 */
  pitch: number;
  gain: number;
}

/** 文章を、ボイスのあいうえお音源で読み上げた音にする。読める文字がなければ null。 */
export async function synthesize(voice: VoiceProfile, text: string, toneId: ToneId): Promise<Sound | null> {
  const tone = TONES[toneId];
  const { notes, duration } = arrange(parseKana(text).morae, voice, toneId);
  if (notes.length === 0) return null;

  const { sampleRate } = voice;
  const context = new OfflineAudioContext(1, Math.ceil(duration * sampleRate), sampleRate);
  const output = context.createBiquadFilter();
  output.type = "lowpass";
  output.frequency.value = tone.brightness;
  output.connect(context.destination);

  const [a, i, u, e, o] = VOWELS.map((vowel) => {
    const { samples } = voice.clips[vowel];
    const buffer = context.createBuffer(1, Math.max(1, samples.length), sampleRate);
    buffer.getChannelData(0).set(samples);
    return buffer;
  });
  const buffers: Record<Vowel, AudioBuffer> = { a, i, u, e, o };
  const noise = createNoise(context);

  const playVowel = (vowel: Vowel, note: Note, start: number, length: number, muffle?: ConsonantShape["muffle"]) => {
    const buffer = buffers[vowel];
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = note.pitch * pitchCorrection(voice, vowel);
    const seconds = Math.min(length, buffer.duration / source.playbackRate.value);
    const envelope = context.createGain();
    const release = Math.min(0.035, seconds * 0.4);
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(note.gain, start + 0.006);
    envelope.gain.setValueAtTime(note.gain, start + seconds - release);
    envelope.gain.linearRampToValueAtTime(0, start + seconds);
    if (muffle) {
      const mouth = context.createBiquadFilter();
      mouth.type = "lowpass";
      mouth.frequency.setValueAtTime(muffle.frequency, start);
      mouth.frequency.setValueAtTime(muffle.frequency, start + muffle.seconds * 0.6);
      mouth.frequency.exponentialRampToValueAtTime(OPEN_FREQUENCY, start + muffle.seconds);
      source.connect(mouth).connect(envelope).connect(output);
    } else {
      source.connect(envelope).connect(output);
    }
    source.start(start);
    source.stop(start + seconds);
  };

  const playNoise = (shape: NonNullable<ConsonantShape["noise"]>, note: Note) => {
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = shape.frequency;
    filter.Q.value = shape.q;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, note.time);
    envelope.gain.linearRampToValueAtTime(shape.gain * note.gain, note.time + Math.min(0.012, shape.seconds * 0.3));
    envelope.gain.linearRampToValueAtTime(0, note.time + shape.seconds);
    source.connect(filter).connect(envelope).connect(output);
    source.start(note.time, (note.time * 0.37) % 0.5);
    source.stop(note.time + shape.seconds);
  };

  for (const note of notes) {
    const { mora, time } = note;
    // 次の音へ少し重ねて、つながりをなめらかにする
    const length = tone.beat * 1.2;
    if (mora.kind === "nasal") {
      playVowel("u", { ...note, gain: note.gain * 1.5 }, time, length, { frequency: 380, seconds: length * 4 });
      continue;
    }
    const shape = mora.consonant ? CONSONANTS[mora.consonant] : null;
    if (shape?.noise) playNoise(shape.noise, note);
    let start = time + (shape?.lead ?? 0);
    // 「や」「きゃ」は「い」から、「わ」は「う」から、すばやく母音へ移る
    const glide = mora.glide || mora.consonant === "y" ? "i" : mora.consonant === "w" ? "u" : null;
    if (glide) {
      playVowel(glide, { ...note, gain: note.gain * 0.8 }, start, GLIDE_SECONDS + 0.02, shape?.muffle);
      start += GLIDE_SECONDS;
    }
    playVowel(mora.vowel, note, start, time + length - start, glide ? undefined : shape?.muffle);
  }

  const samples = (await context.startRendering()).getChannelData(0);
  normalize(samples);
  return { sampleRate, samples };
}

/** 1音ずつの時刻・高さ・大きさを決める。間の長さと強弱には、録音した声の特徴を反映する。 */
function arrange(morae: Mora[], voice: VoiceProfile, toneId: ToneId): { notes: Note[]; duration: number } {
  const tone = TONES[toneId];
  const { pauseSeconds, dynamicsDb } = voice.features;
  const pauseScale = pauseSeconds > 0 ? clamp(pauseSeconds / 0.45, 0.7, 1.5) : 1;
  const accent = clamp(dynamicsDb / 12, 0.4, 1.6) * 0.16;

  const notes: Note[] = [];
  let phrase: Note[] = [];
  let time = START_SECONDS;

  // 文ごとに、出だしを少し高く、終わりへ向けて下げる
  const finishPhrase = (ending: "question" | "exclamation" | "other") => {
    phrase.forEach((note, index) => {
      const progress = phrase.length > 1 ? index / (phrase.length - 1) : 0;
      const rise = index === 0 ? -0.02 : index === 1 ? 0.05 : 0;
      const wobble = 0.035 * Math.sin((notes.length + index) * 2.4);
      note.pitch = tone.pitch * (1 + tone.melody * (0.05 - 0.11 * progress + rise + wobble));
      note.gain = 1 + accent * tone.melody * Math.sin((notes.length + index) * 1.7) - 0.2 * progress;
      const fromEnd = phrase.length - 1 - index;
      if (ending === "question" && fromEnd < 2) note.pitch *= fromEnd === 0 ? 1.32 : 1.12;
      if (ending === "exclamation") note.gain *= 1.2;
    });
    notes.push(...phrase);
    phrase = [];
  };

  for (const mora of morae) {
    if (mora.kind === "rest") {
      if (mora.ending) finishPhrase(mora.ending);
      time += tone.beat * mora.beats * (mora.beats > 1 ? pauseScale : 1);
      continue;
    }
    phrase.push({ mora, time, pitch: 1, gain: 1 });
    time += tone.beat;
  }
  finishPhrase("other");
  const last = notes.at(-1);
  return { notes, duration: (last ? last.time + tone.beat * 1.2 : 0) + END_SECONDS };
}

/** 5つの音は録音したときの高さが違うので、声の平均の高さへそろえる。 */
function pitchCorrection({ clips, features }: VoiceProfile, vowel: Vowel): number {
  const { pitchHz } = clips[vowel];
  return pitchHz && features.pitchHz ? clamp(features.pitchHz / pitchHz, 0.7, 1.4) : 1;
}

/** 毎回同じ音になるよう、決まった順番の乱数で作る。 */
function createNoise(context: OfflineAudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = buffer.getChannelData(0);
  let state = 7;
  for (let i = 0; i < data.length; i++) {
    state = (state * 16807) % 2147483647;
    data[i] = (state / 2147483647) * 2 - 1;
  }
  return buffer;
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
