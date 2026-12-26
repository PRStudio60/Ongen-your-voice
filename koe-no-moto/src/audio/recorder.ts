import type { Sound } from "../types";
import { setAudioSession, unlockAudio } from "./player";

/** アプリの中で扱う音声の細かさ。読み込むときに、どの端末の録音もこれにそろえる。 */
const SAMPLE_RATE = 44100;

export type RecorderErrorReason = "unsupported" | "denied" | "no-microphone" | "failed";

export class RecorderError extends Error {
  constructor(readonly reason: RecorderErrorReason) {
    super(reason);
  }
}

export interface Recorder {
  /** 今の音量(0〜1)。 */
  level: () => number;
  /** 録音を終え、マイクを放して、録れた音を返す。 */
  finish: () => Promise<Sound>;
  /** 録れた音を捨てて、マイクを放す。 */
  cancel: () => void;
}

export async function startRecorder(): Promise<Recorder> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    throw new RecorderError("unsupported");
  }
  const context = unlockAudio();
  setAudioSession("play-and-record");
  let stream: MediaStream;
  try {
    // 声の強弱をそのまま調べたいので、通話向けの自動補正は切る
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (error) {
    setAudioSession("playback");
    throw new RecorderError(toReason(error));
  }

  const input = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  input.connect(analyser);
  const release = () => {
    input.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    setAudioSession("playback");
  };

  try {
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    const stopped = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start();

    const window = new Float32Array(analyser.fftSize);
    return {
      level: () => {
        analyser.getFloatTimeDomainData(window);
        return Math.sqrt(window.reduce((sum, value) => sum + value ** 2, 0) / window.length);
      },
      finish: async () => {
        if (recorder.state !== "inactive") recorder.stop();
        await stopped;
        release();
        return decode(new Blob(chunks, { type: recorder.mimeType }));
      },
      cancel: () => {
        if (recorder.state !== "inactive") recorder.stop();
        release();
      },
    };
  } catch {
    release();
    throw new RecorderError("failed");
  }
}

async function decode(blob: Blob): Promise<Sound> {
  try {
    const decoder = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    const buffer = await decoder.decodeAudioData(await blob.arrayBuffer());
    const samples = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      buffer.getChannelData(channel).forEach((value, i) => (samples[i] += value / buffer.numberOfChannels));
    }
    return { sampleRate: buffer.sampleRate, samples };
  } catch {
    throw new RecorderError("failed");
  }
}

function toReason(error: unknown): RecorderErrorReason {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError") return "no-microphone";
  return "failed";
}
