"""Style a reviewed venue plan while preserving its map coordinates."""

from math import isfinite
import xml.etree.ElementTree as ET

PALETTES = {
    "light": {
        "land": "#eff1e9",
        "walkway": "#fbfbf7",
        "paper": "#fbfbf7",
        "ink": "#7b8c87",
        "label": "#475451",
        "restricted": "#e8eae3",
        "facility": "#edf0e9",
        "access-area": "#e0eee7",
        "service-area": "#f0e5d9",
        "rest-area": "#e6eedb",
        "booth": "#f2ecd7",
        "edge": "#d9d6c5",
        "access": "#4b7186",
        "reception": "#9a532e",
        "rest": "#526e4c",
        "access-label": "#35586c",
        "reception-label": "#864321",
        "rest-label": "#385b39",
    },
    "dark": {
        "land": "#202823",
        "walkway": "#343e37",
        "paper": "#343e37",
        "ink": "#a0b3a9",
        "label": "#eaece1",
        "restricted": "#2c342f",
        "facility": "#38433b",
        "access-area": "#314941",
        "service-area": "#514035",
        "rest-area": "#3b4a38",
        "booth": "#514c39",
        "edge": "#646556",
        "access": "#527b91",
        "reception": "#9e5c38",
        "rest": "#5a794e",
        "access-label": "#c1dce7",
        "reception-label": "#f5caac",
        "rest-label": "#d6e9c3",
    },
}
SOURCE_COLORS = {
    "#2c292a": "ink",
    "#ffffff": "paper",
    "#bfc1c3": "edge",
    "#b4b6b9": "service-area",
    "#cfd1d3": "rest-area",
}
AREAS = {
    "walkway",
    "restricted",
    "facility",
    "access-area",
    "service-area",
    "rest-area",
}
LABEL_BACKGROUNDS = AREAS | {"land"}
LABEL_ALIGN = {
    "right": (19, 6, "start"),
    "left": (-19, 6, "end"),
    "below": (0, 32, "middle"),
}
ICONS = {
    "door": ("access", "M5 20V4h11v16M9 20h12M12 11h1"),
    "stairs": ("access", "M3 19h5v-4h4v-4h4V7h5"),
    "toilet": ("access", "M3 7l2 10 3-6 3 6 2-10M21 8c-6-4-6 12 0 8"),
    "desk": ("reception", "M5 11h14v8H5zM9 11V6h6v5M8 15h8"),
    "bag": ("reception", "M5 8h14v11H5zM9 8V5h6v3M9 8v11M15 8v11"),
    "meal": ("rest", "M5 4v6h6V4M8 4v16M17 4v16M17 4c-3 3-3 9 0 9"),
}


def _css():
    def variables(scheme):
        return "".join(
            f"--map-{key}:{color};" for key, color in PALETTES[scheme].items()
        )

    return (
        f":root{{{variables('light')}}}"
        f"@media(prefers-color-scheme:dark){{:root{{{variables('dark')}}}}}"
        ".map-label{font-family:sans-serif;font-weight:600;}"
        ".map-place{paint-order:stroke;stroke:var(--map-walkway);stroke-width:5;stroke-linejoin:round;}"
    )


def _number(value):
    return type(value) in (int, float) and isfinite(value)


def color_artwork(root, config, namespace):
    width, height = config["reference"]
    if not all(_number(value) and value > 0 for value in (width, height)):
        raise ValueError("Expected positive reference dimensions")
    x, y, svg_width, svg_height = map(float, root.attrib["viewBox"].split())
    if abs((width / height) / (svg_width / svg_height) - 1) > 0.002:
        raise ValueError("Artwork and map aspect ratios differ")

    def point(px, py):
        return _number(px) and _number(py) and 0 <= px <= width and 0 <= py <= height

    def element(parent, name, **attributes):
        return ET.SubElement(
            parent,
            namespace + name,
            {key: str(value) for key, value in attributes.items()},
        )

    def box(parent, bounds, **attrs):
        bx, by, bw, bh = bounds
        if (
            not point(bx, by)
            or not all(_number(n) and n > 0 for n in (bw, bh))
            or not point(bx + bw, by + bh)
        ):
            raise ValueError("Map box is outside the drawing")
        return element(parent, "rect", x=bx, y=by, width=bw, height=bh, **attrs)

    for item in root.iter():
        for attr in ("fill", "stroke"):
            role = SOURCE_COLORS.get(item.get(attr, "").lower())
            if role:
                item.set(attr, f"var(--map-{role})")

    style = ET.Element(namespace + "style")
    style.text = _css()
    root.insert(0, style)
    surface = ET.Element(
        namespace + "g",
        {
            "transform": f"translate({x} {y}) scale({svg_width / width} {svg_height / height})"
        },
    )
    root.insert(1, surface)
    box(surface, (0, 0, width, height), fill="var(--map-land)")
    for area in config["areas"]:
        role, points = area["role"], area["points"]
        if role not in AREAS or len(points) < 3:
            raise ValueError("Invalid map area")
        if not all(point(px, py) for px, py in points):
            raise ValueError("Map area is outside the drawing")
        element(
            surface,
            "polygon",
            points=" ".join(f"{px},{py}" for px, py in points),
            fill=f"var(--map-{role})",
        )

    overlay = element(root, "g", transform=surface.get("transform"))
    for cover in config.get("label_covers", []):
        role = cover["role"]
        if role not in LABEL_BACKGROUNDS:
            raise ValueError("Invalid map label background")
        box(overlay, cover["bounds"], fill=f"var(--map-{role})")
    for bounds in config.get("booth_blocks", []):
        box(overlay, bounds, fill="var(--map-walkway)")
    numbers = set()
    for booth in config.get("booths", []):
        number, bounds = booth["number"], booth["bounds"]
        if type(number) is not int or number < 1 or number in numbers:
            raise ValueError("Invalid booth number")
        numbers.add(number)
        bx, by, bw, bh = bounds
        box(overlay, bounds, fill="var(--map-booth)", stroke="var(--map-edge)", rx=3)
        element(
            overlay,
            "text",
            x=bx + bw / 2,
            y=by + bh / 2 + 5,
            fill="var(--map-label)",
            **{"class": "map-label", "font-size": 15, "text-anchor": "middle"},
        ).text = str(number)

    for place in config.get("places", []):
        px, py = place["at"]
        if not point(px, py) or place["icon"] not in ICONS:
            raise ValueError("Invalid map landmark")
        role, path = ICONS[place["icon"]]
        box(
            overlay,
            (px - 13, py - 13, 26, 26),
            rx=7,
            fill=f"var(--map-{role})",
            stroke="var(--map-walkway)",
            **{"stroke-width": 2},
        )
        element(
            overlay,
            "path",
            d=path,
            transform=f"translate({px - 10} {py - 10}) scale(.83)",
            fill="none",
            stroke="#ffffff",
            **{
                "stroke-width": 1.9,
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
            },
        )
        if title := place.get("label"):
            if not isinstance(title, str) or len(title) > 24:
                raise ValueError("Invalid map landmark label")
            side = place.get("side", "right")
            if side not in LABEL_ALIGN:
                raise ValueError("Invalid map landmark label position")
            offset_x, offset_y, anchor = LABEL_ALIGN[side]
            element(
                overlay,
                "text",
                x=px + offset_x,
                y=py + offset_y,
                fill=f"var(--map-{role}-label)",
                **{
                    "class": "map-label map-place",
                    "font-size": 17,
                    "text-anchor": anchor,
                },
            ).text = title
