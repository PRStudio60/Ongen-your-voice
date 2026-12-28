import cat from "./assets/cat.jpg";
import { useCallback, useEffect, useState } from "react";
import { analyzeRecording, type Analysis } from "./audio/analyze";
import { cutClips } from "./audio/clips";
import { AdjustScreen } from "./components/AdjustScreen";
import { RecordScreen } from "./components/RecordScreen";
import { SyllableScreen } from "./components/SyllableScreen";
import { TalkScreen } from "./components/TalkScreen";
import { currentPlan } from "./config/limits";
import { loadSettings, saveSettings } from "./storage/settings";
import { deleteVoice, listVoices, saveVoice } from "./storage/voiceStore";
import type { ClipRanges, Settings, Sound, VoiceProfile } from "./types";

type Step = "record" | "adjust" | "talk";

/** 保存する前の、作りかけのボイス。editing は保存済みのボイスを直しているとき。 */
interface Draft {
  recording: Sound;
  analysis: Analysis;
  ranges: ClipRanges;
  name: string;
  editing: VoiceProfile | null;
}

const STEPS: readonly { id: Step; label: string }[] = [
  { id: "record", label: "録音" },
  { id: "adjust", label: "音源" },
  { id: "talk", label: "会話" },
];
const MESSAGE_MILLISECONDS = 5000;

/** 一覧へ行った回数だけを数える */
function countMore() {
  const va = (window as { va?: (event: string, data: object) => void }).va;
  va?.("pageview", { route: "/more", path: "/more" });
}

export function App() {
  /** null は端末から読み込み中。 */
  const [voices, setVoices] = useState<VoiceProfile[] | null>(null);
  const [step, setStep] = useState<Step>("record");
  const [recording, setRecording] = useState<Sound | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  /** 子音を追加で録音しているボイス。 */
  const [syllableVoiceId, setSyllableVoiceId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    listVoices()
      .then((saved) => {
        setVoices(saved);
        if (saved.length > 0) setStep("talk");
      })
      .catch(() => {
        setVoices([]);
        setMessage("保存したボイスを読み込めませんでした。");
      });
  }, []);

  useEffect(() => saveSettings(settings), [settings]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), MESSAGE_MILLISECONDS);
    return () => clearTimeout(timer);
  }, [message]);

  const goTo = (next: Step) => {
    setStep(next);
    setSyllableVoiceId(null);
    window.scrollTo(0, 0);
  };

  /** 録り直したら、前の録音から作りかけていたものは使わない。 */
  const handleRecorded = useCallback((sound: Sound | null) => {
    setRecording(sound);
    setDraft(null);
  }, []);

  if (!voices) return null;

  const createDraft = () => {
    if (!recording) return;
    if (draft?.recording !== recording) {
      const analysis = analyzeRecording(recording);
      setDraft({ recording, analysis, ranges: analysis.ranges, name: `わたしの声${voices.length + 1}`, editing: null });
    }
    goTo("adjust");
  };

  const editVoice = (voice: VoiceProfile) => {
    const source = { sampleRate: voice.sampleRate, samples: voice.recording };
    const { a, i, u, e, o } = voice.clips;
    setDraft({
      recording: source,
      analysis: { ...analyzeRecording(source), vowelsFound: true },
      ranges: { a: a.range, i: i.range, u: u.range, e: e.range, o: o.range },
      name: voice.name,
      editing: voice,
    });
    goTo("adjust");
  };

  const storeVoice = async (voice: VoiceProfile): Promise<boolean> => {
    try {
      await saveVoice(voice);
      const exists = voices.some(({ id }) => id === voice.id);
      setVoices(exists ? voices.map((item) => (item.id === voice.id ? voice : item)) : [voice, ...voices]);
      return true;
    } catch {
      setMessage("保存できませんでした。端末の空き容量を確かめて、もう一度お試しください。");
      return false;
    }
  };

  const saveDraft = async () => {
    if (!draft) return;
    const { maxVoices } = currentPlan();
    if (!draft.editing && voices.length >= maxVoices) {
      setMessage(`保存できるボイスは${maxVoices}つまでです。「会話」で使わないボイスを削除してください。`);
      return;
    }
    setSaving(true);
    const now = new Date().toISOString();
    const voice: VoiceProfile = {
      schemaVersion: 1,
      id: draft.editing?.id ?? crypto.randomUUID(),
      name: draft.name.trim(),
      createdAt: draft.editing?.createdAt ?? now,
      updatedAt: now,
      sampleRate: draft.recording.sampleRate,
      features: draft.analysis.features,
      clips: cutClips(draft.recording, draft.ranges),
      syllables: draft.editing?.syllables,
      recording: draft.recording.samples,
    };
    if (await storeVoice(voice)) {
      setSettings((current) => ({ ...current, voiceId: voice.id }));
      setDraft(null);
      setRecording(null);
      goTo("talk");
    }
    setSaving(false);
  };

  const removeVoice = async (voice: VoiceProfile) => {
    if (!window.confirm(`「${voice.name}」を削除しますか？ 元には戻せません。`)) return;
    try {
      await deleteVoice(voice.id);
      const rest = voices.filter(({ id }) => id !== voice.id);
      setVoices(rest);
      if (draft?.editing?.id === voice.id) setDraft(null);
      if (rest.length === 0) goTo("record");
    } catch {
      setMessage("削除できませんでした。もう一度お試しください。");
    }
  };

  const syllableVoice = voices.find(({ id }) => id === syllableVoiceId);
  const available: Record<Step, boolean> = { record: true, adjust: draft !== null, talk: voices.length > 0 };

  return (
    <div className="app">
      <header>
        <h1>こえのもと</h1>
        <nav aria-label="手順">
          <ol>
            {STEPS.map(({ id, label }) => (
              <li key={id}>
                <button
                  type="button"
                  aria-current={id === step ? "step" : undefined}
                  disabled={!available[id]}
                  onClick={() => goTo(id)}
                >
                  {label}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </header>

      <main>
        {step === "record" && <RecordScreen recording={recording} onRecorded={handleRecorded} onNext={createDraft} />}
        {step === "adjust" && draft && (
          <AdjustScreen
            recording={draft.recording}
            analysis={draft.analysis}
            ranges={draft.ranges}
            name={draft.name}
            isEditing={draft.editing !== null}
            saving={saving}
            onRangesChange={(ranges) => setDraft({ ...draft, ranges })}
            onNameChange={(name) => setDraft({ ...draft, name })}
            onSave={saveDraft}
          />
        )}
        {step === "talk" && syllableVoice && (
          <SyllableScreen voice={syllableVoice} onSave={storeVoice} onClose={() => goTo("talk")} />
        )}
        {step === "talk" && !syllableVoice && voices.length > 0 && (
          <TalkScreen
            voices={voices}
            settings={settings}
            onSettingsChange={setSettings}
            onRecordSyllables={({ id }) => {
              goTo("talk");
              setSyllableVoiceId(id);
            }}
            onEdit={editVoice}
            onDelete={removeVoice}
            onMessage={setMessage}
          />
        )}
      </main>

      {step === "talk" && !syllableVoice && (
        <a
          className="more"
          href="https://app-lab-tau.vercel.app/?from=koe-no-moto"
          target="_blank"
          rel="noopener noreferrer"
          onClick={countMore}
        >
          <img src={cat} alt="" width={40} height={40} />
          ほかのアプリを見る
        </a>
      )}

      <footer>音声は外部に送信されません。録音もボイスも、この端末の中だけに保存されます。</footer>

      <div className="toast" role="status">
        {message && <p>{message}</p>}
      </div>
    </div>
  );
}
