import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { files, prepare } from "./plan.mjs";

const [source, destination] = process.argv
  .slice(2)
  .map((path) => resolve(path));
const { NEXT_PUBLIC_API_URL, R2_ACCOUNT_ID } = process.env;
if (
  !source ||
  !destination ||
  !NEXT_PUBLIC_API_URL ||
  !/^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID ?? "")
) {
  throw new Error(
    "Source, destination, HTTPS API URL and R2 account ID required",
  );
}
if (source === destination)
  throw new Error("Use a separate Static Assets staging directory");
await prepare(
  source,
  NEXT_PUBLIC_API_URL,
  `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
);
await mkdir(destination, { recursive: true });
// The staging directory may contain archived immutable assets from previous releases.
// Add them only after generating the current service worker's precache manifest.
await cp(source, destination, { recursive: true });
await rm(resolve(destination, "_headers"), { force: true });
await files(destination);
await writeFile(
  resolve(destination, "_headers"),
  `/*
  X-Robots-Tag: noindex, nofollow
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable
/wasm/*
  Cache-Control: public, max-age=31536000, immutable
/offline-worker.js
  Cache-Control: no-cache
  Content-Type: text/javascript; charset=utf-8
/*.html
  Cache-Control: no-cache
/*.txt
  Cache-Control: no-cache
`,
);
