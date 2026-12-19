#!/usr/bin/env node
// Integrity checks for the Figma Desktop runtime evidence recorded in docs/checks/ac1-figma-run.json.
// This script never launches Figma and never edits evidence binaries. It checks existence, byte
// sizes, SHA-256 digests, ZIP and image headers, the real PDF export (via tools/pdf_probe.py),
// the committed PDF text sidecar, and consistency with the generated plugin and source JSON.
// Text sources are hashed after CRLF→LF normalization; binary evidence is hashed byte-for-byte.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
let outPath = path.join(ROOT, "docs", "checks", "ac1-figma-evidence.json");
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--out") outPath = path.resolve(args[i + 1] || "");
  else if (args[i] === "--no-write") outPath = null;
  else { console.error("unknown argument: " + args[i]); process.exit(2); }
}
const RECORD_REL = "docs/checks/ac1-figma-run.json";
const RECORD_ABS = path.join(ROOT, RECORD_REL);
if (!fs.existsSync(RECORD_ABS)) {
  console.error("EVIDENCE NOT RECORDED: " + RECORD_REL + " is missing; no runtime evidence has been claimed or checked.");
  process.exit(2);
}
const checks = [];
const add = (name, pass, detail) => checks.push({ name, pass: !!pass, detail: detail === undefined ? "" : String(detail) });
const read = (rel) => fs.readFileSync(path.join(ROOT, rel));
const exists = (rel) => fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).isFile();
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex").toUpperCase();
const lfText = (buf) => Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
const approx = (a, b, eps = 0.002) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= eps;
const fmt = (v, d = 3) => Number(v).toFixed(d).replace(/0+$/, "").replace(/\.$/, "");

let record;
try { record = JSON.parse(read(RECORD_REL).toString("utf8")); }
catch (error) { console.error("cannot parse " + RECORD_REL + ": " + error.message); process.exit(1); }
const stylesSource = JSON.parse(read("styles/layout-grids.json").toString("utf8")).styles;
const layoutsSource = JSON.parse(read("layouts/placements.json").toString("utf8")).layouts;
const manifest = JSON.parse(read("figma/plugin/manifest.json").toString("utf8"));
const PX_PER_MM = 96 / 25.4;

function expectedDims(style) {
  if (style.surface === "digital") return { width: Number(style.canvas.width), height: Number(style.canvas.height) };
  return { width: (Number(style.trim.width) + 2 * Number(style.bleed)) * PX_PER_MM, height: (Number(style.trim.height) + 2 * Number(style.bleed)) * PX_PER_MM };
}

// Minimal ZIP reader for the local Figma copy (stored/deflated entries, no external packages).
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("ZIP end-of-central-directory not found");
  const count = buf.readUInt16LE(eocd + 10);
  let cursor = buf.readUInt32LE(eocd + 16);
  const result = {};
  for (let n = 0; n < count; n += 1) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) throw new Error("bad central-directory entry " + n);
    const method = buf.readUInt16LE(cursor + 10);
    const packed = buf.readUInt32LE(cursor + 20);
    const unpacked = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const local = buf.readUInt32LE(cursor + 42);
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("bad local header for " + name);
    const localNameLen = buf.readUInt16LE(local + 26);
    const localExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + localNameLen + localExtraLen;
    const packedData = buf.subarray(start, start + packed);
    let data;
    if (method === 0) data = Buffer.from(packedData);
    else if (method === 8) data = zlib.inflateRawSync(packedData);
    else throw new Error("unsupported ZIP method " + method + " for " + name);
    if (data.length !== unpacked) throw new Error("ZIP size mismatch for " + name);
    if (!name.endsWith("/")) result[name] = data;
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return result;
}

