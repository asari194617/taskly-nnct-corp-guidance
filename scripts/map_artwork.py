"""Add reviewed floor-plan colors without changing the source map geometry."""

from math import isfinite
import xml.etree.ElementTree as ET

PALETTES = {
    "light": {
        "land": "#e8edf3",
        "ink": "#2c3e55",
        "paper": "#f8faff",
        "muted": "#bcc8d5",
        "walkway": "#ffffff",
        "booth": "#aa8adf",
        "reception": "#e8ad42",
        "access": "#62b6d6",
        "rest": "#56b998",
        "restricted": "#dce3ec",
    },
    "dark": {
        "land": "#151e2b",
        "ink": "#e0e9f3",
        "paper": "#243245",
        "muted": "#586b80",
        "walkway": "#3b506d",
        "booth": "#8c66cf",
        "reception": "#9e681c",
        "access": "#3492ae",
        "rest": "#2b997c",
        "restricted": "#243145",
    },
}
AREA_OPACITY = {
    "walkway": 0.82,
    "booth": 0.32,
    "reception": 0.45,
    "access": 0.36,
    "rest": 0.5,
    "restricted": 1,
}
SOURCE_COLORS = {
    "#2c292a": "ink",
    "#ffffff": "paper",
    "#bfc1c3": "muted",
    "#b4b6b9": "paper",
    "#cfd1d3": "paper",
}


def _css():
    def variables(scheme):
        return "".join(
            f"--map-{key}:{color};" for key, color in PALETTES[scheme].items()
        )

    return (
        f":root{{{variables('light')}}}"
        ".map-areas{mix-blend-mode:multiply;}"
        f"@media(prefers-color-scheme:dark){{"
        f":root{{{variables('dark')}}}.map-areas{{mix-blend-mode:screen;}}}}"
    )


def _number(value):
    return type(value) in (int, float) and isfinite(value)


def color_artwork(root, config, svg_namespace):
    width, height = config["reference"]
    if not all(_number(n) and n > 0 for n in (width, height)):
        raise ValueError("Expected positive reference dimensions")
    viewbox = [float(part) for part in root.attrib["viewBox"].split()]
    x, y, svg_width, svg_height = viewbox
    if abs((width / height) / (svg_width / svg_height) - 1) > 0.002:
        raise ValueError("Artwork and map aspect ratios differ")

    # The only style content is the built-in palette. The PDF contributes
    # geometry, and the private artwork config contributes bounded polygons.
    root.insert(0, ET.Element(svg_namespace + "style"))
    root[0].text = _css()
    root.insert(
        1,
        ET.Element(
            svg_namespace + "rect",
            {
                "x": str(x),
                "y": str(y),
                "width": str(svg_width),
                "height": str(svg_height),
                "fill": "var(--map-land)",
            },
        ),
    )
    for element in root.iter():
        for attr in ("fill", "stroke"):
            color = element.get(attr, "").lower()
            role = SOURCE_COLORS.get(color)
            if role:
                element.set(attr, f"var(--map-{role})")

    circulation = ET.Element(svg_namespace + "g")
    root.insert(2, circulation)
    areas = ET.SubElement(root, svg_namespace + "g", {"class": "map-areas"})
    for area in config["areas"]:
        role, points = area["role"], area["points"]
        if role not in AREA_OPACITY or len(points) < 3:
            raise ValueError("Invalid map area")
        if not all(
            _number(px) and _number(py) and 0 <= px <= width and 0 <= py <= height
            for px, py in points
        ):
            raise ValueError("Map area is outside the drawing")
        coords = " ".join(
            f"{x + px * svg_width / width:.3f},{y + py * svg_height / height:.3f}"
            for px, py in points
        )
        ET.SubElement(
            circulation if role in ("walkway", "restricted") else areas,
            svg_namespace + "polygon",
            {
                "points": coords,
                "fill": f"var(--map-{role})",
                "fill-opacity": str(AREA_OPACITY[role]),
            },
        )
