# 绵绵机 · 代码结构体检报告（code-health）

> 生成方式：只读静态扫描（`wc -l` + 正则统计 + 反向引用矩阵），**未修改任何代码、未跑任何测试、未做格式化**。
> 扫描时间：2026-11-13 07:5x　根目录：`E:\xiaoshouji`　主程序：`E:\xiaoshouji\app`
> 前置阅读：`docs/project-map.md`（223 行，已读；其内容已滞后，见 L-08）。
> 路径简写：`js/x.js` = `app/js/x.js`；`views/x.js` = `app/js/views/x.js`；`app.css` = `app/css/app.css`；不带前缀 = 项目根目录。
> 口径：40 个 `.js` 文件、合计 20,156 行；超长阈值 **> 400 行**；`app/css/app.css` 计入样式层，不计入 JS 清单；排除 `.tmpapk/`、`.tmp-edge-*`、git 元数据、`shots/` 99 张同构截图。
> 依赖数定义：扫描全部 `VP.*` 标识符，统计「引用该符号的不同 JS 文件数」（同一文件多次引用只算 1）。该口径为静态文本统计，注释与字符串中的命中未剔除，故为**上界**。

---

## 零、基础数据（事实清单，不属于问题清单）

### 0.1 全部 JS 文件行数（降序，40 个）

| # | 路径 | 行数 | >400 |
| --- | --- | ---: | :---: |
| 1 | `js/views/love.js` | 2538 | ⚠ |
| 2 | `js/views/chat.js` | 2090 | ⚠ |
| 3 | `js/store.js` | 1923 | ⚠ |
| 4 | `js/views/profile.js` | 1134 | ⚠ |
| 5 | `js/views/forum.js` | 1092 | ⚠ |
| 6 | `js/flow.js` | 952 | ⚠ |
| 7 | `js/views/relationnet.js` | 904 | ⚠ |
| 8 | `js/views/memory.js` | 817 | ⚠ |
| 9 | `js/views/chatapp.js` | 620 | ⚠ |
| 10 | `js/views/desktop.js` | 577 | ⚠ |
| 11 | `js/views/worldtree.js` | 514 | ⚠ |
| 12 | `js/views/identity.js` | 494 | ⚠ |
| 13 | `js/views/beauty.js` | 485 | ⚠ |
| 14 | `js/views/lovechat.js` | 467 | ⚠ |
| 15 | `js/util.js` | 425 | ⚠ |
| 16 | `js/lovememory.js` | 416 | ⚠ |
| 17 | `js/apiclient.js` | 401 | ⚠ |
| 18 | `js/views/apiconfig.js` | 346 | |
| 19 | `js/msgmodel.js` | 336 | |
| 20 | `js/views/personalize.js` | 315 | |
| 21 | `js/replyconfig.js` | 300 | |
| 22 | `js/db.js` | 284 | |
| 23 | `js/beauty.js` | 271 | |
| 24 | `js/app.js` | 268 | |
| 25 | `js/msgmenu.js` | 267 | |
| 26 | `js/perf.js` | 255 | |
| 27 | `js/views/replylen.js` | 249 | |
| 28 | `js/views/clockstyle.js` | 193 | |
| 29 | `js/views/settings.js` | 173 | |
| 30 | `js/crypto.js` | 172 | |
| 31 | `js/chatsdata.js` | 170 | |
| 32 | `js/views/apilogs.js` | 155 | |
| 33 | `js/clock.js` | 138 | |
| 34 | `js/roledelete.js` | 129 | |
| 35 | `genicons.js` | 90 | |
| 36 | `js/views/album.js` | 55 | |
| 37 | `app/sw.js` | 46 | |
| 38 | `app/serve.js` | 38 | |
| 39 | `js/rules/behavior.js` | 36 | |
| 40 | `app/lib/mammoth.browser.min.js` | 21（642,194 B，压缩长行） | |

> 非 JS 参照：`app/css/app.css` 2714 行、`app/index.html` 92 行、`虚拟小手机AI世界-原型.html` 1064 行、`恋恋-开发变更说明-v2.md` 640 行、`docs/chat-behavior-rules.md` 22 行。

### 0.2 超 400 行文件的职责数（17 个）

