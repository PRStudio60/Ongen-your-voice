/** 録音で読んでもらう台本。「あ・い・う・え・お」は1音ずつ区切ってもらい、自動で切り出す。 */
export const RECORDING_SCRIPT: readonly { hint: string; text: string }[] = [
  { hint: "あかるく", text: "こんにちは！ きょうは いい てんき。" },
  { hint: "ひとつずつ、ゆっくり", text: "あ。　い。　う。　え。　お。" },
  { hint: "おどろいて、そっと", text: "わあ、すごい！ ……またね。" },
];
