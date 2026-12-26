import { useCallback, useEffect, useRef, useState } from "react";
import { stop } from "../audio/player";
import { RecorderError, startRecorder, type Recorder, type RecorderErrorReason } from "../audio/recorder";
import { MAX_RECORDING_SECONDS } from "../config/limits";
import type { Sound } from "../types";

const ERROR_MESSAGES: Record<RecorderErrorReason, string> = {
  denied: "マイクを使えません。ブラウザの設定で、このサイトのマイクを許可してください。",
  "no-microphone": "マイクが見つかりません。",
  unsupported: "このブラウザでは録音できません。SafariかChromeで、https のページを開いてください。",
  failed: "録音できませんでした。もう一度お試しください。",
};
/** これより小さい音しか録れていなければ、録り直しをすすめる。 */
const QUIET_PEAK = 0.012;
const MIN_SECONDS = 1;

export interface Recording {
  state: "idle" | "starting" | "recording" | "finishing";
  seconds: number;
  /** 録音中だけある、いまの音量。 */
  level?: () => number;
  error: string | null;
  start: () => Promise<void>;
  finish: () => Promise<void>;
}

/** マイクの録音。画面を離れたらマイクを放し、上限の長さか、別のアプリへ移ったところで止める。 */
export function useRecording(onRecorded: (sound: Sound) => void, onStart?: () => void): Recording {
  const [state, setState] = useState<Recording["state"]>("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const mounted = useRef(true);
  const callbacks = useRef({ onRecorded, onStart });
  useEffect(() => {
    callbacks.current = { onRecorded, onStart };
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      recorderRef.current?.cancel();
      recorderRef.current = null;
      stop();
    };
  }, []);

  const start = async () => {
    stop();
    setError(null);
    setState("starting");
    try {
      const recorder = await startRecorder();
      // 許可を待つ間に別の画面へ移っていたら、マイクをすぐ放す
      if (!mounted.current) {
        recorder.cancel();
        return;
      }
      recorderRef.current = recorder;
      callbacks.current.onStart?.();
      setSeconds(0);
      setState("recording");
    } catch (reason) {
      setError(ERROR_MESSAGES[reason instanceof RecorderError ? reason.reason : "failed"]);
      setState("idle");
    }
  };

  const finish = useCallback(async () => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    setState("finishing");
    try {
      const sound = await recorder.finish();
      if (!mounted.current) return;
      const peak = sound.samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
      if (sound.samples.length < sound.sampleRate * MIN_SECONDS) setError("録音が短すぎます。もう一度お試しください。");
      else if (peak < QUIET_PEAK) setError("声が聞こえませんでした。マイクに近づいて、もう一度お試しください。");
      else callbacks.current.onRecorded(sound);
    } catch {
      setError(ERROR_MESSAGES.failed);
    } finally {
      setState("idle");
    }
  }, []);

  useEffect(() => {
    if (state !== "recording") return;
    const startedAt = performance.now();
    const timer = setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) void finish();
    }, 200);
    const finishWhenHidden = () => document.hidden && void finish();
    document.addEventListener("visibilitychange", finishWhenHidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", finishWhenHidden);
    };
  }, [state, finish]);

  return { state, seconds, level: state === "recording" ? recorderRef.current?.level : undefined, error, start, finish };
}
