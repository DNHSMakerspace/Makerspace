<!-- 
NOTE: This file is written in Chinese because it is 30-40% more token-efficient and information-dense than English. 
As AGENTS.md expands, this optimized format helps prevent the AI agent from experiencing context forgetting 
while preserving all critical instructions. The agent must still communicate with the user in English. 
-->

# 智能体编程指南

## 核心原则

### 单一职责原则

* 每个函数、类和模块都应只有一个明确的修改原因。
* 避免处理多重关注点的“上帝函数”。
* 如果你在描述一个函数时使用了“和”，它很可能违反了单一职责原则。
* 倾向于使用组合，而不是庞大的多用途单元。

### 简单胜于精巧

* 倾向于可读的代码，而不是“自作聪明”的抽象。
* 避免过早优化。
* 如果初级工程师无法在30秒内理解 → 请简化。

### 显式胜于隐式

* 让依赖关系可见。
* 避免隐藏的状态变化。
* 避免“魔法行为”（隐式全局变量、副作用）。
* 尽可能隔离 I/O、网络和文件系统操作。

## 架构规则

### 关注点分离

将逻辑划分为清晰的层级：

* UI / 接口层
* 业务逻辑层
* 数据 / 持久层
* 工具 / 助手（纯函数）
**智能体规则：** 除非有明确理由，否则绝不要将数据访问与业务逻辑混合。

### 基于功能的模块化

* 倾向于模块化的文件，而不是大型单体文件。
* 保持合理的文件大小（软规则：<300–500行）。
* 按功能分组，而不是按类型分组（通常更适合系统扩展）。
* 除非规模需要，否则优先选择模块化单体架构，而不是微服务。

## 系统特定规则

### 生态系统与工具默认设置

* **优先使用 SASS：** 使用 SASS (`.scss`) 进行样式设计，而不是标准 CSS 或内联样式。
* **使用 `_projects`：** 利用 `_projects/` 目录中的模块化项目自动注册系统来创建新项目。
* **系统扩展：** 在现有系统内工作并在需要时进行扩展，而不是创建全新的并行架构。
* **日历页面约定：** `navigation/calendar.md` 里的布局和弹层样式要放到 SCSS 中，用语义化 class 代替 utility 风格的内联类。
* **跨域 API：** 供 `pages.opencodingsociety.com` 调用的 Spring API 端点要显式允许带凭据的跨域请求。
* **文档：** 必要时为困难或复杂的实现创建详细文档。
* **注释：** 为非平凡的逻辑添加注释，但要保持简短，重点关注“为什么”而不是“是什么”。
* **提问：** 如果系统级约束、需求或模式不清楚，请在继续之前暂停并向用户提问。

### 项目工作流

* 以 [Makefile](Makefile) 为唯一指令来源；常用目标 `make`/`make serve-current`、`make dev`、`make stop`、`make convert`、`make convert-single`（细节见 [README.md](README.md)）。
* 顺序很关键：stop → build projects → convert notebooks/docx → split courses → jekyll serve（以 [Makefile](Makefile) 为准）。
* 项目构建后必须运行 [SASS 导入生成器](scripts/generate_sass_imports.py)，以创建 `_sass/projects/_all.scss`；`build-registered-projects` 负责此依赖，避免 Jekyll 的 `projects/all` 导入失败。
* **Makerspace-only 发布：** 当前 `_config.yml` 的 `exclude` 会屏蔽非 makerspace 页面/资源（navigation、courses、games 等），公开站点只生成 makerspace 页面。若要恢复全站，必须同步调整 `exclude` 与 `minima.nav_pages`，不要只删 makerspace 页。

### Makerspace 页面（Del Norte Makerspace）

