#!/usr/bin/env node
// Pure model + mock-API verification for the order 2726 local Figma plugin.
// This script never launches Figma and never reads a .fig or PDF. It loads the real generated
// figma/plugin/code.js, runs it against an in-memory mock of the documented Plugin API, and compares
// every resulting style/frame against the repository source JSON/CSV (independently re-derived here).
// Use tools/check_figma_evidence.mjs for the separate integrity check of real Figma Desktop artifacts.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const JSON_MODE = args.includes("--json");
const NO_WRITE = args.includes("--no-write");
const require = createRequire(import.meta.url);
const plugin = require(path.join(ROOT, "figma", "plugin", "code.js"));
const source = JSON.parse(fs.readFileSync(path.join(ROOT, "styles", "layout-grids.json"), "utf8"));
const stylesSource = source.styles;
const placements = JSON.parse(fs.readFileSync(path.join(ROOT, "layouts", "placements.json"), "utf8"));
const spacingCsv = fs.readFileSync(path.join(ROOT, "spacing", "spacing-system.csv"), "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
const spacingSource = spacingCsv.slice(1).map((line) => { const c = line.split(","); return { token: c[0], px: Number(c[1]), rem: c[2], mm: c[3], usage: c[4], avoid: c[5] }; });
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "figma", "plugin", "manifest.json"), "utf8"));
const codeText = fs.readFileSync(path.join(ROOT, "figma", "plugin", "code.js"), "utf8");
const PX_PER_MM = 96 / 25.4;
const PAGE_NAME = "08 版式网格";
const SPEC_NAMES = ["规范页 01 · 网格总览", "规范页 02 · 印刷网格标注与标志规则", "规范页 03 · 间距体系与 Figma 映射"];

const checks = [];
const add = (group, name, pass, detail = "") => checks.push({ group, name, pass: !!pass, detail: String(detail) });
const approx = (a, b, tol = 1e-5) => typeof a === "number" && Number.isFinite(a) && Math.abs(a - b) <= tol;
const deep = (v) => JSON.parse(JSON.stringify(v));
const fmt = (v, digits = 3) => {
  let s = Number(v).toFixed(digits);
  s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" ? "0" : s;
};
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex").toUpperCase();

function expectedGeometry(style) {
  const m = style.margins;
  const isPrint = style.surface === "print";
  const bleed = isPrint ? Number(style.bleed) : 0;
  const trimW = isPrint ? Number(style.trim.width) : Number(style.canvas.width);
  const trimH = isPrint ? Number(style.trim.height) : Number(style.canvas.height);
  const canvasW = isPrint ? trimW + 2 * bleed : Number(style.canvas.width);
  const canvasH = isPrint ? trimH + 2 * bleed : Number(style.canvas.height);
  const contentLeft = bleed + Number(m.left);
  const contentTop = bleed + Number(m.top);
  const contentW = trimW - Number(m.left) - Number(m.right);
  const contentH = trimH - Number(m.top) - Number(m.bottom);
  const factor = isPrint ? PX_PER_MM : 1;
  const columns = Number(style.columns);
  const gutter = Number(style.gutter);
  const baseline = Number(style.baseline);
  return {
    isPrint, bleed, trimW, trimH, canvasW, canvasH, contentLeft, contentTop, contentW, contentH,
    factor, columns, gutter, baseline, colW: (contentW - (columns - 1) * gutter) / columns,
    rows: Math.round(contentH / baseline), frameW: canvasW * factor, frameH: canvasH * factor,
    gutterPx: gutter * factor, baselinePx: baseline * factor,
    offsetLeftPx: contentLeft * factor, offsetTopPx: contentTop * factor, columnWidthPx: ((contentW - (columns - 1) * gutter) / columns) * factor,
  };
}

