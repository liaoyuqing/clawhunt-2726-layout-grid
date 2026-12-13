# Layout Grid and Spacing Specification

Membership-space platform brand system, work item #2726: eight layout grids for
digital and print, eight demo layouts, an eight-step spacing scale, and a print
specification with bleed, safe area and type area in millimetres.

Everything in this repository is generated from three source files and can be
rebuilt and verified with the Python standard library only (Python 3.11+):

| Source | Purpose |
| --- | --- |
| styles/layout-grids.json | eight layout-grid definitions (columns, gutter, margins, baseline, bleed, safe area, logo rule) |
| layouts/placements.json | eight demo layouts expressed as column/baseline blocks |
| spacing/spacing-system.csv | eight spacing tokens with px, rem, mm and usage |

## Quick start

```bash
python tools/build.py
python tools/check_all.py
python -m unittest discover -s tests -v
```

Expected output:

```text
built layouts=8 styles=8
checks=155 failures=0
Ran 8 tests in 0.0s
OK
```

`tools/build.py` rewrites the eight SVGs under `layouts/`, the three Markdown
tables under `docs/`, the per-layout JSON records under `layouts/specs/`, and
`spec/grid-spec.pdf`. `tools/check_all.py` re-reads those artefacts and writes
one log per acceptance criterion to `docs/checks/`.

## What is delivered

| Acceptance criterion | Artefact | Where |
| --- | --- | --- |
| 1. Eight layout grids, three digital and five print, names carry their size | styles/layout-grids.json | fields columns, gutter, margins, baseline, bleed, safe; names such as D-Desktop-1440px-12col and P-Card-90x54mm |
| 2. One demo layout per grid, eight in total | layouts/layout-01..08-*.svg | editable SVG text layers, with visible columns and baselines; placement tables in docs/sample-layouts.md |
| 3. Eight spacing values and their uses | spacing/spacing-system.csv | 4, 8, 12, 16, 24, 32, 48, 64 with px, rem, mm, usage and avoided use |
| 4. Print grids marked with bleed, safe area and type area in millimetres | spec/grid-spec.pdf | every print grid prints trim, bleed, safe area, margins and type area with mm units |

## Grid parameters

Digital grids use CSS pixels; print grids use millimetres.

| Style | Canvas / trim | Columns | Gutter | Margin | Type area | Column width | Baseline |
| --- | --- | ---: | ---: | ---: | --- | ---: | ---: |
| D-Desktop-1440px-12col | 1440 x 960 px | 12 | 24 px | 32 px | 1376 x 896 px | 92.667 px | 8 px |
| D-Tablet-768px-8col | 768 x 1024 px | 8 | 16 px | 24 px | 720 x 976 px | 76 px | 8 px |
| D-Mobile-375px-4col | 375 x 800 px | 4 | 16 px | 16 px | 343 x 768 px | 73.75 px | 8 px |
| P-A4-Portrait-210x297mm | 210 x 297 mm | 6 | 4 mm | 12 / 15 mm | 186 x 267 mm | 27.667 mm | 3 mm |
| P-A4-Landscape-297x210mm | 297 x 210 mm | 8 | 5 mm | 15 / 12 mm | 267 x 186 mm | 29 mm | 3 mm |
| P-Card-90x54mm | 90 x 54 mm | 4 | 3 mm | 4 mm | 82 x 46 mm | 18.25 mm | 2 mm |
| P-A3-Poster-297x420mm | 297 x 420 mm | 6 | 6 mm | 20 mm | 257 x 380 mm | 37.833 mm | 5 mm |
| P-Rollup-800x2000mm | 800 x 2000 mm | 4 | 20 mm | 40 / 60 mm | 720 x 1900 mm | 165 mm | 10 mm |

Print files add bleed on every side: A4, A4 landscape and A3 use 3 mm, the card
uses 2 mm (file 94 x 58 mm) and the roll-up uses 10 mm. The safe area is inset
from the trim: 5 mm for A4/A4 landscape, 4 mm for the card; 10 mm for A3 and
50 mm for the roll-up. The type area is always trim minus page margins.

