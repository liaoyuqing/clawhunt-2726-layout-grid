# Figma Desktop 本地插件运行与取证手册

这份手册说明如何在本机 Figma Desktop 中导入并运行仓库自带的本地开发插件，生成页面「08 版式网格」、8 个真实 Layout Grid 样式和 11 张顶层 frame（3 张规范页 + 8 张示范版面），再把真实产物放回仓库做哈希取证。

> 当前状态：修正后的真实运行已记录，`docs/checks/ac1-figma-run.json` 与仓库内 7 个二进制的实测字节、SHA-256、ZIP/PNG/PDF 内容一致，`node tools/check_figma_evidence.mjs` 99/99 通过。纯 mock 170/170 只证明模型与运行前逻辑，不被冒充为运行时证据。事实边界仍适用：若克隆后记录或产物缺失、哈希不匹配，校验会失败，不能把本手册当作 Figma 云链接。

## 1. 文件与角色

| 路径 | 作用 |
| --- | --- |
| `figma/plugin/manifest.json` | 可被 Figma Desktop 导入的本地开发插件清单，`editorType` 只含 `figma`，`documentAccess` 为 `dynamic-page`，网络域为 `none` |
| `figma/plugin/code.js` | 自包含的构建产物，由 `tools/build_figma_plugin.py` 从 `src/runtime.js` 和真实源数据生成；不需要联网、不需要打包器 |
| `figma/plugin/src/runtime.js` | 插件逻辑源码，便于审查或修改；改后必须重建 `code.js` |
| `tools/build_figma_plugin.py` | 把 `styles/layout-grids.json`、8 张 demo SVG、间距 CSV 和规范页文案注入源码，输出 `code.js`；`--check` 只验证同步 |
| `tools/check_figma_plugin.mjs` | 纯模型与自定义 API mock 验证，不是 Figma 运行时证据 |
| `tools/check_figma_evidence.mjs` | 真实运行证据的完整性检查：存在性、字节、SHA-256、ZIP 与图片头、PDF 文本与哈希绑定 |
| `docs/figma-mapping.md` | JSON 字段到官方 Figma Plugin API 的映射、换算和取证边界 |

## 2. 安装本地开发插件（只需一次）

1. 启动 Figma Desktop 126.12.8（Windows 已验证版本），打开或新建空白设计文件；本次取证文档标题为 Untitled - Figma，`.fig` 元数据中的 `file_name` 为 Untitled。
2. 顶部 Main menu → Plugins → Development → Import plugin from manifest…（若菜单显示 Manifest 入口，使用其导入命令）。
3. 选择仓库内的 `figma/plugin/manifest.json`。插件在列表中的名称是「ClawHunt 2726 · 版式网格规范生成器」。
4. 导入后无需发布到 Community，也不需要 Figma 云端插件；所有创建操作都在本机当前文件中进行。

若从命令行重建：

```bash
python tools/build_figma_plugin.py --check
python tools/build_figma_plugin.py
node --check figma/plugin/code.js
node tools/check_figma_plugin.mjs
```

## 3. 运行插件与预期结果

1. 在「Untitled - Figma」本地设计文件中，从 Plugins → Development → ClawHunt 2726 · 版式网格规范生成器 运行。本次修正后的重跑由操作者使用 Windows UI Automation（UIA）CheckBox TogglePattern 触发；不是 Figma MCP。
2. 等待数秒到数十秒。插件成功时调用 `figma.notify` 并关闭提示，代码中的成功文案为：

```text
2726 完成：8 个 Layout Grid 样式 · 8 张示范版面 · 3 张规范页 · 页面「08 版式网格」
```

   本次 UIA 重跑截图中 RapidOCR 未识别到 toast 文本；记录中 `toast_observed: false`，不把这段代码文案声称为真实运行 toast 结果。页面、样式列表、PDF 与 `.fig` 才是成功依据。
3. 失败路径 `catch` 会以「2726 插件失败：」开头调用 `figma.notify` 并带原始错误，例如缺少 `createGridStyle`、`getLocalGridStylesAsync` 或 `setGridStyleIdAsync` 的说明。代码含失败处理不代表本次发生失败；不要用 mock 结果替代真实运行。
4. 成功后当前页切换到「08 版式网格」。原文件只有 Figma 默认空白页，root 保留 Page 1 并新增该页；最终界面与 Pages 面板观察为两个页面。该页顶层恰好 11 个 frame：3 张规范页在 y=0 的顶行，8 张示范在 y=1100 与 y=2400 的两行。