| 路径 | 行数 | 职责数 | 判定依据 |
| --- | ---: | ---: | --- |
| `js/views/love.js` | 2538 | 6 | 6 个视图 + `VP.love` 业务核心 + 70 次直接 `VP.db` 调用 + 主题/配对预设 + 绑定邀请 prompt + 自主状态生成 |
| `js/views/chat.js` | 2090 | 8 | 仅 1 个视图但 17 个分区 / 95 个函数：单聊气泡、群聊、发送队列、引用撤回、让 AI 先说、表情/图片/位置/红包/礼物/转账、长按菜单、译文展示 |
| `js/store.js` | 1923 | 6 | 22 个分区 / 172 个函数：30+ 表 CRUD、schema 归一与默认值、设置、备份导入导出、关系/世界书、AI 摘要调用（1030 行） |
| `js/views/profile.js` | 1134 | 6 | 2 个视图 + 整理字段解析器（39–257 行）+ 角色编辑 + 资料展示 + 语言/翻译形式 + 身份绑定入口 + `VP.personaFields` 导出 |
| `js/views/forum.js` | 1092 | 5 | 2 个视图 + 独立 `forumConfig` store + 板块/帖子/匿名/评论 + 局部头像渲染 |
| `js/flow.js` | 952 | 7 | system 组装、世界书注入、记忆预算、行为规则、身份四段、消息两阶段、群聊/朋友圈/让 AI 先说/摘要业务流 |
| `js/views/relationnet.js` | 904 | 5 | 2 个视图 + 图布局存取 + 人物档案 CRUD + 外部节点 + 恋恋关系读取 + 局部头像渲染 |
| `js/views/memory.js` | 817 | 5 | 2 个视图 + 列表/详情 + 搜索高亮 + 对话总结/特殊记忆 CRUD + 长按菜单 |
| `js/views/chatapp.js` | 620 | 7 | 4 个视图（会话/通讯录/朋友圈/我的）+ tabbar + 首屏缓存 + 互相介绍 + AI 评论 + 「我的」数据兜底 |
| `js/views/desktop.js` | 577 | 5 | 2 个视图 + 拖拽状态机 + 图标顺序归一 + 时钟挂载 + 壁纸渲染 |
| `js/views/worldtree.js` | 514 | 5 | 3 个视图 + 书/条目 CRUD + 批量 txt/docx 导入 + 注入预览 + 弹窗表单 |
| `js/views/identity.js` | 494 | 5 | 2 个视图 + masks/bindings CRUD + 注入四段生成 + 两段式绑定弹窗 + 首次绑定提示 |
| `js/views/beauty.js` | 485 | 4 | 3 个视图 + 草稿保存 + CSS 语法检查 + 开屏预览 |
| `js/views/lovechat.js` | 467 | 4 | 2 个视图 + 恋爱对话 + 礼物 + 解绑请求 + 独立 context 拼装 |
| `js/util.js` | 425 | 5 | 40 个顶层导出：DOM、弹窗、文件选择、头像、token、docx 解析 |
| `js/lovememory.js` | 416 | 4 | 独立 IDB 打开 + 追加/封存 + 统计 + 摘要文本 |
| `js/apiclient.js` | 401 | 5 | 流式/非流式/生图/方案测试/模型列表 + 日志落库 + 错误分类 |

### 0.3 被多个模块直接依赖的核心函数（引用文件数降序）

| 核心符号 | 定义位置 | 引用文件数 |
| --- | --- | ---: |
| `VP.store.*` | `js/store.js:1` | 27 |
| `VP.esc` | `js/util.js` | 24 |
| `VP.h` | `js/util.js` | 21 |
| `VP.toast` | `js/util.js` | 21 |
| `VP.registerView` | `js/util.js` | 20 |
| `VP.go` | `js/app.js:134` | 19 |
| `VP.db.*` | `js/db.js` | 17 |
| `VP.rerender` / `VP.back` | `js/app.js` | 各 17 |
| `VP.now` / `VP.uuid` / `VP.confirmDanger` | `js/util.js` | 各 13 |
| `VP.flow.*` | `js/flow.js` | 12 |
| `VP.alert` | `js/util.js` | 12 |
| `VP.viewLife.*` | `js/perf.js` | 10 |
| `VP.ai.*` | `js/apiclient.js` | 9 |
| `VP.shrinkImage` / `VP.avatarHtml` | `js/util.js` | 各 9 |
| `VP.chatsData.*` | `js/chatsdata.js` | 7 |