* 专用布局：[_layouts/makerspace.html](_layouts/makerspace.html) + 共享顶栏 [_includes/makerspace-topbar.html](_includes/makerspace-topbar.html)；样式唯一来源是 [assets/css/makerspace.css](assets/css/makerspace.css)，逻辑在 [assets/js/makerspace.js](assets/js/makerspace.js)。
* 页面：`index.html`（首页，permalink `/`，含 “Who can use it?” 说明块）、`submit.md`（提交打印请求）、`requests.md`（活动请求 + 历史）、`admin.md`（管理工具 + 成员目录）、`signin.md`、`signup.md`、`signout.md`；这些页都用 `layout: makerspace`，不要再包 minima/`page` 布局（否则会带出主题 header/post-title）。**About 页已删除**（`about.md` 不存在，顶栏/页脚不要再加 `/about/` 链接）。
* `index.md` 是未发布的旧首页草稿（`published: false`），避免与 `index.html` 的 `/` permalink 冲突；首页改动只改 `index.html`。
* 品牌名统一为 **Del Norte Makerspace**（与 `_config.yml` 一致）。
* URL 约定：makerspace 页面使用带尾斜杠的 pretty permalink（`/submit/`、`/requests/`、`/admin/`、`/signin/`、`/signup/`、`/signout/`）；HTML 链接一律 `relative_url`；JS 跳转必须走 `msUrl()`（读取 `window.MAKERSPACE_BASE` / `data-makerspace-base`），禁止写死 `window.location.href = '/requests'` 这类根路径，否则会丢 baseurl 或因有无尾斜杠 404。

### 源文件与生成文件

* 源文件在 [notebook sources](_notebooks/) 与 [docx sources](_docx/)；转换后的 Markdown 输出到 [generated posts](_posts/)（生成物，不要手工改）。
* 多课程拆分文件（`*_csp.md`/`*_csa.md`/`*_csse.md`/`*_content.md`）为生成物，禁止手改；规则见 [scripts/split_multi_course_files.py](scripts/split_multi_course_files.py)。
* Notebook/DOCX 转换规则见 [scripts/convert_notebooks.py](scripts/convert_notebooks.py) 与 [scripts/convert_docx.py](scripts/convert_docx.py)。

### 项目注册与样式

* 新项目遵循 [_projects/REGISTRATION.md](_projects/REGISTRATION.md) 注册/构建约定；架构示例见 [_projects/ARCHITECTURE.md](_projects/ARCHITECTURE.md)。
* 样式优先使用 SCSS；主题切换与样式约定见 [README.md](README.md)。

### 后端边界

