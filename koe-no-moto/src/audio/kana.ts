import type { Vowel } from "../types";

export type Consonant =
  | "k" | "s" | "sh" | "t" | "ch" | "ts" | "n" | "h" | "f" | "m" | "y" | "r" | "w" | "g" | "z" | "j" | "d" | "b" | "p";

export type Mora =
  /** glide は「きゃ」のように、小さい「や・ゆ・よ」がつく音。held は「ー」で伸ばした音。 */
  | { kind: "sound"; consonant: Consonant | null; glide: boolean; vowel: Vowel; held: boolean }
  /** ん */
  | { kind: "nasal" }
  /** っ や、句読点・空白の間。beats は1音を1とした長さ。 */
  | { kind: "rest"; beats: number; ending: "question" | "exclamation" | "other" | null };

const ROWS: readonly [Consonant | null, string][] = [
  [null, "あいうえお"],
  ["k", "かきくけこ"],
  ["s", "さしすせそ"],
  ["t", "たちつてと"],
  ["n", "なにぬねの"],
  ["h", "はひふへほ"],
  ["m", "まみむめも"],
  ["y", "や　ゆ　よ"],
  ["r", "らりるれろ"],
  ["w", "わ　　　　"],
  ["g", "がぎぐげご"],
  ["z", "ざじずぜぞ"],
  ["d", "だぢづでど"],
  ["b", "ばびぶべぼ"],
  ["p", "ぱぴぷぺぽ"],
];
const ORDER: readonly Vowel[] = ["a", "i", "u", "e", "o"];
/** 行の中で子音が変わる音。 */
const IRREGULAR: Record<string, Consonant> = { し: "sh", ち: "ch", つ: "ts", ふ: "f", じ: "j", ぢ: "j", づ: "z" };

const SOUNDS = new Map<string, { consonant: Consonant | null; vowel: Vowel }>([
  ["を", { consonant: null, vowel: "o" }],
  ["ゔ", { consonant: "b", vowel: "u" }],
]);
for (const [consonant, row] of ROWS) {
  [...row].forEach((kana, index) => {
    if (kana !== "　") SOUNDS.set(kana, { consonant: IRREGULAR[kana] ?? consonant, vowel: ORDER[index] });
  });
}

const SMALL_Y: Record<string, Vowel> = { ゃ: "a", ゅ: "u", ょ: "o" };
const SMALL_VOWELS: Record<string, Vowel> = { ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o" };
const RESTS: Record<string, Extract<Mora, { kind: "rest" }>> = {
  っ: { kind: "rest", beats: 0.7, ending: null },
  " ": { kind: "rest", beats: 0.6, ending: null },
  "、": { kind: "rest", beats: 1.8, ending: null },
  "。": { kind: "rest", beats: 3, ending: "other" },
  "…": { kind: "rest", beats: 2, ending: null },
  "！": { kind: "rest", beats: 2.6, ending: "exclamation" },
  "？": { kind: "rest", beats: 2.8, ending: "question" },
};
const SAME: Record<string, string> = {
  "　": " ", "\n": "。", "!": "！", "?": "？", ",": "、", ".": "。", "・": " ", "〜": "ー", "～": "ー", "-": "ー",
};
/** 声に出さない記号。 */
const SILENT = /[「」『』（）()♪☆★\r]/;

/** ひらがな(カタカナも可)を1音ずつに分ける。読めない文字は飛ばし、unreadable に集める。 */
export function parseKana(text: string): { morae: Mora[]; unreadable: string[] } {
  const morae: Mora[] = [];
  const unreadable = new Set<string>();
  for (const original of text.normalize("NFC")) {
    const char = SAME[original] ?? toHiragana(original);
    const sound = SOUNDS.get(char);
    const last = morae.at(-1);
    if (sound) {
      morae.push({ kind: "sound", ...sound, glide: false, held: false });
    } else if (char in RESTS) {
      morae.push(RESTS[char]);
    } else if (char === "ん") {
      morae.push({ kind: "nasal" });
    } else if (char in SMALL_Y) {
      if (last?.kind === "sound" && last.consonant) morae[morae.length - 1] = { ...last, glide: true, vowel: SMALL_Y[char] };
      else morae.push({ kind: "sound", consonant: "y", glide: false, vowel: SMALL_Y[char], held: false });
    } else if (char in SMALL_VOWELS) {
      // 「ふぁ」は母音を入れ替え、「わぁ」のように同じ音が続くときは伸ばす
      const vowel = SMALL_VOWELS[char];
      if (last?.kind === "sound" && last.consonant && last.vowel !== vowel) morae[morae.length - 1] = { ...last, vowel };
      else morae.push({ kind: "sound", consonant: null, glide: false, vowel, held: last?.kind === "sound" });
    } else if (char === "ー") {
      if (last?.kind === "sound") morae.push({ kind: "sound", consonant: null, glide: false, vowel: last.vowel, held: true });
      else if (last?.kind === "nasal") morae.push({ kind: "nasal" });
    } else if (!SILENT.test(char)) {
      unreadable.add(original);
    }
  }
  return { morae, unreadable: [...unreadable] };
}

function toHiragana(char: string): string {
  return /[ァ-ヴ]/.test(char) ? String.fromCharCode(char.charCodeAt(0) - 0x60) : char;
}
