import type { Document, MapLabel } from "../lib/types";

const icons = {
  bag: "M5 8h14v11H5zM9 8V5h6v3M9 8v11M15 8v11",
  desk: "M5 11h14v8H5zM9 11V6h6v5M8 15h8",
  door: "M5 20V4h11v16M9 20h12M12 11h1",
  stairs: "M3 19h5v-4h4v-4h4V7h5",
  toilet: "M3 7l2 10 3-6 3 6 2-10M21 8c-6-4-6 12 0 8",
  meal: "M5 4v6h6V4M8 4v16M17 4v16M17 4c-3 3-3 9 0 9",
};

export default function VenueMapLabels({
  labels,
  floors,
  changeFloor,
}: {
  labels: MapLabel[];
  floors: Document[];
  changeFloor: (floor: string) => void;
}) {
  return (
    <div className="venue-map-labels">
      {labels.map(({ x, y, text, icon, align, emphasis, target_floor }) => {
        if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
        const position = { left: `${x * 100}%`, top: `${y * 100}%` };
        const key = `${x}:${y}:${icon ?? text}`;
        if (!icon)
          return (
            <span
              key={key}
              className="venue-map-label"
              data-warning={emphasis === "warning" || undefined}
              style={position}
            >
              {text}
            </span>
          );

        const glyph = (
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={icons[icon]} />
          </svg>
        );
        const target =
          icon === "stairs" && floors.find(({ id }) => id === target_floor);
        return (
          <div
            key={key}
            className="venue-map-marker"
            data-icon={icon}
            style={position}
          >
            {target ? (
              <button
                type="button"
                className="venue-map-marker-trigger"
                aria-label={`階段で${target.title}へ移動`}
                onClick={() => changeFloor(target.id)}
              >
                <span className="venue-map-marker-icon">{glyph}</span>
              </button>
            ) : (
              <span className="venue-map-marker-icon">
                {glyph}
                {!text && icon === "toilet" && (
                  <span className="sr-only">トイレ</span>
                )}
              </span>
            )}
            {text && (
              <span
                className="venue-map-marker-text"
                data-align={align || "right"}
              >
                {text}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