### 0.4 高风险文件（按「依赖本文件的不同文件数」排序）

| 排名 | 文件 | 导出数 | 牵连文件数 |
| ---: | --- | ---: | ---: |
| 1 | `js/util.js` | 40 | 29 |
| 2 | `js/store.js` | 1 | 26 |
| 3 | `js/app.js` | 11 | 24 |
| 4 | `js/db.js` | 1 | 16 |
| 5 | `js/flow.js` | 1 | 11 |
| 6 | `js/perf.js` | 2 | 9 |
| 7 | `js/apiclient.js` | 1 | 8 |
| 8 | `js/chatsdata.js` / `js/roledelete.js` | 1 / 3 | 各 6 |
| 10 | `js/msgmodel.js` / `js/replyconfig.js` / `js/views/love.js` | 2 / 1 / 1 | 各 5 |
| 13 | `app/css/app.css` | — | 全局（唯一样式表，`index.html` 引入） |
| 14 | `app/index.html` + `app/sw.js` | — | 36 个 JS 的加载与离线白名单 |

### 0.5 职责分散清单

- **存储**：`js/db.js`（IDB 封装 + 备份）、`js/store.js`（业务 CRUD，79 次 `VP.db`）、`js/lovememory.js`（独立 `LoveMemoryDB`，25 处 IDB/localStorage）、`js/chatsdata.js`（localStorage 缓存）、`js/msgmodel.js`（8 次 `VP.db` + `VP.langDisplay`）、`js/views/love.js`（70 次）、`js/views/identity.js`（7 次）、`js/views/settings.js`（7 次）、`js/views/forum.js`（独立 config）、`js/app.js`、`js/crypto.js`、`js/replyconfig.js`、`js/apiclient.js`、`views/chat.js`、`views/chatapp.js`、`views/memory.js`、`views/relationnet.js`、`views/personalize.js`、`views/apilogs.js`、`views/beauty.js` —— **16 个文件直接 `VP.db.*`，11 个文件直接碰 localStorage/IDB**。
- **注入**：`js/flow.js`（`buildSystemPrompt:119`、`trimHistory:300`、`historyBudget:43`）、`js/rules/behavior.js`、`js/replyconfig.js:166`（约束 prompt）、`js/views/identity.js:127`（身份四段）、`js/views/worldtree.js:490`（预览）、`js/apiclient.js:88,150`（messages 组装）、`js/store.js:1030`、`js/views/love.js:926,1163,1295,1332`、`js/views/lovechat.js:256`、`js/views/chatapp.js:431`、`js/views/chat.js:1380`、`js/views/apilogs.js:144`、`docs/chat-behavior-rules.md`（规则正文存档）。
- **视图**：`VP.registerView` 分布在 **20 个文件、42 个视图 id**；另有 `js/beauty.js`、`js/clock.js`、`js/msgmenu.js`、`js/views/desktop.js` 四个非 `views/` 文件直接产出 DOM；`js/views/identity.js`、`js/views/forum.js` 同时承担数据层。

---

## 一、高严重程度

