import { currentPlan, MAX_TEXT_LENGTH } from "../config/limits";
import { TONE_IDS } from "../config/tones";
import type { Settings } from "../types";

const KEY = "koe-no-moto:settings";
const DEFAULTS: Settings = {
  voiceId: null,
  tone: "normal",
  text: "こんにちは！ きょうは なにして あそぶ？",
  wavDownloads: { day: "", count: 0 },
};

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
    const { wavDownloads } = saved;
    return {
      voiceId: typeof saved.voiceId === "string" ? saved.voiceId : DEFAULTS.voiceId,
      tone: TONE_IDS.find((id) => id === saved.tone) ?? DEFAULTS.tone,
      text: typeof saved.text === "string" ? saved.text.slice(0, MAX_TEXT_LENGTH) : DEFAULTS.text,
      wavDownloads:
        typeof wavDownloads?.day === "string" && Number.isFinite(wavDownloads.count) ? wavDownloads : DEFAULTS.wavDownloads,
    };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // 保存できなくても、開いている間は使える
  }
}

export function remainingWavDownloads({ wavDownloads }: Settings): number {
  const used = wavDownloads.day === today() ? wavDownloads.count : 0;
  return Math.max(0, currentPlan().wavDownloadsPerDay - used);
}

export function countWavDownload(settings: Settings): Settings {
  const day = today();
  const used = settings.wavDownloads.day === day ? settings.wavDownloads.count : 0;
  return { ...settings, wavDownloads: { day, count: used + 1 } };
}

function today(): string {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}
