import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { secureHTML } from "../deploy/r2/plan.mjs";
import { generateOfflineShell } from "../deploy/r2/offline-shell.mjs";

export async function prepareSyntheticCSP(root) {
  // Coverage builds also contain source maps. They stay local to the test
  // stack; do not relax the production deployment asset allowlist for them.
  const pages = [];
  async function collect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink())
        throw new Error("Synthetic UI symlinks are forbidden");
      if (entry.isDirectory()) await collect(path);
      else if (entry.isFile() && entry.name.endsWith(".html")) pages.push(path);
    }
  }
  await collect(root);
  for (const path of pages) {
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