| 编号 | 维度 | 位置（文件:行号） | 问题 | 建议处理方式 |
| --- | --- | --- | --- | --- |
| H-01 | 一致性 / 职责 | `js/flow.js:44,218,438`；`js/store.js:183` | 预算默认值 `6000` 在两文件各写一遍，`flow.js:438` 群聊路径又硬编码 `trimHistory(history, 5000)` 绕过 `historyBudget()`，单聊与群聊截断口径不一致。 | 收口为单一预算常量与单一计算入口。 |
| H-02 | 一致性 / 职责 | `js/msgmodel.js:270,322`；`js/views/profile.js:1085,1106`；`js/store.js`（`newRole` 白名单未含该字段） | `languageDisplay` 的默认值 `'both'` 定义在渲染层，角色 schema 不认；新建角色必须创建后补写，导入/复制路径无补写。 | 把该字段的默认值与归一并入角色 schema。 |
| H-03 | 一致性 | `js/views/profile.js:911`；`js/views/replylen.js:222`；`js/store.js:247` | 同一「是否中文」判定两处实现：编辑页读表单实际值，回复设置页走 `VP.langDisplay.isChinese` → `normalizeLanguage` 把未知语言归一中文，**自定义语言角色在回复设置页会被误置灰**，与编辑页行为相反。 | 两页共用同一个语言判定函数。 |
| H-04 | 职责 / 文件 | `js/views/identity.js:26,31,63,73,75,106`；`js/views/chatapp.js:521,527` | `masks/bindings` 的 CRUD 直接调 `VP.db` 绕过 `VP.store`；容错读 `safeAll/safeGet` 在两文件逐字双写（后者多一个 `if(!id)` 分支）。 | 容错读与身份表读写统一收口到数据层。 |
| H-05 | 文件 / 数据 | `js/views/chatapp.js:513-518,531-541`；`js/db.js:11-33`；`js/views/chat.js:569` | 「我的」页读取 `userProfile` / `emojis` / `stickers` 表，均不在 `TABLES`；表情数量兜底常量 `28` 与 `chat.js` 的 `EMOJIS` 数组分离维护，页面数据实为占位。 | 建立展示数据源与默认值的单一登记表。 |
| H-06 | 风险 | `js/util.js`；`js/store.js`；`js/app.js:35,54,116,184`；`js/perf.js:34`；`js/flow.js:859` | 四大底座合计被 29/26/24/16 个文件依赖；`VP.currentView` 为可变全局且被 `perf.js`、`flow.js` 跨层直接读，签名或赋值时机变化会牵连 20+ 文件。 | 视为稳定契约并登记全量影响面后再变更。 |
| H-07 | 文件 / 构建 | `app/index.html:47-82`（36 个 script）；`app/sw.js:5-19`（43 项 ASSETS）；`app/manifest.webmanifest:15`；`app/index.html:12` | 两份手工同步的加载清单；`icon-maskable-512.png` 与 `apple-touch-icon.png` 被引用却未进 ASSETS，离线首次安装/主屏图标会 404。 | 合并为单份清单并让缓存版本随之联动。 |
| H-08 | 职责 / 注入 | `js/flow.js:548,707,806`；`js/views/love.js:926,1163,1295,1332`；`js/views/lovechat.js:256`；`js/views/chatapp.js:431`；`js/store.js:1032`；`js/views/apilogs.js:144` | 10+ 处各自拼 `{role:'system'}` / `messages` 直接调 `VP.ai.callChat`，仅主聊天链路经过 `buildSystemPrompt`，行为规则 / 身份四段 / 世界书注入只覆盖部分路径；其中部分是有意设计但无显式标注。 | 明确标注哪些调用属于注入链路、哪些豁免。 |

---

## 二、中严重程度

