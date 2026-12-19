#!/usr/bin/env python3
"""Machine checks for the four acceptance criteria.

Run from the repository root:

    python tools/check_all.py

The script reads only repository files, prints one PASS/FAIL line per check,
writes the same lines under docs/checks/, and exits non-zero on any failure.
No third-party packages are required.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import gridlib as g  # noqa: E402

STYLES = ROOT / "styles" / "layout-grids.json"
LAYOUTS = ROOT / "layouts" / "placements.json"
SPACING = ROOT / "spacing" / "spacing-system.csv"
PDF = ROOT / "spec" / "grid-spec.pdf"
CHECKS = ROOT / "docs" / "checks"

DIGITAL_REQUIRED = {
    "desktop-1440": {"width": 1440, "columns": 12, "gutter": 24, "margin": 32, "name_size": "1440"},
    "tablet-768": {"width": 768, "columns": 8, "gutter": 16, "margin": 24, "name_size": "768"},
    "mobile-375": {"width": 375, "columns": 4, "gutter": 16, "margin": 16, "name_size": "375"},
}
PRINT_REQUIRED = {
    "a4-portrait": {"trim": (210, 297), "name_size": "210x297"},
    "a4-landscape": {"trim": (297, 210), "name_size": "297x210"},
    "card-90x54": {"trim": (90, 54), "name_size": "90x54"},
    "a3-poster": {"trim": (297, 420), "name_size": "297x420"},
    "rollup-800x2000": {"trim": (800, 2000), "name_size": "800x2000"},
}
SPACING_VALUES = [4, 8, 12, 16, 24, 32, 48, 64]


class Report:
    def __init__(self):
        self.rows = []
        self.failures = 0

    def add(self, ac, name, ok, detail):
        self.rows.append((ac, name, bool(ok), detail))
        if not ok:
            self.failures += 1
        return ok


def json_load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def extract_pdf_pages(path=PDF):
    """Read the legacy ASCII PDF or the real Figma-exported PDF.