// ---------------------------------------------------------------------------
// Minimal in-memory mock of exactly the Figma Plugin API surface used by code.js.
// ---------------------------------------------------------------------------
function createMockFigma() {
  let nextId = 1;
  const id = (prefix) => prefix + ":" + String(nextId++).padStart(4, "0");
  const host = { _stats: { createPage: 0, createGridStyle: 0, createText: 0, createRectangle: 0, createFrame: 0, createNodeFromSvg: 0, loadFontAsync: 0, scrollAndZoom: 0 }, _styles: [], _pages: [], _loaded: new Set() };

  class BaseNode {
    constructor(type) { this.type = type; this.id = id(type); this.name = ""; this.parent = null; this.children = []; this.removed = false; this._pluginData = new Map(); }
    appendChild(node) {
      if (node.parent) node.parent._detach(node);
      this.children.push(node); node.parent = this; return node;
    }
    _detach(node) { const i = this.children.indexOf(node); if (i >= 0) this.children.splice(i, 1); node.parent = null; }
    remove() { if (this.parent) this.parent._detach(this); this.removed = true; }
    setPluginData(key, value) { this._pluginData.set(key, String(value)); }
    getPluginData(key) { return this._pluginData.get(key) || ""; }
    findAll(fn) { const out = []; const walk = (node) => { for (const child of node.children) { if (fn(child)) out.push(child); walk(child); } }; walk(this); return out; }
  }

  class PageNode extends BaseNode {
    constructor(name) { super("PAGE"); this.name = name; this.backgrounds = []; }
  }

  class FrameNode extends BaseNode {
    constructor(type = "FRAME") {
      super(type); this.width = 100; this.height = 100; this.x = 0; this.y = 0; this.fills = []; this.strokes = []; this.clipsContent = true;
      this._gridStyleId = ""; this.layoutGrids = []; this._rescaleCalls = []; this._resizeCalls = []; this._fromSvg = false;
    }
    resize(w, h) { if (!(w >= 0) || !(h >= 0)) throw new Error("invalid resize"); this.width = w; this.height = h; this._resizeCalls.push([w, h]); }
    rescale(scale) { if (!(scale > 0)) throw new Error("invalid rescale"); this.width *= scale; this.height *= scale; this._rescaleCalls.push(scale); }
    get gridStyleId() { return this._gridStyleId; }
    async setGridStyleIdAsync(styleId) {
      if (!host._styles.some((s) => s.id === styleId && !s.removed)) throw new Error("unknown grid style " + styleId);
      this._gridStyleId = styleId;
    }
  }

  class RectangleNode extends BaseNode {
    constructor() { super("RECTANGLE"); this.width = 100; this.height = 100; this.x = 0; this.y = 0; this.fills = []; this.strokes = []; this.cornerRadius = 0; }
    resize(w, h) { if (!(w >= 0) || !(h >= 0)) throw new Error("invalid rectangle resize"); this.width = w; this.height = h; }
  }

  const fontKey = (f) => f.family + "|" + f.style;
  class TextNode extends BaseNode {
    constructor() {
      super("TEXT"); this._fontName = { family: "Inter", style: "Regular" }; this.fontSize = 12; this._characters = "";
      this.width = 10; this.height = 10; this.x = 0; this.y = 0; this.fills = []; this.lineHeight = null; this.letterSpacing = null;
      this.textAutoResize = "WIDTH_AND_HEIGHT"; this.textAlignHorizontal = "LEFT"; this.textAlignVertical = "TOP";
    }
    get fontName() { return this._fontName; }
    set fontName(v) { if (!host._loaded.has(fontKey(v))) throw new Error("Cannot write to node with unloaded font " + fontKey(v)); this._fontName = { family: v.family, style: v.style }; }
    get characters() { return this._characters; }
    set characters(v) { if (!host._loaded.has(fontKey(this._fontName))) throw new Error("Cannot write characters with unloaded font " + fontKey(this._fontName)); this._characters = String(v); }
    resize(w, h) { if (!(w >= 0) || !(h >= 0)) throw new Error("invalid text resize"); this.width = w; this.height = h; }
  }

  class GridStyle {
    constructor() { this.id = id("G"); this.type = "GRID"; this.name = ""; this._layoutGrids = []; this.removed = false; this._pluginData = new Map(); }
    get layoutGrids() { return this._layoutGrids; }
    set layoutGrids(v) { if (!Array.isArray(v)) throw new Error("layoutGrids must be an array"); this._layoutGrids = deep(v); }
    setPluginData(key, value) { this._pluginData.set(key, String(value)); }
    getPluginData(key) { return this._pluginData.get(key) || ""; }
    remove() { this.removed = true; const i = host._styles.indexOf(this); if (i >= 0) host._styles.splice(i, 1); }
  }

  const available = [
    ["Inter", "Regular"], ["Inter", "Bold"],
    ["Noto Sans SC", "Regular"], ["Noto Sans SC", "Medium"], ["Noto Sans SC", "Bold"],
    ["Microsoft YaHei", "Regular"], ["Microsoft YaHei", "Bold"],
  ].map(([family, style]) => ({ fontName: { family, style } }));

  const first = new PageNode("Page 1"); host._pages.push(first); host.currentPage = first;
  const figma = {
    _stats: host._stats, _styles: host._styles, _pages: host._pages, _loaded: host._loaded, _available: available,
    root: { get children() { return host._pages; } },
    get currentPage() { return host.currentPage; },
    set currentPage(p) { host.currentPage = p; },
    loadAllPagesAsync: async () => true,
    setCurrentPageAsync: async (p) => { host.currentPage = p; },
    createPage() { const p = new PageNode(""); host._stats.createPage += 1; host._pages.push(p); return p; },
    createFrame() { const f = new FrameNode("FRAME"); host._stats.createFrame += 1; return f; },
    createRectangle() { host._stats.createRectangle += 1; return new RectangleNode(); },
    createText() { host._stats.createText += 1; return new TextNode(); },
    createGridStyle() { if (host._stats.createGridStyle >= 100) throw new Error("too many styles"); const s = new GridStyle(); host._stats.createGridStyle += 1; host._styles.push(s); return s; },
    getLocalGridStylesAsync: async () => host._styles.filter((s) => !s.removed),
    listAvailableFontsAsync: async () => available,
    loadFontAsync: async (f) => { if (!available.some((x) => x.fontName.family === f.family && x.fontName.style === f.style)) throw new Error("font not available " + fontKey(f)); host._loaded.add(fontKey(f)); host._stats.loadFontAsync += 1; },
    createNodeFromSvg(svg) {
      if (typeof svg !== "string" || !/<svg[\s>]/.test(svg)) throw new Error("invalid SVG string");
      host._stats.createNodeFromSvg += 1;
      const m = svg.match(/<svg\b[^>]*\bwidth="([0-9.]+)(mm|px)?"[^>]*\bheight="([0-9.]+)(mm|px)?"/i);
      // Deliberately read the raw numeric width (216 for 216mm). The plugin must rescale it to the
      // target px frame derived at 96 dpi; if a future importer already returns px, rescale is skipped.
      const w = m ? Number(m[1]) : 100; const h = m ? Number(m[3]) : 100;
      const node = new FrameNode("FRAME"); node._fromSvg = true; node._svgWidthRaw = w; node._svgHeightRaw = h; node.name = "svg"; node.width = w; node.height = h; node.fills = [];
      const textRe = /<text\b[^>]*>([\s\S]*?)<\/text>/g; let hit; let count = 0;
      while ((hit = textRe.exec(svg))) { const t = new TextNode(); t._fontName = { family: "Inter", style: "Regular" }; t._characters = hit[1].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "\u0027"); node.children.push(t); t.parent = node; count += 1; }
      node._svgTextCount = count; return node;
    },
    viewport: { scrollAndZoomIntoView(nodes) { host._stats.scrollAndZoom += 1; return nodes.length; } },
    notify() {}, closePlugin() { throw new Error("closePlugin should not be called by exported run()"); },
    _addMockStyle(name) { const s = new GridStyle(); s.name = name; host._styles.push(s); return s; },
  };
  return figma;
}

