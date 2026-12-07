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