"""
    raw = Path(path).read_bytes()
    if b"MEMBER SPACE PLATFORM" in raw[:4096]:
        return [raw.decode("latin-1", "replace")]
    try:
        import pdf_probe
        return pdf_probe.extract_pages(path)
    except Exception as exc:
        sidecar = CHECKS / "grid-spec-pdf-text.json"
        if sidecar.exists():
            payload = json_load(sidecar)
            digest = hashlib.sha256(raw).hexdigest().upper()
            if payload.get("pdf_sha256", "").upper() == digest:
                return [page["text"] for page in payload["pages"]]
            raise RuntimeError("PDF text sidecar is bound to a different PDF hash") from exc
        raise RuntimeError("PyMuPDF/pypdf unavailable and no hash-bound PDF text sidecar") from exc


def pdf_text():
    return "\n".join(extract_pdf_pages())


def rects_overlap(a, b):
    ax, ay, aw, ah = a
    bx, by, bw, bh = b
    return max(0.0, min(ax + aw, bx + bw) - max(ax, bx)) * max(
        0.0, min(ay + ah, by + bh) - max(ay, by)
    )


def check_ac1(rep, styles):
    digital = [s for s in styles if s["surface"] == "digital"]
    print_styles = [s for s in styles if s["surface"] == "print"]
    rep.add("AC1", "style-count", len(styles) == 8, f"styles={len(styles)}")
    rep.add("AC1", "surface-split", len(digital) == 3 and len(print_styles) == 5,
            f"digital={len(digital)} print={len(print_styles)}")
    names = [s["name"] for s in styles]
    rep.add("AC1", "unique-names", len(set(names)) == len(names), f"unique={len(set(names))}")

    for style in digital:
        required = DIGITAL_REQUIRED[style["id"]]
        geo = g.geometry(style)
        rep.add("AC1", f'name-size-{style["id"]}', required["name_size"] in style["name"],
                f'name={style["name"]}')
        params_ok = (
            float(style["canvas"]["width"]) == required["width"]
            and int(style["columns"]) == required["columns"]
            and float(style["gutter"]) == required["gutter"]
            and float(style["margins"]["left"]) == required["margin"]
            and float(style["margins"]["right"]) == required["margin"]
        )
        rep.add("AC1", f'params-{style["id"]}', params_ok,
                f'canvas={g.fmt(geo["canvas_w"])} cols={style["columns"]} '
                f'gutter={g.fmt(style["gutter"])} margin={g.fmt(style["margins"]["left"])}')
        closure = 2 * float(style["margins"]["left"]) + (style["columns"] - 1) * float(style["gutter"]) + style["columns"] * geo["col_w"]
        rep.add("AC1", f'closure-{style["id"]}', abs(closure - geo["canvas_w"]) <= 1.0,
                f"closure={g.fmt(closure)} canvas={g.fmt(geo['canvas_w'])}")
        rep.add("AC1", f'declared-column-{style["id"]}',
                abs(float(style["column_width"]) - geo["col_w"]) <= 0.01,
                f'declared={style["column_width"]} computed={g.fmt(geo["col_w"])}')
        rep.add("AC1", f'declared-content-{style["id"]}',
                abs(geo["canvas_w"] - float(style["margins"]["left"]) - float(style["margins"]["right"]) - geo["content_w"]) < 1e-6,
                f'content={g.fmt(geo["content_w"])}')
        rep.add("AC1", f'baseline-{style["id"]}',
                abs(geo["content_h"] - geo["rows"] * float(style["baseline"])) < 1e-6,
                f'rows={geo["rows"]} baseline={g.fmt(style["baseline"])}')

    for style in print_styles:
        required = PRINT_REQUIRED[style["id"]]
        geo = g.geometry(style)
        rep.add("AC1", f'name-size-{style["id"]}', required["name_size"] in style["name"],
                f'name={style["name"]}')
        rep.add("AC1", f'unit-{style["id"]}', style["unit"] == "mm", f'unit={style["unit"]}')
        trim_ok = (float(geo["trim_w"]), float(geo["trim_h"])) == required["trim"]
        rep.add("AC1", f'trim-{style["id"]}', trim_ok,
                f'trim={g.fmt(geo["trim_w"])}x{g.fmt(geo["trim_h"])}')
        rep.add("AC1", f'content-{style["id"]}',
                abs(geo["content_w"] - (geo["trim_w"] - style["margins"]["left"] - style["margins"]["right"])) < 1e-6
                and abs(geo["content_h"] - (geo["trim_h"] - style["margins"]["top"] - style["margins"]["bottom"])) < 1e-6,
                f'content={g.fmt(geo["content_w"])}x{g.fmt(geo["content_h"])}')
        rep.add("AC1", f'closure-{style["id"]}',
                abs(2 * geo["bleed"] + geo["trim_w"] - geo["canvas_w"]) < 1e-6,
                f'canvas={g.fmt(geo["canvas_w"])} trim={g.fmt(geo["trim_w"])} bleed={g.fmt(geo["bleed"])}')


def check_ac2(rep, styles, layouts):
    smap = g.by_id(styles)
    rep.add("AC2", "sample-count", len(layouts) == 8, f"samples={len(layouts)}")
    mapped = [layout["style"] for layout in layouts]
    rep.add("AC2", "one-per-style", len(set(mapped)) == 8 and set(mapped) == set(smap),
            f"mapped={len(set(mapped))}")
    for layout in layouts:
        style = smap[layout["style"]]
        geo = g.geometry(style)
        roles = {block["role"] for block in layout["blocks"]}
        four = {"logo", "title", "body", "image"} <= roles
        rep.add("AC2", f'four-roles-{layout["id"]}', four, f'roles={",".join(sorted(roles))}')
        svg_path = ROOT / "layouts" / f'{layout["id"]}.svg'
        exists = svg_path.exists()
        rep.add("AC2", f'svg-{layout["id"]}', exists, f"path=layouts/{svg_path.name}")
        if not exists:
            continue
        svg = svg_path.read_text(encoding="utf-8")
        unit = style["unit"]
        expected = f'{g.fmt(geo["canvas_w"])}mm' if unit == "mm" else g.fmt(geo["canvas_w"])
        has_size = f'width="{expected}"' in svg and 'viewBox="0 0 ' in svg
        rep.add("AC2", f'size-{layout["id"]}', has_size, f"expected-width={expected}")
        cols = svg.count('data-kind="column"')
        rep.add("AC2", f'columns-{layout["id"]}', cols == style["columns"],
                f'columns-in-svg={cols} expected={style["columns"]}')
        baseline = svg.count('data-kind="baseline"')
        rep.add("AC2", f'baseline-{layout["id"]}', baseline == geo["rows"] + 1,
                f'baseline-lines={baseline} expected={geo["rows"] + 1}')

        boxes = []
        for block in layout["blocks"]:
            x, y, w, h = g.block_box(style, geo, block)
            boxes.append((block["role"], (x, y, w, h)))
        overlaps = 0
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                if rects_overlap(boxes[i][1], boxes[j][1]) > 1e-6:
                    overlaps += 1
        rep.add("AC2", f'no-overlap-{layout["id"]}', overlaps == 0, f"overlaps={overlaps}")
        spec_path = ROOT / "layouts" / "specs" / f'{layout["id"]}.json'
        rep.add("AC2", f'spec-{layout["id"]}', spec_path.exists() and
                len(json_load(spec_path)["blocks"]) == len(layout["blocks"]),
                f"path=layouts/specs/{spec_path.name}")


def check_ac3(rep):
    with SPACING.open(encoding="utf-8", newline="") as handle:
        rows = list(csv.DictReader(handle))
    rep.add("AC3", "row-count", len(rows) == 8, f"rows={len(rows)}")
    values = [int(row["px"]) for row in rows]
    rep.add("AC3", "values", values == SPACING_VALUES, f"values={values}")
    rep.add("AC3", "multiples-of-4", all(value % 4 == 0 for value in values),
            f"non_multiples={[value for value in values if value % 4]}")

    rem_ok = True
    for row in rows:
        if abs(float(row["rem"]) - int(row["px"]) / 16) > 1e-9:
            rem_ok = False
    rep.add("AC3", "rem-conversion", rem_ok, "rem=px/16 for every row")
    rep.add("AC3", "usage-nonempty", all(row["usage"].strip() for row in rows),
            f'empty={sum(1 for row in rows if not row["usage"].strip())}')
    rep.add("AC3", "usage-distinct", len({row["usage"] for row in rows}) == 8,
            f'distinct={len({row["usage"] for row in rows})}')
    rep.add("AC3", "avoid-nonempty", all(row["avoid"].strip() for row in rows),
            f'empty={sum(1 for row in rows if not row["avoid"].strip())}')
    tokens = [row["token"] for row in rows]
    rep.add("AC3", "token-names", tokens == [f"space-{value}" for value in SPACING_VALUES],
            f"tokens={tokens}")

    illegal = []
    pattern = re.compile(r"space-(?:0|[1-9][0-9]+)")
    for path in list(ROOT.rglob("*.css")) + list(ROOT.rglob("*.json")) + list(ROOT.rglob("*.md")):
        if "__pycache__" in path.parts or path.name == "check_all.py":
            continue
        for token in pattern.findall(path.read_text(encoding="utf-8", errors="ignore")):
            if token not in tokens:
                illegal.append(f"{path.name}:{token}")
    rep.add("AC3", "no-illegal-token", not illegal, f"illegal={illegal[:5]}")


def check_ac4(rep, styles):
    print_styles = [s for s in styles if s["surface"] == "print"]
    rep.add("AC4", "print-count", len(print_styles) == 5, f"print={len(print_styles)}")
    for style in print_styles:
        for key in ("bleed", "safe", "margins"):
            rep.add("AC4", f'{key}-{style["id"]}', key in style, f"{key}={style.get(key)}")
        rep.add("AC4", f'bleed-positive-{style["id"]}', float(style["bleed"]) > 0,
                f'bleed={style["bleed"]} mm')
        rep.add("AC4", f'safe-positive-{style["id"]}', float(style["safe"]) > 0,
                f'safe={style["safe"]} mm')
        rep.add("AC4", f'bleed-vs-trim-{style["id"]}',
                float(style["bleed"]) < min(style["trim"]["width"], style["trim"]["height"]) / 2,
                f'bleed={style["bleed"]} trim={style["trim"]["width"]}x{style["trim"]["height"]}')

    if not PDF.exists():
        rep.add("AC4", "pdf-exists", False, "spec/grid-spec.pdf missing")
        return
    raw_pdf = PDF.read_bytes()
    legacy_pdf = b"MEMBER SPACE PLATFORM" in raw_pdf[:4096]
    pdf_text = (raw_pdf.decode("latin-1", "replace") if legacy_pdf
                else "\n".join(extract_pdf_pages(PDF)))
    rep.add("AC4", "pdf-exists", True, f"bytes={PDF.stat().st_size}")
    for style in print_styles:
        geo = g.geometry(style)
        expected = (f'{style["name"]}: bleed {g.fmt(style["bleed"])} mm, '
                    f'safe {g.fmt(style["safe"])} mm, content '
                    f'{g.fmt(geo["content_w"])} x {g.fmt(geo["content_h"])} mm')
        if legacy_pdf:
            rep.add("AC4", f'pdf-marks-{style["id"]}', expected in pdf_text, expected)
        else:
            # The real Figma export carries Chinese tables. Each print row names
            # trim, bleed, safe and type-area mm values; all five are checked.
            needle = re.compile(
                re.escape(style["name"]) + r"\s+" +
                re.escape(f'{g.fmt(style["trim"]["width"])} × {g.fmt(style["trim"]["height"])}') + r"\s+" +
                re.escape(g.fmt(style["bleed"])) + r"\s+" +
                re.escape(g.fmt(style["safe"])) +
                r"[\s\S]{0,80}?" +
                re.escape(f'{g.fmt(geo["content_w"])} × {g.fmt(geo["content_h"])}')
            )
            rep.add("AC4", f'pdf-marks-{style["id"]}', bool(needle.search(pdf_text)),
                    f'{style["name"]}: trim, bleed, safe and content mm in real Figma PDF')
    card = next(s for s in print_styles if s["id"] == "card-90x54")
    rep.add("AC4", "card-bleed-2", float(card["bleed"]) == 2.0, f'bleed={card["bleed"]} mm')
    rep.add("AC4", "card-safe-4", float(card["safe"]) == 4.0, f'safe={card["safe"]} mm')
    rollup = next(s for s in print_styles if s["id"] == "rollup-800x2000")
    rep.add("AC4", "rollup-800x2000", (float(rollup["trim"]["width"]), float(rollup["trim"]["height"])) == (800, 2000),
            f'trim={g.fmt(rollup["trim"]["width"])}x{g.fmt(rollup["trim"]["height"])} mm')
    rollup_needle = "800 x 2000" if legacy_pdf else "800 × 2000"
    rep.add("AC4", "rollup-mm-in-pdf", rollup_needle in pdf_text, f"{rollup_needle} present")
    rep.add("AC4", "units-mm", pdf_text.count(" mm") >= 10, f'mm-mentions={pdf_text.count(" mm")}')


def _run_node(args):
    node = shutil.which("node")
    if not node:
        return None, "Node.js was not found on PATH (Node 18+ is required for the Figma checks)"
    try:
        proc = subprocess.run([node] + args, cwd=ROOT, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=180)
    except Exception as exc:  # noqa: BLE001 - report the concrete runner failure
        return None, f"could not run node: {exc}"
    output = (proc.stdout or "") + (proc.stderr or "")
    if proc.returncode != 0:
        return False, output.strip() or f"node exited {proc.returncode}"
    return True, output.strip()


def run_figma_aux(require_evidence=False):
    """Run the Node-based Figma plugin mock and, when recorded, runtime evidence checks.

    The four legacy AC groups above keep their 155 checks. These additional checks are
    reported separately and never turn a model/mock result into runtime evidence.
    """
    lines = ["", "# FIGMA-PLUGIN-MOCK", "Scope: pure model + mock API only; NOT Figma runtime evidence."]
    ok_all = True

    status, output = _run_node(["tools/check_figma_plugin.mjs"])
    if status is None:
        ok_all = False
        lines.extend(["# FIGMA-PLUGIN-MOCK", "FAIL " + output])
        print("Figma plugin mock: FAIL - " + output)
    else:
        (CHECKS / "ac5-figma-plugin.log").write_text(output + "\n", encoding="utf-8")
        lines.append(output if output else "FAIL node mock produced no output")
        if output:
            print("--- Figma plugin mock (pure model, not runtime evidence) ---")
            print(output)
        if not status:
            ok_all = False

    record = CHECKS / "ac1-figma-run.json"
    if record.exists():
        lines.extend(["", "# FIGMA-RUNTIME-EVIDENCE", "Scope: real Figma Desktop local run, verified against recorded hashes."])
        status, output = _run_node(["tools/check_figma_evidence.mjs"])
        if status is None:
            ok_all = False
            lines.extend(["# FIGMA-RUNTIME-EVIDENCE", "FAIL " + output])
            print("Figma runtime evidence: FAIL - " + output)
        else:
            (CHECKS / "ac6-figma-evidence.log").write_text(output + "\n", encoding="utf-8")
            lines.append(output if output else "FAIL node evidence check produced no output")
            if output:
                print("--- Figma Desktop runtime evidence ---")
                print(output)
            if not status:
                ok_all = False
    elif require_evidence:
        ok_all = False
        message = "FAIL runtime evidence has not been recorded: docs/checks/ac1-figma-run.json is missing"
        lines.extend(["", "# FIGMA-RUNTIME-EVIDENCE", message])
        (CHECKS / "ac6-figma-evidence.log").write_text(message + "\n", encoding="utf-8")
        print(message)
    else:
        message = "PENDING runtime evidence has not been recorded yet; pass --require-evidence for the final gate"
        lines.extend(["", "# FIGMA-RUNTIME-EVIDENCE", "PENDING " + message])
        print("Figma runtime evidence: " + message)

    return ok_all, "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the 155 legacy AC checks plus Figma plugin mock/evidence checks.")
    parser.add_argument("--require-evidence", action="store_true",
                        help="fail when docs/checks/ac1-figma-run.json is absent (final delivery gate)")
    args = parser.parse_args(argv)
    styles = g.load_styles()
    layouts = g.load_layouts()
    report = Report()
    check_ac1(report, styles)
    check_ac2(report, styles, layouts)
    check_ac3(report)
    check_ac4(report, styles)

    CHECKS.mkdir(parents=True, exist_ok=True)
    grouped = {}
    for ac, name, ok, detail in report.rows:
        grouped.setdefault(ac, []).append(f'{"PASS" if ok else "FAIL"} {name} | {detail}')
    lines = []
    for ac in ("AC1", "AC2", "AC3", "AC4"):
        lines.append(f"# {ac}")
        lines.extend(grouped.get(ac, []))
    summary = "\n".join(lines)
    print(summary)
    total = len(report.rows)
    print(f"checks={total} failures={report.failures}")
    ok_aux, aux_log = run_figma_aux(args.require_evidence)
    (CHECKS / "summary.log").write_text(summary + "\n" + aux_log + "\n", encoding="utf-8")
    for ac in ("AC1", "AC2", "AC3", "AC4"):
        (CHECKS / f"{ac.lower()}.log").write_text(
            "\n".join(grouped.get(ac, [])) + "\n", encoding="utf-8")
    print(f"summary written to docs/checks/summary.log")
    return 0 if report.failures == 0 and ok_aux else 1


if __name__ == "__main__":
    raise SystemExit(main())
