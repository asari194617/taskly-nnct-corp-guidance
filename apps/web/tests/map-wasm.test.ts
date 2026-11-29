import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { MAP_WASM_URL } from "../lib/generated/map-wasm-asset";

const bytes = new Uint8Array(
  await readFile(resolve(process.cwd(), "public", MAP_WASM_URL.slice(1))),
).buffer;
beforeEach(() => {
  vi.resetModules();
});

it("shares one actual Rust WASM load and keeps geometry compatible with the fallback", async () => {
  const fetchMock = vi.fn(async () => new Response(bytes));
  vi.stubGlobal("fetch", fetchMock);
  const { loadMapGeometry, javascriptGeometry: js } = await import(
    "../lib/map-geometry"
  );
  const pending = loadMapGeometry();
  expect(loadMapGeometry()).toBe(pending);
  const wasm = await pending;
  expect(wasm.backend).toBe("wasm");
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(MAP_WASM_URL, {
    credentials: "same-origin",
  });
  for (const value of [
    Number.NaN,
    -Infinity,
    Infinity,
    -1,
    50,
    99.5,
    125,
    800,
    999,
  ])
    expect(wasm.clampZoom(value)).toBe(js.clampZoom(value));
  for (const [width, height, imageWidth, imageHeight] of [
    [1900, 886, 1000, 1000],
    [320, 480, 1000, 1000],
    [0, 0, 0, 0],
    [-1, 100, 200, 300],
    [100, 0, 0, 0],
    [Infinity, 10, 10, 10],
  ])
    expect(wasm.fitWidth(width, height, imageWidth, imageHeight)).toBe(
      js.fitWidth(width, height, imageWidth, imageHeight),
    );
  for (let index = 0; index < 300; index++) {
    const scroll = index * 13,
      extent = 320 + index,
      point = index % 320,
      zoom = 50 + index;
    expect(
      wasm.zoomScroll(scroll, extent, point, point + 5, 100, zoom),
    ).toBeCloseTo(
      js.zoomScroll(scroll, extent, point, point + 5, 100, zoom),
      8,
    );
    expect(wasm.tooltipAxis(point, extent, 200)).toBe(
      js.tooltipAxis(point, extent, 200),
    );
    const x = index / 300;
    expect(wasm.validBooth(x, 0.2, 0.05, 0.1)).toBe(
      js.validBooth(x, 0.2, 0.05, 0.1),
    );
  }
  for (const invalid of [NaN, Infinity, -Infinity]) {
    expect(wasm.validBooth(invalid, 0.2, 0.05, 0.1)).toBe(false);
    expect(wasm.zoomScroll(12, 320, 30, 30, invalid, 100)).toBe(
      js.zoomScroll(12, 320, 30, 30, invalid, 100),
    );
    expect(wasm.tooltipAxis(invalid, 320, 100)).toBe(
      js.tooltipAxis(invalid, 320, 100),
    );
  }
  expect(js.zoomScroll(NaN, 320, 30, 30, 100, 200)).toBe(0);
  expect(js.zoomScroll(Number.MAX_VALUE, 320, 30, 30, 1, 800)).toBe(
    Number.MAX_VALUE,
  );
  expect(js.tooltipAxis(1, -1, 100)).toBe(8);
});

it("allows a new load after a network failure rather than caching the failure", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response(bytes)),
  );
  const { loadMapGeometry } = await import("../lib/map-geometry");
  await expect(loadMapGeometry()).rejects.toThrow("Map module unavailable");
  await expect(loadMapGeometry()).resolves.toHaveProperty("backend", "wasm");
});

it("rejects invalid bytes and incompatible cached module ABIs", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("invalid")),
  );
  const { loadMapGeometry } = await import("../lib/map-geometry");
  await expect(loadMapGeometry()).rejects.toThrow();
  const instantiate = vi.fn();
  vi.stubGlobal("WebAssembly", { instantiate });
  for (const exports of [
    { map_api_version: () => 2 },
    { map_api_version: () => 1 },
  ]) {
    instantiate.mockResolvedValueOnce({
      instance: { exports },
    });
    await expect(loadMapGeometry()).rejects.toThrow("Unsupported map module");
  }
});
