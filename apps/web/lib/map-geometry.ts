import { MAP_WASM_URL } from "./generated/map-wasm-asset";

export type MapGeometry = {
  backend: "javascript" | "wasm";
  clampZoom: (value: number) => number;
  fitWidth: (
    width: number,
    height: number,
    imageWidth: number,
    imageHeight: number,
  ) => number;
  zoomScroll: (
    scroll: number,
    extent: number,
    previousPoint: number,
    point: number,
    previousZoom: number,
    zoom: number,
  ) => number;
  validBooth: (x: number, y: number, width: number, height: number) => boolean;
  tooltipAxis: (point: number, extent: number, tooltip: number) => number;
};

// Keep the map usable while its small WASM module loads or when a browser's
// policy/network prevents WebAssembly. No private map data enters this module.
export const javascriptGeometry: MapGeometry = {
  backend: "javascript",
  clampZoom: (value) =>
    Number.isNaN(value) ? 100 : Math.round(Math.max(50, Math.min(800, value))),
  fitWidth: (width, height, imageWidth, imageHeight) => {
    if (!Number.isFinite(width) || width <= 0) return 0;
    return [height, imageWidth, imageHeight].every(
      (value) => Number.isFinite(value) && value > 0,
    )
      ? Math.min(width, (height * imageWidth) / imageHeight)
      : width;
  },
  zoomScroll: (scroll, extent, previousPoint, point, previousZoom, zoom) => {
    const fallback = Number.isFinite(scroll) ? scroll : 0;
    if (
      ![scroll, extent, previousPoint, point, previousZoom, zoom].every(
        Number.isFinite,
      ) ||
      extent < 0 ||
      previousZoom <= 0 ||
      zoom <= 0
    )
      return fallback;
    const result =
      (scroll + previousPoint - extent / 2) * (zoom / previousZoom) +
      extent / 2 -
      point;
    return Number.isFinite(result) ? result : fallback;
  },
  validBooth: (x, y, width, height) =>
    [x, y, width, height].every(Number.isFinite) &&
    x >= 0 &&
    y >= 0 &&
    width > 0 &&
    height > 0 &&
    x + width <= 1.001 &&
    y + height <= 1.001,
  tooltipAxis: (point, extent, tooltip) => {
    if (
      ![point, extent, tooltip].every(Number.isFinite) ||
      extent < 0 ||
      tooltip < 0
    )
      return 8;
    let position = point + 12;
    if (position + tooltip > extent - 8) position = point - tooltip - 12;
    return Math.max(8, Math.min(position, extent - tooltip - 8));
  },
};

type Exports = WebAssembly.Exports & {
  map_api_version: () => number;
  map_clamp_zoom: MapGeometry["clampZoom"];
  map_fit_width: MapGeometry["fitWidth"];
  map_zoom_scroll: MapGeometry["zoomScroll"];
  map_valid_booth: (
    x: number,
    y: number,
    width: number,
    height: number,
  ) => number;
  map_tooltip_axis: MapGeometry["tooltipAxis"];
};

let pending: Promise<MapGeometry> | undefined;
export function loadMapGeometry(): Promise<MapGeometry> {
  pending ??= (async () => {
    const response = await fetch(MAP_WASM_URL, { credentials: "same-origin" });
    if (!response.ok) throw new Error("Map module unavailable");
    const { instance } = await WebAssembly.instantiate(
      await response.arrayBuffer(),
      {},
    );
    const exports = instance.exports as Exports;
    if (
      exports.map_api_version?.() !== 1 ||
      [
        "map_clamp_zoom",
        "map_fit_width",
        "map_zoom_scroll",
        "map_valid_booth",
        "map_tooltip_axis",
      ].some((name) => typeof exports[name] !== "function")
    )
      throw new Error("Unsupported map module");
    return {
      backend: "wasm" as const,
      clampZoom: exports.map_clamp_zoom,
      fitWidth: exports.map_fit_width,
      zoomScroll: exports.map_zoom_scroll,
      validBooth: (x: number, y: number, width: number, height: number) =>
        exports.map_valid_booth(x, y, width, height) === 1,
      tooltipAxis: exports.map_tooltip_axis,
    };
  })().catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}
