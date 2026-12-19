#!/usr/bin/env python3
"""Build the self-contained, local Figma development plugin for order 2726.

Reads the same sources as the specification (never edits them), converts print
millimetres to pixels at 96 dpi (1 mm = 96/25.4 px), and writes code into
figma/plugin/code.js. The runtime lives in figma/plugin/src/runtime.js.

Usage:
    python tools/build_figma_plugin.py            # (re)generate code.js
    python tools/build_figma_plugin.py --check    # fail if code.js is stale
    python tools/build_figma_plugin.py --check-data  # print the derived data
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(ROOT / "tools"))
import gridlib  # noqa: E402

RUNTIME = ROOT / "figma" / "plugin" / "src" / "runtime.js"
OUT = ROOT / "figma" / "plugin" / "code.js"
PX_PER_MM = 96.0 / 25.4  # 3.779527559... px per mm at 96 dpi
PAGE_NAME = "08 版式网格"
SPEC_FRAMES = [
    "规范页 01 · 网格总览",
    "规范页 02 · 印刷网格标注与标志规则",
    "规范页 03 · 间距体系与 Figma 映射",
]

# Explicit reading-order gallery placement on the Figma page. The three spec
# frames sit in the top row (y=0); the demo frames occupy two rows below.
# Each tuple is (x, y) in px. Order is layout-01..layout-08.
DEMO_POSITIONS = [
    (0.0, 1100.0), (1540.0, 1100.0), (2408.0, 1100.0), (2883.0, 1100.0),
    (0.0, 2400.0), (1265.0, 2400.0), (1720.0, 2400.0), (2980.0, 2400.0),
]


def number(value: float, digits: int = 3) -> float:
    return float(gridlib.fmt(value, digits))


def format_number(value: float, digits: int = 3) -> str:
    return gridlib.fmt(value, digits)


def margin_text(margins: dict, unit_suffix: str = "") -> str:
    top, right, bottom, left = (float(margins[k]) for k in ("top", "right", "bottom", "left"))
    if top == right == bottom == left:
        return f"四周 {gridlib.fmt(top)}{unit_suffix}"
    if left == right and top == bottom:
        return f"左右 {gridlib.fmt(left)} · 上下 {gridlib.fmt(top)}{unit_suffix}"
    return f"左右 {gridlib.fmt(left)}/{gridlib.fmt(right)} · 上 {gridlib.fmt(top)} / 下 {gridlib.fmt(bottom)}{unit_suffix}"


def build_data() -> dict:
    styles = gridlib.load_styles()
    layouts = gridlib.load_layouts()
    out_styles = []
    logo_rules = {}
    for style in styles:
        geo = gridlib.geometry(style)
        print_mode = style["surface"] == "print"
        factor = PX_PER_MM if print_mode else 1.0
        frame_w = number(geo["canvas_w"] * factor, 3)
        frame_h = number(geo["canvas_h"] * factor, 3)
        gutter_px = number(geo["gutter"] * factor, 6)
        baseline_px = number(geo["baseline"] * factor, 6)
        offset_left_px = number(geo["content_left"] * factor, 6)
        offset_top_px = number(geo["content_top"] * factor, 6)
        column_width_px = number(geo["col_w"] * factor, 3)
        out_styles.append({
            "sourceId": style["id"],
            "name": style["name"],
            "surface": style["surface"],
            "unit": "mm" if print_mode else "px",
            # source parameters
            "columns": geo["columns"],
            "gutter": geo["gutter"],
            "baseline": geo["baseline"],
            "baselineRows": geo["rows"],
            "trimW": gridlib.fmt(geo["trim_w"]),
            "trimH": gridlib.fmt(geo["trim_h"]),
            "bleed": gridlib.fmt(geo["bleed"]),
            "safe": gridlib.fmt(style["safe"]) if print_mode else "—",
            "margins": style["margins"],
            "contentLeft": number(geo["content_left"], 6),
            "contentTop": number(geo["content_top"], 6),
            "contentW": gridlib.fmt(geo["content_w"]),
            "contentH": gridlib.fmt(geo["content_h"]),
            # Figma frame and derived pixel parameters
            "frameW": frame_w,
            "frameH": frame_h,
            "frameWExact": geo["canvas_w"] * factor,
            "frameHExact": geo["canvas_h"] * factor,
            "gutterPx": gutter_px,
            "baselinePx": baseline_px,
            "offsetLeftPx": offset_left_px,
            "offsetTopPx": offset_top_px,
            "columnWidthPx": gridlib.fmt(column_width_px),
            "gutterPxLabel": format_number(gutter_px, 3),
            "baselinePxLabel": format_number(baseline_px, 3),
            "marginTextMm": margin_text(style["margins"]),
            "marginTextPx": margin_text(style["margins"]),
        })
        logo_rules[style["id"]] = style.get("logo_rule", "")

    out_layouts = []
    for index, layout in enumerate(layouts):
        style = next(s for s in styles if s["id"] == layout["style"])
        out_style = out_styles[styles.index(style)]
        x, y = DEMO_POSITIONS[index]
        if out_style["surface"] == "print":
            canvas_w_mm = number(float(out_style["trimW"]) + 2 * float(out_style["bleed"]), 3)
            canvas_h_mm = number(float(out_style["trimH"]) + 2 * float(out_style["bleed"]), 3)
            size_label = f"画板 {gridlib.fmt(canvas_w_mm)}×{gridlib.fmt(canvas_h_mm)} mm"
        else:
            size_label = f"{gridlib.fmt(out_style['frameW'])}×{gridlib.fmt(out_style['frameH'])} px"
        demo_name = f"示范 {index + 1:02d}｜{layout['title']}｜{size_label}｜{out_style['name']}"
        svg_path = ROOT / "layouts" / (layout["id"] + ".svg")
        out_layouts.append({
            "id": layout["id"],
            "style": layout["style"],
            "styleName": out_style["name"],
            "sourceTitle": layout["title"],
            "demoName": demo_name,
            "svgPath": "layouts/" + svg_path.name,
            "svg": svg_path.read_text(encoding="utf-8").strip(),
            "x": x,
            "y": y,
            "sizeLabel": size_label,
        })

    spacing = []
    with (ROOT / "spacing" / "spacing-system.csv").open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            spacing.append({
                "token": row["token"].strip(), "px": int(row["px"]), "rem": row["rem"].strip(),
                "mm": row["mm_approx"].strip(), "usage": row["usage"].strip(), "avoid": row["avoid"].strip(),
            })
    spec_w = number(297 * PX_PER_MM, 3)
    spec_h = number(210 * PX_PER_MM, 3)
    return {
        "schema": "clawhunt-2726-figma-plugin/1",
        "order": 2726,
        "pageName": PAGE_NAME,
        "pxPerMm": PX_PER_MM,
        "pxPerMmLabel": "3.779527559",
        "styles": out_styles,
        "layouts": out_layouts,
        "spacing": spacing,
        "logoRules": logo_rules,
        "spec": {
            "width": spec_w, "height": spec_h, "margin": 54, "stepX": 1220,
            "frames": [{"name": name} for name in SPEC_FRAMES],
        },
    }


def build_code() -> tuple[str, dict]:
    data = build_data()
    runtime = RUNTIME.read_text(encoding="utf-8").replace("\r\n", "\n").rstrip()
    if "__LAYOUT_GRID_PLUGIN_DATA__" not in runtime:
        raise RuntimeError("runtime.js does not reference __LAYOUT_GRID_PLUGIN_DATA__")
    if len(data["styles"]) != 8 or len(data["layouts"]) != 8:
        raise RuntimeError("expected 8 styles and 8 layouts")
    if len(data["spacing"]) != 8:
        raise RuntimeError("expected 8 spacing rows")
    header = "/* Generated by tools/build_figma_plugin.py. Do not edit figma/plugin/code.js by hand. */\n"
    payload = "var __LAYOUT_GRID_PLUGIN_DATA__ = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    code = header + payload + runtime + "\n"
    # The payload must not contain raw script terminators when embedded in a browser-like host.
    if "</script" in code.lower():
        raise RuntimeError("generated code contains a raw script terminator")
    return code, data


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate the local Figma plugin code.js from the layout-grid sources.")
    parser.add_argument("--check", action="store_true", help="verify code.js is in sync without writing")
    parser.add_argument("--check-data", action="store_true", help="print derived Figma data as JSON")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    code, data = build_code()
    if args.check_data:
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return 0
    if args.check:
        if not OUT.exists():
            print("STALE figma/plugin/code.js: missing")
            return 1
        current = OUT.read_bytes().replace(b"\r\n", b"\n")
        expected = code.encode("utf-8")
        if current != expected:
            print(f"STALE figma/plugin/code.js: on disk {len(current)} bytes, generator expects {len(expected)}")
            return 1
        print(f"OK figma/plugin/code.js in sync ({len(expected)} bytes)")
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("wb") as handle:
        handle.write(code.encode("utf-8"))
    print(f"built figma/plugin/code.js: styles={len(data['styles'])} demos={len(data['layouts'])} spec_frames={len(data['spec']['frames'])} bytes={len(code.encode('utf-8'))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
