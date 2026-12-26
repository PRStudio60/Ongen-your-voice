import { useCallback, useEffect, useRef, useState } from "react";
import { play, stop } from "../audio/player";
import { RecorderError, startRecorder, type Recorder, type RecorderErrorReason } from "../audio/recorder";
import { MAX_RECORDING_SECONDS } from "../config/limits";
import { RECORDING_SCRIPT } from "../config/script";
import type { Sound } from "../types";
import { LevelMeter } from "./LevelMeter";
import { Waveform } from "./Waveform";

type RecordState = "idle" | "starting" | "recording" | "finishing";

const ERROR_MESSAGES: Record<RecorderErrorReason, string> = {
  denied: "マイクを使えません。ブラウザの設定で、このサイトのマイクを許可してください。",
  "no-microphone": "マイクが見つかりません。",
  unsupported: "このブラウザでは録音できません。SafariかChromeで、https のページを開いてください。",
  failed: "録音できませんでした。もう一度お試しください。",
};
/** これより小さい音しか録れていなければ、録り直しをすすめる。 */
const QUIET_PEAK = 0.012;
const MIN_SECONDS = 1;

interface RecordScreenProps {
  recording: Sound | null;
  onRecorded: (recording: Sound | null) => void;
  onNext: () => void;
}

export function RecordScreen({ recording, onRecorded, onNext }: RecordScreenProps) {
  const [state, setState] = useState<RecordState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<Recorder | null>(null);
  const mounted = useRef(true);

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
      onRecorded(null);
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
      else onRecorded(sound);
    } catch {
      setError(ERROR_MESSAGES.failed);
    } finally {
      setState("idle");
    }
  }, [onRecorded]);

  useEffect(() => {
    if (state !== "recording") return;
    const startedAt = performance.now();
    const timer = setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORDING_SECONDS) void finish();
    }, 200);
    // 別のアプリへ移ると録音が途切れるため、そこまでで止める
    const finishWhenHidden = () => document.hidden && void finish();
    document.addEventListener("visibilitychange", finishWhenHidden);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", finishWhenHidden);
    };
  }, [state, finish]);

  const togglePlay = () => {
    if (playing) {
      stop();
    } else if (recording) {
      play(recording, () => setPlaying(false));
      setPlaying(true);
    }
  };

  const isRecording = state === "recording";
  return (
    <section className="screen">
      <ol className="script" aria-label="読む文章">
        {RECORDING_SCRIPT.map(({ hint, text }) => (
          <li key={text}>
            <span className="hint">{hint}</span>
            <span className="script-text">{text}</span>
          </li>
        ))}
      </ol>

      <div className="stage">
        {recording && !isRecording ? (
          <Waveform sound={recording} label="録音した声の波形" className="waveform-large" />
        ) : (
          <LevelMeter level={isRecording ? recorderRef.current?.level : undefined} />
        )}
        <p className="time" role="timer">
          {(isRecording ? seconds : recording ? recording.samples.length / recording.sampleRate : 0).toFixed(1)}秒
          <span> / {MAX_RECORDING_SECONDS}秒まで</span>
        </p>
      </div>

      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}

      <div className="actions">
        {recording && !isRecording ? (
          <>
            <button type="button" className="button primary" onClick={onNext}>
              この声で音源をつくる
            </button>
            <div className="pair">
              <button type="button" className="button" onClick={togglePlay}>
                {playing ? "止める" : "聞き直す"}
              </button>
              <button type="button" className="button" onClick={start} disabled={state !== "idle"}>
                録り直す
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            className={`record ${isRecording ? "is-recording" : ""}`}
            onClick={isRecording ? finish : start}
            disabled={state === "starting" || state === "finishing"}
          >
            <span className="record-mark" aria-hidden="true" />
            {isRecording ? "録音を終える" : state === "finishing" ? "読み込み中" : "録音する"}
          </button>
        )}
      </div>
    </section>
  );
}
