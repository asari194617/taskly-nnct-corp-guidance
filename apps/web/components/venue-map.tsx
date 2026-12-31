"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import { Checkbox } from "@openameba/spindle-ui/Form/Checkbox";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { Button } from "@openameba/spindle-ui/Button";
import { IconButton } from "@openameba/spindle-ui/IconButton";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { SegmentedControl } from "@openameba/spindle-ui/SegmentedControl";
import { InlineNotification } from "@openameba/spindle-ui/InlineNotification";
import { APIError, documentURL } from "../lib/api";
import type { Company, Document } from "../lib/types";
import { Icon } from "./icons";
import { useOffline } from "./offline-context";
import { readOfflineMap, saveOfflineMap } from "../lib/offline-store";
import "./venue-map.css";
import IndustryChips from "./industry-chips";
import MapBoothTour from "./map-booth-tour";
import VenueMapLabels from "./venue-map-labels";
import { javascriptGeometry, loadMapGeometry } from "../lib/map-geometry";

type Booth = {
  booth: number;
  x: number;
  y: number;
  width: number;
  height: number;
};
type MapDocument = Document & {
  booths?: Booth[];
  image_width?: number;
  image_height?: number;
};
type Props = {
  documents: MapDocument[];
  companies: Company[];
  session: "AM" | "PM";
  selectedCompanyId?: string;
  onSelectCompany: (company: Company) => void;
  onSessionChange: (session: "AM" | "PM") => void;
  onExpired: () => void;
  savedCompanyIds?: ReadonlySet<string>;
  assignedCompanyIds?: ReadonlySet<string>;
  search?: string;
  industries?: string[];
  mode?: "fullscreen" | "embedded";
  detailPanelOpen?: boolean;
  boothTourEnabled?: boolean;
  detailPanel?: ReactNode;
  onlySaved?: boolean;
  onlyAssigned?: boolean;
  onFiltersChange?: (patch: Partial<Filters>) => void;
};

type Filters = {
  q: string;
  industries: string[];
  saved: boolean;
  assigned: boolean;
};
const normalized = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase("ja").replace(/\s+/g, "");
const supportsHoverPreview = () =>
  window.matchMedia?.("(hover: hover) and (pointer: fine)").matches === true;
const panDirections = [
  { key: "ArrowLeft", label: "左", dx: -80, dy: 0, angle: 180 },
  { key: "ArrowUp", label: "上", dx: 0, dy: -80, angle: -90 },
  { key: "ArrowDown", label: "下", dx: 0, dy: 80, angle: 90 },
  { key: "ArrowRight", label: "右", dx: 80, dy: 0, angle: 0 },
];
const floorButtonLabels = new Map([
  ["arena-map", "1F アリーナ"],
  ["lunch-map", "2F 昼食休憩室"],
]);
const mapAreaLegend = [
  { key: "booth", label: "出展ブース" },
  { key: "reception", label: "受付・荷物受付" },
  { key: "rest", label: "昼食休憩室" },
  { key: "access", label: "出入口・階段・トイレ" },
  { key: "restricted", label: "立ち入り不可" },
];

function mapOverlays(element: HTMLElement) {
  const root = element.closest(".venue-map");
  return Array.from(
    root?.querySelectorAll<HTMLElement>(
      ".venue-map-floating:not(.venue-map-preview), .map-company-panel",
    ) ?? [],
  );
}

function revealBooth(
  element: HTMLElement,
  target: HTMLElement,
  overlays = mapOverlays(element),
) {
  const bounds = element.getBoundingClientRect();
  const selected = target.getBoundingClientRect();
  const padding = 16;
  const revealOffscreen = () => {
    // A highly zoomed booth may not fit anywhere; preserve its useful edge.
    if (selected.right <= bounds.left)
      element.scrollLeft -= bounds.left + padding - selected.left;
    else if (selected.left >= bounds.right)
      element.scrollLeft += selected.right - bounds.right + padding;
    if (selected.bottom <= bounds.top)
      element.scrollTop -= bounds.top + padding - selected.top;
    else if (selected.top >= bounds.bottom)
      element.scrollTop += selected.bottom - bounds.bottom + padding;
  };
  const obstacles = overlays
    .filter((overlay) => !overlay.inert)
    .map((overlay) => overlay.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.height > 0);
  const intersects = (left: number, top: number, obstacle: DOMRect) =>
    left + selected.width > obstacle.left &&
    left < obstacle.right &&
    top + selected.height > obstacle.top &&
    top < obstacle.bottom;
  const minX = bounds.left + padding;
  const maxX = bounds.right - selected.width - padding;
  const minY = bounds.top + padding;
  const maxY = bounds.bottom - selected.height - padding;
  if (minX > maxX || minY > maxY) {
    revealOffscreen();
    return;
  }
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));
  const xs = [selected.left, minX, maxX];
  const ys = [selected.top, minY, maxY];
  for (const rect of obstacles) {
    xs.push(rect.left - selected.width - padding, rect.right + padding);
    ys.push(rect.top - selected.height - padding, rect.bottom + padding);
  }
  let best: { left: number; top: number; distance: number } | undefined;
  for (const x of xs) {
    const left = clamp(x, minX, maxX);
    for (const y of ys) {
      const top = clamp(y, minY, maxY);
      if (obstacles.some((rect) => intersects(left, top, rect))) continue;
      const distance = (left - selected.left) ** 2 + (top - selected.top) ** 2;
      if (!best || distance < best.distance) best = { left, top, distance };
    }
  }
  // Find the nearest free rectangle against every visible overlay together,
  // rather than moving a booth out of one control and underneath another.
  if (best) {
    element.scrollLeft -= best.left - selected.left;
    element.scrollTop -= best.top - selected.top;
  } else revealOffscreen();
}

