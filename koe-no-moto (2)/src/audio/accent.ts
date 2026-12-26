/**
 * 日本語の高低アクセント。よく使う言葉だけを持ち、ほかは語尾の形から決める。
 * 数字は、声が下がる直前の音の番号(1から)。0 は下がらない。
 */
const WORDS: Record<string, number> = {
  こんにちわ: 0, こんばんわ: 0, おはよう: 0, おやすみ: 0, ありがとう: 2, ごめん: 0, ごめんね: 0, さようなら: 4,
  またね: 1, ばいばい: 1, ただいま: 2, おかえり: 0, いただきます: 5, ごちそうさま: 0, はじめまして: 4, よろしく: 0,
  おめでとう: 0, すみません: 4, はい: 1, うん: 1, ううん: 1, ええ: 1, ねえ: 1, わあ: 1, あれ: 1, さあ: 1, じゃあ: 1,
  きょう: 1, あした: 3, きのう: 2, いま: 1, あさ: 1, ひる: 2, よる: 1, まいにち: 1, また: 0, もう: 1, まだ: 1, ずっと: 0,
  わたし: 0, ぼく: 1, おれ: 0, あなた: 2, きみ: 0, みんな: 3, ともだち: 0, だれ: 1, なに: 1, なん: 1, どこ: 1, いつ: 1,
  どう: 1, どうして: 1, これ: 0, それ: 0, ここ: 0, そこ: 0, この: 0, その: 0, とても: 0, ちょっと: 1, たくさん: 0,
  いい: 1, よい: 1, すごい: 2, かわいい: 3, たのしい: 3, うれしい: 3, おいしい: 0, かなしい: 0, さむい: 2, あつい: 2,
  ねむい: 0, こわい: 2, だいじょうぶ: 3, だいすき: 1, すき: 2, げんき: 1, てんき: 1, ほんとう: 0, ほんと: 0,
  あそぶ: 0, あそぼう: 0, いく: 0, いこう: 0, たべる: 2, たべよう: 3, ねる: 0, みる: 1, する: 0, して: 0, はな: 2,
  うみ: 1, やま: 2, そら: 1, あめ: 1, ゆき: 2, いぬ: 2, ねこ: 1, ごはん: 1, おちゃ: 0, こえ: 1, うた: 2, いえ: 2, はは: 1,
  がっこう: 0, しごと: 0, おやつ: 2, おなか: 0, すいた: 0,
};
const LONGEST = Math.max(...Object.keys(WORDS).map((word) => word.length));

/** まとまりの先頭にある、知っている言葉。 */
export function findWord(kana: string): string | null {
  for (let length = Math.min(LONGEST, kana.length); length >= 2; length--) {
    const word = kana.slice(0, length);
    if (Object.hasOwn(WORDS, word)) return word;
  }
  return null;
}

export function findAccent(kana: string, moraCount: number): number {
  const word = findWord(kana.replace(/は$/, "わ")) ?? findWord(kana);
  // 「ます」「です」がつくと、下がる場所はそちらで決まる
  const polite = /(ます|ました|ましょう|ません|です|でした)[かねよ]*$/.exec(kana);
  if (polite) {
    const before = countMorae(kana.slice(0, polite.index));
    if (polite[1] === "ません" || polite[1] === "ましょう") return before + 2;
    if (polite[1].startsWith("ま")) return before + 1;
    if (!word || WORDS[word] === 0) return before + 1;
  }
  if (word) return WORDS[word];
  if (/[^い]い$/.test(kana) && moraCount >= 3) return moraCount - 1;
  return moraCount <= 2 ? 1 : 0;
}

function countMorae(kana: string): number {
  return kana.replace(/[ゃゅょぁぃぅぇぉ]/g, "").length;
}