function imageInfo(buf) {
  if (buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
    if (buf.subarray(12, 16).toString("ascii") !== "IHDR") throw new Error("PNG IHDR missing");
    const colorType = buf[25];
    const modes = { 0: "L", 2: "RGB", 3: "P", 4: "LA", 6: "RGBA" };
    return { format: "PNG", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bitDepth: buf[24], colorType, mode: modes[colorType] || "unknown" };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset < buf.length) {
      if (buf[offset] !== 0xff) throw new Error("bad JPEG marker at " + offset);
      const marker = buf[offset + 1];
      if (marker === 0xd8 || marker === 0xd9) { offset += 2; continue; }
      const length = buf.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { format: "JPEG", width: buf.readUInt16BE(offset + 5), height: buf.readUInt16BE(offset + 3), bitDepth: buf[offset + 4], mode: buf[offset + 7] === 3 ? "YCbCr" : "unknown" };
      }
      offset += 2 + length;
    }
    throw new Error("JPEG SOF marker missing");
  }
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    throw new Error("WebP screenshots are not accepted; save a PNG or JPEG instead");
  }
  throw new Error("unknown image signature");
}

// --- run record identity and live source consistency ------------------------
const run = record.run || {};
add("record_schema", record.schema === "clawhunt-2726-figma-run/1", record.schema);
add("record_order_rework_target", record.order === 2726 && record.rework === 1 && record.target === "v2", [record.order, record.rework, record.target].join("/"));
add("record_is_runtime_scope", record.scope === "figma_desktop_runtime_evidence", record.scope);
add("record_date_present", /^\d{4}-\d{2}-\d{2}$/.test(String(record.recorded_on || "")), record.recorded_on);
add("runtime_app_version_platform", run.application === "Figma Desktop" && run.version === "126.12.8" && run.platform === "Windows", [run.application, run.version, run.platform].join(" / "));
const method = Array.isArray(run.method) ? run.method : [];
add("runtime_method_import_manifest_and_run", method.some((x) => /import plugin from manifest/i.test(x)) && method.some((x) => /clawhunt 2726/i.test(x) && /(run|运行)/i.test(x)), method.length + " recorded steps");
add("runtime_method_save_local_copy", method.some((x) => /save local copy/i.test(x)), "Save local copy step recorded");
add("runtime_method_export_frames_pdf", method.some((x) => /export frames to pdf/i.test(x)), "Export frames to PDF step recorded");
const uiActions = Array.isArray(run.ui_actions) ? run.ui_actions : [];
add("runtime_is_operator_driven_not_mcp_or_mock", uiActions.length > 0 && uiActions.some((x) => /operator-driven/i.test(x) && /UI Automation|manual/i.test(x)) && Array.isArray(run.not_used) && run.not_used.includes("Figma MCP") && run.not_used.includes("mock UI"), JSON.stringify(run.ui_actions));
add("runtime_document_named_untitled", /^Untitled/.test(String(run.document_name || "")), run.document_name);
add("runtime_no_cloud_share_link", run.share_url === null || run.share_url === undefined, "share_url=" + String(run.share_url));
add("manifest_live_id_and_entry", manifest.id === (record.manifest || {}).id && manifest.main === (record.manifest || {}).main && manifest.main === "code.js", manifest.id + " / " + manifest.main);
add("manifest_live_name_api_editor", manifest.name === (record.manifest || {}).name && manifest.api === (record.manifest || {}).api && JSON.stringify(manifest.editorType) === JSON.stringify((record.manifest || {}).editorType), manifest.name);
const pluginRel = (record.plugin || {}).path;
const pluginBuf = pluginRel && exists(pluginRel) ? read(pluginRel) : Buffer.alloc(0);
const pluginLfBuf = lfText(pluginBuf);
const pluginSha = sha(pluginLfBuf);
add("plugin_live_path_bytes_sha256", pluginRel === "figma/plugin/code.js" && pluginLfBuf.length === record.plugin.bytes && pluginSha === String(record.plugin.sha256 || "").toUpperCase(), pluginLfBuf.length + " bytes after CRLF→LF / " + pluginSha);
let mock = null;
try { mock = JSON.parse(read("docs/checks/figma-plugin-mock.json").toString("utf8")); } catch (error) { /* reported below */ }
add("mock_report_ok_and_same_plugin", !!mock && mock.ok === true && mock.passed === mock.total && mock.plugin && mock.plugin.sha256 === sha(pluginBuf), mock ? `${mock.passed}/${mock.total} mock checks; plugin sha matches=${mock.plugin && mock.plugin.sha256 === sha(pluginBuf)}` : "mock report missing");
add("runtime_guard_in_generated_code", pluginBuf.toString("utf8").includes("createGridStyle()") && pluginBuf.toString("utf8").includes("getLocalGridStylesAsync") && pluginBuf.toString("utf8").includes("setGridStyleIdAsync"), "real async layout-grid APIs are present in code.js");

