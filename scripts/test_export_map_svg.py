import unittest
import xml.etree.ElementTree as ET

from export_map_svg import HREF, SVG, static_svg


class TestStaticSVG(unittest.TestCase):
    def test_keeps_vector_paths_and_local_clip_and_glyph_references(self):
        result = static_svg(
            '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 40 30">'
            '<defs><path id="glyph" d="M0 0H5V5Z"/><clipPath id="frame"><path d="M0 0H40V30Z"/></clipPath></defs>'
            '<g clip-path="url(#frame)"><use data-text="A" xlink:href="#glyph"/></g></svg>'
        )
        root = ET.fromstring(result)
        self.assertEqual(root.get("viewBox"), "0 0 40 30")
        self.assertEqual(root.find(f".//{SVG}use").get(HREF), "#glyph")
        self.assertNotIn(b"data-text", result)

    def test_rejects_rasters_and_nonlocal_or_unsupported_elements(self):
        for element in (
            "<image/>",
            "<style/>",
            '<g clip-path="url(https://example.invalid/clip)"/>',
            '<use xlink:href="https://example.invalid/shape"/>',
            '<path fill="url(https://example.invalid/paint)"/>',
            '<path style="fill:red"/>',
        ):
            with self.subTest(element=element), self.assertRaises(ValueError):
                static_svg(
                    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">'
                    f'<path d="M0 0H5V5Z"/>{element}</svg>'
                )

    def test_rejects_empty_drawings(self):
        with self.assertRaises(ValueError):
            static_svg('<svg xmlns="http://www.w3.org/2000/svg"/>')

    def test_colors_reviewed_regions_without_touching_paths(self):
        source = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60">'
            '<path fill="#2c292a" d="M10 10H20V30Z"/></svg>'
        )
        result = static_svg(
            source,
            {
                "reference": [40, 30],
                "areas": [
                    {"role": "walkway", "points": [[0, 0], [40, 0], [40, 20]]},
                    {"role": "facility", "points": [[5, 5], [10, 5], [10, 15]]},
                ],
                "label_covers": [
                    {"bounds": [10, 7, 4, 2], "role": "facility"},
                    {"bounds": [2, 2, 4, 2], "role": "land"},
                ],
                "booth_blocks": [[4, 4, 7, 8]],
                "booths": [{"number": 34, "bounds": [5, 5, 4, 5]}],
                "places": [
                    {
                        "icon": "desk",
                        "at": [17, 15],
                        "label": "試験 <受付>",
                        "side": "left",
                    }
                ],
            },
        )
        root = ET.fromstring(result)
        self.assertEqual(root.attrib["viewBox"], "0 0 80 60")
        self.assertIn("prefers-color-scheme:dark", root.find(f"{SVG}style").text)
        path = root.find(f"{SVG}path")
        self.assertEqual(path.attrib["d"], "M10 10H20V30Z")
        self.assertEqual(path.attrib["fill"], "var(--map-ink)")
        area_group = root.find(f"{SVG}g")
        self.assertIn("scale(2.0 2.0)", area_group.attrib["transform"])
        self.assertEqual(
            area_group.findall(f"{SVG}polygon")[1].attrib["points"], "5,5 10,5 10,15"
        )
        overlay = root.findall(f"{SVG}g")[1]
        label_cover = overlay.findall(f"{SVG}rect")[1]
        self.assertEqual(label_cover.attrib["fill"], "var(--map-land)")
        self.assertEqual(label_cover.attrib["x"], "2")
        self.assertEqual(
            [label.text for label in root.findall(f".//{SVG}text")],
            ["34", "試験 <受付>"],
        )
        self.assertEqual(root.findall(f".//{SVG}text")[1].attrib["text-anchor"], "end")
        self.assertIn(b"&lt;", result)

    def test_rejects_unknown_or_misaligned_artwork(self):
        source = (
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20">'
            '<path d="M0 0H40V20Z"/></svg>'
        )
        for config in (
            {"reference": [-40, 20], "areas": []},
            {"reference": [40, 22], "areas": []},
            {"reference": [40, 20], "areas": [{"role": "other", "points": []}]},
            {
                "reference": [40, 20],
                "areas": [{"role": "facility", "points": [[0, 0], [40, 21], [0, 20]]}],
            },
            {"reference": [40, 20], "areas": [], "booth_blocks": [[0, 0, 41, 20]]},
            {
                "reference": [40, 20],
                "areas": [],
                "booths": [{"number": 0, "bounds": [2, 2, 4, 4]}],
            },
            {
                "reference": [40, 20],
                "areas": [],
                "places": [{"icon": "other", "at": [5, 5]}],
            },
            {
                "reference": [80, 40],
                "areas": [],
                "places": [{"icon": "stairs", "at": [40, 20], "label": "長" * 25}],
            },
            {
                "reference": [80, 40],
                "areas": [],
                "places": [
                    {
                        "icon": "stairs",
                        "at": [40, 20],
                        "label": "入口",
                        "side": "backwards",
                    }
                ],
            },
            {
                "reference": [40, 20],
                "areas": [],
                "label_covers": [{"bounds": [2, 2, 4, 4], "role": "other"}],
            },
        ):
            with self.subTest(config=config), self.assertRaises(ValueError):
                static_svg(source, config)