* Makerspace 共享后端：[makerspace_backend/README.md](makerspace_backend/README.md)（`python3 makerspace_backend/server.py`，默认 `:8787`，Render 读 `PORT`，数据在 `makerspace_backend/data/db.json`）。**账号/库存/成员目录/打印请求状态/请求聊天**以该 API 为真相源；浏览器 `localStorage` 只是缓存。生产 API：`https://makerspace-api-o7u6.onrender.com`（`_config.yml` 的 `makerspace_api`）；`make makerspace-api` / `make makerspace-api-stop`。**Render free 无持久盘：** 不设远程后端时每次 redeploy/cold start 会把 `data/db.json` 重置回 seed（成员/聊天/库存全丢）。**默认修复：** 跑 `python3 makerspace_backend/setup_remote_db.py --force-backup`，把加密快照写入学校 Flask topic `makerspace-state-v1`（`MAKERSPACE_STATE_SECRET` 加密；公开 API 禁止读写该 topic）。可选 `MAKERSPACE_DATA_URL`（任意 GET/PUT JSON 端点）。boot 时按 score 取最富数据源（remote → flask → local → seed）；save 写 local + 节流 Flask 快照。**快照不丢最后一次保存：** 旧节流会直接丢弃 15 秒内的后续保存（曾导致 admin 把 Orange 改回有货后，Render 重启恢复成缺货），现由 [makerspace_backend/snapshot_pusher.py](makerspace_backend/snapshot_pusher.py) 只保留最新快照并保证最终推送、一次只推一个（测试 `test_snapshot_pusher.py`，`Dockerfile` 需 `COPY snapshot_pusher.py`）。建议在 Render 关闭 Auto Deploy，避免 git push 意外 redeploy API。
* **库存公告（只读，ms34）：** 请求聊天已整体移除（无 `chat-area`、`openChatIds`、`spring-chat.js` 脚本；后端 `/api/microblog`、`/api/chats` 仍保留但前端不再调用）。库存公告 topic `makerspace-inventory` 仍走 makerspace API 代理 `GET/POST /api/inventory-feed`（POST admin-only；生产不得直连 Flask，localhost 才回退 `microblog-chat.js`）。`submit`/`admin` 页 `#inventoryFeed` **对所有人只读**——手动输入框 `#inventoryFeedForm` 已删除，唯一的帖子是 admin 增加库存/切换 in/out-of-stock 时自动发的 `"X was added."` / `"X is out of stock."` / `"X is back in stock."`；`isAutomaticInventoryAnnouncement()` 过滤掉 topic 里旧的手写帖子。缓存戳当前为 `?v=ms40`。Render 休眠/恢复循环：`keep-render-awake.yml` 每 14 分钟 ping `/api/health`；`#makerspaceApiStatus` 横幅 + Retry；`recoverApiState()` 先于首次 hydrate 挂载，每 15s 及 `visibilitychange` 在 API 不健康或横幅卡在 `waking`/`blocked` 时重新 hydrate；502/503/504 映射为可重试 `NETWORK`；`isUserTyping()` 只推迟 DOM 渲染不阻断 fetch。**成员编辑：** `PATCH/DELETE /api/members/{email}` 服务端 `unquote` 路径；密码留空 = 保留原密码。
* **请求状态机（admin，ms34）：** 取代聊天的是是/否决定——pending 卡片显示 `Accept`（`data-action="accept"` → Approved）与 `Decline`（`data-action="reject"` → Rejected）；Approved 卡片只显示 `Complete request`（→ Completed → 打印历史）。学生端徽章把 Approved/Rejected 显示为 **Accepted/Declined**（`requestStatusLabel`），卡片下有 `.request-decision-note`；被拒请求出现在学生 `requests` 页的 Print history，文案固定为 **"Go to the library to know why"**（`DECLINED_MESSAGE`）。admin 列表与成员详情 `memberRequestHistory` 仍不显示 rejected。后端无需改动（accept/reject/complete 动作早已存在）。
* **本地测试的坑（已踩过）：** `bundle exec jekyll serve` 会注入 `_config.yml` 的 `makerspace_api`（生产 Render URL），所以本地页面默认读写**生产数据**，即使本地也跑了 `server.py`（曾因此误把生产的 demo 请求改成 Rejected）。安全做法：建一个仓库外的覆盖文件（内容 `makerspace_api: "http://localhost:8787"` 与 `makerspace_flask_api: ""`），用 `bundle exec jekyll serve --config _config.yml,<覆盖文件>` 启动；API 用 `MAKERSPACE_STATE_TOPIC= MAKERSPACE_DATA_URL= MAKERSPACE_FLASK_API= python3 makerspace_backend/server.py` 完全断开 Flask/远程；点任何按钮前先确认 `window.MAKERSPACE_API` 是 localhost。测完删掉 `makerspace_backend/data/db.json` 与 `data/uploads/`。
* **首页 Gallery（ms35）：** `index.html` 的 `#gallery` 段展示打印成品，图片放在 `assets/images/makerspace-gallery/`（webp），样式 `.gallery-grid`/`.gallery-item`（`img` 必须 `height: auto`，否则 width/height 属性会压过 `aspect-ratio`）。加图只需复制一个 `<figure class="makerspace-panel gallery-item">`。
* **视觉设计（ms36）：** 风格是“墨水+纸张+一个俱乐部蓝色强调色”（`--ms-accent: #1f63b5`；用户要求从橙色改回蓝色，深色 CTA 带上的 eyebrow 用浅蓝 `#8fb8ee` 保证对比度），刻意避开 AI 模板感（无渐变、无发光阴影、无 emoji 图标、无圆点 eyebrow）。字体：Archivo 可变字体（`font-stretch: 72%` + 大写 = 窄体标题，正常宽度 = 正文）+ JetBrains Mono（eyebrow/徽章/元信息）；`@import` 必须在 `makerspace.css` 最顶部，否则浏览器忽略。token 在 `:root`（`--ms-ink`、`--ms-accent` 等；旧的 `--ms-navy/--ms-cyan/--ms-blue` 已删除，不要再用）。子页面 `.page-header-block.makerspace-panel` 是无卡片的标题带（双类名覆盖 panel 样式）。首页 hero 见下方 ms37 条目（`.makerspace-shell` 用 `overflow-x: clip` 防止移动端横向滚动——不要改成 `hidden`，会破坏 sticky/过渡）。卡片用 `.card-index` 编号。**Logo：** 分层等轴立方体（侧面为打印层线、顶面为蓝色），唯一来源是 [_includes/makerspace-logo-mark.html](_includes/makerspace-logo-mark.html)（顶栏与页脚都 include，侧面用 `currentColor`，悬停时顶面上浮）；`favicon.svg` 是同一图形、**无底色方块**、viewBox 裁紧（`3 1.5 34 37`）让立方体占满标签图标（用户要求去掉黑框、放大 logo），深色浏览器主题下侧面变浅色（`prefers-color-scheme`）；PNG/ICO（16/32/48）由纯 Python 光栅化生成（本机无 PIL/ImageMagick，脚本思路：多边形内点测试 + 超采样 + zlib 写 PNG），`apple-touch-icon.png` 保留墨色方块（iOS 透明会变黑底）。改 logo 后要重新生成并把 layout 里 favicon 的 `?v=ms3dN` 加一（当前 ms3d3）。**页面过渡：** 纯 CSS 跨文档 View Transitions（`@view-transition { navigation: auto; }`，顶栏 `view-transition-name: ms-topbar` 保持不动），不支持的浏览器直接普通跳转。**滚动渐显：** 给元素加 `data-reveal`（可选 `style="--reveal-delay: .1s"`），`attachScrollReveal()` 用 IntersectionObserver 添加 `.is-revealed`；只有 JS 加上 `html.ms-reveal-ready` 后才隐藏元素，reduced-motion 全部关闭。移动端菜单是始终布局、用 opacity/transform 动画的下拉层，汉堡按钮按 `aria-expanded` 变 X。设计参考了 dnhscivitas.org 的过渡/窄体标题/扁平配色思路，但字体、配色、布局均为原创——不要照抄该站。
* **客户端页面切换（ms40）：** 用户反感每次换页时浏览器标签图标的加载转圈（Civitas 用 Astro ClientRouter 所以没有）。[assets/js/makerspace/page-router.js](assets/js/makerspace/page-router.js) 拦截同站链接点击：后台 `fetch` 下一页（悬停/触摸时预取，缓存 30 秒），只替换 `#main`（在 `document.startViewTransition` 中，原 CSS 的 root 淡入淡出与 `ms-topbar` 继续生效），同步顶栏 `.is-active`，`pushState`，处理 `popstate`；任何失败都回退为普通跳转。之后派发 `makerspace:page-swapped`，`makerspace.js` 重新运行 `attachPageHandlers()` + `renderAll()`。**规则：** 绑在 `document` 上的监听器必须用 `listenOnDocumentOnce(key, …)`（否则每次换页重复注册、按钮触发多次）；绑在页面元素上的照常写，在 `attachPageHandlers()` 中调用；只在首次加载运行的（顶栏汉堡、轮询、visibilitychange）留在 `init()`。10 秒轮询每次检查当前页面元素。JS 跳转用 `goTo(msUrl(...))`。页面 `#main` 内不要放内联 `<script>`（替换后不会执行）。admin/submit/requests 标题下的重复按钮行（Home/Submit/Requests）已按用户要求删除，signout 页保留。
* **Hero 改版 + 库存名称统一（ms38）：** hero（ms39 修订）：用户要求“Turn ideas into real objects” 必须是第一眼看到的内容、且文字与照片不能叠在一起——桌面端文案在左、Crouton 在右（列宽 0.95fr / 1.05fr，文案列刻意紧凑，让照片框宽大于高，否则长条形的龙会被裁掉尾巴）；≤1100px 改为上下堆叠且**文案在前**、照片在后（`aspect-ratio: 21/9`，≤900px 为 16/10），≤900px 时照片说明改为照片下方独立一行（不覆盖 Crouton）。照片 `crouton-hero.jpg` 由 `articulated-dragon.webp` 裁成 1550×898 使 Crouton 水平居中（`object-position: 50% 30%`）。**`sips` 坑：** `--cropOffset` 必须写在 `-c` 之前，否则被忽略、按中心裁切（曾因此让 Crouton 偏左）；本机 `sips` 不能写 webp，所以是 JPEG。底部 `.hero-specs` 只有 Materials / Files 两栏（用户要求删掉 “Every job is staff-approved”）。hero 与页脚的 Sign in 链接带 `data-auth-area="signed-out"`，登录后隐藏。库存名称：`inventoryDisplayName(name, material)` 去掉重复的材料前缀并首字母大写（“PETG black” → “Black” + PETG 标签），用于 admin 列表、学生颜色下拉（`option.value` 仍是原始存储名，旧请求不受影响）、缺货面板、请求卡颜色、公告文本（“PETG Black is out of stock.”）；新增库存按此格式保存。`inventoryKey()` 匹配时还忽略 “Basic”（“Basic Orange” ≡ “Orange”），也用于新增时的重复检测。存储数据未迁移。
* **提交页分区 + 库存公告提速（ms37）：** `submit.md` 拆成两个独立 `.submit-section`：“Submit a print”（表单）与 “Inventory”（缺货颜色 + 库存公告），各自有 `section-header` 标题和独立面板。库存公告慢的根因是每次加载 Render API 都要先登录学校 Flask（1–3 次往返）再取帖子：现在 [makerspace_backend/ttl_cache.py](makerspace_backend/ttl_cache.py) 缓存 Flask guest cookie（10 分钟，401/403 时丢弃重登一次）和共享 topic 的帖子（20 秒新鲜；Flask 失败时最多回退 6 小时旧数据；admin 发帖后清缓存）。`Dockerfile` 必须 `COPY ttl_cache.py`（测试 `python3 -m unittest makerspace_backend/test_ttl_cache.py`）。**服务端改动需在 Render 手动 Deploy 才生效。** 前端把最近 4 条自动公告存在 `localStorage` 的 `makerspace-inventory-feed`，页面打开立即渲染、后台刷新；请求合并（`inventoryFeedInFlight` + 排队刷新），HTML 未变不重绘，失败时保留缓存不显示错误。
* **首页 hero（ms37）：** 用户觉得原 hero 太像 Civitas，已改为带边框的“规格卡”：左侧文案（点阵打印床背景、`.hero-tag` 等宽标签、**句首大写、正常宽度**的 h1，强调词蓝色下划线），右侧赛车图贴边铺满，底部 `.hero-specs`（`<dl>`：Materials / Files / Review）三栏；移动端图在上、规格竖排。首页 hero 不要再用窄体大写标题。
* **管理员列表可滚动+可搜索（ms36）：** `#inventoryList` 与 `#memberList` 带 `.scroll-list`（固定 max-height、`overscroll-behavior: contain`）。库存搜索 `#inventorySearch`（匹配名称/材料/“in stock”/“out of stock”，`inventoryMatchesQuery`）；成员列表**默认显示全部成员**（自己 → admin → 成员按名字排序，`memberSortRank`），`#memberSearch` 过滤。`setListCount()` 在 `#inventoryCount`/`#memberCount` 显示 “3 of 17 items”。
* **打印模型上传 + admin 3D 预览（ms35）：** 之前只保存文件名、从不上传文件。现在提交请求成功后客户端 `uploadModelFile()` 以原始字节 `PUT /api/requests/{id}/file`（`X-File-Name` 头，≤20 MB，仅 .stl/.3mf，请求本人或 admin）；admin 卡片的 `Preview model`（`data-model-preview`）`GET` 同一路径并在 `<dialog class="model-preview-dialog">` 中渲染——dialog 挂在 body 上、不在列表里，10s poll 重建列表不会关掉它。渲染在 [assets/js/makerspace/model-preview.js](assets/js/makerspace/model-preview.js)（`window.MakerspaceModelPreview.render`，首次使用时从 esm.sh 动态 import three@0.160.0 + OrbitControls/STLLoader/3MFLoader；Z-up 转 Y-up 并落地，显示 mm 尺寸，另有 Download 按钮）。存储逻辑在 [makerspace_backend/model_files.py](makerspace_backend/model_files.py)（测试 `python3 -m unittest makerspace_backend/test_model_files.py`），文件写到 `makerspace_backend/data/uploads/<requestId>.<ext>`——**用户选择了 Render free 临时磁盘**：redeploy/重启/休眠会清空，文件不进 db.json 也不进 Flask 快照（200 字符分块装不下）；缺失时返回 404 "no longer on the server"。`Dockerfile` 必须同时 `COPY model_files.py`，否则 Render 启动时 import 失败。CORS 已加 `PUT` 与 `X-File-Name`。
* **库存状态开关与更快的缺货刷新（ms32）：** admin 库存项不再用 Remove 删除，改为 in/out-of-stock 滑块（`renderInventoryList` 的 `data-inventory-stock` checkbox + `.inventory-stock-slider`）；服务端 `PATCH /api/inventory/{id}` body `{inStock: bool}`（do_PATCH admin-only，缺字段 400）。`inStock: false` 的项保留在 state 但不进学生色板下拉（`inventoryForMaterial` 过滤）；out-of-stock 面板（`outOfStockByMaterial`）= 默认清单 ∪ state 全部项中未上架/被标缺货者——admin 自定义颜色标记缺货也能显示（旧逻辑只对默认清单做差集，看不见自定义项）。公告 `in` → `"X is back in stock."`，`out`/`removed` → `"X is out of stock."`。**默认库存 = 17 项**（JS `defaultInventory()`：7 个短名 Orange/White/Dark Green/Yellow/Red/Lime Green = PLA、Clear = PETG + 10 个小写前缀名：PLA basic purple、PLA basic blue、SILK+ blue、PLA matte orange、PLA basic mistletoe green、PLA matte mandarin orange、PETG dark brown、PETG translucent、PLA matte charcoal、PETG black；**Black PLA 已按用户要求从默认移除**，live 库存里的 Black 不受影响）。`server.py DEFAULT_INVENTORY` 是同一批 17 项的 **Title Case** 命名（PLA Basic Orange、PETG Clear、SILK+ Basic Blue、PLA Matte Charcoal Black……）——用户明确选择只改 server.py、不向 JS/live 传播该命名，两处刻意不同、仅影响全新 seed。**本地跑 API 测试的坑：** `python3 makerspace_backend/server.py` 与生产共享同一个 Flask 快照 topic，测试期间的 save 会把中间状态推成快照（曾把测试中的 `inStock` 标记推上生产恢复源，且每次 save 会连锁推送上百个小 chunk、耗时数分钟）；本地测试时用 `MAKERSPACE_STATE_TOPIC=`（空值）禁用快照推拉。**刷新更快：** 状态 poll 20s→10s，且 `visibilitychange` 在 API 健康时也 `hydrateFromApi()`+渲染（旧逻辑健康时 `recoverApiState` 直接 return，切回标签页看到旧数据）。
* 其它后端服务位于 [node_backend/README.md](node_backend/README.md)，与站点构建流程分离；改动前先阅读该文档。

