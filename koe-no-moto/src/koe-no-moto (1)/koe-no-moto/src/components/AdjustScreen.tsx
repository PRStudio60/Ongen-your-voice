import { useEffect, useMemo, useState } from "react";
import { clipWithin, MAX_CLIP_SECONDS, MIN_CLIP_SECONDS, type Analysis } from "../audio/analyze";
import { cutClip } from "../audio/clips";
import { play, stop } from "../audio/player";
import { MAX_VOICE_NAME_LENGTH } from "../config/limits";
import { VOWEL_LABELS, VOWELS, type ClipRange, type ClipRanges, type Sound, type Vowel } from "../types";
import { Waveform } from "./Waveform";

/** 細かい波形で、選んだ区間の前後に見せる長さ(秒)。 */
const MARGIN_SECONDS = 0.25;
const NUDGE_SECONDS = 0.02;

interface AdjustScreenProps {
  recording: Sound;
  analysis: Analysis;
  ranges: ClipRanges;
  name: string;
  isEditing: boolean;
  saving: boolean;
  onRangesChange: (ranges: ClipRanges) => void;
  onNameChange: (name: string) => void;
  onSave: () => void;
}

export function AdjustScreen({
  recording,
  analysis,
  ranges,
  name,
  isEditing,
  saving,
  onRangesChange,
  onNameChange,
  onSave,
}: AdjustScreenProps) {
  const [vowel, setVowel] = useState<Vowel>("a");
  const range = ranges[vowel];
  const duration = recording.samples.length / recording.sampleRate;
  const { features, segments, vowelsFound } = analysis;

  useEffect(() => stop, []);

  const marks = useMemo(
    () => VOWELS.map((id) => ({ ...ranges[id], label: VOWEL_LABELS[id], selected: id === vowel })),
    [ranges, vowel],
  );
  const selectedMark = useMemo(() => marks.filter(({ selected }) => selected), [marks]);
  const closeView = useMemo(
    () => ({
      start: Math.max(0, range.start - MARGIN_SECONDS),
      end: Math.min(duration, range.start + MAX_CLIP_SECONDS + MARGIN_SECONDS),
    }),
    [range.start, duration],
  );

  const listen = (target: ClipRange) => {
    play({ sampleRate: recording.sampleRate, samples: cutClip(recording, target).samples });
  };
  const change = (start: number, length: number) => {
    const safeLength = Math.min(MAX_CLIP_SECONDS, Math.max(MIN_CLIP_SECONDS, length), duration);
    const safeStart = Math.min(duration - safeLength, Math.max(0, start));
    onRangesChange({ ...ranges, [vowel]: { start: safeStart, end: safeStart + safeLength } });
  };
  /** 波形の声の部分を押したらその声へ、何もないところならその位置へ合わせる。 */
  const pick = (seconds: number) => {
    const segment = segments.find(({ start, end }) => seconds >= start - 0.05 && seconds <= end + 0.05);
    const isLong = segment && segment.end - segment.start > 1;
    const next = segment && !isLong ? clipWithin(segment) : { start: seconds, end: seconds + range.end - range.start };
    change(next.start, next.end - next.start);
  };
  const select = (id: Vowel) => {
    setVowel(id);
    listen(ranges[id]);
  };

  const length = range.end - range.start;
  return (
    <section className="screen">
      <dl className="features">
        <Feature label="声の高さ" value={features.pitchHz === null ? "—" : String(Math.round(features.pitchHz))} unit="Hz" />
        <Feature label="音量" value={String(Math.round(features.volumeDb))} unit="dB" />
        <Feature label="強弱" value={String(Math.round(features.dynamicsDb))} unit="dB" />
        <Feature label="間" value={features.pauseSeconds.toFixed(1)} unit="秒" />
      </dl>

      {!vowelsFound && (
        <p className="notice">「あいうえお」を見つけられませんでした。文字を選び、波形の合う場所を押してください。</p>
      )}

      <Waveform
        sound={recording}
        marks={marks}
        onTap={pick}
        label="録音全体の波形。押した場所を、選んでいる文字の音にします"
        className="is-tappable"
      />

      <div className="vowels" role="group" aria-label="音を選ぶ">
        {VOWELS.map((id) => (
          <button key={id} type="button" aria-pressed={id === vowel} onClick={() => select(id)}>
            {VOWEL_LABELS[id]}
          </button>
        ))}
      </div>

      <Waveform sound={recording} view={closeView} marks={selectedMark} label={`「${VOWEL_LABELS[vowel]}」の前後の波形`} />

      <Slider
        label="はじまり"
        value={range.start}
        min={0}
        max={duration - length}
        onChange={(start) => change(start, length)}
        onCommit={() => listen(range)}
      />
      <Slider
        label="長さ"
        value={length}
        min={MIN_CLIP_SECONDS}
        max={MAX_CLIP_SECONDS}
        onChange={(next) => change(range.start, next)}
        onCommit={() => listen(range)}
      />
      <button type="button" className="button" onClick={() => listen(range)}>
        「{VOWEL_LABELS[vowel]}」を聞く
      </button>

      <form
        className="actions"
        onSubmit={(event) => {
          event.preventDefault();
          onSave();
        }}
      >
        <label className="field">
          <span>ボイスの名前</span>
          <input
            value={name}
            maxLength={MAX_VOICE_NAME_LENGTH}
            onChange={(event) => onNameChange(event.target.value)}
            enterKeyHint="done"
            autoComplete="off"
          />
        </label>
        <button type="submit" className="button primary" disabled={saving || name.trim() === ""}>
          {isEditing ? "変更を保存する" : "保存する"}
        </button>
      </form>
    </section>
  );
}

function Feature({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        <span>{unit}</span>
      </dd>
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  /** 指を離したとき。 */
  onCommit: () => void;
}

function Slider({ label, value, min, max, onChange, onCommit }: SliderProps) {
  return (
    <div className="slider">
      <label>
        <span>{label}</span>
        <span className="slider-value">{value.toFixed(2)}秒</span>
        <input
          type="range"
          aria-label={label}
          aria-valuetext={`${value.toFixed(2)}秒`}
          min={min}
          max={Math.max(min, max)}
          step={0.01}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          onPointerUp={onCommit}
          onKeyUp={onCommit}
        />
      </label>
      <button type="button" onClick={() => onChange(value - NUDGE_SECONDS)} aria-label={`${label}を少し減らす`}>
        −
      </button>
      <button type="button" onClick={() => onChange(value + NUDGE_SECONDS)} aria-label={`${label}を少し増やす`}>
        ＋
      </button>
    </div>
  );
}
