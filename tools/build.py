#!/usr/bin/env python3
"""Rebuild every generated artefact from the JSON and CSV sources.

Usage:
    python tools/build.py

Writes:
    layouts/*.svg                 8 demo layouts with visible grid overlays
    docs/grid-spec.md             grid parameter tables and closure formulas
    docs/spacing-system.md        8-step spacing table
    docs/sample-layouts.md        element placement rules for each demo
    spec/grid-spec.pdf            fallback ASCII PDF when no Figma export is present
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import gridlib as g
import pdfspec

ROLE_CN = {
    "logo": "标志",
    "kicker": "眉题",
    "title": "标题",
    "body": "正文",
    "image": "图片",
    "caption": "图注",
    "card": "卡片",
    "footer": "页脚",
    "nav": "导航",
}


def svg_open(style, geo):
    layout = style["id"]
    if style["unit"] == "mm":
        width = f'{g.fmt(geo["canvas_w"])}mm'
        height = f'{g.fmt(geo["canvas_h"])}mm'
    else:
        width = g.fmt(geo["canvas_w"])
        height = g.fmt(geo["canvas_h"])
    return [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
        f'viewBox="0 0 {g.fmt(geo["canvas_w"])} {g.fmt(geo["canvas_h"])}" '
        f'role="img" aria-label="{g.esc(style["name"])}">',
        f"<title>{g.esc(style['name'])}</title>",
        f"<desc>{g.esc(style['name'])} layout grid demo, unit {style['unit']}, "
        f"{style['columns']} columns, gutter {style['gutter']}, baseline {style['baseline']}</desc>",
        "<defs>",
        '<pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">'
        '<line x1="0" y1="0" x2="0" y2="6" stroke="#bfb4a0" stroke-width="0.7"/></pattern>',
        "</defs>",
    ]


def svg_background(buf, style, geo):
    if style["surface"] == "print":
        buf.append(
            f'<rect x="0" y="0" width="{g.fmt(geo["canvas_w"])}" height="{g.fmt(geo["canvas_h"])}" '
            f'fill="{g.BLEED_TINT}"/>'
        )
        buf.append(
            f'<rect x="{g.fmt(geo["bleed"])}" y="{g.fmt(geo["bleed"])}" '
            f'width="{g.fmt(geo["trim_w"])}" height="{g.fmt(geo["trim_h"])}" fill="{g.PAPER}"/>'
        )
        buf.append(
            f'<rect x="{g.fmt(geo["bleed"])}" y="{g.fmt(geo["bleed"])}" '
            f'width="{g.fmt(geo["trim_w"])}" height="{g.fmt(geo["trim_h"])}" '
            f'fill="none" stroke="#8a7f6b" stroke-width="0.3" stroke-dasharray="2 1.4" data-role="trim-line"/>'
        )
        safe_x = geo["bleed"] + float(style["safe"])
        safe_y = geo["bleed"] + float(style["safe"])
        safe_w = geo["trim_w"] - 2 * float(style["safe"])
        safe_h = geo["trim_h"] - 2 * float(style["safe"])
        buf.append(
            f'<rect x="{g.fmt(safe_x)}" y="{g.fmt(safe_y)}" width="{g.fmt(safe_w)}" '
            f'height="{g.fmt(safe_h)}" fill="none" stroke="{g.WARM}" stroke-width="0.35" '
            f'stroke-dasharray="3 1.6" data-role="safe-line"/>'
        )
    else:
        buf.append(
            f'<rect x="0" y="0" width="{g.fmt(geo["canvas_w"])}" height="{g.fmt(geo["canvas_h"])}" '
            f'fill="{g.PAPER}"/>'
        )


def svg_grid(buf, style, geo):
    # Column bands.
    for index in range(geo["columns"]):
        x = g.column_x(style, geo, index + 1)
        buf.append(
            f'<rect x="{g.fmt(x)}" y="{g.fmt(geo["content_top"])}" width="{g.fmt(geo["col_w"])}" '
            f'height="{g.fmt(geo["content_h"])}" fill="{g.GRID_FILL}" opacity="0.055" data-kind="column"/>'
        )
    # Baseline rules.
    stroke = 0.45 if style["unit"] == "px" else 0.12
    for row in range(geo["rows"] + 1):
        y = geo["content_top"] + row * geo["baseline"]
        buf.append(
            f'<line x1="{g.fmt(geo["content_left"])}" y1="{g.fmt(y)}" '
            f'x2="{g.fmt(geo["content_right"])}" y2="{g.fmt(y)}" stroke="{g.GRID_FILL}" '
            f'stroke-width="{g.fmt(stroke, 2)}" opacity="0.12" data-kind="baseline"/>'
        )
    # Content frame.
    buf.append(
        f'<rect x="{g.fmt(geo["content_left"])}" y="{g.fmt(geo["content_top"])}" '
        f'width="{g.fmt(geo["content_w"])}" height="{g.fmt(geo["content_h"])}" fill="none" '
        f'stroke="{g.ACCENT}" stroke-width="{0.8 if style["unit"] == "px" else 0.35}" opacity="0.55" '
        f'data-role="content-frame"/>'
    )


def svg_annotations(buf, style, geo):
    if style["surface"] == "digital":
        size = max(8.0, min(11.0, geo["content_left"] * 0.32))
        y = max(size * 0.8, geo["content_top"] * 0.52)
        label = (
            f'{style["name"]} · {style["columns"]} 栏 · 栏距 {g.fmt(style["gutter"])} px · '
            f'边距 {g.fmt(style["margins"]["left"])} px'
        )
        g._text(buf, geo["content_left"], y, label, size, g.ACCENT, 600, "annotation", spacing=size * 0.04)
        g._text(
            buf,
            geo["content_right"],
            y,
            f'版心 {g.fmt(geo["content_w"])} × {g.fmt(geo["content_h"])} px',
            size,
            g.MUTED,
            400,
            "annotation",
            anchor="end",
        )
        return

    bleed = geo["bleed"]
    size = max(1.2, min(2.6, bleed * 0.62))
    top = size * 0.95
    g._text(buf, 0.6, top, f'出血 {g.fmt(bleed)} mm', size, "#7a3e2f", 600, "annotation")
    g._text(
        buf,
        geo["canvas_w"] - 0.6,
        top,
        f'成品 {g.fmt(geo["trim_w"])} × {g.fmt(geo["trim_h"])} mm',
        size,
        "#7a3e2f",
        600,
        "annotation",
        anchor="end",
    )
    safe = float(style["safe"])
    safe_y = bleed + safe - 0.55
    g._text(
        buf,
        geo["content_right"],
        safe_y,
        f'安全区 {g.fmt(safe)} mm',
        size,
        "#8a5a2b",
        600,
        "annotation",
        anchor="end",
    )
    g._text(
        buf,
        geo["content_right"],
        geo["content_bottom"] - 0.7,
        f'版心 {g.fmt(geo["content_w"])} × {g.fmt(geo["content_h"])} mm',
        size,
        g.ACCENT,
        600,
        "annotation",
        anchor="end",
    )
    g._text(
        buf,
        geo["content_left"],
        geo["content_bottom"] - 0.7,
        f'页边距 {g.fmt(style["margins"]["left"])}/{g.fmt(style["margins"]["top"])} mm',
        size,
        g.MUTED,
        400,
        "annotation",
    )


def render_layout(style, layout, out_path):
    geo = g.geometry(style)
    buf = svg_open(style, geo)
    svg_background(buf, style, geo)
    svg_grid(buf, style, geo)
    for block in layout["blocks"]:
        g.draw_block(buf, style, geo, block)
    svg_annotations(buf, style, geo)
    buf.append("</svg>")
    out_path.write_text("\n".join(buf) + "\n", encoding="utf-8")


def closure_text(style, geo):
    n = style["columns"]
    gutter = float(style["gutter"])
    col_w = geo["col_w"]
    unit = style["unit"]
    left = float(style["margins"]["left"])
    return (
        f'{g.fmt(left)}×2 + {g.fmt(gutter)}×{n - 1} + {g.fmt(col_w)}×{n} = '
        f'{g.fmt(2 * left + gutter * (n - 1) + col_w * n)} {unit}'
    )


def write_grid_spec(styles):
    lines = [
        "# 版式网格规范 · Layout Grid Specification",
        "",
        "本文件由 tools/build.py 从 styles/layout-grids.json 生成。数字端以 px 计，印刷端以 mm 计；",
        "所有网格的栏宽由「版心宽 − (栏数−1)×栏距」除以栏数得到，并保留三位小数。",
        "",
        "## 数字端网格（3 套）",
        "",
        "| 样式名 | 画板 | 栏数 | 栏距 | 左右边距 | 版心 | 栏宽 | 基线 | 基线行数 |",
        "| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: |",
    ]
    for style in styles:
        if style["surface"] != "digital":
            continue
        geo = g.geometry(style)
        m = style["margins"]
        lines.append(
            f'| {style["name"]} | {g.fmt(geo["canvas_w"])} × {g.fmt(geo["canvas_h"])} px | '
            f'{style["columns"]} | {g.fmt(style["gutter"])} px | {g.fmt(m["left"])} px | '
            f'{g.fmt(geo["content_w"])} × {g.fmt(geo["content_h"])} px | {g.fmt(geo["col_w"])} px | '
            f'{g.fmt(style["baseline"])} px | {geo["rows"]} |'
        )
    lines += [
        "",
        "## 印刷端网格（5 套）",
        "",
        "| 样式名 | 成品 | 出血 | 安全区 | 页边距（左右/上下） | 版心 | 栏数 | 栏距 | 基线 | 基线行数 |",
        "| --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: |",
    ]
    for style in styles:
        if style["surface"] != "print":
            continue
        geo = g.geometry(style)
        m = style["margins"]
        lines.append(
            f'| {style["name"]} | {g.fmt(geo["trim_w"])} × {g.fmt(geo["trim_h"])} mm | '
            f'{g.fmt(style["bleed"])} mm | {g.fmt(style["safe"])} mm | '
            f'{g.fmt(m["left"])}/{g.fmt(m["right"])} / {g.fmt(m["top"])}/{g.fmt(m["bottom"])} mm | '
            f'{g.fmt(geo["content_w"])} × {g.fmt(geo["content_h"])} mm | {style["columns"]} | '
            f'{g.fmt(style["gutter"])} mm | {g.fmt(style["baseline"])} mm | {geo["rows"]} |'
        )
    lines += ["", "## 闭合算式", ""]
    for style in styles:
        geo = g.geometry(style)
        lines.append(f'- {style["name"]}：{closure_text(style, geo)}')
    lines += ["", "## 标志摆放位置", ""]
    for style in styles:
        lines.append(f'- {style["name"]}：{style["logo_rule"]}')
    lines += [
        "",
        "## 数字端与印刷端的差异",
        "",
        "- 数字端画板即成品尺寸，边距单位 px，示例版面直接使用画板坐标。",
        "- 印刷端画板在成品外扩出血，示例版面外框为「成品 + 2×出血」，版心从出血内缘再加页边距起算。",
        "- 印刷端标注同时给出出血、安全区、成品与版心的毫米值；安全区为成品内缩距离。",
        "",
    ]
    (g.ROOT / "docs" / "grid-spec.md").write_text("\n".join(lines), encoding="utf-8")


def read_spacing():
    with g.SPACING_PATH.open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def write_spacing(rows):
    lines = [
        "# 间距体系表 · Spacing Scale",
        "",
        "基础单位为 4 px，共 8 级；rem 以 16 px 为基准，mm 为印刷近似值（按 96 dpi 换算）。",
        "",
        "| Token | px | rem | mm（近似） | 用途 | 避免用于 |",
        "| --- | ---: | ---: | ---: | --- | --- |",
    ]
    for row in rows:
        lines.append(
            f'| {row["token"]} | {row["px"]} | {row["rem"]} | {row["mm_approx"]} | '
            f'{row["usage"]} | {row["avoid"]} |'
        )
    lines += [
        "",
        "## 使用规则",
        "",
        "- 页面内所有间距只能取自本表的 8 个值，不得出现 10、18、20 等表外值。",
        "- 4/8/12 用于组件内部，16/24 用于组件之间，32/48/64 用于区块与页面层级。",
        "- 印刷端以 mm 标注时，取本表 mm 近似值并按整毫米取整，不改变 4 px 的级差逻辑。",
        "",
    ]
    (g.ROOT / "docs" / "spacing-system.md").write_text("\n".join(lines), encoding="utf-8")


def write_sample_layouts(styles, layouts):
    smap = g.by_id(styles)
    lines = [
        "# 示范版面 · Sample Layouts",
        "",
        "8 张示范版面与 8 套网格一一对应。每张版面都把标志、标题、正文、图片四类元素",
        "放在网格上：左右边缘落在栏线，纵向起点落在基线；卡片可跨栏，但不越出版心。",
        "",
    ]
    for layout in layouts:
        style = smap[layout["style"]]
        geo = g.geometry(style)
        unit = style["unit"]
        lines += [
            f'## {layout["id"]} · {style["name"]}',
            "",
            f'- 画板：{g.fmt(geo["canvas_w"])} × {g.fmt(geo["canvas_h"])} {unit}',
            f'- 网格：{style["columns"]} 栏 / 栏距 {g.fmt(style["gutter"])} {unit} / '
            f'边距 {g.fmt(style["margins"]["left"])} {unit} / 基线 {g.fmt(style["baseline"])} {unit}',
            f'- 版面主题：{layout["title"]}',
            f'- 标志规则：{style["logo_rule"]}',
            "- 对齐关系：标题、正文、图片与卡片的左右边缘对齐栏线；纵向起点对齐基线；"
            "图片可满栏或跨栏，图注与图片左边缘对齐。",
            "",
            "| 元素 | 栏位 | 基线行 | x | y | 宽 | 高 | 内容 |",
            "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |",
        ]
        for block in layout["blocks"]:
            x, y, w, h = g.block_box(style, geo, block)
            text = str(block.get("text", "")).replace("\n", " / ")
            lines.append(
                f'| {ROLE_CN.get(block["role"], block["role"])} | C{block["col"]}–C{block["col"] + block["span"] - 1} | '
                f'{block["row"]}–{block["row"] + block["rows"]} | {g.fmt(x)} | {g.fmt(y)} | '
                f'{g.fmt(w)} | {g.fmt(h)} | {text} |'
            )
        lines += ["", f'![{layout["id"]}](../layouts/{layout["id"]}.svg)', ""]
    (g.ROOT / "docs" / "sample-layouts.md").write_text("\n".join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Rebuild layouts, documentation and the fallback PDF. A real Figma-exported spec/grid-spec.pdf is preserved unless --regenerate-ascii-pdf is explicitly requested.")
    parser.add_argument("--regenerate-ascii-pdf", action="store_true", help="replace spec/grid-spec.pdf with the legacy ASCII fallback even after Figma evidence exists")
    args = parser.parse_args()
    styles = g.load_styles()
    layouts = g.load_layouts()
    smap = g.by_id(styles)
    spec_dir = g.ROOT / "layouts" / "specs"
    spec_dir.mkdir(parents=True, exist_ok=True)
    for layout in layouts:
        style = smap[layout["style"]]
        render_layout(style, layout, g.ROOT / "layouts" / f'{layout["id"]}.svg')
        geo = g.geometry(style)
        record = {
            "id": layout["id"],
            "style": style["id"],
            "style_name": style["name"],
            "unit": style["unit"],
            "canvas": {"width": round(geo["canvas_w"], 3), "height": round(geo["canvas_h"], 3)},
            "content": {
                "x": round(geo["content_left"], 3),
                "y": round(geo["content_top"], 3),
                "width": round(geo["content_w"], 3),
                "height": round(geo["content_h"], 3),
            },
            "blocks": [],
        }
        for block in layout["blocks"]:
            x, y, w, h = g.block_box(style, geo, block)
            record["blocks"].append({
                "role": block["role"],
                "col": block["col"],
                "span": block["span"],
                "row": block["row"],
                "rows": block["rows"],
                "x": round(x, 3),
                "y": round(y, 3),
                "width": round(w, 3),
                "height": round(h, 3),
            })
        (spec_dir / f'{layout["id"]}.json').write_text(
            json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    write_grid_spec(styles)
    write_spacing(read_spacing())
    write_sample_layouts(styles, layouts)
    pdf_path = g.ROOT / "spec" / "grid-spec.pdf"
    evidence_record = g.ROOT / "docs" / "checks" / "ac1-figma-run.json"
    legacy_pdf = pdf_path.exists() and b"MEMBER SPACE PLATFORM" in pdf_path.read_bytes()[:4096]
    if args.regenerate_ascii_pdf:
        pdfspec.build(styles, read_spacing(), pdf_path)
        pdf_note = "replaced spec/grid-spec.pdf with ASCII fallback"
    elif evidence_record.exists() or (pdf_path.exists() and not legacy_pdf):
        pdf_note = "preserved spec/grid-spec.pdf (Figma export evidence; pass --regenerate-ascii-pdf to replace it with the fallback)"
    else:
        pdfspec.build(styles, read_spacing(), pdf_path)
        pdf_note = "wrote spec/grid-spec.pdf (fallback; no Figma export evidence yet)"
    print(f"built layouts={len(layouts)} styles={len(styles)}")
    print("wrote docs/grid-spec.md docs/spacing-system.md docs/sample-layouts.md")
    print(pdf_note)


if __name__ == "__main__":
    main()
