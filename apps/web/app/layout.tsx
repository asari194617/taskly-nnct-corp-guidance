import "@openameba/spindle-tokens/dist/css/spindle-tokens-animation.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-font.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-spacing-mobile.css";
import "@openameba/spindle-ui/index.css";
import DocumentMetadata from "../components/document-metadata";
import "./globals.css";

const site = "https://nnct-corp-guidance-2026.taskly.iy0306.com";
const title = "企業ガイダンス | Taskly";
const description =
  "企業情報、見学スケジュール、指定企業、会場マップを確認できます。";
const ogImage = "/ogp.jpg";

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <head>
        <DocumentMetadata site={site} siteTitle={title} />
        <meta name="description" content={description} />
        <meta name="robots" content="noindex, nofollow" />
        <meta
          name="agent:endpoint"
          content="https://nnct-corp-guidance-2026.taskly.iy0306.com/.well-known/search?q={query}"
        />
        <meta name="agent:method" content="GET" />
        <meta
          name="agent:instructions"
          content="Search public guidance and MCP connection help."
        />
        <meta
          name="agent:documentation"
          content="https://nnct-corp-guidance-2026.taskly.iy0306.com/"
        />
        <script defer src="/agent-help.js"></script>
        <link
          rel="icon"
          href="https://cdn.taskly.iy0306.com/assets/favicon.webp"
          type="image/webp"
        />
        <link
          rel="apple-touch-icon"
          href="https://cdn.taskly.iy0306.com/assets/apple-touch-icon.png"
        />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="Taskly" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta property="og:url" content={`${site}/`} />
        <meta property="og:locale" content="ja_JP" />
        <meta property="og:image" content={site + ogImage} />
        <meta property="og:image:type" content="image/jpeg" />
        <meta property="og:image:width" content="1920" />
        <meta property="og:image:height" content="1080" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={site + ogImage} />
        <meta name="twitter:image:type" content="image/jpeg" />
        <meta name="twitter:image:width" content="1920" />
        <meta name="twitter:image:height" content="1080" />
      </head>
      <body>{children}</body>
    </html>
  );
}