| 编号 | 维度 | 位置（文件:行号） | 问题 | 建议处理方式 |
| --- | --- | --- | --- | --- |
| M-01 | 文件 | `js/views/love.js:1`、`js/views/chat.js:1`、`js/store.js:1`、`js/views/profile.js:1`（详见 0.2） | 17 个 JS 超 400 行，前四名 1134–2538 行且各承担 6–8 种职责，单文件同时含视图、数据访问、prompt 与状态机。 | 按视图 / 数据 / 渲染三类登记拆分边界。 |
| M-02 | 文件 | `views/chat.js` ↔ `views/chatapp.js` ↔ `views/lovechat.js`；`views/love.js` ↔ `js/lovememory.js` ↔ `views/lovechat.js`；`views/memory.js` ↔ `js/lovememory.js`；`js/beauty.js` ↔ `views/beauty.js`；`js/msgmodel.js` ↔ `js/msgmenu.js`；`js/apiclient.js` ↔ `views/apiconfig.js` ↔ `views/apilogs.js` | 6 组疑似重复职责：三个「聊天」文件都含气泡渲染 / AI 发送 / 表情；三组「记忆」实体互不从属；同名不同目录的 `beauty.js`。 | 在文件索引中固定各组边界说明。 |
| M-03 | 职责 | `views/chatapp.js:521,527` ↔ `views/identity.js:25,29`；`views/profile.js:912` ↔ `views/replylen.js:224`；`views/beauty.js:136` ↔ `views/personalize.js:208`；`views/chatapp.js:387` ↔ `views/forum.js:932`；`views/profile.js:993` ↔ `views/identity.js:247` | 同一份逻辑在不同文件各写一遍：`safeAll/safeGet`、`paintLangDisplay`（且行为已分叉，见 H-03）、`checkSyntax`、`drawComments`、`paintAvatar`。 | 抽为共享实现，保留单一副本。 |
| M-04 | 职责 | `js/flow.js:316` ↔ `js/msgmodel.js:138`；`js/flow.js:361` ↔ `views/love.js:326`；`js/db.js:39` ↔ `js/lovememory.js:28`；`js/clock.js:31` / `js/crypto.js:157` / `js/msgmodel.js:274` / `js/lovememory.js:180` / `js/replyconfig.js:137` | `readHistory` 在 flow 里保留一份「旧缓存降级」重复实现；`addMessage` 两套消息落库；`openIdb` 同名指向两个不同 DB；`normalize` 至少 5 处同名不同义。 | 降级分支与同名函数登记为显式别名或改名。 |
| M-05 | 职责 | `js/views/forum.js:386`、`js/views/relationnet.js:59`、`js/util.js`（`VP.avatarHtml`）、`js/views/chat.js:56` ↔ `js/msgmodel.js:36` | 头像 HTML 生成存在 3 份实现，`stateOf` 存在 2 份，与「唯一读取口径 / 唯一工具」的设计约定冲突。 | 统一到 `VP.avatarHtml` 与 `VP.msgModel.stateOf`。 |
| M-06 | 一致性 / 颜色 | `app.css:1-2714`（561 个 hex、238 个 rgba）；分段峰值 `1601-1800` 段 178 个 hex；变量定义集中 `3-46`、暗色 `744-778`、cream `1722+` | 硬编码色值遍布全表：20 个 JS 文件也含 hex，最多的为 `views/personalize.js` 17、`views/profile.js` 13、`js/beauty.js` 11、`views/chatapp.js` 8、`views/album.js` 8、`views/desktop.js` 7。 | 把 JS 内联色值改为引用 CSS 变量。 |
| M-07 | 一致性 / 尺寸 | `app.css`（2456 个 px、109 种取值，`12px×261` `1px×216` `8px×198` `14px×187`）；`views/worldtree.js:96,101,163`（33 处）、`views/profile.js`（24）、`views/chatapp.js`（23）、`views/album.js`（20）、`views/memory.js`（20）、`views/personalize.js`（20） | 尺寸值既写在全局样式表又写进 18 个视图文件的 `style="…px"`，同一间距无单一定义。 | 尺寸统一落到 class 或 CSS 变量。 |
| M-08 | 一致性 / 颜色 | `app.css:5`（`--green:#07c160`）；`js/beauty.js:16,18`；`js/store.js:1613`；`js/util.js:135`；`views/chatapp.js:360`；`views/relationnet.js:80,135` | 主题绿在 7 个 JS 位置硬编码，切换 cream / celadon / rose / 夜间主题时这些位置不跟随变量。 | 全部改取 `var(--green)` 对应的运行时值。 |
| M-09 | 一致性 / 常量 | `js/store.js:110`；`js/views/personalize.js:9`；`app.css:21`；`app.css:2007`（近似变体） | 默认桌面渐变字符串在三处逐字重复，改一处不同步即产生「恢复默认」与主题默认不一致。 | 以 `DEFAULT_DESKTOP_WALL` 为唯一来源。 |
| M-10 | 一致性 / 常量 | `js/store.js:107`（12 项含 `clock`）↔ `js/views/desktop.js:5-20`（11 项）↔ `js/views/personalize.js:4-6`（10 项，缺 `relationnet`） | 应用键清单三份且已不一致：个性化设置页少一项，新增 App 需改三处。 | 统一为单份 `APPS` / `iconOrder` 真相。 |
| M-11 | 一致性 / 常量 | `js/store.js:246,247`（含「其他」）↔ `js/views/profile.js:9,11`（四预设 + `LANG_DEFAULT`）↔ `js/msgmodel.js:258,274` | 语言预设集合与归一规则四处分叉；`store.LANGS` 仍含编辑页已废弃的「其他」，自定义值会被 `normalizeLanguage` 归一成中文。 | 合并为单一预设表与单一归一函数。 |
| M-12 | 一致性 / 常量 | `js/store.js:6`；`js/beauty.js:15`；`app.css:744,1722,…`；`js/views/love.js:49` | 预设主题名单在四处维护，`love.js` 另有一套独立配色 `THEME_PRESETS`。 | 把主题元数据登记为同一 schema 的多个视图。 |
| M-13 | 一致性 / 常量 | `'角色不存在'` 6 文件、`'未知错误'` 5、`'未填写'` 5（`flow.js`/`store.js`/`views/identity.js`/`views/profile.js`/`views/relationnet.js`）、`'未设置'` 4、`'未命名角色'` 3、`'保存失败'` 3 | 占位与错误文案无常量表，同义文案在不同页写法可能分叉。 | 集中登记为文案常量。 |
| M-14 | 一致性 / 版本 | `js/db.js:8,9`；`js/lovememory.js:10`；`app/sw.js:5`；`docs/project-map.md:17,92,139` | 四份版本真相：`DB_VERSION=12`、`BACKUP_VERSION=1.8.0`、独立记忆库 `DB_VERSION=1`、`CACHE='vpai-v89'`，文档仍写 v88 / DB_VERSION 11。 | 建立单一版本源并让文档随之更新。 |
| M-15 | 职责 / 视图 | `js/app.js:132,160`；`js/views/chatapp.js`（`registerView('mine')`） | `maybePreloadChats` 正则仅 `chats\|chat\|contacts\|moments`、`ROUTES` 仅 5 条路径，`mine` / `maskList` / `maskEdit` 未登记；另有 11 个已注册视图从未出现 `VP.go('…')`（`album/beauty/chats/moments/mine/desktop/forum/memory/personalize/settings/worldtree`，实际由桌面图标 / `VP.home` / tabbar 到达）。 | 补齐路由与预加载登记，不删除视图。 |
| M-16 | 文件 / 无引用 | `app/_dom.txt`（0 行）、`app/lib/mammoth.LICENSE.txt`、`genicons.js:1`、`gen_cat_icon.py:1`、`gen_cat_icon2.py:1`、`虚拟小手机AI世界-需求文档.docx`、`虚拟小手机AI世界-原型.html`、`恋恋-开发变更说明-v2.md`、`绵绵机-v1.1.apk`、`shots/`（99 张）、`serve.log` / `serve.err.log`、`app/.workbuddy/applications.yaml`、`app/.wbapp_*.genie` | 全项目字符串扫描确认代码零引用；`gen_cat_icon.py` / `gen_cat_icon2.py` 互为新旧两版易被误改。 | 标注「保留 / 归档」状态，避免误删或误改。 |
| M-17 | 文件 / 无引用 | `js/views/profile.js:371`（`VP.personaFields`）、`js/views/forum.js`（`VP.forum`）、`js/app.js:44`（`VP.applyBeautify`）、`js/util.js`（`VP.clearFeedback` 等） | 导出级零外部消费者：前两者依赖文件数为 0；`personaFields` 与同文件 `ORG_*` 系列是同一解析器的两份接口。 | 注明预留用途或移除冗余导出。 |

