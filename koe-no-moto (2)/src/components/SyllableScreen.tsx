import { useState } from "react";
import { play } from "../audio/player";
import { cutSyllables } from "../audio/syllables";
import { isRowRecorded, SYLLABLE_ROWS } from "../config/syllables";
import type { Sound, VoiceProfile } from "../types";
import { LevelMeter } from "./LevelMeter";
import { RecordButton } from "./RecordButton";
import { useRecording } from "./useRecording";

interface SyllableScreenProps {
  voice: VoiceProfile;
  /** 保存できたら true。 */
  onSave: (voice: VoiceProfile) => Promise<boolean>;
  onClose: () => void;
}

/** 「か」「さ」などの子音を、1行ずつ追加で録音する画面。途中でやめても、録音した行だけ使える。 */
export function SyllableScreen({ voice, onSave, onClose }: SyllableScreenProps) {
  const { syllables } = voice;
  const isDone = (item: string) => isRowRecorded(item, syllables);
  const [row, setRow] = useState(() => SYLLABLE_ROWS.find((item) => !isDone(item)) ?? SYLLABLE_ROWS[0]);
  const [notice, setNotice] = useState<string | null>(null);

  const handleRecorded = async (sound: Sound) => {
    const cut = cutSyllables(sound, row);
    if (!cut) {
      setNotice(`${row.length}つの音に分けられませんでした。1音ずつ、間をあけて読んでください。`);
      return;
    }
    if (!(await onSave({ ...voice, syllables: { ...syllables, ...cut }, updatedAt: new Date().toISOString() }))) return;
    const index = SYLLABLE_ROWS.indexOf(row);
    const others = [...SYLLABLE_ROWS.slice(index + 1), ...SYLLABLE_ROWS.slice(0, index)];
    setRow(others.find((item) => !isDone(item)) ?? row);
  };
  const recorder = useRecording(handleRecorded, () => setNotice(null));
  const message = recorder.error ?? notice;
  const allDone = SYLLABLE_ROWS.every(isDone);

  const listen = () => {
    const parts = [...row].map((kana) => syllables?.[kana] ?? new Float32Array(0));
    const samples = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
    parts.reduce((at, part) => (samples.set(part, at), at + part.length), 0);
    play({ sampleRate: voice.sampleRate, samples });
  };

  return (
    <section className="screen">
      <div className="rows" role="group" aria-label="録音する行">
        {SYLLABLE_ROWS.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={item === row}
            aria-label={`${item[0]}行${isDone(item) ? "（録音済み）" : ""}`}
            className={isDone(item) ? "is-done" : ""}
            disabled={recorder.state !== "idle"}
            onClick={() => {
              setNotice(null);
              setRow(item);
            }}
          >
            {item[0]}
          </button>
        ))}
      </div>

      <div>
        <p className="hint">{allDone ? "すべて録音しました" : "1音ずつ、間をあけて、短く"}</p>
        <p className="row-text">{[...row].join("　")}</p>
      </div>

      <div className="stage">
        <LevelMeter level={recorder.level} />
      </div>

      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}

      <div className="actions">
        <RecordButton {...recorder} />
        <div className="pair">
          <button type="button" className="button" onClick={listen} disabled={!isDone(row) || recorder.state !== "idle"}>
            聞き直す
          </button>
          <button type="button" className="button" onClick={onClose}>
            会話へ戻る
          </button>
        </div>
      </div>
    </section>
  );
}
