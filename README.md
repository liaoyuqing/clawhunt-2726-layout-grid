# Layout Grid and Spacing Specification

Membership-space platform brand system, work item #2726: eight layout grids for
digital and print, eight demo layouts, an eight-step spacing scale, and a print
specification with bleed, safe area and type area in millimetres.

Layouts, tables and the fallback PDF are generated from three source files; the
Python build and core checks use Python 3.11+ standard library. The plugin mock
needs Node.js 18+, and real-PDF extraction needs PyMuPDF or pypdf (see
`docs/FIGMA-IMPORT.md`).

| Source | Purpose |
| --- | --- |
| styles/layout-grids.json | eight layout-grid definitions (columns, gutter, margins, baseline, bleed, safe area, logo rule) |
| layouts/placements.json | eight demo layouts expressed as column/baseline blocks |
| spacing/spacing-system.csv | eight spacing tokens with px, rem, mm and usage |

## Quick start

```bash
python tools/build.py
python tools/build_figma_plugin.py --check
node --check figma/plugin/code.js
node tools/check_figma_plugin.mjs
python tools/check_all.py
python -m unittest discover -s tests -v
```

Expected output (core lines):

```text
built layouts=8 styles=8
checks=155 failures=0
Figma plugin pure mock checks: 170/170 passed
Ran 9 tests in 0.0s
OK
```

`tools/build.py` rewrites the eight SVGs under `layouts/`, the three Markdown
tables under `docs/` and the per-layout JSON records under `layouts/specs/`.
When no Figma export has been recorded it also writes the legacy 3-page ASCII
fallback `spec/grid-spec.pdf`; once the real Figma export is present, or the
evidence record exists, the build preserves that PDF. Passing
`--regenerate-ascii-pdf` explicitly restores the fallback for debugging.
`tools/check_all.py` re-reads the artefacts, runs the Figma plugin mock (170
separate checks, not Figma runtime evidence), and appends the recorded runtime
evidence checks to its summary. `--require-evidence` makes missing or invalid
runtime evidence a failure. The core four AC groups remain exactly 155 checks.
Its log files live in `docs/checks/`.

## What is delivered

| Acceptance criterion | Artefact | Where |
| --- | --- | --- |
| 1. Eight real Layout Grid styles, three digital and five print, names carry their size | styles/layout-grids.json + local Figma plugin + local `.fig` | source definitions plus eight real GridStyle objects created by the plugin in Figma Desktop; the corrected run record, screenshots and hash-bound evidence are described under Figma below |
| 2. One demo layout per grid, eight in total | layouts/layout-01..08-*.svg + Figma demo frames | editable SVG text layers and matching Figma frames, with visible columns and baselines; placement tables in docs/sample-layouts.md |
| 3. Eight spacing values and their uses | spacing/spacing-system.csv | 4, 8, 12, 16, 24, 32, 48, 64 with px, rem, mm, usage and avoided use |
| 4. Print grids marked with bleed, safe area and type area in millimetres | spec/grid-spec.pdf | the 11-page PDF exported from the Figma page keeps the Chinese print tables and mm values for trim, bleed, safe area, margins and type area; the old ASCII fallback is only a debug/rebuild path |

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

## Figma：本地插件、真实样式与证据

返修版交付可导入的本地开发插件，并已在 Figma Desktop 126.12.8（Windows）实际运行、导出和取证。插件只在本机运行，不发布云端插件，也不使用 Figma MCP；没有云分享链接，可查看的载体是仓库内的本地 `.fig`。