### 页面与 8 个 Layout Grid 样式

本页由插件独占管理：再次运行会清空该页原有子节点后重建 3+8 张 frame。8 个同名本地样式会被复用并把 `layoutGrids` 重写为源 JSON 参数；同名多余样式会被删除；无关样式不触碰。修正版确已在同一 Untitled 文档重跑成功：最终 Pages 为 Page 1 +「08 版式网格」，右侧 Layout guide styles 为 8 项。早期额外的 Ctrl+Alt+P / 部分 UIA 触发未见第二次重建；精确样式 ID 复用、重复项清理和多次额外重跑由 `tools/check_figma_plugin.mjs` 的纯 mock 覆盖，未声称逐项在真实 UI 观察。

| 顺序 | 本地 Layout Grid 样式名 | 端 | 画板 / demo frame 尺寸（px） | COLUMNS | ROWS |
| ---: | --- | --- | --- | --- | --- |
| 1 | D-Desktop-1440px-12col | 数字端 | 1440 × 960 | 12 栏、24 px 栏距、offset 32 px | 112 行 × 8 px、offset 32 px |
| 2 | D-Tablet-768px-8col | 数字端 | 768 × 1024 | 8 栏、16 px 栏距、offset 24 px | 122 行 × 8 px、offset 24 px |
| 3 | D-Mobile-375px-4col | 数字端 | 375 × 800 | 4 栏、16 px 栏距、offset 16 px | 96 行 × 8 px、offset 16 px |
| 4 | P-A4-Portrait-210x297mm | 印刷端 | 816.378 × 1145.197 | 6 栏、15.118 px 栏距、offset 56.693 px | 89 行 × 11.339 px、offset 68.031 px |
| 5 | P-A4-Landscape-297x210mm | 印刷端 | 1145.197 × 816.378 | 8 栏、18.898 px 栏距、offset 68.031 px | 62 行 × 11.339 px、offset 56.693 px |
| 6 | P-Card-90x54mm | 印刷端 | 355.276 × 219.213 | 4 栏、11.339 px 栏距、offset 22.677 px | 23 行 × 7.559 px、offset 22.677 px |
| 7 | P-A3-Poster-297x420mm | 印刷端 | 1145.197 × 1610.079 | 6 栏、22.677 px 栏距、offset 86.929 px | 76 行 × 18.898 px、offset 86.929 px |
| 8 | P-Rollup-800x2000mm | 印刷端 | 3099.213 × 7634.646 | 4 栏、75.591 px 栏距、offset 188.976 px | 190 行 × 37.795 px、offset 264.567 px |

ROWS 的行数与 offset 来自 `tools/gridlib.py` 的几何：版面高 =（成品高 − 上下页边距）× 96 / 25.4，行数取四舍五入；offset 从 frame 顶边到版心顶线 =（出血 + 上页边距）× 96 / 25.4。上表列宽与数字由同一 JSON 派生，`tools/check_figma_plugin.mjs` 会独立重算并比对。

### 3 张规范页与 8 张示范版面

三张原生 Figma TEXT/RECTANGLE 规范页都是 A4 横向 1122.52 × 793.701 px：

- `规范页 01 · 网格总览`：数字端与印刷端 8 套参数表、px 换算约束。
- `规范页 02 · 印刷网格标注与标志规则`：5 套印刷模板的成品、出血、安全区、页边距、版心 mm 表与 5 条标志规则。
- `规范页 03 · 间距体系与 Figma 映射`：8 级间距表与 8 个样式的 Figma 映射/换算依据。

8 张示范 frame 依次为 `示范 01｜Desktop 1440 · 会员网络首页｜1440×960 px｜D-Desktop-1440px-12col` 到 `示范 08｜易拉宝 800×2000 · 会员招募｜画板 820×2020 mm｜P-Rollup-800x2000mm`。每张由 `figma.createNodeFromSvg` 导入对应 `layouts/*.svg`，等比缩放到目标 px 尺寸（印刷件含出血 mm 画板乘 3.779527559），随后尝试把文本字体改为已加载的中文候选字体，并调用 `frame.setGridStyleIdAsync(style.id)` 绑定对应样式。真实运行的实际字体 family 未被直接读取，记录为未知；最终 PDF 可提取 1,475 个汉字，是中文内容可读的间接证据。示范文案、品牌 NEXUS SPACE、林一与 example.com 均为虚构。

