#!/usr/bin/env python3
"""Shared geometry and drawing helpers for the layout-grid specification."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STYLES_PATH = ROOT / "styles" / "layout-grids.json"
LAYOUTS_PATH = ROOT / "layouts" / "placements.json"
SPACING_PATH = ROOT / "spacing" / "spacing-system.csv"

INK = "#1c1c1a"
MUTED = "#6b6355"
ACCENT = "#2f6f5e"
WARM = "#b08968"
PAPER = "#ffffff"
TINT = "#f6f3ec"
BLEED_TINT = "#ddd5c6"
GRID_FILL = "#2f6f5e"
FONT = "Inter, 'Noto Sans SC', 'Microsoft YaHei', sans-serif"


def fmt(value, digits=3):
    text = f"{value:.{digits}f}".rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"


def esc(text):
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def load_styles():
    return load_json(STYLES_PATH)["styles"]


def load_layouts():
    return load_json(LAYOUTS_PATH)["layouts"]


def by_id(styles):
    return {s["id"]: s for s in styles}


def geometry(style):
    """Return canvas and content geometry in the style's own unit."""
    m = style["margins"]
    if style["surface"] == "digital":
        canvas_w = float(style["canvas"]["width"])
        canvas_h = float(style["canvas"]["height"])
        bleed = 0.0
        trim_w = canvas_w
        trim_h = canvas_h
    else:
        trim_w = float(style["trim"]["width"])
        trim_h = float(style["trim"]["height"])
        bleed = float(style["bleed"])
        canvas_w = trim_w + 2 * bleed
        canvas_h = trim_h + 2 * bleed
    content_left = bleed + float(m["left"])
    content_top = bleed + float(m["top"])
    content_w = trim_w - float(m["left"]) - float(m["right"])
    content_h = trim_h - float(m["top"]) - float(m["bottom"])
    columns = int(style["columns"])
    gutter = float(style["gutter"])
    col_w = (content_w - (columns - 1) * gutter) / columns
    baseline = float(style["baseline"])
    return {
        "canvas_w": canvas_w,
        "canvas_h": canvas_h,
        "bleed": bleed,
        "trim_w": trim_w,
        "trim_h": trim_h,
        "content_left": content_left,
        "content_top": content_top,
        "content_right": content_left + content_w,
        "content_bottom": content_top + content_h,
        "content_w": content_w,
        "content_h": content_h,
        "col_w": col_w,
        "gutter": gutter,
        "columns": columns,
        "baseline": baseline,
        "rows": int(round(content_h / baseline)),
    }


def column_x(style, geo, col):
    return geo["content_left"] + (int(col) - 1) * (geo["col_w"] + geo["gutter"])


def block_box(style, geo, block):
    """Compute x, y, width and height for a column/baseline block."""
    x = column_x(style, geo, block["col"])
    width = int(block["span"]) * geo["col_w"] + (int(block["span"]) - 1) * geo["gutter"]
    y = geo["content_top"] + int(block["row"]) * geo["baseline"]
    height = int(block["rows"]) * geo["baseline"]
    return x, y, width, height


def _text(buf, x, y, value, size, fill=INK, weight=400, role="text",
          anchor="start", spacing=None, opacity=1.0):
    attrs = [
        f'x="{fmt(x)}"',
        f'y="{fmt(y)}"',
        f'font-family="{FONT}"',
        f'font-size="{fmt(size)}"',
        f'fill="{fill}"',
        f'font-weight="{weight}"',
        f'text-anchor="{anchor}"',
        f'data-role="{esc(role)}"',
    ]
    if spacing:
        attrs.append(f'letter-spacing="{fmt(spacing)}"')
    if opacity != 1.0:
        attrs.append(f'opacity="{fmt(opacity)}"')
    buf.append(f"<text {' '.join(attrs)}>{esc(value)}</text>")


def _lines(block):
    return [line for line in str(block.get("text", "")).split("\n")]


def _line_layout(block, height):
    lines = _lines(block)
    count = max(1, len(lines))
    return lines, height / count


def draw_logo(buf, block, x, y, w, h, scale):
    size = min(scale, h * 0.44)
    side = min(h * 0.52, size * 1.05)
    buf.append(
        f'<rect x="{fmt(x)}" y="{fmt(y + (h - side) / 2)}" width="{fmt(side)}" '
        f'height="{fmt(side)}" rx="{fmt(side * 0.16)}" fill="{ACCENT}" data-role="logo-mark"/>'
    )
    _text(buf, x + side + size * 0.55, y + h / 2 + size * 0.34, block.get("text", ""),
          size, INK, 700, "logo", spacing=size * 0.06)


def draw_kicker(buf, block, x, y, w, h, scale):
    size = min(scale, h * 0.62, w * 0.055)
    _text(buf, x, y + h * 0.72, block.get("text", ""), size, ACCENT, 600, "kicker",
          spacing=size * 0.12)


