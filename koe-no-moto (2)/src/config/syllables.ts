/**
 * 追加で録音する音。1行ずつ、1音ごとに区切って読む。
 * 「きゃ」などは「き」から作るので録音しない。よく使う行から並べる。
 */
export const SYLLABLE_ROWS: readonly string[] = [
  "かきくけこ", "さしすせそ", "たちつてと", "なにぬねの", "はひふへほ", "まみむめも", "やゆよわ", "らりるれろ",
  "がぎぐげご", "ざじずぜぞ", "だでど", "ばびぶべぼ", "ぱぴぷぺぽ",
];

export function isRowRecorded(row: string, syllables: Record<string, Float32Array> | undefined): boolean {
  return [...row].every((kana) => syllables?.[kana]);
}
