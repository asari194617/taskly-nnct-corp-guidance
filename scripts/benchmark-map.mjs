// Synthetic, local-only browser benchmark. This measures VenueMap interaction,
// not Next.js startup, private documents, or production network latency.
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  symlink,
  realpath,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const options = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i],
    value = process.argv[i + 1];
  if (!["--web-dir", "--output", "--repeats", "--cpu"].includes(key) || !value)
    throw new Error(
      "Usage: benchmark-map.mjs [--web-dir path] [--output path] [--repeats 3] [--cpu 4]",
    );
  options.set(key, value);
}
const web = await realpath(
  options.get("--web-dir") || resolve(root, "apps/web"),
);
const repeats = Number(options.get("--repeats") || 3);
const cpu = Number(options.get("--cpu") || 4);
if (
  !Number.isInteger(repeats) ||
  repeats < 1 ||
  repeats > 20 ||
  !Number.isFinite(cpu) ||
  cpu < 1 ||
  cpu > 20
)
  throw new Error("Invalid benchmark repeat count or CPU throttle");
const modules = resolve(web, "node_modules");
const { build } = await import(
  pathToFileURL(resolve(modules, "vite/dist/node/index.js"))
);
const { chromium } = await import(
  pathToFileURL(resolve(modules, "@playwright/test/index.mjs"))
);
const fixture = await mkdtemp(resolve(tmpdir(), "guidance-map-benchmark-"));
let browser, server;
try {
  await symlink(modules, resolve(fixture, "node_modules"));
  await writeFile(
    resolve(fixture, "index.html"),
    '<!doctype html><html lang="ja"><meta charset="utf-8"><title>Synthetic venue-map benchmark</title><div id="root"></div><script type="module" src="/main.tsx"></script></html>',
  );
  await writeFile(
    resolve(fixture, "main.tsx"),
    `
import React, { useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import VenueMap from ${JSON.stringify(resolve(web, "components/venue-map.tsx"))};
import "@openameba/spindle-tokens/dist/css/spindle-tokens-animation.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-font.css";
import "@openameba/spindle-tokens/dist/css/spindle-tokens-spacing-mobile.css";
import "@openameba/spindle-ui/index.css";
import ${JSON.stringify(resolve(web, "app/globals.css"))};

// No source documents, real organizations, identities, or production requests.
const drawing = document.createElement("canvas");
drawing.width = 3600; drawing.height = 2546;
const ctx = drawing.getContext("2d")!;
ctx.fillStyle = "white"; ctx.fillRect(0, 0, drawing.width, drawing.height);
ctx.strokeStyle = "black"; ctx.lineWidth = 4; ctx.fillStyle = "black"; ctx.font = "32px sans-serif";
const booths = Array.from({ length: 121 }, (_, i) => ({ booth: i + 1, x: .06 + (i % 11) * .08, y: .08 + Math.floor(i / 11) * .075, width: .05, height: .045 }));
for (const b of booths) { ctx.strokeRect(b.x * 3600, b.y * 2546, b.width * 3600, b.height * 2546); ctx.fillText(String(b.booth), b.x * 3600 + 15, b.y * 2546 + 55); }
const mapURL = drawing.toDataURL("image/png");
const documents = [{ id: "synthetic-map", title: "合成会場マップ", kind: "map", mime_type: "image/png", file_name: "synthetic.png", source_page: 1, url: "/api/documents/synthetic-map", image_width: 3600, image_height: 2546, booths }];
const companies = ["AM", "PM"].flatMap(session => booths.map(b => ({ id: session + "-" + b.booth, name: "架空の検証企業" + b.booth, session, booth: b.booth, industries: ["合成業種" + b.booth % 8], source_page: 1 })));
const saved = new Set(["AM-3", "AM-20", "AM-45"]), assigned = new Set(["AM-10", "AM-60"]);
const originalFetch = window.fetch;
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "http://127.0.0.1:3071/api/documents/synthetic-map/url") return new Response(JSON.stringify({ url: mapURL, expires_at: "2030-05-14T10:00:00Z" }), { headers: { "Content-Type": "application/json" } });
  return originalFetch(input, init);
};
function App() {
  const [session, setSession] = useState<"AM" | "PM">("AM"), [selected, setSelected] = useState<string>();
  const select = useCallback((company) => setSelected(company.id), []), expired = useCallback(() => {}, []);
  return <VenueMap documents={documents} companies={companies} session={session} selectedCompanyId={selected} onSelectCompany={select} onSessionChange={setSession} onExpired={expired} savedCompanyIds={saved} assignedCompanyIds={assigned} />;
}
createRoot(document.getElementById("root")!).render(<App />);
`,
  );
  await build({
    configFile: false,
    root: fixture,
    publicDir: resolve(web, "public"),
    define: {
      "process.env.NEXT_PUBLIC_API_URL": JSON.stringify(
        "http://127.0.0.1:3071",
      ),
    },
    build: {
      outDir: resolve(fixture, "dist"),
      emptyOutDir: true,
      minify: true,
    },
    logLevel: "error",
  });
  const dist = resolve(fixture, "dist");
  const types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
    ".png": "image/png",
  };
  server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const path = resolve(
      dist,
      "." +
        (url.pathname === "/"
          ? "/index.html"
          : decodeURIComponent(url.pathname)),
    );
    if (!path.startsWith(dist + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const bytes = await readFile(path);
      res
        .writeHead(200, {
          "Content-Type": types[extname(path)] || "application/octet-stream",
          "Cache-Control": "no-store",
        })
        .end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  browser = await chromium.launch({ headless: true });
  const results = [];
  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: theme,
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Bound every real request to this disposable fixture server. The signed
    // document metadata is supplied entirely by the synthetic fetch above.
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" && url.port === String(address.port)
        ? route.continue()
        : route.abort("blockedbyclient");
    });
    const session = await page.context().newCDPSession(page);
    await session.send("Performance.enable");
    await session.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    await page.goto(`http://127.0.0.1:${address.port}/`);
    await page.waitForFunction(() => {
      const image = document.querySelector(".venue-map img");
      return (
        image instanceof HTMLImageElement &&
        image.complete &&
        image.naturalWidth === 3600
      );
    });
    await page.locator(".venue-map-booth").last().waitFor();
    const hasEngineMarker = await page
      .locator(".venue-map")
      .getAttribute("data-map-engine");
    if (hasEngineMarker !== null)
      await page.waitForFunction(
        () =>
          document
            .querySelector(".venue-map")
            ?.getAttribute("data-map-engine") === "wasm",
      );
    const backend = hasEngineMarker === null ? "baseline-javascript" : "wasm";
    await page.waitForTimeout(300);
    async function metrics() {
      return Object.fromEntries(
        (await session.send("Performance.getMetrics")).metrics.map((item) => [
          item.name,
          item.value,
        ]),
      );
    }
    for (let repeat = 0; repeat < repeats; repeat++) {
      await page
        .getByRole("button", { name: "マップの表示をリセット", exact: true })
        .click();
      const before = await metrics();
      const interaction = await page.evaluate(async () => {
        const durations = [],
          longTasks = [];
        const observer = new PerformanceObserver((list) =>
          longTasks.push(...list.getEntries().map((entry) => entry.duration)),
        );
        observer.observe({ type: "longtask" });
        const viewport = document.querySelector(".venue-map-viewport");
        const bounds = viewport.getBoundingClientRect();
        let previous = performance.now();
        for (let i = 0; i < 120; i++) {
          viewport.dispatchEvent(
            new WheelEvent("wheel", {
              bubbles: true,
              cancelable: true,
              ctrlKey: true,
              deltaY: i < 60 ? -4 : 4,
              clientX: bounds.left + bounds.width / 2,
              clientY: bounds.top + bounds.height / 2,
            }),
          );
          await new Promise((resolve) => requestAnimationFrame(resolve));
          const now = performance.now();
          durations.push(now - previous);
          previous = now;
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
        observer.disconnect();
        durations.sort((a, b) => a - b);
        return {
          frames: durations.length,
          frameP50Ms: durations[Math.floor(durations.length * 0.5)],
          frameP95Ms: durations[Math.floor(durations.length * 0.95)],
          over33ms: durations.filter((value) => value > 33.34).length,
          longTaskCount: longTasks.length,
          longTaskTotalMs: longTasks.reduce((a, b) => a + b, 0),
          finalZoomDescription: document
            .querySelector(".venue-map-zoom button[aria-description]")
            ?.getAttribute("aria-description"),
        };
      });
      const after = await metrics();
      const deltas = {};
      for (const key of [
        "TaskDuration",
        "ScriptDuration",
        "LayoutDuration",
        "RecalcStyleDuration",
        "LayoutCount",
        "RecalcStyleCount",
      ]) {
        deltas[key] = (after[key] || 0) - (before[key] || 0);
      }
      results.push({
        theme,
        backend,
        repeat: repeat + 1,
        ...interaction,
        metrics: deltas,
      });
    }
    if (errors.length) throw new Error(errors.join("\n"));
    await page.close();
  }
  const report = {
    measuredAt: new Date().toISOString(),
    description:
      "Isolated production-bundled VenueMap, synthetic 242 companies and 121 booths, synthetic 3600x2546 image; no production data or network",
    browser: await browser.version(),
    cpuThrottle: cpu,
    viewport: { width: 1440, height: 900 },
    framesPerSample: 120,
    repeats,
    web,
    results,
  };
  const json = JSON.stringify(report, null, 2);
  if (options.has("--output"))
    await writeFile(resolve(options.get("--output")), `${json}\n`);
  console.log(json);
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(fixture, { recursive: true, force: true });
}
