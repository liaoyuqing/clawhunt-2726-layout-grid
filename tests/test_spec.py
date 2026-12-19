#!/usr/bin/env python3
"""Regression tests for the grid specification.

Run from the repository root:

    python -m unittest discover -s tests -v
"""
from __future__ import annotations

import copy
import csv
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import check_all  # noqa: E402
import gridlib  # noqa: E402


class GridSpecTests(unittest.TestCase):
    def setUp(self):
        self.styles = gridlib.load_styles()
        self.layouts = gridlib.load_layouts()

    def _run(self, styles=None, layouts=None):
        report = check_all.Report()
        check_all.check_ac1(report, styles if styles is not None else self.styles)
        check_all.check_ac2(report, styles if styles is not None else self.styles,
                            layouts if layouts is not None else self.layouts)
        check_all.check_ac3(report)
        check_all.check_ac4(report, styles if styles is not None else self.styles)
        return report

    def test_all_checks_pass(self):
        report = self._run()
        failures = [row for row in report.rows if not row[2]]
        self.assertEqual(failures, [], f"unexpected failures: {failures[:5]}")
        self.assertGreaterEqual(len(report.rows), 140)

    def test_eight_styles(self):
        self.assertEqual(len(self.styles), 8)
        self.assertEqual(sum(1 for s in self.styles if s["surface"] == "digital"), 3)
        self.assertEqual(sum(1 for s in self.styles if s["surface"] == "print"), 5)

    def test_desktop_closure_formula(self):
        style = next(s for s in self.styles if s["id"] == "desktop-1440")
        geo = gridlib.geometry(style)
        total = 2 * style["margins"]["left"] + (style["columns"] - 1) * style["gutter"] + style["columns"] * geo["col_w"]
        self.assertAlmostEqual(total, 1440, delta=1.0)

    def test_broken_gutter_is_detected(self):
        broken = copy.deepcopy(self.styles)
        target = next(s for s in broken if s["id"] == "desktop-1440")
        target["gutter"] = 25
        report = check_all.Report()
        check_all.check_ac1(report, broken)
        failures = [row for row in report.rows if not row[2]]
        self.assertTrue(failures)
        self.assertTrue(any("params-desktop-1440" in row[1] for row in failures))
        self.assertTrue(any("declared-column-desktop-1440" in row[1] for row in failures))

    def test_spacing_scale(self):
        with (ROOT / "spacing" / "spacing-system.csv").open(encoding="utf-8", newline="") as handle:
            rows = list(csv.DictReader(handle))
        self.assertEqual([int(row["px"]) for row in rows], [4, 8, 12, 16, 24, 32, 48, 64])
        for row in rows:
            self.assertEqual(int(row["px"]) % 4, 0)
            self.assertAlmostEqual(float(row["rem"]), int(row["px"]) / 16)

    def test_layouts_map_one_to_one(self):
        mapped = [layout["style"] for layout in self.layouts]
        self.assertEqual(len(mapped), 8)
        self.assertEqual(len(set(mapped)), 8)
        self.assertEqual(set(mapped), {style["id"] for style in self.styles})

    def test_each_layout_has_four_roles_and_svg(self):
        required = {"logo", "title", "body", "image"}
        for layout in self.layouts:
            roles = {block["role"] for block in layout["blocks"]}
            self.assertTrue(required <= roles, layout["id"])
            svg = ROOT / "layouts" / f'{layout["id"]}.svg'
            self.assertTrue(svg.exists(), layout["id"])
            text = svg.read_text(encoding="utf-8")
            self.assertIn('data-kind="column"', text)

    def test_pdf_marks_card_bleed_and_safe(self):
        raw = (ROOT / "spec" / "grid-spec.pdf").read_bytes()
        if b"MEMBER SPACE PLATFORM" in raw[:4096]:
            text = raw.decode("latin-1", errors="replace")
            self.assertIn("bleed 2 mm, safe 4 mm", text)
            self.assertIn("800 x 2000", text)
        else:
            text = " ".join("\n".join(check_all.extract_pdf_pages()).split())
            self.assertIn("P-Card-90x54mm 90 × 54 2 4 四周 4 82 × 46", text)
            self.assertIn("800 × 2000", text)

    def test_figma_pdf_is_complete_and_has_no_placeholder_tokens(self):
        raw = (ROOT / "spec" / "grid-spec.pdf").read_bytes()
        self.assertNotIn(b"MEMBER SPACE PLATFORM", raw[:4096])
        pages = check_all.extract_pdf_pages()
        text = "\n".join(pages)
        self.assertEqual(len(pages), 11)
        self.assertIn("版式网格规范", pages[0])
        self.assertIn("800 × 2000", pages[-1])
        for token in ("undefined", "NaN", "[object Object]"):
            self.assertNotIn(token, text)
        for style in self.styles:
            self.assertIn(style["name"], pages[2])


if __name__ == "__main__":
    unittest.main()
