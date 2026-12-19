# Mapping the JSON grids to real Figma Layout Grid styles

The eight Layout Grid styles are not left as an import suggestion. This repository carries a local Figma Desktop development plugin that creates them through the Plugin API, applies them to eight demo frames, and exposes a spec-page PDF workflow. Figma Desktop runs are controlled by an operator; this repository never launches Figma or scripts a fake UI.

The corrected Figma Desktop 126.12.8 (Windows) run is recorded in `docs/checks/ac1-figma-run.json`. The local `.fig`, five real screenshots and the exported PDF are present and `node tools/check_figma_evidence.mjs` passes all 99 checks. The run was operator-driven through Windows UI Automation and Figma menus, not Figma MCP or mock UI. The Node mock remains preparation/model evidence, not runtime proof. See `docs/FIGMA-IMPORT.md` for the runbook and limits.

## Official Plugin API used

Checked against the Figma Plugin API documentation (https://developers.figma.com/docs/plugins/api/figma/ and the LayoutGrid / GridStyle / FrameNode type pages):

| Operation | API and runtime fact |
| --- | --- |
| Create a local grid style | `figma.createGridStyle()` creates a real local GridStyle; this is available in the Figma Desktop version used for the run |
| Read local styles on a dynamic page | `await figma.getLocalGridStylesAsync()` — the synchronous local-style getter is not used with `documentAccess: dynamic-page` |
| Write grid definitions | `style.layoutGrids = [columnsGrid, rowsGrid]`; each LayoutGrid has `pattern` (`COLUMNS` or `ROWS`), `alignment`, `gutterSize`, `count`, `sectionSize`, `offset`, `visible`, `color` (RGBA) |
| Bind a style to a frame | `await frame.setGridStyleIdAsync(style.id)` then read-only check `frame.gridStyleId === style.id`. This is a real style binding, not a lookalike rectangle overlay |
| Import the demo artwork | `figma.createNodeFromSvg(svg)` gives a frame child; the plugin rescales only when the imported width differs from the target and resizes to the exact target px |
| CJK fonts | `await figma.listAvailableFontsAsync()` to choose an available family, `await figma.loadFontAsync(fontName)` before assigning any `TextNode.fontName` |
| Dynamic pages | `await figma.loadAllPagesAsync()`, locate or create the page, then `await figma.setCurrentPageAsync(page)` |
| Reruns | Existing same-name GridStyle objects are reused and their `layoutGrids` rewritten; the plugin owns page「08 版式网格」and rebuilds its 3 spec + 8 demo frames without stacking duplicates. Unrelated styles are untouched |

The local `code.js` calls only these documented surfaces. The Node checker `tools/check_figma_plugin.mjs` provides a pure in-memory mock of the calls and async rules; it demonstrates model consistency, not that a real Figma engine executed them.

## Field mapping and units

| styles/layout-grids.json | Figma Layout Grid / frame value | Notes |
| --- | --- | --- |
| name | GridStyle.name | exact names from the JSON, each carries its size, for example D-Desktop-1440px-12col |
| columns (digital) | first LayoutGrid: `pattern: COLUMNS`, `count`, `gutterSize`, `offset` | digital gutter px maps directly; offset = left page margin in px |
| gutter × 96/25.4 (print) | COLUMNS `gutterSize` | print values are stored in mm in JSON and converted with 1 mm = 3.779527559 px (96 dpi) |
| bleed + margins.left (print) | COLUMNS `offset` | print column grid starts at the trim's type-area left edge inside the bleed canvas |
| columns (print), columns (digital) | `count` | 6, 8, 4, 4, 6, 4 for the five print grids; 12, 8, 4 digital |
| baseline (digital or print × 96/25.4) | second LayoutGrid: `pattern: ROWS`, `sectionSize` | each baseline becomes one equal-height grid row |
| baselineRows = round(content_h / baseline) | ROWS `count` | content height = trim height − top/bottom margins; for digital it is canvas height − margins; see table in docs/FIGMA-IMPORT.md |
| bleed + margins.top (print) / margins.top (digital) | ROWS `offset` × 96/25.4 for print | distance from the frame top to the type-area top line |
| canvas width/height (digital) | frame width/height in px | frame equals the grid canvas |
| trim + 2 × bleed (print) | frame width/height in px at 96 dpi | for example A4 portrait canvas is 216 × 303 mm → 816.378 × 1145.197 px; card 94 × 58 mm → 355.276 × 219.213 px |
| safe | no native Figma LayoutGrid field | carried by the imported demo SVG's safe-area guide and the native spec-page mm tables |
| logo_rule | documentation | printed in full on spec page 02; not a native GridStyle field |

Both grids use `visible: true`: COLUMNS uses `alignment: STRETCH` with no `sectionSize`, ROWS uses `alignment: MIN`, `gutterSize: 0` and `sectionSize` equal to baseline px. These choices let the Figma layout grids match the SVG overlay's column bands and baseline lines. For print, mm→px uses the exact 96/25.4 ratio, rounded to three decimals for displayed frame dimensions.

## What the plugin creates

- Page name: `08 版式网格` (ASCII-oriented docs elsewhere may call it the 08 Layout Grid page; the real page name is the Chinese string).
- One local GridStyle for each of the 8 names: D-Desktop-1440px-12col, D-Tablet-768px-8col, D-Mobile-375px-4col, P-A4-Portrait-210x297mm, P-A4-Landscape-297x210mm, P-Card-90x54mm, P-A3-Poster-297x420mm, P-Rollup-800x2000mm.
- Three top-row native specification frames (A4 landscape 1122.52 × 793.701 px) with real editable Chinese TEXT nodes, plus eight demo frames below, each bound to its matching GridStyle.
- Every demo frame imports its existing `layouts/*.svg` and prefers a loaded CJK font for the text nodes. Fictional brand and people remain NEXUS SPACE, Lin Yi and the example.com domain.

## Evidence, exports and limits

- **Local file, no cloud share link.** The runtime proof is a local copy saved from Figma Desktop 126.12.8 on Windows via File → Save local copy, stored at `figma/2726-layout-grid.fig` (418,929 bytes), plus five real screenshots under `docs/screenshots/`. The `.fig` is a ZIP with `canvas.fig`, `thumbnail.png`, `meta.json`, and an `images/` directory; its metadata names the blank `Untitled` document. It opens as a new file on re-import and carries no version history or comments. We do not publish a Community link or claim a cloud URL.
- **PDF from the page, corrected export.** File → Export frames to PDF… exported top-level frames in reading order: three spec pages followed by eight demos. The final `spec/grid-spec.pdf` is 4,070,051 bytes, 11 pages, `creator` and `producer` Figma, with 1,475 extractable CJK characters. It replaces the older script-generated 3-page ASCII fallback. PyMuPDF extraction finds `1440 × 960`, `768 × 1024`, `375 × 800` and no `undefined`/`NaN`/`[object Object]`. `docs/checks/grid-spec-pdf-text.json` binds the extracted text to the PDF SHA-256; `tools/build.py` preserves the real export unless `--regenerate-ascii-pdf` is explicitly passed.
- **Rejected first export.** The first runtime PDF rendered the three digital canvas-pixel cells as `undefined × undefined` because the table referenced absent fields. That export was discarded. `buildSpecOne` now uses `frameW`/`frameH`; the mock added a placeholder-token regression, `code.js` was rebuilt (197,164 bytes), and the operator reran it in the same Untitled file. The final screenshots, `.fig` and PDF were all regenerated after this correction.
- **What is verified by which layer.** `tools/check_figma_plugin.mjs` (170 checks) independently recomputes all 8 styles' geometry and checks mock-created parameters, bindings, frame names/sizes, CJK font preference/load and rerun behavior. `tools/check_figma_evidence.mjs` (99 checks) verifies actual binaries against the run record: existence, bytes, SHA-256, `.fig` ZIP entries and metadata, PNG headers, PDF text via the probe, sidecar hash binding, style names, frame counts/sizes and page order. The real font family was not directly readable, so the record does not invent one; it marks `family: null`, `family_directly_read: false`, and accepts only the indirect CJK observation from 1,475 PDF-extracted characters plus mock loading. Neither script manufactures runtime evidence.
- **Operator observations and OCR.** The AI-agent operator triggered the plugin via Windows UI Automation CheckBox TogglePattern, used Figma menus, captured the real screen with Pillow ImageGrab and read screenshot text with independent RapidOCR (`rapidocr_onnxruntime`); recognized text is recorded in `ocr_observations`. The operator session had no image-vision input and no human eyes-on review took place. PDF numeric readings come from PyMuPDF extraction. Runtime success-toast text was not captured or recognized. The verifier requires this RapidOCR pipeline attribution and rejects older visual-review or OCR-denial wording.
- **Source immutability.** This rework adds the Figma plugin, docs and checks; `styles/layout-grids.json` and `spacing/spacing-system.csv` keep their original values. All 155 original geometry/print checks remain; the original eight unit tests remain and a ninth regression covers the real PDF.
- **Scope.** Layout geometry and spacing only; no print ICC/colour management or physical proof. The roll-up is built at 1:1 (820 × 2020 mm including bleed ≈ 3099 × 7635 px) and should be inspected zoomed.
- **Font policy and real-run limit.** The plugin lists available fonts and prefers Noto Sans SC, then other CJK candidates, loading each with `loadFontAsync`; if none loads it warns and falls back to Inter. The real runtime family was not directly observed (screenshots did not expose it and UIA did not read it); the actual PDF's extracted Chinese proves glyph rendering indirectly. The mock covers the preference/fallback logic.
