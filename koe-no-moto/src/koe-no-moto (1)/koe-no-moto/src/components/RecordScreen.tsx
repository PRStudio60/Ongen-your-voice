import { useState } from "react";
import { play, stop } from "../audio/player";
import { MAX_RECORDING_SECONDS } from "../config/limits";
import { RECORDING_SCRIPT } from "../config/script";
import type { Sound } from "../types";
import { LevelMeter } from "./LevelMeter";
import { RecordButton } from "./RecordButton";
import { useRecording } from "./useRecording";
import { Waveform } from "./Waveform";

interface RecordScreenProps {
  recording: Sound | null;
  onRecorded: (recording: Sound | null) => void;
  onNext: () => void;
}

export function RecordScreen({ recording, onRecorded, onNext }: RecordScreenProps) {
  const [playing, setPlaying] = useState(false);
  const recorder = useRecording(onRecorded, () => onRecorded(null));
  const isRecording = recorder.state === "recording";

  const togglePlay = () => {
    if (playing) {
      stop();
    } else if (recording) {
      play(recording, () => setPlaying(false));
      setPlaying(true);
    }
  };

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
          <LevelMeter level={recorder.level} />
        )}
        <p className="time" role="timer">
          {(isRecording ? recorder.seconds : recording ? recording.samples.length / recording.sampleRate : 0).toFixed(1)}秒
          <span> / {MAX_RECORDING_SECONDS}秒まで</span>
        </p>
      </div>

      {recorder.error && (
        <p className="notice" role="alert">
          {recorder.error}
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
              <button type="button" className="button" onClick={recorder.start} disabled={recorder.state !== "idle"}>
                録り直す
              </button>
            </div>
          </>
        ) : (
          <RecordButton {...recorder} />
        )}
      </div>
    </section>
  );
}
