import type { Vowel } from "../types";
import { findAccent, findWord } from "./accent";

export type Consonant =
  | "k" | "s" | "sh" | "t" | "ch" | "ts" | "n" | "h" | "f" | "m" | "y" | "r" | "w" | "g" | "z" | "j" | "d" | "b" | "p";

export type Mora =
  /** kana は、子音の音を選ぶための文字(「きゃ」なら「き」)。glide は「きゃ」のように、小さい「や・ゆ・よ」がつく音。held は前の母音をそのまま伸ばす音。 */
  | { kind: "sound"; kana: string; consonant: Consonant | null; glide: boolean; vowel: Vowel; held: boolean }
  /** ん */
  | { kind: "nasal" }
  /** っ */
  | { kind: "stop" };

export type Ending = "question" | "exclamation" | "other";

/** ひと息で読むまとまり。空白か記号で区切る。 */
export interface Phrase {
  morae: Mora[];
  /** 声が下がる直前の音の番号(1から)。0 は下がらない。 */
  accent: number;
  /** 後ろの間の長さ(1音を1とする)。 */
  pause: number;
  /** 文の終わりなら、その種類。 */
  ending: Ending | null;
}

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
const BREAKS: Record<string, { pause: number; ending: Ending | null }> = {
  " ": { pause: 0, ending: null },
  "、": { pause: 2, ending: null },
  "…": { pause: 2.5, ending: null },
  "。": { pause: 3.5, ending: "other" },
  "！": { pause: 3, ending: "exclamation" },
  "？": { pause: 3.2, ending: "question" },
};
const SAME: Record<string, string> = {
  "　": " ", "\n": "。", "!": "！", "?": "？", ",": "、", ".": "。", "・": " ", "〜": "ー", "～": "ー", "-": "ー",
};
/** 声に出さない記号。 */
const SILENT = /[「」『』（）()♪☆★\r]/;

/** ひらがな(カタカナも可)を、まとまりごとの音に分ける。読めない文字は飛ばし、unreadable に集める。 */
export function parseKana(text: string): { phrases: Phrase[]; unreadable: string[] } {
  const phrases: Phrase[] = [];
  const unreadable = new Set<string>();
  let kana = "";

  const finish = (pause: number, ending: Ending | null) => {
    const morae = toMorae(kana);
    const last = phrases.at(-1);
    if (morae.length > 0) {
      phrases.push({ morae, accent: findAccent(kana, morae.length), pause, ending });
    } else if (last) {
      // 「！？」や「。 」のように記号が続くときは、まとめて1つの間にする
      last.pause = Math.max(last.pause, pause);
      last.ending = ending ?? last.ending;
    }
    kana = "";
  };

  for (const original of text.normalize("NFC")) {
    const char = SAME[original] ?? toHiragana(original);
    if (char in BREAKS) finish(BREAKS[char].pause, BREAKS[char].ending);
    else if (isKana(char)) kana += char;
    else if (!SILENT.test(char)) unreadable.add(original);
  }
  finish(0, "other");
  return { phrases, unreadable: [...unreadable] };
}

function isKana(char: string): boolean {
  return SOUNDS.has(char) || char in SMALL_Y || char in SMALL_VOWELS || "んっー".includes(char);
}

function toMorae(kana: string): Mora[] {
  const morae: Mora[] = [];
  for (const char of spellAsSpoken(kana)) {
    const last = morae.at(-1);
    const sound = SOUNDS.get(char);
    if (sound) {
      // 「おう」は「おー」、「えい」は「えー」と読む
      const long =
        last?.kind === "sound" && ((char === "う" && last.vowel === "o") || (char === "い" && last.vowel === "e"));
      if (long) morae.push({ ...last, consonant: null, glide: false, held: true });
      else morae.push({ kind: "sound", kana: char, ...sound, glide: false, held: false });
    } else if (char === "ん") {
      morae.push({ kind: "nasal" });
    } else if (char === "っ") {
      morae.push({ kind: "stop" });
    } else if (char in SMALL_Y) {
      if (last?.kind === "sound" && last.consonant) morae[morae.length - 1] = { ...last, glide: true, vowel: SMALL_Y[char] };
      else morae.push({ kind: "sound", kana: char, consonant: "y", glide: false, vowel: SMALL_Y[char], held: false });
    } else if (char in SMALL_VOWELS) {
      // 「ふぁ」は母音を入れ替え、「わぁ」のように同じ音が続くときは伸ばす
      const vowel = SMALL_VOWELS[char];
      if (last?.kind === "sound" && last.consonant && last.vowel !== vowel) morae[morae.length - 1] = { ...last, kana: "", vowel };
      else morae.push({ kind: "sound", kana: char, consonant: null, glide: false, vowel, held: last?.kind === "sound" && last.vowel === vowel });
    } else if (last?.kind === "sound") {
      morae.push({ kind: "sound", kana: char, consonant: null, glide: false, vowel: last.vowel, held: true });
    } else if (last?.kind === "nasal") {
      morae.push({ kind: "nasal" });
    }
  }
  return morae;
}

/** 助詞の「は」「へ」を、読むときの「わ」「え」にする。 */
function spellAsSpoken(kana: string): string {
  const word = findWord(kana);
  if (word && kana[word.length] === "は") return `${word}わ${kana.slice(word.length + 1)}`;
  if (/[^は]は$/.test(kana) && word !== kana) return `${kana.slice(0, -1)}わ`;
  if (/[^へ]へ$/.test(kana) && word !== kana) return `${kana.slice(0, -1)}え`;
  return kana;
}

function toHiragana(char: string): string {
  return /[ァ-ヴ]/.test(char) ? String.fromCharCode(char.charCodeAt(0) - 0x60) : char;
}
