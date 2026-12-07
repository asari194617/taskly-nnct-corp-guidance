"""Export a PDF map as a self-contained drawing outside the repository."""

import argparse
import hashlib
import json
import os
import re
import xml.etree.ElementTree as ET
from pathlib import Path

from map_artwork import color_artwork

SVG = "{http://www.w3.org/2000/svg}"
HREF = "{http://www.w3.org/1999/xlink}href"
ATTRIBUTES = {
    "svg": {"width", "height", "viewBox", "version"},
    "defs": set(),
    "g": {"clip-path", "transform"},
    "clipPath": {"id"},
    "path": {"d", "transform", "fill", "id", "stroke", "stroke-width"},
    "use": {HREF, "transform", "fill"},
}
LOCAL_REFERENCE = re.compile(r"#[a-zA-Z_][a-zA-Z0-9_-]*")


def static_svg(source: str, artwork: dict | None = None) -> bytes:
    root = ET.fromstring(source)
    if root.tag != SVG + "svg" or root.find(f".//{SVG}path") is None:
        raise ValueError("Expected a vector drawing")
    text_instances = [
        element for element in root.iter(SVG + "use") if "data-text" in element.attrib
    ]
    for element in root.iter():
        allowed = ATTRIBUTES.get(element.tag.removeprefix(SVG))
        if not element.tag.startswith(SVG) or allowed is None:
            raise ValueError(f"Unsupported SVG element: {element.tag}")
        # Text is drawn as paths, so the exporter can discard font metadata.
        element.attrib.pop("data-text", None)
        for key, value in element.attrib.items():
            if key not in allowed:
                raise ValueError(f"Unsupported SVG attribute: {key}")
            if key == HREF and LOCAL_REFERENCE.fullmatch(value) is None:
                raise ValueError("External SVG reference")
            if key == "clip-path" and not (
                value.startswith("url(")
                and value.endswith(")")
                and LOCAL_REFERENCE.fullmatch(value[4:-1])
            ):
                raise ValueError("External SVG clip")
            if key in {"fill", "stroke"} and not re.fullmatch(
                r"(?:none|#[0-9a-fA-F]{3,8})", value
            ):
                raise ValueError("Unsupported SVG color")
    if artwork is not None:
        outlined = artwork.get("outlined_text")
        if outlined is not None:
            if hashlib.sha256(source.encode()).hexdigest() != outlined["source_sha256"]:
                raise ValueError("Reviewed map labels belong to a different drawing")
            paths = list(root.iter(SVG + "path"))
            indices = outlined["path_indices"]
            if any(
                type(index) is not int or not 0 <= index < len(paths)
                for index in indices
            ):
                raise ValueError("Invalid outlined text path")
            remove = set(text_instances) | {paths[index] for index in indices}
            remaining = {
                element.get(HREF)
                for element in root.iter(SVG + "use")
                if element not in remove
            }
            font_paths = {element.get(HREF) for element in text_instances} - remaining
            remove.update(
                p for p in paths if p.get("id") and "#" + p.get("id") in font_paths
            )
            for parent in root.iter():
                for child in list(parent):
                    if child in remove:
                        parent.remove(child)
        color_artwork(root, artwork, SVG)
    ET.register_namespace("", SVG[1:-1])
    ET.register_namespace("xlink", HREF[1:].split("}")[0])
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--page", type=int, required=True)
    parser.add_argument("--rotate", type=int, choices=(0, 90, 180, 270), default=90)
    parser.add_argument("--artwork", type=Path, help="Private reviewed region polygons")
    args = parser.parse_args()
    if args.page < 1 or args.output.suffix != ".svg":
        parser.error("A positive PDF page number and an .svg output are required")

    import pymupdf

    artwork = json.loads(args.artwork.read_text()) if args.artwork else None
    with pymupdf.open(args.source) as pdf:
        page = pdf[args.page - 1]
        page.set_rotation((page.rotation + args.rotate) % 360)
        drawing = static_svg(page.get_svg_image(text_as_path=True), artwork)
    os.umask(0o077)
    with args.output.open("xb") as output:
        output.write(drawing)


if __name__ == "__main__":
    main()
