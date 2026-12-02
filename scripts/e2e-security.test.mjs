import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { secureHTML } from "../deploy/r2/plan.mjs";
import { prepareSyntheticCSP } from "./e2e-security.mjs";

test("the loopback browser stack enforces the deployed CSP and hashes the final protected offline shell", async () => {
  const root = await mkdtemp(join(tmpdir(), "guidance-csp-test-"));
  try {
    const script = 'window.synthetic = "https://127.0.0.1:3371";';
    const html = `<html><head><script>${script}</script></head><body>Synthetic only</body></html>`;
    for (const page of [
      "",
      "search",
      "favorites",
      "schedule",
      "documents",
      "map",
    ]) {
      await mkdir(join(root, page), { recursive: true });
      await writeFile(join(root, page, "index.html"), html);
      await writeFile(
        join(root, page, "index.txt"),
        "synthetic static payload",
      );
    }
    await mkdir(join(root, "_next/static"), { recursive: true });
    await writeFile(
      join(root, "_next/static/coverage.js.map"),
      '{"version":3}',
    );
    await writeFile(join(root, "taskly-logo.svg"), "<svg/>");
    await prepareSyntheticCSP(root);
    const protectedHTML = await readFile(join(root, "map/index.html"), "utf8");
    const expected = secureHTML(
      html,
      "https://127.0.0.1:3371",
      "https://127.0.0.1:3373",
    );
    assert.equal(
      protectedHTML,
      expected.replace(
        /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/,
        (_, before, policy, after) =>
          before +
          policy.replaceAll("https://127.0.0.1:", "http://127.0.0.1:") +
          after,
      ),
    );
    assert.ok(protectedHTML.includes(`<script>${script}</script>`));
    assert.ok(protectedHTML.includes("'wasm-unsafe-eval'"));
    assert.ok(!protectedHTML.includes("'unsafe-eval'"));
    assert.ok(
      protectedHTML.includes(
        `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
      ),
    );
    const worker = await readFile(join(root, "offline-worker.js"), "utf8");
    assert.ok(!worker.includes("coverage.js.map"));
    assert.equal(
      await readFile(join(root, "_next/static/coverage.js.map"), "utf8"),
      '{"version":3}',
    );
    assert.ok(
      worker.includes(
        JSON.stringify({
          path: "/map/",
          sha256: createHash("sha256").update(protectedHTML).digest("hex"),
        }),
      ),
    );
    await prepareSyntheticCSP(root);
    assert.equal(
      await readFile(join(root, "map/index.html"), "utf8"),
      protectedHTML,
    );
    assert.equal(
      await readFile(join(root, "offline-worker.js"), "utf8"),
      worker,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