| Path | Role |
| --- | --- |
| `figma/plugin/manifest.json`、`figma/plugin/code.js` | 自包含本地开发插件；清单只含 `figma` editor，`dynamic-page`，网络域 `none` |
| `figma/plugin/src/runtime.js`、`tools/build_figma_plugin.py` | 插件源码与生成器；生成器把 8 套网格、8 个 demo SVG、8 级间距与规范页文案注入 `code.js`，`--check` 检查同步 |
| `docs/FIGMA-IMPORT.md` | 导入 manifest、运行、成功/失败文案、重复运行、保存 `.fig`、从页面导出 PDF、截图与证据清单 |
| `docs/figma-mapping.md` | 官方 Plugin API 接口、COLUMNS/ROWS 字段、mm→px 与边界 |
| `tools/check_figma_plugin.mjs` | 纯模型 + API mock：170 项检查 8 个样式名与参数、8 个 frame、绑定、中文文本、重跑幂等；不是运行时证据 |
| `tools/check_figma_evidence.mjs` | 对真实运行记录做存在性、字节、SHA-256、ZIP/图片头、PDF 页数与中文文本校验 |
| `figma/2726-layout-grid.fig` | 从 Figma Desktop 126.12.8 Save local copy 取得的本地副本；没有云分享链接 |
| `spec/grid-spec.pdf` | 真实 Figma Export frames to PDF：4,070,051 字节，11 页中文规范页（3 规范页 + 8 示范），可提取 1,475 个汉字；已替换旧的 3 页 ASCII 摘要 |
| `docs/screenshots/figma-*.png` | 页面总览、Local styles 列表、关键示范版面网格与中文规范页近景 5 张真实截图 |
| `docs/checks/ac1-figma-run.json` | 修正后真实运行记录：版本、操作者驱动的 UIA 运行步骤、页面、8 样式名、8 个示范绑定、证据字节和 SHA-256、Pillow ImageGrab 截屏与独立 RapidOCR 识别读数、首轮缺陷与局限 |
| `docs/checks/ac1-figma-evidence.json` | 证据校验报告：`node tools/check_figma_evidence.mjs` 对最终 7 个二进制实测 99/99 通过 |

插件设计为可重复运行：新建或复用页面「08 版式网格」，清空该页后重建 3 张原生中文规范页与 8 张示范 frame；同名本地 Layout Grid 样式被复用并重写参数，同名重复项被清理，无关样式保持不变。修正版在同一 Untitled 文档重跑成功，最终界面观测为 Page 1 +「08 版式网格」两个页面、该页 11 个顶层 frame、右侧 8 个 Layout guide styles，名称从 `D-Desktop-1440px-12col` 到 `P-Rollup-800x2000mm`；样式 ID 复用、多次额外重跑与重复清理由纯 mock 覆盖，不声称逐项在 UI 观察。

插件构建直接读取三份源数据，没有另写参数；本次不改 `styles/layout-grids.json` 或 `spacing/spacing-system.csv`。首轮真实 PDF 中三个数字端画板 px 曾渲染为 `undefined × undefined`，该导出已作废：修正规范页取值并补回归检查后，主会话用重建插件在 Figma 重跑，最终 PDF 首屏为 1440 × 960、768 × 1024、375 × 800，全文无 `undefined`、`NaN` 或 `[object Object]`。最终真实运行、导出与边界见 `docs/checks/ac1-figma-run.json` 和 `docs/FIGMA-IMPORT.md`。

最终取证复跑命令：

```bash
python tools/build_figma_plugin.py --check
node tools/check_figma_plugin.mjs
python tools/check_all.py --require-evidence
python -m unittest discover -s tests -v
node tools/check_figma_evidence.mjs
```


## Layout of this repository

```text
styles/         grid definitions (source of truth)
layouts/        eight SVG demos + placements.json + per-layout JSON records
spacing/        spacing-system.csv
spec/           grid-spec.pdf
docs/           generated specification, sample placement tables, checks
figma/          local development plugin (manifest, generated code.js, src/runtime.js)
tools/          build.py, gridlib.py, pdfspec.py, check_all.py, build_figma_plugin.py,
                check_figma_plugin.mjs, check_figma_evidence.mjs, pdf_probe.py
tests/          unittest regression suite
```

## Fictional content

All copy is fictional: NEXUS SPACE, Lin Yi, Example Space Technology and
example.com. No real person, company or customer is used; demo copy only shows alignment.

## License

MIT. See LICENSE.