// --- observed result: page, styles, frames, fonts, PDF -----------------------
const result = record.result || {};
const gridStyles = Array.isArray(result.grid_styles) ? result.grid_styles : [];
const expectedNames = stylesSource.map((s) => s.name);
const actualNames = gridStyles.map((s) => s.name);
add("result_page_name", result.page === "08 版式网格", result.page);
add("result_page_frame_count_11", result.top_level_frames === 11, "top_level_frames=" + result.top_level_frames);
add("result_local_style_count_8", result.local_layout_grid_style_count === 8 && gridStyles.length === 8, "declared=" + result.local_layout_grid_style_count + " listed=" + gridStyles.length);
add("grid_style_names_exact_and_ordered", actualNames.length === 8 && actualNames.every((name, i) => name === expectedNames[i]), actualNames.join(", "));
for (const def of stylesSource) {
  const got = gridStyles.find((s) => s.name === def.name);
  const patterns = got && Array.isArray(got.grid_patterns) ? got.grid_patterns : [];
  add("grid_style_runtime:" + def.name, !!got && got.surface === def.surface && patterns.length === 2 && patterns.includes("COLUMNS") && patterns.includes("ROWS"), got ? `surface=${got.surface}; grids=${patterns.join("+")}` : "missing from runtime record");
}
const specFrames = Array.isArray(result.spec_frames) ? result.spec_frames : [];
const SPEC_NAMES = ["规范页 01 · 网格总览", "规范页 02 · 印刷网格标注与标志规则", "规范页 03 · 间距体系与 Figma 映射"];
add("three_spec_frames_exact_names", specFrames.length === 3 && specFrames.every((f, i) => f.name === SPEC_NAMES[i]), specFrames.map((f) => f.name).join(" | "));
add("three_spec_frames_a4_landscape_px", specFrames.length === 3 && specFrames.every((f) => approx(f.width, 1122.52) && approx(f.height, 793.701)), specFrames.map((f) => `${fmt(f.width)}×${fmt(f.height)}`).join(" | "));
const demoFrames = Array.isArray(result.demo_frames) ? result.demo_frames : [];
const styleById = new Map(stylesSource.map((s) => [s.id, s]));
const expectedDemos = layoutsSource.map((layout) => ({ layout, style: styleById.get(layout.style) }));
add("eight_demo_frames_one_per_style", demoFrames.length === 8 && new Set(demoFrames.map((d) => d.style_name)).size === 8, "demos=" + demoFrames.length);
expectedDemos.forEach(({ layout, style }, i) => {
  const demo = demoFrames[i];
  const dims = expectedDims(style);
  const name = demo && demo.name ? demo.name : "";
  const ok = !!demo && demo.style_name === style.name && demo.bound === true && /[\u3400-\u9fff]/.test(name) && name.includes(style.name) && approx(demo.width, dims.width) && approx(demo.height, dims.height);
  add("demo_frame_runtime:" + layout.id, ok, demo ? `${name}; style=${demo.style_name}; bound=${demo.bound}; ${fmt(demo.width)}×${fmt(demo.height)} (expected ${fmt(dims.width)}×${fmt(dims.height)})` : "missing from runtime record");
});
// Font family is not always directly readable from a screenshot/PDF. Accept either a
// directly observed non-Inter CJK family, or an explicitly indirect CJK observation
// backed by the real PDF text probe (>=200 extracted CJK characters). Never invent a
// runtime family when the operator could not read it.
const fonts = result.fonts || {};
add("runtime_spec_text_chinese", result.spec_text_language === "zh-CN", result.spec_text_language);
const pdfInfo = result.pdf || {};
const frameOrder = specFrames.map((f) => f.name).concat(demoFrames.map((d) => d.name));
add("record_pdf_pages_11_in_reading_order", pdfInfo.pages === 11 && Array.isArray(pdfInfo.page_order) && pdfInfo.page_order.length === 11 && JSON.stringify(pdfInfo.page_order) === JSON.stringify(frameOrder), `${pdfInfo.pages} pages; order matches 3 spec + 8 demos=${JSON.stringify(pdfInfo.page_order) === JSON.stringify(frameOrder)}`);
add("record_pdf_marked_chinese_not_ascii", pdfInfo.chinese_text === true && pdfInfo.fallback_ascii === false, `chinese_text=${pdfInfo.chinese_text}; fallback_ascii=${pdfInfo.fallback_ascii}`);