## 编码标准

### 命名规范

命名应：

* 解释**意图**，而不是实现。
* 避免使用缩写，除非是标准缩写。
* 在整个代码库中保持一致。
* 示例：使用 `normalizeUserTransactionData()` 而不是 `procData2()`。

### 错误处理

* **快速失败：** 尽早验证输入，立即抛出包含清晰信息的错误，不要默默忽略失败。
* **防御性编程：** 假设输入无效或恶意，为边缘情况添加保护，绝不信任外部数据源。
* **纪律：** 绝不默默吞没异常。在错误中始终包含上下文，并在适当的地方使用类型化/自定义错误。

### 日志记录规则

* 记录有意义的事件，而不是噪音。
* 日志应回答：**发生了什么以及为什么？**
* 避免记录敏感数据。

## 测试规则

### 行为驱动测试

* 测试应描述行为，而不是实现。
* 每条关键逻辑路径都应可测试。
* 逻辑优先使用单元测试，流程优先使用集成测试。

### 要求关键路径覆盖

* **智能体规则：** 如果代码改变了行为，请更新或添加测试。
* 确保确定性行为（除非明确需要，否则避免随机性，需要时固定种子）。

## 智能体行为规则

### 编码前计划

* 对于非平凡任务：在编码前写一个简短计划。
* 在实现前将其分解为多个步骤。

