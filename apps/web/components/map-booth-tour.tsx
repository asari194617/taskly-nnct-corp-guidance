"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TourBackdrop, tourPlacement } from "./first-visit-tour";

export const mapBoothTourKey = "guidance-map-booth-tour-v1";
const descriptionId = "map-booth-tour-description";

type Rect = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;
const area = (rect: Rect) =>
  (rect.right - rect.left) * (rect.bottom - rect.top);

function mapObstacles(viewport: HTMLElement): Rect[] {
  return Array.from(
    viewport
      .closest(".venue-map")
      ?.querySelectorAll<HTMLElement>(".venue-map-floating") ?? [],
  ).flatMap((control) => {
    const rect = control.getBoundingClientRect();
    // Account for the shared spotlight's six pixels of padding.
    return rect.width && rect.height
      ? [
          {
            left: rect.left - 6,
            right: rect.right + 6,
            top: rect.top - 6,
            bottom: rect.bottom + 6,
          },
        ]
      : [];
  });
}

// The drawing can extend beneath floating map controls. Highlight only an
// exposed part of a real booth, without scrolling or changing the camera.
function visibleBoothRect(
  button: HTMLButtonElement,
  bounds: DOMRect,
  obstacles: Rect[],
) {
  const buttonRect = button.getBoundingClientRect();
  let regions: Rect[] = [
    {
      left: Math.max(buttonRect.left, bounds.left, 0),
      right: Math.min(buttonRect.right, bounds.right, window.innerWidth),
      top: Math.max(buttonRect.top, bounds.top, 0),
      bottom: Math.min(buttonRect.bottom, bounds.bottom, window.innerHeight),
    },
  ];
  for (const obstacle of obstacles) {
    regions = regions.flatMap((region) => {
      if (
        region.right <= obstacle.left ||
        region.left >= obstacle.right ||
        region.bottom <= obstacle.top ||
        region.top >= obstacle.bottom
      )
        return [region];
      return [
        { ...region, right: Math.min(region.right, obstacle.left) },
        { ...region, left: Math.max(region.left, obstacle.right) },
        { ...region, bottom: Math.min(region.bottom, obstacle.top) },
        { ...region, top: Math.max(region.top, obstacle.bottom) },
      ].filter(
        (part) => part.right - part.left >= 1 && part.bottom - part.top >= 1,
      );
    });
  }
  return regions
    .filter(
      (region) =>
        region.right - region.left >= 1 && region.bottom - region.top >= 1,
    )
    .sort((a, b) => area(b) - area(a))[0];
}

export default function MapBoothTour({
  viewportRef,
  onVisibleChange,
}: {
  viewportRef: RefObject<HTMLElement | null>;
  onVisibleChange: (visible: boolean) => void;
}) {
  const [target, setTarget] = useState<HTMLButtonElement | null>(null);
  const [position, setPosition] = useState<ReturnType<
    typeof tourPlacement
  > | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    if (dismissed || target) return;
    try {
      if (localStorage.getItem(mapBoothTourKey) === "1") return;
    } catch {
      return;
    }
    const viewport = viewportRef.current;
    if (!viewport) return;
    // Measure after the map's initial camera has settled, without moving it.
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = viewport.getBoundingClientRect();
        const obstacles = mapObstacles(viewport);
        const candidates = Array.from(
          viewport.querySelectorAll<HTMLButtonElement>(
            ".venue-map-booth:not(:disabled)",
          ),
        )
          .flatMap((button) => {
            const rect = visibleBoothRect(button, bounds, obstacles);
            if (
              !rect ||
              !button.contains(
                document.elementFromPoint(
                  (rect.left + rect.right) / 2,
                  (rect.top + rect.bottom) / 2,
                ),
              )
            )
              return [];
            return [{ button, rect }];
          })
          .sort((a, b) => area(b.rect) - area(a.rect));
        const booth = candidates[0];
        if (!booth) return;
        try {
          localStorage.setItem(mapBoothTourKey, "1");
        } catch {
          return;
        }
        setTarget(booth.button);
        setPosition(tourPlacement(booth.button, booth.rect));
      });
    };
    update();
    viewport.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [viewportRef, dismissed, target]);

  useLayoutEffect(() => {
    if (!target || dismissed) return;
    onVisibleChange(true);
    const previous = target.getAttribute("aria-describedby");
    target.setAttribute(
      "aria-describedby",
      [previous, descriptionId].filter(Boolean).join(" "),
    );
    heading.current?.focus({ preventScroll: true });
    const viewport = viewportRef.current;
    const update = () => {
      const rect =
        viewport &&
        visibleBoothRect(
          target,
          viewport.getBoundingClientRect(),
          mapObstacles(viewport),
        );
      if (rect) setPosition(tourPlacement(target, rect));
      else {
        setDismissed(true);
        viewport?.focus({ preventScroll: true });
      }
    };
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(target);
    if (viewport) observer?.observe(viewport);
    window.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update, { passive: true });
    return () => {
      onVisibleChange(false);
      if (previous === null) target.removeAttribute("aria-describedby");
      else target.setAttribute("aria-describedby", previous);
      observer?.disconnect();
      window.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
    };
  }, [target, viewportRef, dismissed, onVisibleChange]);

  function dismiss() {
    setDismissed(true);
    if (target?.isConnected) target.focus({ preventScroll: true });
    else viewportRef.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!target || dismissed) return;
    function handleKey(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissed(true);
        target?.focus({ preventScroll: true });
      } else if (event.key === "Tab") {
        const buttons = panel.current?.querySelectorAll<HTMLButtonElement>(
          "button:not(:disabled)",
        );
        const controls = [target, ...(buttons ?? [])];
        const current = controls.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next = event.shiftKey
          ? current <= 0
            ? controls.length - 1
            : current - 1
          : (current + 1) % controls.length;
        event.preventDefault();
        controls[next]?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [target, dismissed]);

  if (!target || dismissed) return null;
  return (
    <div
      className="first-visit-tour map-booth-tour"
      style={position?.style}
      data-side={position?.side}
    >
      <TourBackdrop highlighted={Boolean(position)} />
      <div className="tour-callout">
        <section
          className="tour-content"
          ref={panel}
          aria-label="会場マップのガイド"
        >
          <div className="tour-header">
            <span>会場マップのガイド</span>
            <span>1 / 1</span>
          </div>
          <h2 ref={heading} tabIndex={-1} aria-describedby={descriptionId}>
            ブース番号から企業詳細へ
          </h2>
          <p id={descriptionId}>
            地図上のブース番号をタップ・クリックすると、そのブースの企業詳細が開きます。
          </p>
          <div className="tour-controls">
            <TextButton type="button" onClick={dismiss}>
              閉じる
            </TextButton>
            <Button type="button" size="small" onClick={dismiss}>
              わかった
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