// --- evidence binaries: presence, bytes, SHA-256, deep content ---------------
const EXPECTED = [
  { id: "figma_local_copy", path: "figma/2726-layout-grid.fig", media: "application/octet-stream" },
  { id: "spec_pdf", path: "spec/grid-spec.pdf", media: "application/pdf" },
  { id: "screenshot_overview", path: "docs/screenshots/figma-overview.png", media: "image/png" },
  { id: "screenshot_local_styles", path: "docs/screenshots/figma-local-styles.png", media: "image/png" },
  { id: "screenshot_demo_desktop", path: "docs/screenshots/figma-demo-desktop.png", media: "image/png" },
  { id: "screenshot_demo_print", path: "docs/screenshots/figma-demo-print.png", media: "image/png" },
  { id: "screenshot_spec_page", path: "docs/screenshots/figma-spec-page.png", media: "image/png" },
];
const evidenceList = Array.isArray(record.evidence) ? record.evidence : [];
const evidence = new Map(evidenceList.map((item) => [item.id, item]));
add("seven_required_evidence_ids_and_paths", EXPECTED.every((e) => evidence.has(e.id) && evidence.get(e.id).path === e.path), [...evidence.keys()].join(", "));
add("evidence_paths_unique_and_inside_repo", evidenceList.length >= EXPECTED.length && new Set(evidenceList.map((e) => e.path)).size === evidenceList.length && evidenceList.every((e) => e.path && !path.isAbsolute(e.path) && !e.path.split("/").includes("..")), evidenceList.length + " declared files");
for (const exp of EXPECTED) {
  const item = evidence.get(exp.id) || {};
  const present = exists(exp.path);
  const buf = present ? read(exp.path) : Buffer.alloc(0);
  add("declared:" + exp.path, item.path === exp.path && present && item.media_type === exp.media, present ? buf.length + " bytes; media=" + item.media_type : "missing");
  add("bytes:" + exp.path, buf.length === item.bytes && buf.length > 0, buf.length + " vs " + item.bytes);
  add("sha256:" + exp.path, /^[0-9A-F]{64}$/.test(String(item.sha256 || "")) && sha(buf) === item.sha256, sha(buf) === item.sha256 ? sha(buf) : `actual ${sha(buf)} declared ${item.sha256}`);
}
for (const extra of evidenceList.filter((e) => !EXPECTED.some((x) => x.id === e.id))) {
  const buf = extra.path && exists(extra.path) ? read(extra.path) : Buffer.alloc(0);
  add("extra_evidence:" + extra.path, !!extra.path && buf.length > 0 && buf.length === extra.bytes && sha(buf) === String(extra.sha256 || "").toUpperCase(), buf.length + " bytes; sha match=" + (sha(buf) === String(extra.sha256 || "").toUpperCase()));
}

