import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { createHash } from "node:crypto";

const directory = new URL("../apps/web/public/wasm/", import.meta.url);
const files = (await readdir(directory)).filter((name) =>
  /^venue-map-core\.[a-f0-9]{16}\.wasm$/.test(name),
);
assert.equal(files.length, 1, "exactly one content-addressed map kernel");
const bytes = await readFile(new URL(files[0], directory));
const module = await WebAssembly.compile(bytes);
const { exports: kernel } = await WebAssembly.instantiate(module);

test("the built Rust module is content-addressed and imports no host capabilities", () => {
  assert.equal(
    files[0],
    `venue-map-core.${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.wasm`,
  );
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  assert.equal(kernel.map_api_version(), 1);
  assert.ok(
    bytes.length < 16_384,
    "small camera kernel avoids a large first-load payload",
  );
});

test("the actual WASM preserves the drawing point across zoom in and out", () => {
  for (const extent of [0, 320, 886, 1900]) {
    for (const point of [0, extent / 4, extent / 2, extent]) {
      for (const zoom of [50, 100, 125, 800]) {
        const scroll = 1200;
        const next = kernel.map_zoom_scroll(
          scroll,
          extent,
          point,
          point,
          100,
          zoom,
        );
        const restored = kernel.map_zoom_scroll(
          next,
          extent,
          point,
          point,
          zoom,
          100,
        );
        assert.ok(Math.abs(restored - scroll) < 0.000001);
      }
    }
  }
});

test("the actual WASM handles fitting, booth bounds, hover edges and zoom limits", () => {
  assert.equal(kernel.map_fit_width(1900, 886, 1000, 1000), 886);
  assert.equal(kernel.map_fit_width(320, 480, 1000, 1000), 320);
  assert.equal(kernel.map_clamp_zoom(999), 800);
  assert.equal(kernel.map_clamp_zoom(-1), 50);
  assert.equal(kernel.map_clamp_zoom(Number.NaN), 100);
  assert.equal(kernel.map_valid_booth(0.9, 0.9, 0.1, 0.1), 1);
  assert.equal(kernel.map_valid_booth(-0.1, 0, 0.1, 0.1), 0);
  assert.equal(kernel.map_tooltip_axis(990, 1000, 200), 778);
});
