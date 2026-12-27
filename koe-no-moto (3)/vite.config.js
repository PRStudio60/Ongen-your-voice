import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Xなどのリンク画像は絶対URLが必要なので、Vercelが教えてくれる公開先のアドレスを付ける */
const absoluteOgImage = () => ({
  name: "absolute-og-image",
  transformIndexHtml(html) {
    const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    return host
      ? html.replace('content="/og.jpg"', `content="https://${host}/og.jpg"`).replace("</head>", `  <meta property="og:url" content="https://${host}/" />\n  </head>`)
      : html;
  },
});

// マイクは https か localhost でしか使えないため、実機確認用に自己署名の https も用意する
export default defineConfig(({ mode }) => ({
  plugins: [react(), absoluteOgImage(), ...(mode === "https" ? [basicSsl()] : [])],
}));