function summarizePage(page) {
  const frames = page.children.filter((n) => n.type === "FRAME");
  return {
    page: page.name, pageId: page.id, totalChildren: page.children.length, frames: frames.length,
    demos: frames.filter((f) => f.name.startsWith("示范 ")).map((f) => ({ name: f.name, width: f.width, height: f.height, styleId: f.gridStyleId })),
    specs: frames.filter((f) => f.name.startsWith("规范页 ")).map((f) => ({ name: f.name, width: f.width, height: f.height, texts: f.findAll((n) => n.type === "TEXT").length })),
  };
}

(async function main() {
  // --- manifest and self-contained script ------------------------------------
  add("manifest", "name_id_api_main", manifest.name.includes("2726") && manifest.id === "clawhunt-2726-layout-grid-builder" && manifest.api === "1.0.0" && manifest.main === "code.js", `${manifest.name} / ${manifest.id} / api ${manifest.api} / main ${manifest.main}`);
  add("manifest", "editor_figma_only", Array.isArray(manifest.editorType) && manifest.editorType.length === 1 && manifest.editorType[0] === "figma", JSON.stringify(manifest.editorType));
  add("manifest", "dynamic_page_declared", manifest.documentAccess === "dynamic-page", manifest.documentAccess);
  add("manifest", "no_network_declared", manifest.networkAccess && Array.isArray(manifest.networkAccess.allowedDomains) && manifest.networkAccess.allowedDomains.length === 1 && manifest.networkAccess.allowedDomains[0] === "none", JSON.stringify(manifest.networkAccess));
  add("manifest", "code_entry_exists_and_self_contained", fs.existsSync(path.join(ROOT, "figma", "plugin", "code.js")) && !/\brequire\s*\(/.test(codeText) && !/\bfetch\s*\(/.test(codeText), `${Buffer.byteLength(codeText)} bytes, no require()/fetch()`);
  add("manifest", "async_grid_api_used", codeText.includes("getLocalGridStylesAsync") && codeText.includes("setGridStyleIdAsync") && codeText.includes("createGridStyle()"), "dynamic-page async API names present in generated script");
  add("manifest", "real_data_embedded_only_once", codeText.includes("var __LAYOUT_GRID_PLUGIN_DATA__ = ") && codeText.includes("clawhunt-2726-figma-plugin/1"), "generated payload marker");

  // --- generated data vs repository sources ---------------------------------
  add("model", "schema_order_page", plugin.DATA.schema === "clawhunt-2726-figma-plugin/1" && plugin.DATA.order === 2726 && plugin.DATA.pageName === PAGE_NAME, `${plugin.DATA.schema} / ${plugin.DATA.pageName}`);
  add("model", "eight_style_names_exact_json_order", plugin.DATA.styles.length === 8 && plugin.DATA.styles.every((s, i) => s.name === stylesSource[i].name), plugin.DATA.styles.map((s) => s.name).join(" | "));
  add("model", "three_digital_five_print", plugin.DATA.styles.filter((s) => s.surface === "digital").length === 3 && plugin.DATA.styles.filter((s) => s.surface === "print").length === 5, "3 digital + 5 print");
  add("model", "eight_layouts_match_placements", plugin.DATA.layouts.length === 8 && placements.layouts.every((p, i) => plugin.DATA.layouts[i].id === p.id && plugin.DATA.layouts[i].style === p.style && plugin.DATA.layouts[i].svgPath === "layouts/" + p.id + ".svg"), plugin.DATA.layouts.map((l) => l.id).join(" | "));
  add("model", "eight_spacing_rows_exact_csv", plugin.DATA.spacing.length === spacingSource.length && spacingSource.every((r, i) => JSON.stringify(plugin.DATA.spacing[i]) === JSON.stringify(r)), plugin.DATA.spacing.map((r) => r.token + "=" + r.px).join(" "));
  add("model", "px_per_mm_96dpi", Math.abs(plugin.DATA.pxPerMm - PX_PER_MM) < 1e-12 && plugin.DATA.pxPerMmLabel === "3.779527559", `${plugin.DATA.pxPerMm} / label ${plugin.DATA.pxPerMmLabel}`);
  add("model", "three_spec_frame_names", JSON.stringify(plugin.DATA.spec.frames.map((f) => f.name)) === JSON.stringify(SPEC_NAMES), SPEC_NAMES.join(" | "));
  add("model", "spec_frames_a4_landscape_px", approx(plugin.DATA.spec.width, 297 * PX_PER_MM, 0.001) && approx(plugin.DATA.spec.height, 210 * PX_PER_MM, 0.001), `${plugin.DATA.spec.width} × ${plugin.DATA.spec.height} px`);

  for (let i = 0; i < stylesSource.length; i += 1) {
    const s = stylesSource[i]; const d = plugin.DATA.styles[i]; const g = expectedGeometry(s);
    const name = s.name;
    add("model-params", "columns:" + name, d.columns === g.columns && Number(s.columns) === g.columns, `${d.columns} columns`);
    add("model-params", "gutter:" + name, approx(d.gutterPx, g.gutterPx, 1e-5) && Number(s.gutter) === g.gutter, `source ${g.gutter}${g.isPrint ? " mm" : " px"} → ${fmt(g.gutterPx, 6)} px`);
    add("model-params", "baseline_rows:" + name, approx(d.baselinePx, g.baselinePx, 1e-5) && d.baselineRows === g.rows && Number(s.baseline) === g.baseline, `baseline ${g.baseline}${g.isPrint ? " mm" : " px"} → ${fmt(g.baselinePx, 6)} px; ${g.rows} rows`);
    add("model-params", "margins_and_offsets:" + name, approx(d.offsetLeftPx, g.offsetLeftPx, 1e-5) && approx(d.offsetTopPx, g.offsetTopPx, 1e-5) && JSON.stringify(d.margins) === JSON.stringify(s.margins), `offset ${fmt(g.offsetLeftPx, 6)}, ${fmt(g.offsetTopPx, 6)} px from bleed+margin`);
    add("model-params", "canvas_px:" + name, approx(d.frameW, g.frameW, 0.001) && approx(d.frameH, g.frameH, 0.001), `${g.canvasW}${g.isPrint ? " mm" : " px"} wide → ${fmt(g.frameW, 3)} × ${fmt(g.frameH, 3)} px${g.isPrint ? " at 96 dpi" : ""}`);
    add("model-params", "trim_bleed_safe:" + name, d.surface === s.surface && d.trimW === fmt(g.trimW) && d.trimH === fmt(g.trimH) && d.bleed === fmt(g.bleed) && d.safe === (g.isPrint ? fmt(Number(s.safe)) : "—") && (d.surface === "print") === g.isPrint, g.isPrint ? `trim ${fmt(g.trimW)}×${fmt(g.trimH)} mm, bleed ${fmt(g.bleed)} mm, safe ${s.safe} mm` : `digital, no bleed/safe; source margins ${JSON.stringify(s.margins)}`);
    add("model-params", "column_width:" + name, approx(Number(d.columnWidthPx), g.columnWidthPx, 0.001), `content ${fmt(g.contentW)}×${fmt(g.contentH)}${g.isPrint ? " mm" : " px"}, column width ${fmt(g.columnWidthPx, 3)} px`);
  }

  // --- first runtime pass against mock ---------------------------------------
  const figma = createMockFigma();
  const report1 = await plugin.run(figma);
  const firstStats = { ...figma._stats };
  const page = figma._pages.find((p) => p.name === PAGE_NAME);
  const styles = await figma.getLocalGridStylesAsync();
  add("runtime", "run_returned_report", report1 && !report1.error && report1.page === PAGE_NAME && report1.styles.length === 8 && report1.demoFrames.length === 8 && report1.specFrames.length === 3, report1 && report1.error ? report1.error : "report 8 styles / 8 demos / 3 spec frames");
  add("runtime", "cjk_font_loaded", report1.fonts && /Noto Sans SC|Microsoft YaHei|Source Han/.test(report1.fonts) && report1.notes.some((n) => n.includes("CJK font loaded")), `${report1.fonts}; ${report1.notes.find((n) => n.includes("CJK font loaded")) || ""}`);
  add("runtime", "blank_file_starts_one_page_created_exact", figma._pages.length === 2 && figma._pages.filter((p) => p.name === PAGE_NAME).length === 1 && figma._stats.createPage === 1, figma._pages.map((p) => p.name).join(" | "));
  add("runtime", "page_set_current", figma.currentPage === page && page.id === report1.pageId, `${page.name} (${page.id})`);
  add("runtime", "exactly_eight_local_grid_styles_created", styles.length === 8 && figma._stats.createGridStyle === 8 && styles.every((s) => s.type === "GRID"), `created=${figma._stats.createGridStyle}, local=${styles.length}`);
  add("runtime", "style_names_exact_json_order", styles.every((s, i) => s.name === stylesSource[i].name), styles.map((s) => s.name).join(" | "));
  add("runtime", "exactly_three_spec_and_eight_demo_frames", page.children.length === 11 && page.children.filter((n) => n.type === "FRAME").length === 11 && page.children.filter((n) => n.name.startsWith("规范页 ")).length === 3 && page.children.filter((n) => n.name.startsWith("示范 ")).length === 8, `children=${page.children.length}; spec=3; demo=8; other=${page.children.length - 11}`);
  add("runtime", "spec_frame_names_widths_positions", report1.specFrames.every((f, i) => f.name === SPEC_NAMES[i] && approx(f.width, plugin.DATA.spec.width, 0.001) && approx(f.height, plugin.DATA.spec.height, 0.001)), report1.specFrames.map((f) => f.name).join(" | "));

  for (let i = 0; i < stylesSource.length; i += 1) {
    const s = stylesSource[i]; const d = plugin.DATA.styles[i]; const g = expectedGeometry(s); const style = styles[i]; const grids = style.layoutGrids;
    const col = grids.find((x) => x.pattern === "COLUMNS"); const rows = grids.find((x) => x.pattern === "ROWS");
    add("style-bind", "two_grids_columns_rows:" + s.name, Array.isArray(grids) && grids.length === 2 && !!col && !!rows && style.type === "GRID", `patterns=${grids.map((x) => x.pattern).join(",")}`);
    add("style-bind", "columns_actual:" + s.name, !!col && col.pattern === "COLUMNS" && col.alignment === "STRETCH" && col.count === g.columns && approx(col.gutterSize, g.gutterPx, 1e-5) && approx(col.offset, g.offsetLeftPx, 1e-5) && col.visible === true && !("sectionSize" in col), col ? `count ${col.count}, gutter ${fmt(col.gutterSize, 6)}, offset ${fmt(col.offset, 6)}${g.isPrint ? " (from " + s.gutter + " mm gutter, bleed+left margin)" : ""}` : "missing");
    add("style-bind", "rows_actual:" + s.name, !!rows && rows.pattern === "ROWS" && rows.alignment === "MIN" && rows.count === g.rows && rows.gutterSize === 0 && approx(rows.sectionSize, g.baselinePx, 1e-5) && approx(rows.offset, g.offsetTopPx, 1e-5) && rows.visible === true, rows ? `count ${rows.count}, sectionSize ${fmt(rows.sectionSize, 6)}, offset ${fmt(rows.offset, 6)}${g.isPrint ? " (from " + s.baseline + " mm baseline, bleed+top margin)" : ""}` : "missing");
    const colOk = col && col.color && [col.color.r, col.color.g, col.color.b, col.color.a].every((v) => typeof v === "number" && v >= 0 && v <= 1);
    const rowOk = rows && rows.color && [rows.color.r, rows.color.g, rows.color.b, rows.color.a].every((v) => typeof v === "number" && v >= 0 && v <= 1);
    add("style-bind", "rgba_colors_valid:" + s.name, !!colOk && !!rowOk, `columns ${col ? JSON.stringify(col.color) : "missing"} / rows ${rows ? JSON.stringify(rows.color) : "missing"}`);
  }

  for (let i = 0; i < placements.layouts.length; i += 1) {
    const p = placements.layouts[i]; const sIdx = stylesSource.findIndex((s) => s.id === p.style); const s = stylesSource[sIdx]; const g = expectedGeometry(s);
    const d = plugin.DATA.layouts[i]; const frame = page.children.find((n) => n.name === d.demoName); const style = styles[sIdx];
    const expectedSize = g.isPrint ? `画板 ${fmt(g.canvasW)}×${fmt(g.canvasH)} mm` : `${fmt(g.frameW)}×${fmt(g.frameH)} px`;
    const nameOk = !!frame && d.demoName.startsWith(`示范 ${String(i + 1).padStart(2, "0")}｜`) && d.demoName.includes(p.title) && d.demoName.includes(expectedSize) && d.demoName.includes(s.name) && /[\u4e00-\u9fff]/.test(d.demoName);
    add("demo", "name_has_chinese_type_size_style:" + p.id, nameOk, d.demoName);
    add("demo", "frame_size_and_position:" + p.id, !!frame && frame.type === "FRAME" && approx(frame.width, g.frameW, 0.001) && approx(frame.height, g.frameH, 0.001) && approx(frame.x, d.x, 1e-9) && approx(frame.y, d.y, 1e-9), frame ? `${fmt(frame.width, 3)} × ${fmt(frame.height, 3)} px at (${frame.x}, ${frame.y})` : "missing frame");
    add("demo", "bound_to_its_style:" + p.id, !!frame && !!style && frame.gridStyleId === style.id && style.name === s.name && report1.demoFrames[i].gridStyleId === style.id, frame ? `${style.name} → ${frame.gridStyleId}` : "missing");
    const svg = frame ? frame.children[0] : null;
    add("demo", "svg_child_scaled_to_frame:" + p.id, !!svg && svg._fromSvg === true && svg.x === 0 && svg.y === 0 && approx(svg.width, g.frameW, 0.001) && approx(svg.height, g.frameH, 0.001) && (g.isPrint ? svg._rescaleCalls.length === 1 && approx(svg._rescaleCalls[0], plugin.DATA.styles[sIdx].frameW / svg._svgWidthRaw, 1e-6) : true), svg ? `raw ${svg._svgWidthRaw}×${svg._svgHeightRaw} → ${fmt(svg.width, 3)}×${fmt(svg.height, 3)} via rescale(${svg._rescaleCalls.map((x) => fmt(x, 6)).join(",") || "not needed"})` : "missing SVG child");
    const importedTexts = svg ? svg.children.filter((n) => n.type === "TEXT") : [];
    const cjkFamily = report1.fonts;
    add("demo", "svg_text_and_cjk_override:" + p.id, importedTexts.length > 0 && importedTexts.every((t) => t.fontName.family === cjkFamily) && report1.notes.some((n) => n.includes(p.id + ": overridden TEXT nodes = " + importedTexts.length)), `${importedTexts.length} TEXT nodes, family now ${cjkFamily}; ${report1.notes.find((n) => n.startsWith(p.id + ": overridden")) || "no override note"}`);
  }

  // --- spec frames: native Chinese text and required specification values ----
  const specFrames = page.children.filter((n) => n.name.startsWith("规范页 "));
  const specTexts = specFrames.map((f) => f.findAll((n) => n.type === "TEXT").map((t) => t.characters).join("\n"));
  const allSpec = specTexts.join("\n");
  add("spec", "three_native_text_spec_frames", specFrames.length === 3 && specFrames.every((f, i) => f.name === SPEC_NAMES[i] && approx(f.width, plugin.DATA.spec.width, 0.001) && approx(f.height, plugin.DATA.spec.height, 0.001) && approx(f.x, i * plugin.DATA.spec.stepX, 1e-9) && f.y === 0), specFrames.map((f) => `${f.name}:${fmt(f.width, 2)}×${fmt(f.height, 2)}@${f.x},${f.y}`).join(" | "));
  add("spec", "each_spec_has_chinese_text", specTexts.every((t) => (t.match(/[\u4e00-\u9fff]/g) || []).length > 80), specTexts.map((t, i) => `spec${i + 1} Chinese chars=${(t.match(/[\u4e00-\u9fff]/g) || []).length}`).join("; "));
  add("spec", "spec_text_uses_loaded_cjk_font", specFrames.every((f) => f.findAll((n) => n.type === "TEXT").every((t) => t.fontName.family === report1.fonts && figma._loaded.has(t.fontName.family + "|" + t.fontName.style))), `all native TEXT uses loaded ${report1.fonts} styles`);
  add("spec", "includes_title_sections_and_units", ["版式网格规范", "Layout Grid Specification", "数字端网格 · 3 套", "印刷端网格 · 5 套", "印刷标注 · mm", "间距体系 · 8 级刻度", "Figma 映射与画板换算", "1 mm = 3.779527559 px", "96 dpi", "COLUMNS", "ROWS"].every((k) => allSpec.includes(k)), "required headings, formulas and API notes present");
  add("spec", "lists_all_eight_style_names", stylesSource.every((s) => allSpec.includes(s.name)), stylesSource.map((s) => s.name).join(" | "));
  const digitalStyles = plugin.DATA.styles.filter((s) => s.surface === "digital");
  const badSpecTokens = /\b(?:undefined|NaN)\b|\[object Object\]/.exec(allSpec);
  add("spec", "no_undefined_or_nan_and_digital_canvas_px_present", !badSpecTokens && digitalStyles.every((s) => allSpec.includes(`${fmt(s.frameW)} × ${fmt(s.frameH)}`)), badSpecTokens ? `bad token ${badSpecTokens[0]}` : digitalStyles.map((s) => `${s.name} → ${fmt(s.frameW)} × ${fmt(s.frameH)} px`).join("; "));
  add("spec", "lists_all_eight_spacing_tokens", spacingSource.every((r) => allSpec.includes(r.token) && allSpec.includes(r.usage) && allSpec.includes(r.avoid)), spacingSource.map((r) => r.token).join(" "));
  add("spec", "lists_print_bleed_safe_type_area_mm", stylesSource.filter((s) => s.surface === "print").every((s) => { const g = expectedGeometry(s); return allSpec.includes(s.name) && allSpec.includes(`${fmt(g.trimW)} × ${fmt(g.trimH)}`) && allSpec.includes(g.isPrint ? fmt(Number(s.safe)) : "x") && allSpec.includes(`${s.bleed}`); }), "five print rows carry trim, bleed, safe, margins and content mm values");
  add("spec", "lists_logo_rules_and_baseline_rows", stylesSource.filter((s) => s.surface === "print").every((s) => allSpec.includes(s.logo_rule) && allSpec.includes("基线 " + fmt(Number(s.baseline)) + " mm · " + expectedGeometry(s).rows + " 行")), "5 print logo rules and baseline row counts present");
  add("spec", "native_structure_rules_and_text", specFrames.every((f) => f.children.some((n) => n.type === "RECTANGLE") && f.findAll((n) => n.type === "TEXT").length > 20), specFrames.map((f) => `text=${f.findAll((n) => n.type === "TEXT").length}`).join(", "));
  add("spec", "no_real_brand_or_person_injected_by_plugin", !/Apple|Google|Microsoft(?! YaHei)|OpenAI|Tesla|马云|马化腾/.test(allSpec), "only NEXUS SPACE fictional demo copy and brand-spec wording");

  // --- rerun on the same mock: reuse page/styles, rebuild frames, no stacking --
  const before = summarizePage(page); const stylesBefore = await figma.getLocalGridStylesAsync(); const idsBefore = stylesBefore.map((s) => s.id); const pageIdBefore = page.id; const createPageBefore = figma._stats.createPage; const createStyleBefore = figma._stats.createGridStyle;
  stylesBefore[0].layoutGrids = [];
  const report2 = await plugin.run(figma);
  const stylesAfter = await figma.getLocalGridStylesAsync(); const after = summarizePage(page);
  add("rerun", "same_page_id_reused", page.id === pageIdBefore && figma.currentPage === page && figma._stats.createPage === createPageBefore && figma._pages.filter((p) => p.name === PAGE_NAME).length === 1, `${page.name} ${page.id}; createPage calls stayed ${figma._stats.createPage}`);
  add("rerun", "same_eight_styles_reused_not_created", figma._stats.createGridStyle === createStyleBefore && stylesAfter.length === 8 && JSON.stringify(stylesAfter.map((s) => s.id)) === JSON.stringify(idsBefore), `createGridStyle calls stayed ${figma._stats.createGridStyle}; IDs ${stylesAfter.map((s) => s.id).join(",")}`);
  add("rerun", "no_duplicate_page_styles_or_frames", figma._pages.filter((p) => p.name === PAGE_NAME).length === 1 && stylesAfter.filter((s) => stylesSource.some((x) => x.name === s.name)).length === 8 && page.children.length === 11 && new Set(page.children.map((n) => n.name)).size === 11, `pages=${figma._pages.filter((p) => p.name === PAGE_NAME).length}; styles=${stylesAfter.length}; children=${page.children.length}`);
  add("rerun", "old_children_removed_before_rebuild", report2.notes.some((n) => n.includes("removed previous managed page children: 11")) && before.demos.length === 8 && after.demos.length === 8 && before.demos.every((d, i) => d.name === after.demos[i].name) && before.demos.every((d, i) => d.styleId === after.demos[i].styleId), report2.notes.find((n) => n.includes("removed previous")) || "no removal note");
  const resetCols = stylesAfter[0].layoutGrids.find((x) => x.pattern === "COLUMNS"); const resetRows = stylesAfter[0].layoutGrids.find((x) => x.pattern === "ROWS");
  add("rerun", "style_parameters_rewritten_and_rebound", !!resetCols && resetCols.count === 12 && approx(resetCols.gutterSize, 24, 1e-9) && !!resetRows && resetRows.count === 112 && approx(resetRows.sectionSize, 8, 1e-9) && after.demos.every((d, i) => d.styleId === stylesAfter[stylesSource.findIndex((s) => s.name === plugin.DATA.styles[i].name)].id), `columns=${resetCols && resetCols.count} gutter=${resetCols && resetCols.gutterSize} rows=${resetRows && resetRows.count}; all 8 gridStyleId bindings present after rebuild`)
  add("rerun", "second_report_still_8_8_3", report2 && !report2.error && report2.styles.length === 8 && report2.demoFrames.length === 8 && report2.specFrames.length === 3, report2 && report2.error ? report2.error : "8 styles / 8 demos / 3 spec frames");

  // --- duplicate same-name local style from an older/manual run is cleaned up --
  figma._addMockStyle(stylesSource[3].name);
  const report3 = await plugin.run(figma); const stylesFinal = await figma.getLocalGridStylesAsync();
  add("rerun", "duplicate_same_name_style_removed", stylesFinal.length === 8 && figma._pages.length === 2 && page.children.length === 11 && report3.notes.some((n) => n.includes("removed duplicate grid style " + stylesSource[3].name)), `local styles=${stylesFinal.length}, pages=${figma._pages.length}, frames=${page.children.length}; duplicate cleanup logged`);
  add("rerun", "unrelated_local_style_preserved", await (async () => { figma._addMockStyle("Unrelated local style"); const r = await plugin.run(figma); const now = (await figma.getLocalGridStylesAsync()).map((s) => s.name); return now.length === 9 && now.includes("Unrelated local style") && r.demoFrames.length === 8 && page.children.length === 11; })(), "adding one unrelated style leaves 9 total local styles; unrelated one is not deleted");

  // --- verdict ---------------------------------------------------------------
  const passed = checks.filter((c) => c.pass).length; const failed = checks.filter((c) => !c.pass);
  const summary = { firstRunStats: firstStats, firstRun: summarizePage(page), styles: await figma.getLocalGridStylesAsync().then((s) => s.map((x) => ({ name: x.name, id: x.id, layoutGrids: x.layoutGrids }))), stats: figma._stats, fonts: report1.fonts };
  const report = {
    schema: "clawhunt-2726-figma-plugin-mock-check/1", order: 2726, scope: "pure_model_and_mock_api_only_not_figma_runtime_evidence",
    command: "node tools/check_figma_plugin.mjs", ok: failed.length === 0, passed, total: checks.length,
    plugin: { path: "figma/plugin/code.js", bytes: Buffer.byteLength(codeText), sha256: sha(Buffer.from(codeText, "utf8")) },
    sources: { styles: sha(fs.readFileSync(path.join(ROOT, "styles", "layout-grids.json"))), spacing: sha(fs.readFileSync(path.join(ROOT, "spacing", "spacing-system.csv"))), layouts: sha(fs.readFileSync(path.join(ROOT, "layouts", "placements.json"))) },
    summary, checks,
  };
  if (!NO_WRITE) { const out = path.join(ROOT, "docs", "checks", "figma-plugin-mock.json"); fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2) + "\n", "utf8"); }
  if (JSON_MODE) { process.stdout.write(JSON.stringify(report) + "\n"); } else {
    console.log(`Figma plugin pure mock checks: ${passed}/${checks.length} passed`);
    console.log(`Scope: model + documented-API mock only; NOT Figma Desktop runtime evidence.`);
    console.log(`Plugin: ${report.plugin.bytes} bytes; first run stats: created pages=${summary.firstRunStats.createPage}, grid styles=${summary.firstRunStats.createGridStyle}, SVG imports=${summary.firstRunStats.createNodeFromSvg}, native text nodes=${summary.firstRunStats.createText}; fonts=${summary.fonts}`);
    console.log(`After reruns: local styles (incl. final unrelated test) = ${summary.styles.length}; sample first style id=${summary.styles[0].id}`);
    for (const c of failed) console.log(`FAIL [${c.group}] ${c.name} :: ${c.detail}`);
    console.log(failed.length ? "FAIL" : "PASS");
  }
  process.exit(failed.length ? 1 : 0);
})().catch((error) => { console.error(error && error.stack ? error.stack : String(error)); process.exit(1); });
