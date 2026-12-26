import type { Sound } from "../types";

/** iPhoneの消音スイッチや、録音後の音量に関わる設定。対応するSafariにだけある。 */
type AudioSessionType = "playback" | "play-and-record";
type NavigatorWithAudioSession = Navigator & { audioSession?: { type: AudioSessionType } };

let context: AudioContext | null = null;
let current: { source: AudioBufferSourceNode; onEnd: () => void } | null = null;

export function setAudioSession(type: AudioSessionType): void {
  const session = (navigator as NavigatorWithAudioSession).audioSession;
  if (session) session.type = type;
}

/** 音を出す準備。iPhoneではタップの処理の中で直接呼ばないと、あとから音が出ない。 */
export function unlockAudio(): AudioContext {
  context ??= new AudioContext();
  if (context.state !== "running") context.resume().catch(() => undefined);
  return context;
}

/** 前の音を止めてから鳴らす。最後まで鳴ったとき・止められたときに onEnd を1回呼ぶ。 */
export function play({ samples, sampleRate }: Sound, onEnd: () => void = () => undefined): void {
  stop();
  const output = unlockAudio();
  const buffer = output.createBuffer(1, Math.max(1, samples.length), sampleRate);
  buffer.getChannelData(0).set(samples);
  const source = output.createBufferSource();
  source.buffer = buffer;
  source.connect(output.destination);
  const playing = { source, onEnd };
  source.onended = () => {
    if (current !== playing) return;
    current = null;
    onEnd();
  };
  current = playing;
  source.start();
}

export function stop(): void {
  const playing = current;
  if (!playing) return;
  current = null;
  playing.source.stop();
  playing.onEnd();
}