const figItem = evidence.get("figma_local_copy") || {};
const figBuf = exists("figma/2726-layout-grid.fig") ? read("figma/2726-layout-grid.fig") : Buffer.alloc(0);
add("fig_is_zip_magic", figBuf.subarray(0, 4).toString("hex") === "504b0304", figBuf.subarray(0, 4).toString("hex"));
try {
  const entries = readZip(figBuf);
  const required = ["canvas.fig", "thumbnail.png", "meta.json"];
  add("fig_zip_has_canvas_thumbnail_meta", required.every((name) => entries[name] && entries[name].length > 0), Object.keys(entries).join(", "));
  const declared = Array.isArray(figItem.zip_entries) ? figItem.zip_entries : [];
  add("fig_zip_entries_declared", declared.length > 0 && required.every((name) => declared.some((d) => d.name === name)), declared.map((d) => d.name).join(", "));
  for (const d of declared) {
    const data = entries[d.name];
    add("fig_entry:" + d.name, !!data && data.length === d.bytes && sha(data) === String(d.sha256 || "").toUpperCase(), data ? data.length + " bytes / " + sha(data) : "missing");
  }
  const meta = JSON.parse(entries["meta.json"].toString("utf8"));
  const fm = figItem.figma_meta || {};
  add("fig_meta_file_name_and_exported_at", typeof meta.file_name === "string" && meta.file_name.length > 0 && typeof meta.exported_at === "string" && meta.file_name === fm.file_name && meta.exported_at === fm.exported_at, meta.file_name + " / " + meta.exported_at);
  const ts = meta.client_meta && meta.client_meta.thumbnail_size;
  add("fig_meta_thumbnail_size_declared", !!ts && fmt(fm.thumbnail_size_px && fm.thumbnail_size_px[0], 0) !== "NaN" && ts.width === fm.thumbnail_size_px[0] && ts.height === fm.thumbnail_size_px[1], ts ? `${ts.width}×${ts.height}` : "missing client_meta.thumbnail_size");
} catch (error) { add("fig_zip_readable", false, error.message); }