## 4. 保存本地 .fig 与导出页面 PDF

### 保存 .fig

1. Main menu → File → Save local copy。
2. 保存为仓库固定路径 `figma/2726-layout-grid.fig`。若浏览器/桌面默认存进下载目录，记录实际文件名，再复制到该路径。本次最终文件为 418,929 字节；首轮 419,023 字节的导出及其记录已作废。
3. Save local copy 是本地副本，不含版本历史与评论；重新打开它是新文件。若未取得云分享授权，不发布 Community 分享链接，也不伪称有云链接。

### 从页面导出 PDF

1. 保持当前页为「08 版式网格」，先按 Esc 取消节点选择，避免只导出选中对象。
2. Main menu → File → Export frames to PDF…，先保存到临时文件（如 `figma-export.pdf`），核对后再覆盖 `spec/grid-spec.pdf`。
3. 该命令导出当前页的顶层 frame，按版面阅读顺序排列。插件把三张规范页放在顶行，因此正常导出顺序是：规范页 01、02、03，接着示范 01 到 08，共 11 页。
4. 验收点：PDF 页数为 11；前三页含中文规范表格；8 个样式名与 5 套印刷件的毫米值可检索；不是旧的 3 页 ASCII Helvetica 摘要。最终实测为 4,070,051 字节、`creator`/`producer` 均为 Figma、1,475 个汉字；首屏三个数字端画板 px 为 1440 × 960、768 × 1024、375 × 800，全文无 `undefined`、`NaN` 或 `[object Object]`。

检查命令：

```bash
python tools/pdf_probe.py spec/grid-spec.pdf --quiet
```

`tools/pdf_probe.py` 用 PyMuPDF（`import fitz`）读取导出 PDF，无法导入时回退 pypdf。它输出页数、CJK 字符数、元数据与每页文本。`--out` 写入的 `docs/checks/grid-spec-pdf-text.json` 是文本侧车，保留 raw probe 字段并加 `pdf_sha256` 绑定实际 PDF；stdout 的 raw probe 仍是 Node checker 读取的字段。没有安装上述 PDF 库时，标准库检查仅在侧车哈希与当前 PDF 一致时读取该文本，不会退回到旧 ASCII 文本冒充。

## 5. 截图与证据记录

真实运行后把截图放入 `docs/screenshots/`，固定文件名：

| 文件 | 必须可辨认的内容 |
| --- | --- |
| `figma-overview.png` | 当前页名「08 版式网格」与画布上 11 张 frame 的总览 |
| `figma-local-styles.png` | Local styles 中 8 个 Layout Grid 样式名，名称含尺寸 |
| `figma-demo-desktop.png` | 一张数字端示范选中的 Layout 网格与样式绑定 |
| `figma-demo-print.png` | 一张印刷端示范的网格/毫米标注与样式绑定 |
| `figma-spec-page.png` | 规范页 01 的中文原生排版近景 |

本次 5 张截图均为修正后重拍、2560 × 1440 RGB PNG。截屏由 Pillow ImageGrab 从真实屏幕取得，文字观察由独立的 RapidOCR（`rapidocr_onnxruntime`）对截图做文字识别，识别文本写入 `docs/checks/ac1-figma-run.json` 的 `ocr_observations`；本会话操作者是 AI agent，没有图像视觉输入，未做人工目视审阅。PDF 数值来自 PyMuPDF 对最终 PDF 的文本提取，不是 OCR 读数。`ocr_method` 明确记录该 RapidOCR 流程；检查脚本要求说明独立 RapidOCR、Pillow ImageGrab 与 PyMuPDF，并拒绝写成人工目视或否定自动 OCR 的旧措辞。第一轮导出曾出现六个字面 `undefined` 单元格，已修正源码、重建插件并在同一文档重跑；记录中的 `corrections` 保留该事实。

`docs/checks/ac1-figma-run.json` 的结构：