The closure identity used by the checker is:

```text
margin left + margin right + (columns - 1) * gutter + columns * column width = canvas width
```

For the 1440 grid: 32 x 2 + 24 x 11 + 92.667 x 12 = 1440.004, inside the 1 px
tolerance. The column width is a derived value, so the JSON also stores it and
the checker compares the stored value with the computed one (tolerance 0.01).

## Spacing scale

Base unit 4 px; only the eight values below are allowed. rem uses a 16 px root;
the millimetre column is an approximate print translation.

| Token | px | rem | mm | Use |
| --- | ---: | ---: | ---: | --- |
| space-4 | 4 | 0.25 | 1.06 | icon to label, tag padding |
| space-8 | 8 | 0.5 | 2.12 | controls inside one group |
| space-12 | 12 | 0.75 | 3.18 | compact list rows, form fields |
| space-16 | 16 | 1 | 4.23 | card padding, mobile page margin |
| space-24 | 24 | 1.5 | 6.35 | group gap, desktop grid gutter |
| space-32 | 32 | 2 | 8.47 | section gap, desktop page margin |
| space-48 | 48 | 3 | 12.7 | large section split, print header to body |
| space-64 | 64 | 4 | 16.93 | page-level whitespace, chapter cover |

## Demo layouts

Each layout is described as column and baseline ranges, then rendered as SVG.
The SVG keeps text as text elements and rectangles as rectangles, so it opens
in a vector editor and can be edited without rerunning the script. The grid
overlay is part of the file (column bands, baseline rules, content frame, and
for print the trim, bleed and safe-area lines).

| # | Layout | Style | Alignment rules |
| --- | --- | --- | --- |
| 01 | Desktop home | 1440 / 12 col | logo on C1 spanning 3 columns, title C1-C5, image C7-C12, three cards C1/C5/C9 |
| 02 | Tablet library | 768 / 8 col | logo C1 span 3, title C1-C8, text C1-C4, image C5-C8, two cards |
| 03 | Mobile member app | 375 / 4 col | logo full width, title full width, image full width, two half-width cards |
| 04 | A4 portrait report cover | A4-P / 6 col | logo C1-C2, title C1-C6, body C1-C3, image C4-C6, footer C1-C6 |
| 05 | A4 landscape desk sheet | A4-L / 8 col | logo C1-C2, title C1-C4, image C5-C8, footer C1-C8 |
| 06 | Business card | Card / 4 col | logo C1-C2, name C1-C4, contact C1-C2, QR C3-C4 |
| 07 | A3 poster | A3 / 6 col | logo C1-C2, title C1-C6, body C1-C4, image C1-C6 |
| 08 | Roll-up banner | Roll-up / 4 col | logo top of type area, title C1-C4, image full width, footer at 1760 mm |

The exact x/y/width/height values are in layouts/specs/*.json and in the tables
of docs/sample-layouts.md; both are regenerated by tools/build.py.

## Figma

This delivery ships source files instead of a Figma document, because no Figma
workspace was provided and the brief forbids pretending to use tools we cannot
access. styles/layout-grids.json maps one-to-one to Figma Layout Grid styles:
columns, gutter, margin, baseline and the style name are the same fields.
docs/figma-mapping.md gives the import recipe; a designer can create the eight
styles from the table in a few minutes, and the SVGs import as editable frames
for the demo layouts.

## Layout of this repository

```text
styles/         grid definitions (source of truth)
layouts/        eight SVG demos + placements.json + per-layout JSON records
spacing/        spacing-system.csv
spec/           grid-spec.pdf
docs/           generated specification, sample placement tables, checks
tools/          build.py, gridlib.py, pdfspec.py, check_all.py
tests/          unittest regression suite
```

## Fictional content

All copy is fictional: the brand name NEXUS SPACE, the person Lin Yi, the
company Example Space Technology and the domain example.com. No real person,
company or customer name is used. The layout system itself is production-ready;
the demo copy exists only to show alignment.

## License

MIT. See LICENSE.