---

## 三、低严重程度

| 编号 | 维度 | 位置（文件:行号） | 问题 | 建议处理方式 |
| --- | --- | --- | --- | --- |
| L-01 | 一致性 / 命名 | `js/views/profile.js:39-67`（`ORG_FIELDS/ORG_EDGE/ORG_SCAN_RE/ORG_ANY_RE/ORG_PLACEHOLDERS`）、`js/views/chatapp.js`（`TABBAR`）、`js/views/desktop.js:490`（`DEFAULT_WALL`）、`js/beauty.js:24-58`（`TYPE_KEYS/LOGO_TYPES/BG_TYPES/SPLASH_DEFAULT/SPLASH_MIN`）、`js/views/clockstyle.js`（`LIMITS`）、`js/crypto.js:13`（`LEGACY_KEY_LS`） | 全大写下划线常量与同文件内的 `camelCase`（`langTrim` / `orgNarrow` / `gradientOf`）混用。**函数本身未发现 `foo_bar()` 形式，函数名整体统一为 camelCase**，风格分裂集中在常量、视图 id 与命名空间。 | 约定常量命名规范并写入项目约定。 |
| L-02 | 一致性 / 命名 | `chats/contacts/moments/mine/desktop/forum/love/album/settings/beauty/memory/worldtree` ↔ `replyLen/maskList/maskEdit/clockStyle/beautyTheme/beautySplash/loveBind/loveMe/loveCoin/loveMemory/loveStatus/forumPost/memoryChar/apiEdit/logDetail` | 42 个视图 id 混用全小写单词与小驼峰，无法从 id 推断注册位置。 | 统一视图 id 命名约定。 |
| L-03 | 一致性 / 命名 | `VP.replyCfg` / `VP.loveMem` / `VP.chatsData` / `VP.msgModel` / `VP.msgMenu` / `VP.roleState` / `VP.personalizeUI` / `VP.desktopDrag` / `VP.personaFields` / `VP.langDisplay` | 命名空间缩写规则不一（Cfg / Mem / Data / Model / Menu / UI / Drag）；`VP.msgModel` 与 `VP.msgMenu` 仅差一字母，指代完全不同。 | 建立命名空间对照表并避免近似命名。 |
| L-04 | 一致性 / 注释 | `js/chatsdata.js:2,158`；`js/views/chatapp.js:72`；`js/app.js:54` | 注释写 `VP.app.show()`，全项目无 `VP.app` 对象；真实实现是 `app.js` 闭包内 `show()` + `VP.currentView`。按注释检索会落空。 | 修正注释指向真实实现。 |
| L-05 | 职责 | `js/msgmodel.js:256-336` | 在「消息数据模型」文件里挂 `VP.langDisplay`，同时承担字段归一、落库广播与聊天气泡 HTML 生成，跨越数据层与渲染层。 | 登记其双层职责或迁移渲染部分。 |
| L-06 | 一致性 | `js/rules/behavior.js:1`（36 行）↔ `docs/chat-behavior-rules.md:1`（22 行）↔ `js/flow.js:9`（`RULES_INLINE_FALLBACK`） | 行为规则正文存在三份：JS 常量、MD 存档、flow 内联兜底；MD 仅被 `behavior.js` 头部注释提及，代码不读取，但改规则必须同步。 | 显式登记三处同步关系。 |
| L-07 | 一致性 | `js/db.js:39` ↔ `js/lovememory.js:28`；`js/lovememory.js:10` | 同名 `openIdb()` 分别打开 `VirtualPhoneDB` 与 `LoveMemoryDB`，版本号互不相干，容易被误读为重复实现。 | 注明为两个独立数据库。 |
| L-08 | 文件 / 文档 | `docs/project-map.md:17,49,64,65,73,92,115,139,151-169` | 索引已滞后：写 35 个 JS（实际 36）、`vpai-v88`（实际 v89）、`DB_VERSION 11`（实际 12）、`chat.js 2071`（2090）、`profile.js 984`（1134）、`chatapp.js 490`（620）、`db.js 280`（284）、`app.css 2582`（2714），缺 `js/views/identity.js` 及 `mine/maskList/maskEdit` 视图。 | 定期据实重生成索引。 |
| L-09 | 文件 / 统计 | `app/lib/mammoth.browser.min.js:1-21` | 21 行但 642,194 B，压缩长行使「行数」指标失真；`docs/project-map.md:125` 也只按行计。 | 压缩资源改按字节标注。 |
| L-10 | 文件 / 无引用 | `docs/chat-behavior-rules.md:1` | 代码不读取，但与 `js/rules/behavior.js` 双份维护，属「看似无引用、实际不可删」的特殊文件，易被清理脚本误判。 | 在索引中显式标记为受保护存档。 |

---

## 四、结论摘要

- **高 8 条**：集中在「同一概念多份实现已产生实际行为偏差」（H-01/H-02/H-03）、「数据层被视图绕过」（H-04/H-05）、「底座耦合」（H-06）、「加载清单与离线白名单缺口」（H-07）、「注入链路旁路」（H-08）。
- **中 17 条**：主要是超长文件职责堆叠、跨文件双写、颜色/尺寸/常量硬编码与三份以上清单不同步。
- **低 10 条**：命名风格、注释幽灵 API、文档滞后、统计口径与受保护存档。
- **积极项**：36 个运行时 JS 全部同时出现在 `index.html` 与 `sw.js ASSETS`，无加载遗漏；无 `go()` 指向未注册视图；函数命名整体统一 camelCase；`SPLASH_DEFAULT`（`beauty.js:58`）等部分默认值已从 `store.js` 派生而非重写。