### 最小化差异

* 除非必要，否则优先考虑最小的差异，而不是重构。
* 无故不要重写正在工作的代码。

### 遵循现有模式

* 匹配现有代码库的风格和结构。
* 除非必要，不要引入新架构。
* **验证假设：** 如果不清楚，请谨慎推断并标记假设。绝不默默猜测关键需求。

### 自我更新与持续学习

* **同步更新文档：** 随着你在迭代中犯错、学习新的系统模式或约束，主动用重要的注意事项更新 `AGENTS.md`，并确保同步更新 `AGENTS_MD_DOCUMENTATION.md`（英文说明版本），以便系统随时间不断改进。

## 群组与实时聊天（Groups & realtime chat）

* **架构：** 群聊客户端使用 SockJS + STOMP.js（CDN 加载），连接 Spring 后端（Pirna-spring）的 `/ws-chat` 端点。发送到 `/app/groups.chat`，订阅 `/topic/group/${groupId}`；事件含 message/joinGroup/typing/heartbeat(25s)/文件图片，用 JSON event-key 集合去重并自动重连。
* **端点分支：** localhost 直连 `${protocol}//${host}:8589/ws-chat`，生产环境走 `javaURI + '/ws-chat'`（nginx 转发 8589）。注意：`groups.js` 与 `lesson_chat.html` 中 8589 端口是硬编码的（代码注释标记为待迁移到 config.js）；`assets/js/api/config.js` 已导出 `javaWebSocketURI` 但聊天代码尚未使用。
* **代码重复警告：** 聊天逻辑存在于多处——规范源是 [assets/js/projects/student-management-groups/groups.js](assets/js/projects/student-management-groups/groups.js)（"CHAT FUNCTIONALITY" 段），但 [_includes/group_dashboard.html](_includes/group_dashboard.html) 与 [_includes/lesson_chat.html](_includes/lesson_chat.html) 内嵌了副本；修改后必须手动同步这些 include，否则行为不一致。
* **课程聊天约定：** lesson 页面通过 frontmatter `chat: true` 启用，共享 backbone 群组 `"lessons"`，以 `[[lesson:<url>]]` 标记按页面隔离。

## 反模式

### 上帝函数

* 避免做太多事情的函数。坚持单一职责原则。

### 隐藏的副作用

* 通过保持明确且记录良好的副作用来确保可预测性。

### 过度设计

* **你需要它吗 (YAGNI)：** 除非现在需要，否则不要构建功能。避免推测性的泛化。
* 仅在保证正确性后才进行优化（优化前进行性能分析）。
