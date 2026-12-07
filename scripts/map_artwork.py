"""Style a reviewed venue plan while preserving its map coordinates."""

from math import isfinite
import xml.etree.ElementTree as ET

PALETTES = {
    "light": {
        "land": "#eff1e9",
        "walkway": "#fbfbf7",
        "paper": "#fbfbf7",
        "ink": "#7b8c87",
        "restricted": "#e8eae3",
        "facility": "#edf0e9",
        "access-area": "#e0eee7",
        "service-area": "#f0e5d9",
        "rest-area": "#e6eedb",
        "edge": "#d9d6c5",
    },
    "dark": {
        "land": "#202823",
        "walkway": "#343e37",
        "paper": "#343e37",
        "ink": "#a0b3a9",
        "restricted": "#2c342f",
        "facility": "#38433b",
        "access-area": "#314941",
        "service-area": "#514035",
        "rest-area": "#3b4a38",
        "edge": "#646556",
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


def _css():
    def variables(scheme):
        return "".join(
            f"--map-{key}:{color};" for key, color in PALETTES[scheme].items()
        )

    return (
        f":root{{{variables('light')}}}"
        f"@media(prefers-color-scheme:dark){{:root{{{variables('dark')}}}}}"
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
