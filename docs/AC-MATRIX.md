# Acceptance criteria matrix

All numbers below are produced by tools/check_all.py; the per-criterion logs are
in docs/checks/ac1.log .. ac4.log and the full list is docs/checks/summary.log.

| AC | Requirement (abridged) | Judged by | Measured | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Eight Layout Grid styles: three digital and five print, names contain the size | styles/layout-grids.json + tools/check_all.py | styles=8 digital=3 print=5 named=8; closure within 1 px for all eight; stored column width equals computed width | docs/checks/ac1.log |
| 2 | One demo layout for each grid, eight in total | layouts/*.svg + layouts/specs/*.json + docs/sample-layouts.md | samples=8 mapped=8; four roles (logo, title, body, image) present in every layout; SVG width equals the artboard; column and baseline counts match the style; zero overlapping blocks | docs/checks/ac2.log |
| 3 | Eight spacing values with their use | spacing/spacing-system.csv + tools/check_all.py | rows=8 values=4,8,12,16,24,32,48,64; all multiples of 4; rem = px/16; eight distinct usages; no token outside the scale | docs/checks/ac3.log |
| 4 | Print grids marked with bleed, safe area and type area in millimetres | spec/grid-spec.pdf + tools/check_all.py | five print grids each print bleed, safe and content in mm; card bleed 2 mm and safe 4 mm; roll-up trim 800 x 2000 mm | docs/checks/ac4.log |

## How to reproduce

```bash
python tools/build.py
python tools/check_all.py
python -m unittest discover -s tests -v
```

The checker exits non-zero on any failure, so the command itself is the gate.
The unittest suite includes a negative case: changing the desktop gutter from
24 to 25 must make the checker report a parameter and declared-column mismatch,
which proves the assertions are not vacuous.

## Print annotations

| Print grid | Trim mm | Bleed mm | Safe mm | Margins mm | Type area mm |
| --- | --- | ---: | ---: | --- | --- |
| P-A4-Portrait-210x297mm | 210 x 297 | 3 | 5 | 12 left/right, 15 top/bottom | 186 x 267 |
| P-A4-Landscape-297x210mm | 297 x 210 | 3 | 5 | 15 left/right, 12 top/bottom | 267 x 186 |
| P-Card-90x54mm | 90 x 54 | 2 | 4 | 4 on all sides | 82 x 46 |
| P-A3-Poster-297x420mm | 297 x 420 | 3 | 10 | 20 on all sides | 257 x 380 |
| P-Rollup-800x2000mm | 800 x 2000 | 10 | 50 | 40 left/right, 60 top/40 bottom | 720 x 1900 |
