import type { ClipRange, Sound } from "../types";
import { analyzeRecording } from "./analyze";

/** 「か」の息のような弱い音は区間の外にはみ出すので、少し前から切り出す。 */
const LEAD_SECONDS = 0.12;
/** 使うのは子音と母音の出だしだけなので、長く伸ばした音は途中までにする。 */
const MAX_SECONDS = 0.6;

/** 1音ずつ区切って読んだ録音を、文字ごとに分ける。音の数が合わなければ null。 */
export function cutSyllables(recording: Sound, row: string): Record<string, Float32Array> | null {
  const { samples, sampleRate } = recording;
  const { segments } = analyzeRecording(recording);
  const energy = ({ start, end }: ClipRange) =>
    samples.subarray(start * sampleRate, end * sampleRate).reduce((sum, value) => sum + value ** 2, 0);
  // ボタンを押す音などの小さな音は数えない
  const loudest = Math.max(0, ...segments.map(energy));
  const spoken = segments.filter((segment) => energy(segment) > loudest * 0.05);
  if (spoken.length !== row.length) return null;
  return Object.fromEntries(
    [...row].map((kana, index) => {
      const { start, end } = spoken[index];
      const from = Math.max(0, start - LEAD_SECONDS, index > 0 ? spoken[index - 1].end : 0);
      return [kana, samples.slice(Math.round(from * sampleRate), Math.round(Math.min(end, start + MAX_SECONDS) * sampleRate))];
    }),
  );
}
