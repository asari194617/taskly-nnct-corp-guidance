import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { files, secureHTML } from "../deploy/r2/plan.mjs";
import { generateOfflineShell } from "../deploy/r2/offline-shell.mjs";

export async function prepareSyntheticCSP(root) {
  for (const key of (await files(root)).filter((key) =>
    key.endsWith(".html"),
  )) {
    const path = join(root, key);
    const html = await readFile(path, "utf8");
    if (html.includes('http-equiv="Content-Security-Policy"')) continue;
    // Reuse the deployed CSP, including hashes of the actual inline scripts.
    // Only this disposable loopback stack uses HTTP. Production's HTTPS-only
    // origin validation stays intact, and neither script bytes nor hashes change.
    const secured = secureHTML(
      html,
      "https://127.0.0.1:3371",
      "https://127.0.0.1:3373",
    ).replace(
      /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/,
      (_, before, policy, after) =>
        before +
        policy
          .replaceAll("https://127.0.0.1:3371", "http://127.0.0.1:3371")
          .replaceAll("https://127.0.0.1:3373", "http://127.0.0.1:3373") +
        after,
    );
    await writeFile(path, secured);
  }
  // The native service worker must verify the CSP-protected HTML it serves.
  await generateOfflineShell(root);
}
