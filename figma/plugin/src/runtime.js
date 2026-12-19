(function () {
  "use strict";

  // ClawHunt 2726 · Figma local development plugin runtime.
  // tools/build_figma_plugin.py injects __LAYOUT_GRID_PLUGIN_DATA__, then writes code.js.
  // This file is also exported for Node so tools/check_figma_plugin.mjs can run it against a mock API.
  var DATA = __LAYOUT_GRID_PLUGIN_DATA__;
  var MARK = "clawhunt2726";
  var REPORT_KEY = "clawhunt2726.report";

  var COLORS = {
    paper: "#F6F3EC", white: "#FFFFFF", ink: "#1C1C1A", muted: "#6B6355",
    accent: "#2F6F5E", accentDark: "#1F5547", warm: "#B08968", line: "#D5CCBC",
    rowAlt: "#EFE9DD", rowBase: "#FBF9F4", accentSoft: "#E3ECE8", header: "#2F6F5E"
  };
  var FONT_CANDIDATES = [
    "Noto Sans SC", "Source Han Sans SC", "Source Han Sans CN", "Microsoft YaHei",
    "Microsoft YaHei UI", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC",
    "SimHei", "DengXian", "WenQuanYi Micro Hei", "Arial Unicode MS"
  ];

  var activeFonts = null;
  var HOST = null; // set by run(figma); helpers use it so exported run() also works under the Node mock

  function errText(e) { return e && e.message ? String(e.message) : String(e); }
  function rgb(hex) {
    var h = String(hex).replace("#", "");
    return { r: parseInt(h.slice(0, 2), 16) / 255, g: parseInt(h.slice(2, 4), 16) / 255, b: parseInt(h.slice(4, 6), 16) / 255 };
  }
  function solid(hex, opacity) {
    var p = { type: "SOLID", color: rgb(hex) };
    if (opacity !== undefined) p.opacity = opacity;
    return p;
  }
  function gridColor(hex, alpha) {
    var c = rgb(hex); c.a = alpha; return c;
  }
  function round(v, digits) { var m = Math.pow(10, digits || 3); return Math.round(v * m) / m; }

  function buildLayoutGrids(def) {
    // COLUMNS: STRETCH ignores sectionSize; only count, gutterSize and offset are read.
    // ROWS: MIN uses count rows of sectionSize (baseline) and an offset from the frame top.
    return [
      {
        pattern: "COLUMNS", alignment: "STRETCH", count: def.columns, gutterSize: def.gutterPx,
        offset: def.offsetLeftPx, visible: true, color: gridColor("#2F6F5E", 0.16)
      },
      {
        pattern: "ROWS", alignment: "MIN", count: def.baselineRows, gutterSize: 0,
        sectionSize: def.baselinePx, offset: def.offsetTopPx, visible: true,
        color: gridColor("#B08968", 0.14)
      }
    ];
  }

  function chooseInter(available) {
    var hits = available.filter(function (f) { return f.fontName && f.fontName.family === "Inter"; });
    var reg = hits.find(function (f) { return f.fontName.style === "Regular"; });
    return reg ? reg.fontName : { family: "Inter", style: "Regular" };
  }

  async function chooseFonts(figma, notes) {
    var available = [];
    try { available = await figma.listAvailableFontsAsync(); } catch (e) { notes.push("listAvailableFontsAsync: " + errText(e)); }
    for (var i = 0; i < FONT_CANDIDATES.length; i += 1) {
      var family = FONT_CANDIDATES[i];
      var hits = available.filter(function (f) { return f.fontName && f.fontName.family === family; });
      if (!hits.length) continue;
      var styles = hits.map(function (f) { return f.fontName.style; });
      var norm = function (s) { return String(s).toLowerCase().replace(/[\s_-]/g, ""); };
      var regularStyle = styles.find(function (s) { return norm(s) === "regular"; }) || styles.find(function (s) { return norm(s) === "normal" || norm(s) === "book"; }) || styles[0];
      var boldStyle = styles.find(function (s) { return norm(s) === "bold"; }) || styles.find(function (s) { return norm(s) === "semibold" || norm(s) === "demibold"; }) || styles.find(function (s) { return norm(s) === "medium"; }) || regularStyle;
      var regular = { family: family, style: regularStyle };
      var bold = { family: family, style: boldStyle };
      try {
        await figma.loadFontAsync(regular);
        if (bold.style !== regular.style) {
          try { await figma.loadFontAsync(bold); } catch (e) { bold = regular; notes.push("bold font fallback " + family + ": " + errText(e)); }
        }
        notes.push("CJK font loaded: " + family + " / " + regularStyle + " (bold: " + bold.style + ")");
        return { regular: regular, bold: bold, cjk: true, family: family };
      } catch (e) { notes.push("font load failed " + family + "/" + regularStyle + ": " + errText(e)); }
    }
    var inter = chooseInter(available);
    try { await figma.loadFontAsync(inter); } catch (e) { notes.push("Inter load failed: " + errText(e)); }
    notes.push("WARNING: no CJK font from candidates was available; spec text falls back to " + inter.family + ".");
    return { regular: inter, bold: inter, cjk: false, family: inter.family };
  }

  async function ensurePage(figma) {
    await figma.loadAllPagesAsync();
    var pages = figma.root.children.filter(function (n) { return n.type === "PAGE"; });
    var page = pages.find(function (p) { return p.name === DATA.pageName; });
    if (!page) { page = figma.createPage(); page.name = DATA.pageName; }
    if (typeof figma.setCurrentPageAsync === "function") await figma.setCurrentPageAsync(page);
    else figma.currentPage = page;
    return page;
  }

  async function ensureStyles(figma, notes) {
    if (typeof figma.createGridStyle !== "function") throw new Error("当前 Figma 运行时不支持 createGridStyle（请升级 Figma Desktop）");
    if (typeof figma.getLocalGridStylesAsync !== "function") throw new Error("当前 Figma 运行时不支持 getLocalGridStylesAsync");
    var existing = await figma.getLocalGridStylesAsync();
    var chosenByName = {};
    var dupes = [];
    existing.forEach(function (s) {
      var ours = DATA.styles.some(function (d) { return d.name === s.name; });
      if (!ours) return; // never touch unrelated local styles
      if (!chosenByName[s.name]) chosenByName[s.name] = s; else dupes.push(s);
    });
    var styles = [];
    for (var i = 0; i < DATA.styles.length; i += 1) {
      var def = DATA.styles[i];
      var style = chosenByName[def.name];
      if (!style) { style = figma.createGridStyle(); style.name = def.name; notes.push("created grid style " + def.name); }
      else notes.push("reused grid style " + def.name);
      style.layoutGrids = buildLayoutGrids(def);
      try { style.setPluginData(MARK, JSON.stringify({ schema: DATA.schema, sourceId: def.sourceId, kind: "layout-grid-style" })); } catch (e) { /* optional metadata */ }
      styles.push(style);
    }
    dupes.forEach(function (s) { try { s.remove(); notes.push("removed duplicate grid style " + s.name); } catch (e) { notes.push("duplicate style not removed: " + errText(e)); } });
    return styles;
  }

  function rectFrame(frame, x, y, w, h, fill, opacity) {
    var r = HOST.createRectangle();
    frame.appendChild(r);
    r.name = "rule";
    r.x = x; r.y = y; r.resize(w, h);
    r.fills = [solid(fill, opacity)];
    r.strokes = [];
    return r;
  }

  function addText(frame, o) {
    var t = HOST.createText();
    frame.appendChild(t);
    t.fontName = o.font || activeFonts.regular;
    t.fontSize = o.size || 11;
    if (o.lineHeight) t.lineHeight = { unit: "PIXELS", value: o.lineHeight };
    if (o.letterSpacing) t.letterSpacing = { unit: "PIXELS", value: o.letterSpacing };
    t.fills = [solid(o.color || COLORS.ink, o.opacity)];
    t.textAlignVertical = "TOP";
    t.characters = String(o.text);
    if (o.width !== undefined && o.width !== null) {
      t.textAutoResize = "NONE";
      t.textAlignHorizontal = o.align || "LEFT";
      t.resize(o.width, o.height || Math.ceil((o.size || 11) * 1.6));
    } else if (o.align) {
      t.textAlignHorizontal = o.align;
    }
    t.x = o.x || 0; t.y = o.y || 0;
    return t;
  }

  function addSection(frame, y, num, title, note) {
    rectFrame(frame, DATA.spec.margin, y + 2, 4, 18, COLORS.accent);
    addText(frame, {
      x: DATA.spec.margin + 14, y: y - 1, size: 15.5, font: activeFonts.bold, color: COLORS.accent,
      text: num + "  " + title, letterSpacing: 0.2
    });
    if (note) addText(frame, {
      x: DATA.spec.width - DATA.spec.margin - 560, y: y + 3, size: 9.2, color: COLORS.muted,
      text: note, align: "RIGHT", width: 560, height: 16
    });
  }

  function addTable(frame, x, y, widths, headers, rows, rowHeight, cellSize) {
    var total = widths.reduce(function (a, b) { return a + b; }, 0);
    var headerHeight = 29;
    rectFrame(frame, x, y, total, headerHeight, COLORS.header);
    var cx = x;
    for (var h = 0; h < headers.length; h += 1) {
      addText(frame, { x: cx + 12, y: y + 8, size: 9.3, font: activeFonts.bold, color: COLORS.white, text: headers[h], width: widths[h] - 18, height: 15 });
      cx += widths[h];
    }
    for (var r = 0; r < rows.length; r += 1) {
      var ry = y + headerHeight + r * rowHeight;
      rectFrame(frame, x, ry, total, rowHeight, r % 2 === 0 ? COLORS.rowBase : COLORS.rowAlt);
      var colX = x;
      for (var c = 0; c < widths.length; c += 1) {
        addText(frame, {
          x: colX + 12, y: ry + (rowHeight - 14) / 2 - 1, size: cellSize || 10.2,
          font: c === 0 ? activeFonts.bold : activeFonts.regular,
          color: c === 0 ? COLORS.accentDark : COLORS.ink,
          text: rows[r][c], width: widths[c] - 18, height: Math.max(16, rowHeight - 8)
        });
        colX += widths[c];
      }
    }
    return y + headerHeight + rows.length * rowHeight;
  }

  function beginSpecFrame(figma, page, idx, tag, title, enTitle) {
    var meta = DATA.spec.frames[idx];
    var f = figma.createFrame();
    page.appendChild(f);
    f.name = meta.name;
    f.resize(DATA.spec.width, DATA.spec.height);
    f.x = idx * DATA.spec.stepX; f.y = 0;
    f.fills = [solid(COLORS.paper)];
    f.strokes = [];
    f.clipsContent = true;
    try { f.setPluginData(MARK, JSON.stringify({ schema: DATA.schema, kind: "spec", pageIndex: idx + 1 })); } catch (e) { /* optional */ }
    var M = DATA.spec.margin;
    var W = DATA.spec.width;
    var H = DATA.spec.height;
    rectFrame(f, 0, 0, W, 6, COLORS.accent);
    addText(f, { x: M, y: 34, size: 9.2, font: activeFonts.bold, color: COLORS.accent, letterSpacing: 1.1, text: "NEXUS SPACE  /  品牌规范 BRAND SYSTEM  ·  08" });
    addText(f, { x: M, y: 54, size: 31, font: activeFonts.bold, color: COLORS.ink, text: title });
    addText(f, { x: M, y: 102, size: 10.6, color: COLORS.muted, letterSpacing: 0.5, text: enTitle });
    addText(f, { x: W - M - 180, y: 42, width: 180, height: 18, align: "RIGHT", size: 10, font: activeFonts.bold, color: COLORS.accent, text: "规范页 0" + (idx + 1) + " / 03" });
    rectFrame(f, M, 124, W - 2 * M, 1.2, COLORS.accent, 0.65);
    rectFrame(f, M, H - 52, W - 2 * M, 1, COLORS.line);
    addText(f, {
      x: M, y: H - 43, size: 8.4, color: COLORS.muted, width: W - 2 * M - 150, height: 14,
      text: "NEXUS SPACE 品牌规范 · 08 版式网格 · 数据源 styles/layout-grids.json 与 spacing/spacing-system.csv · 示范品牌、人物与场景均为虚构"
    });
    addText(f, { x: W - M - 130, y: H - 43, size: 8.4, font: activeFonts.bold, color: COLORS.accent, align: "RIGHT", width: 130, height: 14, text: "08 版式网格   " + ("0" + (idx + 1)).slice(-2) });
    return f;
  }

  function callout(frame, x, y, w, h, title, lines) {
    var r = HOST.createRectangle();
    frame.appendChild(r);
    r.name = "note-background";
    r.x = x; r.y = y; r.resize(w, h);
    r.fills = [solid(COLORS.accentSoft)];
    r.strokes = [];
    r.cornerRadius = 5;
    addText(frame, { x: x + 18, y: y + 12, size: 10.5, font: activeFonts.bold, color: COLORS.accentDark, text: title });
    for (var i = 0; i < lines.length; i += 1) addText(frame, {
      x: x + 18, y: y + 34 + i * 17.5, size: 10.1, color: COLORS.ink, width: w - 36, height: 16, text: lines[i]
    });
  }

  function buildSpecOne(figma, page, styles) {
    var f = beginSpecFrame(figma, page, 0, "overview", "版式网格规范", "Layout Grid Specification  ·  数字端与印刷端共 8 套版式网格");
    var M = DATA.spec.margin;
    var W = DATA.spec.width;
    var full = W - 2 * M;
    var digital = DATA.styles.filter(function (s) { return s.surface === "digital"; });
    var print = DATA.styles.filter(function (s) { return s.surface === "print"; });
    addSection(f, 146, "01", "数字端网格 · " + digital.length + " 套", "单位 px · 画板 = 网格画布");
    var wd = [280, 118, 54, 64, 86, 144, 96, 72, full - 914];
    var rowsD = digital.map(function (s) {
      return [s.name, s.frameW + " × " + s.frameH, String(s.columns), String(s.gutterPx), s.marginTextPx, s.contentW + " × " + s.contentH, s.columnWidthPx, String(s.baselinePx), String(s.baselineRows)];
    });
    var y = addTable(f, M, 180, wd, ["样式名", "画板 px", "栏数", "栏距", "四周边距", "版心 px", "栏宽", "基线 px", "行数"], rowsD, 31, 10.2);
    addSection(f, y + 24, "02", "印刷端网格 · " + print.length + " 套", "单位 mm · 画板 = 成品 + 2×出血");
    var wp = [286, 112, 64, 72, 160, 130, 56, 70, full - 950];
    var rowsP = print.map(function (s) {
      return [s.name, s.trimW + " × " + s.trimH, String(s.bleed), String(s.safe), s.marginTextMm, s.contentW + " × " + s.contentH, String(s.columns), String(s.gutter), String(s.baseline)];
    });
    var end = addTable(f, M, y + 58, wp, ["样式名", "成品 mm", "出血", "安全区", "页边距 mm", "版心 mm", "栏数", "栏距 mm", "基线 mm"], rowsP, 31, 10.2);
    callout(f, M, end + 24, full, 104, "换算与约束", [
      "·  1 mm = 3.779527559 px（96 dpi）；印刷画板 px =（成品 + 2×出血）mm × 3.779527559。",
      "·  栏网格从「出血 + 页边距」起算；ROWS 网格从版心顶线起算，每行高 = 基线，行数 = 版心高 ÷ 基线。",
      "·  Figma 的 COLUMNS 采用 STRETCH，读取栏数、栏距与 offset；ROWS 采用 MIN，读取基线行高、行数与 offset。"
    ]);
    return f;
  }

  function buildSpecTwo(figma, page, styles) {
    var f = beginSpecFrame(figma, page, 1, "print-rules", "印刷网格标注与标志规则", "Print Grid Systems  ·  Trim, Bleed, Safe Area, Type Area and Logo Rules");
    var M = DATA.spec.margin;
    var W = DATA.spec.width;
    var full = W - 2 * M;
    var print = DATA.styles.filter(function (s) { return s.surface === "print"; });
    addSection(f, 146, "01", "印刷标注 · mm", "成品 ≠ 画板：画板含出血；安全区自成品边向内计算");
    var wp = [310, 150, 96, 106, 184, full - 846];
    var rowsP = print.map(function (s) {
      return [s.name, s.trimW + " × " + s.trimH, String(s.bleed), String(s.safe), s.marginTextMm, s.contentW + " × " + s.contentH];
    });
    var end = addTable(f, M, 180, wp, ["样式名", "成品 mm", "出血 mm", "安全区 mm", "页边距 mm", "版心 mm"], rowsP, 32, 10.6);
    addSection(f, end + 24, "02", "标志规则与基线 · 5 套印刷模板", "标志规则取自 layout-grids.json 的 logo_rule");
    var y0 = end + 58;
    for (var i = 0; i < print.length; i += 1) {
      var s = print[i];
      var ry = y0 + i * 44;
      rectFrame(f, M, ry, full, 44, i % 2 === 0 ? COLORS.rowBase : COLORS.rowAlt);
      var logo = DATA.logoRules[s.sourceId] || "";
      addText(f, { x: M + 14, y: ry + 6, size: 10.8, font: activeFonts.bold, color: COLORS.accentDark, text: s.name });
      addText(f, { x: M + 14, y: ry + 24, size: 10.1, color: COLORS.muted, text: logo, width: full - 28, height: 16 });
      addText(f, { x: W - M - 228, y: ry + 7, width: 214, height: 16, align: "RIGHT", size: 9.6, font: activeFonts.bold, color: COLORS.accent, text: "基线 " + s.baseline + " mm · " + s.baselineRows + " 行" });
    }
    callout(f, M, y0 + print.length * 44 + 14, full, 54, "标注口径", [
      "页边距是成品边到版心的距离；安全区是成品边向内缩进的距离；出血位于成品外侧，印刷画板包含四周出血。"
    ]);
    return f;
  }

  function buildSpecThree(figma, page, styles) {
    var f = beginSpecFrame(figma, page, 2, "spacing-mapping", "间距体系与 Figma 映射", "Spacing Scale and Layout Grid Mapping  ·  8 级间距刻度与 8 套网格的运行时参数");
    var M = DATA.spec.margin;
    var W = DATA.spec.width;
    var full = W - 2 * M;
    addSection(f, 146, "01", "间距体系 · 8 级刻度（4–64 px）", "数字端以 px 为准；rem 按 16 px 根字号；mm 为 96 dpi 近似值");
    var ws = [92, 56, 64, 90, 360, full - 662];
    var rowsS = DATA.spacing.map(function (r) { return [r.token, String(r.px), String(r.rem), String(r.mm), r.usage, r.avoid]; });
    var end = addTable(f, M, 180, ws, ["记号", "px", "rem", "mm ≈", "典型用途", "避免用于"], rowsS, 30, 10.1);
    addSection(f, end + 22, "02", "Figma 映射与画板换算", "8 个 Layout Grid 样式 · 由插件写入真实样式并绑定到示范 frame");
    var wm = [300, 150, 188, 154, full - 792];
    var rowsM = DATA.styles.map(function (s) {
      return [s.name, s.columns + " 栏 × " + s.baselineRows + " 行", s.frameW.toFixed(3) + " × " + s.frameH.toFixed(3), s.gutterPxLabel + " / " + s.baselinePxLabel, s.surface === "digital" ? "数字端原值 px" : (s.trimW + "×" + s.trimH + " mm 含 " + s.bleed + " mm 出血")];
    });
    addTable(f, M, end + 54, wm, ["样式名", "Figma 网格", "画板 px", "栏距 / 基线 px", "换算依据"], rowsM, 24, 9.3);
    return f;
  }

  async function preferCjkInSvg(figma, node, fonts, notes, layoutId) {
    if (!fonts.cjk) return;
    var texts = [];
    try { texts = node.findAll(function (n) { return n.type === "TEXT"; }); } catch (e) { notes.push("findAll TEXT failed for " + layoutId + ": " + errText(e)); return; }
    if (!texts.length) { notes.push(layoutId + ": SVG text imported as outlines (no TEXT layers)"); return; }
    var changed = 0;
    for (var i = 0; i < texts.length; i += 1) {
      var t = texts[i];
      try {
        var styleName = t.fontName && t.fontName.style ? t.fontName.style : "";
        var useBold = /bold|semi|black|heavy/i.test(styleName);
        t.fontName = useBold ? fonts.bold : fonts.regular;
        changed += 1;
      } catch (e) { notes.push(layoutId + ": TEXT font override skipped: " + errText(e)); }
    }
    notes.push(layoutId + ": overridden TEXT nodes = " + changed);
  }

  async function buildDemoFrame(figma, page, layout, def, style, fonts, notes) {
    var frame = figma.createFrame();
    page.appendChild(frame);
    frame.name = layout.demoName;
    frame.resize(def.frameW, def.frameH);
    frame.x = layout.x; frame.y = layout.y;
    frame.fills = [solid(def.surface === "print" ? "#FFFFFF" : COLORS.white)];
    frame.strokes = [];
    frame.clipsContent = true;
    try { frame.setPluginData(MARK, JSON.stringify({ schema: DATA.schema, kind: "demo", layoutId: layout.id, styleName: def.name, sourceId: def.sourceId })); } catch (e) { /* optional */ }
    var imported = figma.createNodeFromSvg(layout.svg);
    frame.appendChild(imported);
    if (Math.abs(imported.width - def.frameW) > 0.001) {
      var scale = def.frameW / imported.width;
      imported.rescale(scale);
      notes.push(layout.id + ": rescaled SVG by " + round(scale, 6));
    }
    imported.resize(def.frameW, def.frameH);
    imported.x = 0; imported.y = 0;
    imported.clipsContent = true;
    imported.name = "SVG 原稿 · " + layout.sourceTitle;
    await preferCjkInSvg(figma, imported, fonts, notes, layout.id);
    if (typeof frame.setGridStyleIdAsync !== "function") throw new Error("当前 Figma 运行时不支持 FrameNode.setGridStyleIdAsync（需要 dynamic-page API）");
    await frame.setGridStyleIdAsync(style.id);
    if (frame.gridStyleId !== style.id) throw new Error("样式绑定校验失败：" + layout.id + " → " + def.name);
    return frame;
  }

  async function run(figma) {
    var notes = [];
    if (!figma || typeof figma !== "object") throw new Error("Figma API 不可用");
    HOST = figma;
    activeFonts = await chooseFonts(figma, notes);
    var page = await ensurePage(figma);
    // The page named DATA.pageName is owned by this plugin. Clearing it makes reruns rebuild
    // the exact same 8 demo frames + 3 spec frames instead of stacking duplicates.
    var removed = [];
    page.children.slice().forEach(function (child) { removed.push(child.name); child.remove(); });
    if (removed.length) notes.push("removed previous managed page children: " + removed.length);
    var styles = await ensureStyles(figma, notes);
    var styleById = {}; DATA.styles.forEach(function (def, i) { styleById[def.sourceId] = styles[i]; });
    var specFrames = [];
    specFrames.push(buildSpecOne(figma, page, styles));
    specFrames.push(buildSpecTwo(figma, page, styles));
    specFrames.push(buildSpecThree(figma, page, styles));
    var demoFrames = [];
    for (var i = 0; i < DATA.layouts.length; i += 1) {
      var layout = DATA.layouts[i];
      var def = DATA.styles.find(function (s) { return s.sourceId === layout.style; });
      if (!def) throw new Error("layout references unknown style: " + layout.style);
      demoFrames.push(await buildDemoFrame(figma, page, layout, def, styleById[def.sourceId], activeFonts, notes));
    }
    var report = {
      schema: DATA.schema,
      order: DATA.order,
      page: page.name,
      pageId: page.id,
      styledIds: styles.map(function (s) { return s.id; }),
      styles: DATA.styles.map(function (def, i) { return { name: def.name, id: styles[i].id, sourceId: def.sourceId, surface: def.surface }; }),
      specFrames: specFrames.map(function (f) { return { id: f.id, name: f.name, width: f.width, height: f.height }; }),
      demoFrames: demoFrames.map(function (f, i) { return { id: f.id, name: f.name, width: f.width, height: f.height, styleName: DATA.styles.find(function (d) { return d.sourceId === DATA.layouts[i].style; }).name, gridStyleId: f.gridStyleId }; }),
      fonts: activeFonts.family, notes: notes
    };
    try { page.setPluginData(REPORT_KEY, JSON.stringify(report)); } catch (e) { notes.push("report pluginData failed: " + errText(e)); }
    try { if (figma.viewport && typeof figma.viewport.scrollAndZoomIntoView === "function") figma.viewport.scrollAndZoomIntoView(specFrames.concat(demoFrames)); } catch (e) { /* viewport is cosmetic */ }
    return report;
  }

  function runInFigma(figma) {
    return run(figma).then(function (report) {
      var msg = "2726 完成：8 个 Layout Grid 样式 · 8 张示范版面 · 3 张规范页 · 页面「" + report.page + "」";
      try { figma.notify(msg, { timeout: 8000 }); } catch (e) { /* toast optional */ }
      figma.closePlugin(msg);
      return report;
    }).catch(function (e) {
      var msg = "2726 插件失败：" + errText(e);
      try { figma.notify(msg, { error: true, timeout: 15000 }); } catch (ignore) { /* toast optional */ }
      try { figma.closePlugin(msg); } catch (ignore2) { /* host will close */ }
      return { error: msg };
    });
  }

  var api = { DATA: DATA, buildLayoutGrids: buildLayoutGrids, run: run, runInFigma: runInFigma, chooseFonts: chooseFonts };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  else if (typeof figma !== "undefined" && figma) { runInFigma(figma); }
})();