def draw_title(buf, block, x, y, w, h, scale):
    lines, line_h = _line_layout(block, h)
    size = min(scale, line_h * 0.78, w / max(len(lines[0]), 1) * 0.92)
    for index, line in enumerate(lines):
        _text(buf, x, y + line_h * (index + 0.78), line, size, INK, 700, "title")


def draw_body(buf, block, x, y, w, h, scale):
    lines, line_h = _line_layout(block, h)
    size = min(scale, line_h * 0.52, w / max(len(lines[0]), 1) * 0.98)
    for index, line in enumerate(lines):
        _text(buf, x, y + line_h * (index + 0.72), line, size, MUTED, 400, "body")


def draw_caption(buf, block, x, y, w, h, scale):
    size = min(scale, h * 0.62, w * 0.05)
    _text(buf, x, y + h * 0.72, block.get("text", ""), size, MUTED, 400, "caption")


def draw_footer(buf, block, x, y, w, h, scale):
    size = min(scale, h * 0.5, w * 0.03)
    buf.append(
        f'<line x1="{fmt(x)}" y1="{fmt(y)}" x2="{fmt(x + w)}" y2="{fmt(y)}" '
        f'stroke="{MUTED}" stroke-width="0.6" opacity="0.5"/>'
    )
    _text(buf, x, y + h * 0.72, block.get("text", ""), size, MUTED, 400, "footer")


def draw_image(buf, block, x, y, w, h, scale):
    buf.append(
        f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(w)}" height="{fmt(h)}" '
        f'fill="#eae3d5" stroke="#b9ae9a" stroke-width="0.8" data-role="image"/>'
    )
    buf.append(
        f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(w)}" height="{fmt(h)}" '
        f'fill="#eae3d5" stroke="#b9ae9a" stroke-width="0.8" data-role="image"/>'
    )
    size = min(scale, h * 0.12, w * 0.07)
    _text(buf, x + w / 2, y + h / 2 + size * 0.34, block.get("text", ""), size,
          "#5f5749", 600, "image-label", anchor="middle", spacing=size * 0.08)
    tick = min(w, h) * 0.04
    for dx, dy in ((0, 0), (1, 0), (0, 1), (1, 1)):
        px = x + (w - tick) * dx
        py = y + (h - tick) * dy
        buf.append(
            f'<path d="M {fmt(px)} {fmt(py + tick)} L {fmt(px)} {fmt(py)} '
            f'L {fmt(px + tick)} {fmt(py)}" fill="none" stroke="{ACCENT}" '
            f'stroke-width="1.2" opacity="0.8"/>'
        )


def draw_card(buf, block, x, y, w, h, scale):
    buf.append(
        f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(w)}" height="{fmt(h)}" rx="{fmt(min(w, h) * 0.04)}" '
        f'fill="{PAPER}" stroke="#d8d0c2" stroke-width="0.8" data-role="card"/>'
    )
    buf.append(
        f'<rect x="{fmt(x)}" y="{fmt(y)}" width="{fmt(max(w * 0.015, 0.6))}" height="{fmt(h)}" '
        f'fill="{WARM}" data-role="card-bar"/>'
    )
    lines = _lines(block)
    count = max(1, len(lines))
    pad = h * 0.12
    line_h = (h - 2 * pad) / count
    size = min(scale, line_h * 0.62, (w - pad * 2.4) / max(len(lines[0]), 1) * 0.95)
    for index, line in enumerate(lines):
        weight = 700 if index == 0 else 400
        fill = INK if index == 0 else MUTED
        _text(buf, x + pad * 1.4, y + pad + line_h * (index + 0.86), line, size, fill, weight, "card")


def draw_nav(buf, block, x, y, w, h, scale):
    size = min(scale, h * 0.5, w * 0.028)
    _text(buf, x + w, y + h * 0.72, block.get("text", ""), size, MUTED, 400, "nav",
          anchor="end")


DRAWERS = {
    "logo": draw_logo,
    "kicker": draw_kicker,
    "title": draw_title,
    "body": draw_body,
    "caption": draw_caption,
    "footer": draw_footer,
    "image": draw_image,
    "card": draw_card,
    "nav": draw_nav,
}


def draw_block(buf, style, geo, block):
    x, y, w, h = block_box(style, geo, block)
    role = block["role"]
    scale = float(style["type_scale"].get(role, style["type_scale"].get("body", 4)))
    buf.append(
        f'<g data-role="{esc(role)}" data-col="{block["col"]}" data-span="{block["span"]}" '
        f'data-row="{block["row"]}" data-rows="{block["rows"]}" '
        f'data-x="{fmt(x)}" data-y="{fmt(y)}" data-w="{fmt(w)}" data-h="{fmt(h)}">'
    )
    DRAWERS[role](buf, block, x, y, w, h, scale)
    buf.append("</g>")