const pdfItem = evidence.get("spec_pdf") || {};
const pdfBuf = exists("spec/grid-spec.pdf") ? read("spec/grid-spec.pdf") : Buffer.alloc(0);
add("pdf_signature", pdfBuf.subarray(0, 5).toString("ascii") === "%PDF-", pdfBuf.subarray(0, 8).toString("latin1"));
add("pdf_not_legacy_ascii_fallback", pdfBuf.length > 0 && !pdfBuf.toString("latin1").includes("MEMBER SPACE PLATFORM"), "legacy ASCII marker absent=" + !pdfBuf.toString("latin1").includes("MEMBER SPACE PLATFORM"));
let pdfProbe = null;
try {
  const py = spawnSync(process.env.PYTHON || "python", [path.join(ROOT, "tools", "pdf_probe.py"), path.join(ROOT, "spec", "grid-spec.pdf")], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (py.status !== 0) throw new Error((py.stderr || py.stdout || "pdf_probe failed").trim().slice(0, 500));
  pdfProbe = JSON.parse(py.stdout);
  add("pdf_probe_readable", pdfProbe.page_count === 11 && pdfProbe.bytes === pdfBuf.length, `pages=${pdfProbe.page_count}; extraction=${pdfProbe.extraction}; producer=${pdfProbe.producer || "-"}; creator=${pdfProbe.creator || "-"}`);
  add("pdf_probe_matches_hash", pdfProbe.sha256 === sha(pdfBuf) && pdfItem.pdf && pdfItem.pdf.pages === pdfProbe.page_count && pdfItem.pdf.chinese_text === pdfProbe.has_cjk && (!( "cjk_chars" in pdfItem.pdf) || pdfItem.pdf.cjk_chars === pdfProbe.cjk_chars), `sha=${pdfProbe.sha256}; pages=${pdfProbe.page_count}; cjk_chars=${pdfProbe.cjk_chars}`);
  add("pdf_export_has_chinese_text", pdfProbe.has_cjk === true && pdfProbe.cjk_chars >= 200, "cjk_chars=" + pdfProbe.cjk_chars);
  const badPdfToken = /\b(?:undefined|NaN)\b|\[object Object\]/.exec(pdfProbe.pages.map((p) => p.text).join("\n") || "");
  add("pdf_text_no_undefined_nan_or_object", !badPdfToken, badPdfToken ? `forbidden token ${badPdfToken[0]} in exported PDF text` : "no undefined / NaN / [object Object] in any extracted page");
  const pageOneFlat = ((pdfProbe.pages[0] && pdfProbe.pages[0].text) || "").replace(/\s+/g, " ");
  const digitalDimsOk = stylesSource.filter((s) => s.surface === "digital").every((s) => pageOneFlat.includes(`${s.name} ${fmt(Number(s.canvas.width), 3)} × ${fmt(Number(s.canvas.height), 3)}`));
  add("pdf_page_one_digital_canvas_px", pageOneFlat.includes("数字端网格 · 3 套") && digitalDimsOk, stylesSource.filter((s) => s.surface === "digital").map((s) => `${s.name}=${s.canvas.width}×${s.canvas.height}`).join("; "));
  for (const name of expectedNames) add("pdf_text_names_style:" + name, pdfProbe.pages.some((p) => p.text.includes(name)), "present=" + pdfProbe.pages.some((p) => p.text.includes(name)));
  const sidecarRel = "docs/checks/grid-spec-pdf-text.json";
  let sidecar = null;
  try { sidecar = JSON.parse(read(sidecarRel).toString("utf8")); } catch (error) { /* reported below */ }
  add("pdf_text_sidecar_exists", !!sidecar, sidecarRel);
  if (sidecar) {
    const samePages = Array.isArray(sidecar.pages) && sidecar.pages.length === pdfProbe.pages.length && sidecar.pages.every((p, i) => p.text === pdfProbe.pages[i].text);
    add("pdf_text_sidecar_bound_to_pdf", sidecar.pdf_sha256 === sha(pdfBuf) && sidecar.page_count === pdfProbe.page_count && samePages, `sha match=${sidecar.pdf_sha256 === sha(pdfBuf)}; pages match=${samePages}; extraction=${sidecar.extraction}`);
  }
} catch (error) { add("pdf_probe_readable", false, error.message); }
const fontFamilyObserved = typeof fonts.family === "string" && fonts.family.length > 0 && fonts.family !== "Inter";
const fontIndirectObserved = fonts.family === null && fonts.family_directly_read === false && fonts.cjk === true && /PDF text extraction/i.test(String(fonts.cjk_evidence || "")) && !!pdfProbe && pdfProbe.has_cjk === true && pdfProbe.cjk_chars >= 200;
add("runtime_fonts_cjk_observed", (fontFamilyObserved && fonts.cjk === true) || fontIndirectObserved, JSON.stringify({ family: fonts.family === undefined ? null : fonts.family, family_directly_read: fonts.family_directly_read, cjk: fonts.cjk, basis: fonts.cjk_evidence || "", pdf_cjk_chars: pdfProbe ? pdfProbe.cjk_chars : null }));

for (const exp of EXPECTED.filter((e) => e.media === "image/png")) {
  const item = evidence.get(exp.id) || {};
  const buf = exists(exp.path) ? read(exp.path) : Buffer.alloc(0);
  try {
    const info = imageInfo(buf);
    const decl = item.image || {};
    add("image_header:" + exp.path, decl.format === info.format && decl.width === info.width && decl.height === info.height && decl.mode === info.mode, JSON.stringify(info) + (decl.format ? ` declared=${decl.format} ${decl.width}×${decl.height} ${decl.mode}` : " (not declared)"));
  } catch (error) { add("image_header:" + exp.path, false, error.message); }
}

// Observations come from independent RapidOCR on real-screen captures, not from a
// human or AI image-vision review. Require attribution to that pipeline and reject
// wording that claims eyes-on inspection or denies that automated OCR was used.
const ocr = Array.isArray(record.ocr_observations) ? record.ocr_observations : [];
const shotIds = EXPECTED.filter((e) => e.media === "image/png").map((e) => e.id);
const ocrMethod = String(record.ocr_method || "");
const ocrMethodForbidden = /visual inspection|reviewed visually|OCR-sampled|no standalone (?:automated )?OCR|no (?:standalone )?(?:automated )?OCR engine/i.test(ocrMethod);
const ocrMethodDeclared = /RapidOCR/i.test(ocrMethod) && /rapidocr_onnxruntime/i.test(ocrMethod) && /independent|standalone/i.test(ocrMethod) && /Pillow ImageGrab/i.test(ocrMethod) && /PyMuPDF/i.test(ocrMethod) && /no image-vision input/i.test(ocrMethod) && /machine OCR only/i.test(ocrMethod);
add("ocr_method_is_truthful_rapidocr_pipeline", ocrMethodDeclared && !ocrMethodForbidden, ocrMethod);
const ocrObservationHasOldVisualClaim = (o) => /visual inspection|reviewed visually|人工目视|目视审阅|目视均|视觉审阅|视觉观察|视觉阅读/i.test(String(o.observed || ""));
add("ocr_observations_for_every_screenshot", shotIds.every((id) => ocr.some((o) => o.evidence_id === id && typeof o.observed === "string" && o.observed.length >= 20 && !ocrObservationHasOldVisualClaim(o))), `${ocr.length} observations for ${shotIds.length} screenshots; non-OCR visual claims=${ocr.filter(ocrObservationHasOldVisualClaim).length}`);
add("limitations_are_explicit", Array.isArray(record.limitations) && record.limitations.some((x) => /No Figma cloud share link/i.test(x)) && record.limitations.some((x) => /local \.fig copy/i.test(x)) && record.limitations.some((x) => /operator-driven/i.test(x)) && record.limitations.some((x) => /not runtime evidence/i.test(x)), (record.limitations || []).length + " limitation notes");

const passed = checks.filter((c) => c.pass).length;
const total = checks.length;
const failed = checks.filter((c) => !c.pass);
const report = {
  schema: "clawhunt-2726-figma-evidence-check/1",
  command: "node tools/check_figma_evidence.mjs",
  scope: "figma_desktop_runtime_evidence_integrity",
  ok: failed.length === 0, passed, total,
  runRecord: { path: RECORD_REL, sha256: sha(read(RECORD_REL)) },
  evidence: evidenceList.map((e) => ({ id: e.id, path: e.path, bytes: e.bytes, sha256: String(e.sha256 || "").toUpperCase() })),
  pdfProbe: pdfProbe ? { page_count: pdfProbe.page_count, cjk_chars: pdfProbe.cjk_chars, extraction: pdfProbe.extraction, producer: pdfProbe.producer, creator: pdfProbe.creator } : null,
  checks,
};
if (outPath) { fs.mkdirSync(path.dirname(outPath), { recursive: true }); fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n", "utf8"); }
console.log("Figma Desktop runtime evidence checks: " + passed + "/" + total + " passed (" + (outPath ? path.relative(ROOT, outPath) : "not written") + ")");
console.log("Evidence: " + evidenceList.map((e) => path.basename(e.path) + "=" + e.bytes + "B").join(", "));
if (pdfProbe) console.log("PDF: pages=" + pdfProbe.page_count + ", cjk_chars=" + pdfProbe.cjk_chars + ", producer=" + (pdfProbe.producer || "-"));
for (const item of failed) console.log("FAIL " + item.name + " :: " + item.detail);
console.log(failed.length === 0 ? "PASS" : "FAIL");
process.exit(failed.length === 0 ? 0 : 1);