export default function VenueMap({
  documents,
  companies,
  session,
  selectedCompanyId,
  onSelectCompany,
  onSessionChange,
  onExpired,
  savedCompanyIds,
  assignedCompanyIds,
  search,
  industries: chosenIndustries,
  mode = "fullscreen",
  detailPanelOpen = false,
  boothTourEnabled = false,
  detailPanel,
  onlySaved,
  onlyAssigned,
  onFiltersChange,
}: Props) {
  const [geometry, setGeometry] = useState(javascriptGeometry);
  useEffect(() => {
    let disposed = false;
    void loadMapGeometry()
      .then((engine) => {
        if (!disposed) setGeometry(engine);
      })
      .catch(() => {
        /* The JavaScript fallback keeps the map operable. */
      });
    return () => {
      disposed = true;
    };
  }, []);
  const offline = useOffline();
  const offlineRef = useRef(offline);
  offlineRef.current = offline;
  const images = useMemo(
    () =>
      documents.filter(
        (item) => item.kind === "map" && item.mime_type.startsWith("image/"),
      ),
    [documents],
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [panControls, setPanControls] = useState(false);
  const [previewCompanyId, setPreviewCompanyId] = useState<string | null>(null);
  const [boothTourVisible, setBoothTourVisible] = useState(false);
  const componentId = useId();
  const embedded = mode === "embedded";
  const panelOpen = detailPanelOpen && !embedded;
  const [localFilters, setLocalFilters] = useState<Filters>({
    q: "",
    industries: [],
    saved: false,
    assigned: false,
  });
  const filters = {
    q: search ?? localFilters.q,
    industries: chosenIndustries ?? localFilters.industries,
    saved: onlySaved ?? localFilters.saved,
    assigned: onlyAssigned ?? localFilters.assigned,
  };
  function changeFilters(patch: Partial<Filters>) {
    setLocalFilters((value) => ({ ...value, ...patch }));
    onFiltersChange?.(patch);
  }
  const [floor, setFloor] = useState(images[0]?.id || "");
  const [url, setURL] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(100);
  const [viewReset, setViewReset] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const centeredView = useRef("");
  const [attempt, setAttempt] = useState(0);
  const [imageSize, setImageSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const highlighted = useRef<HTMLButtonElement | null>(null);
  const viewport = useRef<HTMLElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const loadedSource = useRef<{ floor: string; url: string } | null>(null);
  const mapRoot = useRef<HTMLElement | null>(null);
  const bottomControls = useRef<HTMLDivElement | null>(null);
  const previewTooltip = useRef<HTMLDivElement | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const positionPreview = useCallback(() => {
    const tooltip = previewTooltip.current;
    const root = mapRoot.current;
    const trigger = previewTrigger.current;
    if (!tooltip || !root || !trigger) return;
    const bounds = root.getBoundingClientRect();
    const size = tooltip.getBoundingClientRect();
    const booth = trigger.getBoundingClientRect();
    // Share an edge with the booth so the pointer can cross at any speed.
    const left = booth.left + booth.width / 2 - bounds.left - size.width / 2;
    const top =
      booth.bottom + size.height <= bounds.bottom
        ? booth.bottom
        : booth.top - size.height;
    tooltip.style.left = `${Math.max(8, Math.min(left, bounds.width - size.width - 8))}px`;
    tooltip.style.top = `${Math.max(0, top - bounds.top)}px`;
  }, []);
  const leavePreview = useCallback((event: ReactPointerEvent) => {
    const next = event.relatedTarget;
    const trigger = previewTrigger.current;
    if (
      next instanceof Node &&
      (previewTooltip.current?.contains(next) || trigger?.contains(next))
    )
      return;
    if (
      trigger !== document.activeElement ||
      !trigger?.matches(":focus-visible")
    )
      setPreviewCompanyId(null);
  }, []);

  const zoomValue = useRef(zoom);
  const renderedZoom = useRef(zoom);
  renderedZoom.current = zoom;
  const zoomFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
    },
    [],
  );
  const zoomAnchor = useRef<{ left: number; top: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
    moved: boolean;
    distance: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [focusedBooth, setFocusedBooth] = useState<number | null>(null);
  const applyZoomAnchor = useCallback(() => {
    const element = viewport.current,
      anchor = zoomAnchor.current;
    if (!element || !anchor) return;
    element.scrollLeft = anchor.left;
    element.scrollTop = anchor.top;
    zoomAnchor.current = null;
    // A pinch can end before its queued frame. Continue one-finger panning
    // from the displayed camera, rather than jumping back to its old offset.
    const point =
      pointers.current.size === 1
        ? [...pointers.current.values()][0]
        : undefined;
    if (point && gesture.current) {
      gesture.current.x = point.x;
      gesture.current.y = point.y;
      gesture.current.left = element.scrollLeft;
      gesture.current.top = element.scrollTop;
    }
  }, []);
  const changeZoom = useCallback(
    (
      value: number,
      point?: { x: number; y: number },
      previousPoint?: { x: number; y: number },
      deferred = false,
    ) => {
      const next = geometry.clampZoom(value),
        element = viewport.current;
      if (element) {
        const bounds = element.getBoundingClientRect();
        const x = point ? point.x - bounds.left : element.clientWidth / 2;
        const y = point ? point.y - bounds.top : element.clientHeight / 2;
        const previousX = previousPoint ? previousPoint.x - bounds.left : x;
        const previousY = previousPoint ? previousPoint.y - bounds.top : y;
        zoomAnchor.current = {
          left: geometry.zoomScroll(
            zoomAnchor.current?.left ?? element.scrollLeft,
            element.clientWidth,
            previousX,
            x,
            zoomValue.current,
            next,
          ),
          top: geometry.zoomScroll(
            zoomAnchor.current?.top ?? element.scrollTop,
            element.clientHeight,
            previousY,
            y,
            zoomValue.current,
            next,
          ),
        };
      }
      zoomValue.current = next;
      const commit = (synchronous = false) => {
        zoomFrame.current = null;
        if (renderedZoom.current === zoomValue.current) applyZoomAnchor();
        // Finish the queued frame before paint; otherwise React may defer it
        // until the following frame and halve the visible gesture frame rate.
        if (synchronous) flushSync(() => setZoom(zoomValue.current));
        else setZoom(zoomValue.current);
      };
      if (deferred) {
        if (zoomFrame.current === null)
          zoomFrame.current = requestAnimationFrame(() => commit(true));
      } else {
        if (zoomFrame.current !== null) cancelAnimationFrame(zoomFrame.current);
        commit();
      }
    },
    [geometry, applyZoomAnchor],
  );
  function resetView() {
    changeZoom(100);
    setViewReset((value) => value + 1);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: Floor/mode changes can replace or resize the viewport before a resize event occurs.
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () =>
      setViewportSize((previous) => {
        const width = element.clientWidth,
          height = element.clientHeight;
        return previous.width === width && previous.height === height
          ? previous
          : { width, height };
      });
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(element);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [floor, embedded]);
  useLayoutEffect(() => {
    zoomValue.current = zoom;
    applyZoomAnchor();
  }, [zoom, applyZoomAnchor]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reattach to the viewport when switching floor documents; changeZoom only reads stable refs.
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      changeZoom(
        zoomValue.current * Math.exp(-event.deltaY * 0.005),
        {
          x: event.clientX,
          y: event.clientY,
        },
        undefined,
        true,
      );
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [floor, changeZoom]);
  function pan({ dx, dy }: (typeof panDirections)[number]) {
    const area = viewport.current;
    if (!area) return;
    area.scrollLeft += dx;
    area.scrollTop += dy;
  }
  function pointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!pointers.current.size) suppressClick.current = false;
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const element = event.currentTarget,
      points = [...pointers.current.values()];
    gesture.current = {
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
      moved: false,
      distance:
        points.length > 1
          ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
          : 0,
    };
    if (points.length > 1) {
      suppressClick.current = true;
      event.preventDefault();
    }
  }
  function pointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return;
    const oldPoints = [...pointers.current.values()];
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    const points = [...pointers.current.values()],
      previous = gesture.current;
    if (points.length > 1) {
      const distance = Math.hypot(
        points[0].x - points[1].x,
        points[0].y - points[1].y,
      );
      if (previous.distance > 0)
        changeZoom(
          (zoomValue.current * distance) / previous.distance,
          {
            x: (points[0].x + points[1].x) / 2,
            y: (points[0].y + points[1].y) / 2,
          },
          {
            x: (oldPoints[0].x + oldPoints[1].x) / 2,
            y: (oldPoints[0].y + oldPoints[1].y) / 2,
          },
          true,
        );
      previous.distance = distance;
      suppressClick.current = true;
      previous.moved = true;
    } else {
      const dx = event.clientX - previous.x,
        dy = event.clientY - previous.y;
      if (!previous.moved && Math.hypot(dx, dy) < 6) return;
      previous.moved = true;
      suppressClick.current = true;
      event.currentTarget.scrollLeft = previous.left - dx;
      event.currentTarget.scrollTop = previous.top - dy;
    }
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragging(true);
    event.preventDefault();
  }
  function pointerEnd(event: ReactPointerEvent<HTMLElement>) {
    pointers.current.delete(event.pointerId);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    const point = [...pointers.current.values()][0];
    gesture.current = point
      ? {
          x: point.x,
          y: point.y,
          left: event.currentTarget.scrollLeft,
          top: event.currentTarget.scrollTop,
          moved: true,
          distance: 0,
        }
      : null;
    if (!point) setDragging(false);
  }
  const current = images.find((item) => item.id === floor);
  const vector = current?.mime_type === "image/svg+xml";
  const mapLabels = vector ? current.map_labels : undefined;
  const layered = mapLabels !== undefined;
  const mapLegend = useMemo(
    () =>
      vector
        ? mapAreaLegend.filter(({ key }) => current?.map_legend?.includes(key))
        : [],
    [current, vector],
  );
  const themed = mapLegend.length > 0;
  const imageWidth = current?.image_width || imageSize?.width || 0;
  const imageHeight = current?.image_height || imageSize?.height || 0;
  const fittedWidth = geometry.fitWidth(
    viewportSize.width,
    viewportSize.height,
    imageWidth,
    imageHeight,
  );
  const boardWidth = (fittedWidth * zoom) / 100;
  const boardHeight = imageWidth ? (boardWidth * imageHeight) / imageWidth : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Image completion retries real stage geometry even when descriptor dimensions stay unchanged.
  useLayoutEffect(() => {
    const element = viewport.current,
      key = `${floor}:${viewReset}`;
    if (
      !url ||
      loading ||
      !element ||
      !stage.current ||
      loadedSource.current?.floor !== floor ||
      loadedSource.current.url !== url ||
      !viewportSize.width ||
      !viewportSize.height ||
      !imageWidth ||
      !imageHeight ||
      centeredView.current === key
    )
      return;
    // Mounting the padded drawing can introduce scrollbars. Settle the actual
    // viewport dimensions before treating its initial position as established.
    if (
      element.clientWidth !== viewportSize.width ||
      element.clientHeight !== viewportSize.height
    ) {
      setViewportSize({
        width: element.clientWidth,
        height: element.clientHeight,
      });
      return;
    }
    // Padding leaves room to drag even when the whole drawing fits on screen.
    const left = boardWidth / 2;
    const top = (boardWidth * imageHeight) / imageWidth / 2;
    element.scrollLeft = left;
    element.scrollTop = top;
    if (
      Math.abs(element.scrollLeft - left) < 1 &&
      Math.abs(element.scrollTop - top) < 1
    )
      centeredView.current = key;
  }, [
    url,
    loading,
    floor,
    viewReset,
    viewportSize,
    imageWidth,
    imageHeight,
    imageSize,
    boardWidth,
  ]);
  const available = useMemo(
    () =>
      new Map(
        companies
          .filter((company) => company.session === session)
          .map((company) => [company.booth, company]),
      ),
    [companies, session],
  );
  const booths = useMemo(
    () =>
      (current?.booths || [])
        .filter(
          (booth) =>
            Number.isInteger(booth.booth) &&
            booth.booth > 0 &&
            geometry.validBooth(booth.x, booth.y, booth.width, booth.height),
        )
        .sort((a, b) => a.booth - b.booth),
    [current, geometry],
  );

  const industries = useMemo(
    () =>
      [...new Set(companies.flatMap((item) => item.industries))].sort((a, b) =>
        a.localeCompare(b, "ja"),
      ),
    [companies],
  );
  const boothNumbers = useMemo(
    () => new Set(booths.map((booth) => booth.booth)),
    [booths],
  );
  const searchIndex = useMemo(
    () =>
      new Map(
        companies.map((company) => [
          company.id,
          normalized(`${company.name} ${company.booth}`),
        ]),
      ),
    [companies],
  );
  const query = normalized(filters.q);
  const matching = useMemo(
    () =>
      companies.filter(
        (company) =>
          company.session === session &&
          available.has(company.booth) &&
          boothNumbers.has(company.booth) &&
          (!query || searchIndex.get(company.id)?.includes(query)) &&
          (!filters.industries.length ||
            filters.industries.some((value) =>
              company.industries.includes(value),
            )) &&
          (!filters.saved || savedCompanyIds?.has(company.id)) &&
          (!filters.assigned || assignedCompanyIds?.has(company.id)),
      ),
    [
      companies,
      session,
      available,
      boothNumbers,
      query,
      searchIndex,
      filters.industries,
      filters.saved,
      filters.assigned,
      savedCompanyIds,
      assignedCompanyIds,
    ],
  );
  const matchedIds = useMemo(
    () => new Set(matching.map((company) => company.id)),
    [matching],
  );
  // The guide moves focus to its booth and owns Escape until it closes.
  const previewCompany =
    !embedded && !boothTourVisible && previewCompanyId
      ? matching.find((company) => company.id === previewCompanyId)
      : undefined;
  const keyboardBooths = useMemo(
    () =>
      booths.filter((booth) => {
        const company = available.get(booth.booth);
        return company && matchedIds.has(company.id);
      }),
    [booths, available, matchedIds],
  );
  const tabBooth =
    keyboardBooths.find((booth) => booth.booth === focusedBooth)?.booth ??
    keyboardBooths.find(
      (booth) => available.get(booth.booth)?.id === selectedCompanyId,
    )?.booth ??
    keyboardBooths[0]?.booth;
  const activeFilters = [
    filters.q,
    ...filters.industries,
    filters.saved && "気になる",
    filters.assigned && "指定企業",
  ].filter(Boolean);

  // Reserve the actual control stack height, including wrapped floor names.
  // The controls keep their right-bottom anchor when a company pane opens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Document/mode changes recreate the measured controls even when their refs keep the same identity.
  useLayoutEffect(() => {
    const controls = bottomControls.current;
    const root = mapRoot.current;
    if (!controls || !root) return;
    const measure = () => {
      const bounds = controls.getBoundingClientRect();
      root.style.setProperty("--map-controls-height", `${bounds.height}px`);
      root.style.setProperty("--map-controls-width", `${bounds.width}px`);
    };
    measure();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measure);
      observer.observe(controls);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [current?.id, embedded]);

  useLayoutEffect(() => {
    if (!previewCompany) return;
    const area = viewport.current;
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setPreviewCompanyId(null);
    }
    positionPreview();
    area?.addEventListener("scroll", positionPreview);
    document.addEventListener("keydown", dismiss, true);
    return () => {
      area?.removeEventListener("scroll", positionPreview);
      document.removeEventListener("keydown", dismiss, true);
    };
  }, [previewCompany, positionPreview]);
  useEffect(() => {
    const media = window.matchMedia?.("(hover: hover) and (pointer: fine)");
    const changed = () => {
      if (!media?.matches) setPreviewCompanyId(null);
    };
    media?.addEventListener?.("change", changed);
    window.addEventListener("resize", positionPreview);
    return () => {
      window.removeEventListener("resize", positionPreview);
      media?.removeEventListener?.("change", changed);
    };
  }, [positionPreview]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A session switch must dismiss a preview even though the reset only writes state.
  useEffect(() => {
    setPreviewCompanyId(null);
  }, [session]);

  useEffect(() => {
    if (!selectedCompanyId) return;
    const arena = images.find((item) => item.booths?.length);
    if (arena) setFloor(arena.id);
  }, [selectedCompanyId, images]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry attempts and account generations deliberately abort and restart map loading.
  useEffect(() => {
    setPreviewCompanyId(null);
    if (!floor) return;
    const controller = new AbortController();
    loadedSource.current = null;
    const cacheSession = offlineRef.current.session;
    let disposed = false;
    let objectURL: string | null = null;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15_000);
    setURL("");
    setLoading(true);
    setError("");
    setImageSize(null);
    pointers.current.clear();
    gesture.current = null;
    suppressClick.current = false;
    setDragging(false);
    const showBlob = (blob: Blob) => {
      if (disposed) return;
      objectURL = URL.createObjectURL(blob);
      loadedSource.current = { floor, url: objectURL };
      setURL(objectURL);
    };
    const restore = async () => {
      const blob = cacheSession
        ? await readOfflineMap(cacheSession, floor)
        : null;
      if (!blob || disposed) return false;
      showBlob(blob);
      return true;
    };
    void (async () => {
      try {
        if (offlineRef.current.offline) {
          if (await restore()) return;
          setError("この地図は保存されていません。接続して取得してください。");
          return;
        }
        const signed = await documentURL(floor, controller.signal);
        if (disposed) return;
        if (await restore()) return;
        if (!cacheSession) {
          loadedSource.current = { floor, url: signed.url };
          setURL(signed.url);
          return;
        }
        const response = await fetch(signed.url, {
          credentials: "omit",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("地図を取得できませんでした。");
        const blob = await response.blob();
        if (!blob.type.startsWith("image/") || !blob.size)
          throw new Error("地図を読み込めませんでした。");
        if (disposed || controller.signal.aborted) return;
        await saveOfflineMap(cacheSession, floor, blob);
        if (!disposed) showBlob(blob);
      } catch (cause) {
        if (disposed || (controller.signal.aborted && !timedOut)) return;
        if (
          cause instanceof APIError &&
          (cause.status === 401 || cause.status === 403)
        ) {
          onExpired();
          return;
        }
        const transport =
          timedOut ||
          cause instanceof TypeError ||
          (typeof cause === "object" &&
            cause !== null &&
            "name" in cause &&
            cause.name === "AbortError");
        if (transport && (await restore())) {
          offlineRef.current.onOffline();
          return;
        }
        if (transport) offlineRef.current.onOffline();
        if (!disposed)
          setError(
            transport
              ? "この地図は保存されていません。接続して取得してください。"
              : cause instanceof Error
                ? cause.message
                : "マップを読み込めませんでした。",
          );
      } finally {
        clearTimeout(timer);
        if (!disposed) setLoading(false);
      }
    })();
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller.abort();
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [floor, attempt, onExpired, offline.session?.generation]);

  useEffect(() => {
    if (!embedded) {
      const previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = previous;
      };
    }
  }, [embedded]);

  // Selection can reveal a booth, but never changes a user's chosen zoom.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Every listed state changes the selected booth or an overlay's DOM geometry, which is read through refs below.
  useEffect(() => {
    const element = viewport.current,
      target = highlighted.current;
    if (
      !url ||
      loading ||
      !element ||
      !target ||
      !element.clientWidth ||
      loadedSource.current?.floor !== floor ||
      loadedSource.current.url !== url
    )
      return;
    const overlays = mapOverlays(element);
    const reveal = () => revealBooth(element, target, overlays);
    reveal();
    if (overlays.length && typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(reveal);
      overlays.forEach((overlay) => {
        observer.observe(overlay);
      });
      return () => observer.disconnect();
    }
  }, [
    url,
    loading,
    floor,
    selectedCompanyId,
    session,
    imageSize,
    panelOpen,
    viewportSize,
    filtersOpen,
    resultsOpen,
    legendOpen,
  ]);

  // Hover/zoom updates do not rebuild every accessible booth button.
  const boothElements = useMemo(
    () =>
      booths.map((booth) => {
        const company = available.get(booth.booth),
          isSelected = Boolean(company && company.id === selectedCompanyId);
        const isAssigned = Boolean(
            company && assignedCompanyIds?.has(company.id),
          ),
          isSaved = Boolean(company && savedCompanyIds?.has(company.id));
        return (
          <button
            key={booth.booth}
            type="button"
            className="venue-map-booth"
            ref={isSelected ? highlighted : undefined}
            disabled={!company || !matchedIds.has(company.id)}
            aria-label={`${session === "AM" ? "午前" : "午後"} ブース ${booth.booth} ${company?.name || "出展なし"}`}
            aria-pressed={isSelected}
            tabIndex={booth.booth === tabBooth ? 0 : -1}
            onFocus={(event) => {
              setFocusedBooth(booth.booth);
              if (!event.currentTarget.matches(":focus-visible")) return;
              if (!boothTourVisible && viewport.current) {
                revealBooth(viewport.current, event.currentTarget);
              }
              if (supportsHoverPreview()) {
                previewTrigger.current = event.currentTarget;
                setPreviewCompanyId(company?.id ?? null);
              }
            }}
            onBlur={(event) => {
              if (
                event.currentTarget === previewTrigger.current &&
                !previewTooltip.current?.matches(":hover")
              )
                setPreviewCompanyId(null);
            }}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse" && supportsHoverPreview()) {
                previewTrigger.current = event.currentTarget;
                setPreviewCompanyId(company?.id ?? null);
              }
            }}
            onPointerLeave={leavePreview}
            onPointerDown={(event) => {
              if (event.pointerType === "touch") setPreviewCompanyId(null);
            }}
            onKeyDown={(event) => {
              const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
              if (!keys.includes(event.key)) return;
              event.preventDefault();
              const index = keyboardBooths.findIndex(
                (item) => item.booth === booth.booth,
              );
              const nextIndex =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? keyboardBooths.length - 1
                    : (index +
                        (event.key === "ArrowLeft" ? -1 : 1) +
                        keyboardBooths.length) %
                      keyboardBooths.length;
              const nextBooth = keyboardBooths[nextIndex];
              if (nextBooth)
                viewport.current
                  ?.querySelector<HTMLButtonElement>(
                    `[data-booth="${nextBooth.booth}"]`,
                  )
                  ?.focus();
            }}
            data-booth={booth.booth}
            aria-description={
              [isAssigned && "指定企業", isSaved && "気になる"]
                .filter(Boolean)
                .join("、") || undefined
            }
            data-match={
              company && matchedIds.has(company.id) ? "true" : "false"
            }
            data-company-id={company?.id}
            data-selected={isSelected ? "true" : undefined}
            data-assigned={isAssigned ? "true" : undefined}
            data-saved={isSaved ? "true" : undefined}
            style={{
              left: `${booth.x * 100}%`,
              top: `${booth.y * 100}%`,
              width: `${booth.width * 100}%`,
              height: `${booth.height * 100}%`,
            }}
            onClick={() => company && onSelectCompany(company)}
          >
            {layered ? (
              <span className="venue-map-booth-number" aria-hidden="true">
                {booth.booth}
              </span>
            ) : (
              <span className="sr-only">{company?.name || "出展なし"}</span>
            )}
          </button>
        );
      }),
    [
      booths,
      available,
      selectedCompanyId,
      assignedCompanyIds,
      savedCompanyIds,
      session,
      tabBooth,
      keyboardBooths,
      boothTourVisible,
      matchedIds,
      onSelectCompany,
      leavePreview,
      layered,
    ],
  );

  return (
    <section
      ref={mapRoot}
      className="venue-map"
      data-themed={themed || undefined}
      data-mode={mode}
      data-map-engine={geometry.backend}
      data-detail-open={panelOpen ? "true" : undefined}
      aria-label={embedded ? "企業のブース位置" : "会場マップ"}
    >
      {!embedded && <h1 className="sr-only">会場マップ</h1>}
      {current ? (
        <>
          {!embedded && (
            <div
              className="venue-map-search-panel venue-map-floating"
              inert={panelOpen}
            >
              <label className="sr-only" htmlFor={`${componentId}-search`}>
                名前・ブース番号
              </label>
              <div className="venue-map-search-row">
                <div className="venue-map-search-input">
                  <span className="venue-map-search-icon" aria-hidden="true">
                    <Icon name="search" size={20} />
                  </span>
                  <TextField
                    id={`${componentId}-search`}
                    type="search"
                    placeholder="名前・ブース番号"
                    value={filters.q}
                    onChange={(event) =>
                      changeFilters({ q: event.target.value })
                    }
                  />
                </div>
                {booths.length > 0 && (
                  <IconButton
                    size="small"
                    variant={activeFilters.length ? "lighted" : "neutral"}
                    aria-label="絞り込み"
                    aria-description={`指定条件${activeFilters.length}件`}
                    aria-pressed={activeFilters.length > 0}
                    aria-expanded={filtersOpen}
                    aria-controls={`${componentId}-filters`}
                    onClick={() => {
                      setFiltersOpen((value) => !value);
                      setResultsOpen(false);
                    }}
                  >
                    <Icon name="filter" size={20} />
                  </IconButton>
                )}
              </div>
              {booths.length > 0 && (
                <div className="venue-map-search-actions">
                  <SegmentedControl
                    selectedId={session}
                    options={[
                      { id: "AM", label: "午前の部" },
                      { id: "PM", label: "午後の部" },
                    ]}
                    onClick={(_, value) =>
                      onSessionChange(value as "AM" | "PM")
                    }
                  />
                  <TextButton
                    aria-expanded={resultsOpen}
                    aria-controls={`${componentId}-results`}
                    onClick={() => {
                      setResultsOpen((value) => !value);
                      setFiltersOpen(false);
                    }}
                  >
                    表示中の一覧（{matching.length}社）
                  </TextButton>
                </div>
              )}
            </div>
          )}
          {!embedded && booths.length > 0 && (
            <p className="sr-only" aria-live="polite" aria-atomic="true">
              会場マップの検索結果は{matching.length}社です。
            </p>
          )}
          {!embedded && filtersOpen && (
            <section
              className="venue-map-sheet venue-map-floating"
              id={`${componentId}-filters`}
              aria-label="マップの絞り込み"
              inert={panelOpen}
            >
              <div className="venue-map-sheet-heading">
                <h2>絞り込み</h2>
                <TextButton onClick={() => setFiltersOpen(false)}>
                  閉じる
                </TextButton>
              </div>
              <IndustryChips
                options={industries}
                selected={filters.industries}
                onChange={(industries) => changeFilters({ industries })}
              />
              <Checkbox
                checked={filters.saved}
                onChange={(event) =>
                  changeFilters({ saved: event.target.checked })
                }
              >
                気になるのみ
              </Checkbox>
              <Checkbox
                checked={filters.assigned}
                onChange={(event) =>
                  changeFilters({ assigned: event.target.checked })
                }
              >
                指定企業のみ
              </Checkbox>
              <TextButton
                onClick={() =>
                  changeFilters({
                    q: "",
                    industries: [],
                    saved: false,
                    assigned: false,
                  })
                }
              >
                条件を解除
              </TextButton>
            </section>
          )}
          {!embedded && resultsOpen && (
            <section
              className="venue-map-sheet venue-map-floating"
              id={`${componentId}-results`}
              aria-label="表示中の一覧"
              inert={panelOpen}
            >
              <div className="venue-map-sheet-heading">
                <h2>一覧（{matching.length}社）</h2>
                <TextButton onClick={() => setResultsOpen(false)}>
                  閉じる
                </TextButton>
              </div>
              {matching.length ? (
                <ul>
                  {[...matching]
                    .sort((a, b) => a.booth - b.booth)
                    .map((company) => (
                      <li key={company.id}>
                        <span className="company-name-link">
                          <TextButton
                            onClick={() => {
                              onSelectCompany(company);
                              setResultsOpen(false);
                            }}
                          >
                            ブース {company.booth}　{company.name}
                          </TextButton>
                        </span>
                      </li>
                    ))}
                </ul>
              ) : (
                <p>条件に合う企業がありません。</p>
              )}
            </section>
          )}
          <div ref={bottomControls} className="venue-map-bottom-right">
            <fieldset
              className="venue-map-zoom venue-map-floating"
              style={{ margin: 0, minWidth: 0 }}
              aria-label="マップの表示操作"
            >
              <IconButton
                variant="neutral"
                size="small"
                aria-label={
                  panControls
                    ? "拡大縮小の操作に戻る"
                    : "マップの移動操作を表示"
                }
                onClick={() => setPanControls((value) => !value)}
              >
                <Icon name={panControls ? "close" : "move"} size={18} />
              </IconButton>
              {panControls ? (
                panDirections.map((direction) => (
                  <IconButton
                    key={direction.key}
                    variant="neutral"
                    size="small"
                    aria-label={`マップの表示範囲を${direction.label}に移動`}
                    onClick={() => pan(direction)}
                  >
                    <Icon
                      name="arrow"
                      size={18}
                      style={{ transform: `rotate(${direction.angle}deg)` }}
                    />
                  </IconButton>
                ))
              ) : (
                <>
                  <IconButton
                    variant="neutral"
                    size="small"
                    aria-label="マップを拡大"
                    disabled={zoom >= 800}
                    onClick={() => changeZoom(zoom + 25)}
                  >
                    <Icon name="plus" size={18} />
                  </IconButton>
                  <IconButton
                    variant="neutral"
                    size="small"
                    aria-label="マップの表示をリセット"
                    aria-description={`現在の倍率 ${zoom}パーセント`}
                    onClick={resetView}
                  >
                    <Icon name="fit" size={18} />
                  </IconButton>
                  <IconButton
                    variant="neutral"
                    size="small"
                    aria-label="マップを縮小"
                    disabled={zoom <= 50}
                    onClick={() => changeZoom(zoom - 25)}
                  >
                    <Icon name="minus" size={18} />
                  </IconButton>
                </>
              )}
            </fieldset>
            {!embedded && (
              <fieldset
                className="venue-map-floors venue-map-floating"
                style={{ margin: 0, minWidth: 0 }}
                aria-label="会場マップの切り替え"
              >
                {images.map((item) => (
                  <Button
                    key={item.id}
                    size="small"
                    aria-pressed={floor === item.id}
                    variant={floor === item.id ? "lighted" : "neutral"}
                    onClick={() => setFloor(item.id)}
                  >
                    {floorButtonLabels.get(item.id) ?? item.title}
                  </Button>
                ))}
              </fieldset>
            )}
          </div>
          {previewCompany && (
            <div
              ref={previewTooltip}
              className="venue-map-preview venue-map-floating"
              onPointerLeave={leavePreview}
              role="status"
              aria-label="ポイント中の企業"
            >
              <Icon name="location" size={18} />
              <div>
                <strong>{previewCompany.name}</strong>
                <span>ブース {previewCompany.booth}</span>
              </div>
            </div>
          )}
          {!embedded && (
            <div className="venue-map-bottom-left">
              <div className="venue-map-legend venue-map-floating">
                <TextButton
                  aria-expanded={legendOpen}
                  aria-controls={`${componentId}-legend`}
                  onClick={() => setLegendOpen((value) => !value)}
                >
                  凡例
                </TextButton>
                {legendOpen && (
                  <ul id={`${componentId}-legend`} aria-label="マップの凡例">
                    {mapLegend.map(({ key, label }) => (
                      <li key={key}>
                        <span data-area={key} aria-hidden="true" />
                        {label}
                      </li>
                    ))}
                    {(!themed || booths.length > 0) && (
                      <>
                        <li>
                          <span data-key="selected" aria-hidden="true" />
                          選択中
                        </li>
                        <li>
                          <span data-key="assigned" aria-hidden="true" />
                          指定企業
                        </li>
                        <li>
                          <span data-key="saved" aria-hidden="true" />
                          気になる
                        </li>
                      </>
                    )}
                  </ul>
                )}
              </div>
            </div>
          )}
          <section
            className="venue-map-viewport"
            ref={viewport}
            aria-label="操作できる会場マップ"
            aria-describedby={`${componentId}-keyboard-help`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: This map region handles arrow-key panning and keyboard zoom without traversing every booth.
            tabIndex={0}
            data-dragging={dragging || undefined}
            onPointerDown={pointerDown}
            onPointerMove={pointerMove}
            onPointerUp={pointerEnd}
            onPointerCancel={pointerEnd}
            onClickCapture={(event) => {
              if (suppressClick.current && event.detail !== 0) {
                event.preventDefault();
                event.stopPropagation();
              }
            }}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              const direction = panDirections.find(
                ({ key }) => key === event.key,
              );
              if (direction) {
                event.preventDefault();
                pan(direction);
              } else if (["+", "=", "-", "0"].includes(event.key)) {
                event.preventDefault();
                if (event.key === "0") resetView();
                else
                  changeZoom(
                    zoomValue.current + (event.key === "-" ? -25 : 25),
                  );
              }
            }}
          >
            {loading ? (
              <div className="venue-map-loading" role="status">
                マップを読み込んでいます
              </div>
            ) : url ? (
              <div
                className="venue-map-stage"
                ref={stage}
                style={{
                  width: boardWidth ? `${boardWidth}px` : `${zoom}%`,
                  height: boardHeight ? `${boardHeight}px` : undefined,
                  padding: `${viewportSize.height / 2}px ${viewportSize.width / 2}px`,
                }}
              >
                <div
                  className="venue-map-canvas"
                  data-vector={vector || undefined}
                  data-layered={layered || undefined}
                  style={{
                    width: (vector ? boardWidth : fittedWidth) || "100%",
                    // Size the vector drawing at the visible zoom so the browser
                    // paints its paths there, without scaling a composited bitmap.
                    transform: vector ? undefined : `scale(${zoom / 100})`,
                  }}
                >
                  {/* biome-ignore lint/performance/noImgElement: Static export displays authenticated presigned R2/blob map images directly; an image optimizer cannot authenticate or preserve this offline source. */}
                  <img
                    src={url}
                    alt={current.title}
                    width={current.image_width}
                    height={current.image_height}
                    draggable={false}
                    onLoad={(event) =>
                      setImageSize({
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight,
                      })
                    }
                    onError={() => {
                      setURL("");
                      setError(
                        "マップを読み込めませんでした。再読み込みしてください。",
                      );
                    }}
                  />
                  {boothElements}
                  {mapLabels && loadedSource.current?.floor === floor && (
                    <VenueMapLabels
                      labels={mapLabels}
                      floors={images}
                      changeFloor={(id) => {
                        viewport.current?.focus({ preventScroll: true });
                        setFloor(id);
                      }}
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="venue-map-loading">
                <Button
                  variant="outlined"
                  onClick={() => setAttempt((value) => value + 1)}
                >
                  再読み込み
                </Button>
              </div>
            )}
          </section>
        </>
      ) : (
        <p className="venue-map-empty">マップはまだ登録されていません。</p>
      )}
      {error && (
        <div className="venue-map-error venue-map-floating">
          <InlineNotification.Frame visible variant="error" role="alert">
            <InlineNotification.Text>{error}</InlineNotification.Text>
          </InlineNotification.Frame>
        </div>
      )}
      {!embedded && detailPanel}
      {current &&
        keyboardBooths.length > 0 &&
        !embedded &&
        boothTourEnabled &&
        !panelOpen &&
        !loading &&
        !error &&
        url &&
        imageSize &&
        imageSize.width > 0 &&
        imageSize.height > 0 && (
          <MapBoothTour
            viewportRef={viewport}
            onVisibleChange={setBoothTourVisible}
          />
        )}
      <p id={`${componentId}-keyboard-help`} className="sr-only">
        矢印キーで移動、プラス・マイナスキーで拡大縮小、0キーで全体表示。ブースでは左右キーで移動し、Enterキーで詳細を開けます。ドラッグで移動、2本指で拡大縮小できます。
      </p>
    </section>
  );
}