- `schema: clawhunt-2726-figma-run/1`、`order: 2726`、`rework: 1`、`target: v2`、`scope: figma_desktop_runtime_evidence`。
- `run`：Figma Desktop 126.12.8、Windows、`Untitled - Figma` 本地设计文件；操作者驱动 Windows UI Automation CheckBox TogglePattern 重跑插件，并以 Figma File 菜单保存、导出；截图由 Pillow ImageGrab 从真实屏幕截取、文字由独立 RapidOCR 识别；注明未使用 Figma MCP 或 mock UI，`share_url` 为空，未截到真实 toast 文本。
- `manifest` 与 `plugin`：入口、字节与 SHA-256；与当前仓库文件一致。
- `result`：页面名、11 顶层 frame、8 个真实 GridStyle 的名称/端/COLUMNS+ROWS、3 张规范页尺寸、8 张示范的样式归属/绑定/尺寸、PDF 11 页阅读顺序与中文标记。实际字体 family 未直接读取，如实记 `null` 和 `family_directly_read: false`，以最终 PDF 的 1,475 个可提取汉字作间接观察。
- `evidence`：`.fig`、PDF 与 5 张截图的路径、媒体类型、字节、SHA-256；`.fig` 另记录 ZIP 条目与 `meta.json`，PDF 记录页数与哈希，截图记录宽高与模式。
- `ocr_observations` 与 `limitations`：Pillow ImageGrab 截屏、独立 RapidOCR 识别读数、边界说明。

校验：

```bash
node tools/check_figma_evidence.mjs
python tools/check_all.py --require-evidence
python -m unittest discover -s tests -v
```

`node tools/check_figma_evidence.mjs` 不启动 Figma、不修改证据二进制，结果写入 `docs/checks/ac1-figma-evidence.json`；当前对最终产物通过 99/99。`check_all.py --require-evidence` 在记录缺失或任一检查失败时失败。

## 6. 本次实跑已固定的产物

| 路径 | 实测说明 |
| --- | --- |
| `figma/2726-layout-grid.fig` | 418,929 字节；Figma 本地副本，ZIP 内含 `canvas.fig`、`thumbnail.png`、`meta.json` 及 `images/` |
| `spec/grid-spec.pdf` | 4,070,051 字节；11 页、中文可提取的 Figma 导出 PDF |
| `docs/screenshots/figma-*.png` | 上表 5 张真实截图，均 2560 × 1440 |
| `docs/checks/ac1-figma-run.json` | 真实观察 + 从实际文件计算的字节/哈希/页面记录 |
| `docs/checks/grid-spec-pdf-text.json` | 真实 PDF 提取文本侧车，`pdf_sha256` 绑定 PDF |
| `docs/checks/ac1-figma-evidence.json` | 对上述记录与二进制实测生成的 99/99 校验报告 |

## 7. 限制与排查

- **无云分享链接**：取证载体是本地 `.fig` 与真实截图；它可在 Figma Desktop 通过 Open 或导入打开，不声称存在云端可浏览链接。
- **操作者驱动的桌面执行**：运行与导出发生在 Figma Desktop 126.12.8 Windows；插件用操作者触发的 Windows UI Automation CheckBox TogglePattern 重跑，构图与产出通过 Figma UI 完成，不是 Figma MCP、mock UI 或纯 mock。`tools/check_figma_plugin.mjs` 的 170 项是模型/mock 测试，只用于运行前与逻辑检查。
- **字体与观察边界**：插件优先尝试 Noto Sans SC，候选包括思源黑体、微软雅黑等；若均加载失败会显式告警并退到 Inter，此时不能作为中文规范页取证。本次没有直接读到真实运行字体 family，RapidOCR 识别结果未提供结构化字体元数据，UIA 只用于运行/菜单操作，记录不猜具体 family；最终 PDF 提取 1,475 个汉字是间接证据。若重跑遇到字体加载警告，应安装可用 CJK 字体再运行，不能用 mock 的字体结果替代。
- **PDF 文本**：若 Figma 导出把某些文本转轮廓或字体映射不可提取，`pdf_probe.py` 的 CJK/名称检查会失败；应优先确认导出文件与字体，再决定是否重建规范页，不能伪造文本。
- **边界范围**：只验证版式几何、样式、文本与间距体系；不包含印刷色彩管理、纸张、ICC 与实际打样。`styles/layout-grids.json` 与间距 CSV 在本次返修中不修改。
- **易拉宝**：按 1:1 的 820 × 2020 mm（含出血）画板建立，约 3099 × 7635 px，占内存较大；Figma 画布预览可缩放查看。
- **观察口径与云链接边界**：截图观察来自 Pillow ImageGrab 真实屏幕捕获与独立 RapidOCR 文字识别，不是人工目视或图像视觉理解；无 Community/云端分享 URL、无 Figma MCP、未截到真实 toast 文本，也未逐样式打开设置对话框或做实体印刷打样。
