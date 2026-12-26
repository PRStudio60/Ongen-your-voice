import { useEffect, useMemo, useRef, useState } from "react";
import { parseKana } from "../audio/kana";
import { play, stop, unlockAudio } from "../audio/player";
import { synthesize } from "../audio/synthesize";
import { encodeWav } from "../audio/wav";
import { currentPlan, MAX_TEXT_LENGTH } from "../config/limits";
import { isRowRecorded, SYLLABLE_ROWS } from "../config/syllables";
import { TONE_IDS, TONES } from "../config/tones";
import { toVoiceFile } from "../storage/exportVoice";
import { saveFile } from "../storage/saveFile";
import { countWavDownload, remainingWavDownloads } from "../storage/settings";
import type { Settings, VoiceProfile } from "../types";

interface TalkScreenProps {
  voices: VoiceProfile[];
  settings: Settings;
  /** 生成を待つ間に変わった設定を消さないよう、最新の値から作る関数で変える。 */
  onSettingsChange: (update: (current: Settings) => Settings) => void;
  onRecordSyllables: (voice: VoiceProfile) => void;
  onEdit: (voice: VoiceProfile) => void;
  onDelete: (voice: VoiceProfile) => void;
  onMessage: (message: string) => void;
}

export function TalkScreen({ voices, settings, onSettingsChange, onRecordSyllables, onEdit, onDelete, onMessage }: TalkScreenProps) {
  const [status, setStatus] = useState<"idle" | "working" | "playing">("idle");
  const request = useRef(0);
  const voice = voices.find(({ id }) => id === settings.voiceId) ?? voices[0];
  const { text, tone } = settings;
  const { phrases, unreadable } = useMemo(() => parseKana(text), [text]);
  const readable = phrases.length > 0;
  const recordedRows = SYLLABLE_ROWS.filter((row) => isRowRecorded(row, voice.syllables)).length;
  const remaining = remainingWavDownloads(settings);

  // 声・文章・トーンを変えたら、鳴っている前の音は止める
  useEffect(() => {
    return () => {
      request.current++;
      stop();
      setStatus("idle");
    };
  }, [voice, text, tone]);

  const create = async () => {
    const id = ++request.current;
    setStatus("working");
    try {
      const sound = await synthesize(voice, text, tone);
      return id === request.current ? sound : null;
    } catch {
      if (id === request.current) onMessage("音声をつくれませんでした。もう一度お試しください。");
      return null;
    } finally {
      if (id === request.current) setStatus("idle");
    }
  };

  const speak = async () => {
    if (status === "playing") {
      stop();
      return;
    }
    unlockAudio(); // iPhoneで音を出すため、タップの直後に呼ぶ
    const sound = await create();
    if (!sound) return;
    play(sound, () => setStatus("idle"));
    setStatus("playing");
  };

  const download = async () => {
    stop();
    const sound = await create();
    if (!sound) return;
    saveFile(encodeWav(sound), "audio/wav", `${voice.name}_${TONES[tone].label}.wav`);
    onSettingsChange(countWavDownload);
  };

  const exportVoice = () => {
    saveFile(JSON.stringify(toVoiceFile(voice)), "application/json", `${voice.name}.voice.json`);
  };

  return (
    <section className="screen">
      <div className="choices" role="group" aria-label="ボイス">
        {voices.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item === voice}
            onClick={() => onSettingsChange((current) => ({ ...current, voiceId: item.id }))}
          >
            {item.name}
          </button>
        ))}
      </div>

      <button type="button" className="improve" onClick={() => onRecordSyllables(voice)}>
        <span>{recordedRows === 0 ? "「か」「さ」なども録音して、もっと自然に" : "追加の録音"}</span>
        <span>
          {recordedRows} / {SYLLABLE_ROWS.length}行
        </span>
      </button>

      <label className="field">
        <span>ことば（ひらがな）</span>
        <textarea
          rows={4}
          value={text}
          maxLength={MAX_TEXT_LENGTH}
          onChange={(event) => {
            const { value } = event.target;
            onSettingsChange((current) => ({ ...current, text: value }));
          }}
        />
        <span className="field-note">
          <span role="status">{unreadable.length > 0 && `読めない文字：${unreadable.slice(0, 6).join(" ")}`}</span>
          <span>
            {text.length} / {MAX_TEXT_LENGTH}
          </span>
        </span>
      </label>

      <div className="tones" role="group" aria-label="話し方">
        {TONE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === tone}
            onClick={() => onSettingsChange((current) => ({ ...current, tone: id }))}
          >
            {TONES[id].label}
          </button>
        ))}
      </div>

      <div className="actions">
        <button type="button" className="button primary" onClick={speak} disabled={!readable || status === "working"}>
          {status === "playing" ? "止める" : "話す"}
        </button>
        <button
          type="button"
          className="button"
          onClick={download}
          disabled={!readable || status === "working" || remaining === 0}
        >
          WAVをダウンロード
        </button>
        <p className="footnote">
          {remaining > 0
            ? `ダウンロードは今日あと${remaining}回（1日${currentPlan().wavDownloadsPerDay}回まで）`
            : "今日のダウンロードは終わりました。明日また使えます。"}
        </p>
      </div>

      <div className="manage" role="group" aria-label={`「${voice.name}」の管理`}>
        <button type="button" onClick={() => onEdit(voice)}>
          切り出しを直す
        </button>
        <button type="button" onClick={exportVoice}>
          書き出す
        </button>
        <button type="button" onClick={() => onDelete(voice)}>
          削除
        </button>
      </div>
    </section>
  );
}
