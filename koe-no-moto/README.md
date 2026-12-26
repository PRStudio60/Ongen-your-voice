# こえのもと

自分の声の「あいうえお」から、ちいさなおしゃべりをつくるWebアプリです。
録音・解析・合成はすべてブラウザの中で行い、音声を外部に送りません。一度開けば、オフラインでも使えます。

## 起動

Node.js 22.12 以上が必要です。

```bash
npm install
npm run dev          # http://localhost:5173
npm run dev:https    # 同じWi-Fiのスマホで開く(自己署名のため警告が出ます)
npm run typecheck
npm run build        # dist/ に出力
```

マイクは `https` か `localhost` でしか使えません。

## Vercel へのデプロイ

リポジトリをVercelに取り込むか、`npx vercel` を実行します。環境変数は不要です。
`vercel.json` の Content-Security-Policy で、ほかのサイトへの通信をブラウザに禁止させています。
解析ツールなどを足すと、この設定で止まります。

## 構成

| 場所 | 役割 |
| --- | --- |
| `src/types.ts` | ボイスプロファイル・切り出し区間・設定の型 |
| `src/config/limits.ts` | 無料枠(ボイス3つ、WAVは1日10回)。課金枠は `PLANS` と `currentPlan()` に足す |
| `src/config/script.ts` / `tones.ts` | 録音の台本 / 話し方 |
| `src/audio/analyze.ts` | 無音の検出、高さ・音量・間の計算、「あいうえお」の自動検出 |
| `src/audio/kana.ts` | ひらがなを1音ずつに分ける |
| `src/audio/synthesize.ts` | 音をつなげて読み上げる |
| `src/storage/` | 保存(IndexedDB / localStorage)、書き出し、ファイル保存 |
| `public/sw.js` | オフライン用 |

## 声のつくり方

録音から取り出すのは「あ・い・う・え・お」の5音です。「か」なら、短い雑音でつくった子音を「あ」の頭に足します。
録音した声の「間」は句読点の長さに、「強弱」は抑揚の大きさに反映します。

## 別のアプリとの連携

「書き出す」で保存するJSONの形は `src/storage/exportVoice.ts` の `VoiceFile` です。
5音をそのまま鳴らせるWAV(base64)と、声の特徴が入ります。

## Android に包むとき

- TWA: `public/manifest.webmanifest` をそのまま使えます。`/.well-known/assetlinks.json` を `public/` に足してください。
- Capacitor: `src/storage/saveFile.ts` を Filesystem / Share に差し替え、Android側にマイクの権限(`RECORD_AUDIO`)を足してください。
