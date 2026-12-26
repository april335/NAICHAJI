# 绵绵机 · 项目文件索引（project-map）

> 生成方式：只读扫描 + `wc -l` 统计，未修改任何代码、未跑测试。
> 扫描时间：2026-11-13 06:28　根目录：`E:\xiaoshouji`　主程序：`E:\xiaoshouji\app`

## 口径与图例

- **每行一个文件**，四列固定为：`路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用`。
- `⚠` = 行数 **超过 500**（单独汇总见文末第八节）。二进制文件写 `— (字节)`，不强行计行。
- **被谁引用**写的是**业务调用方**，不重复写全局加载：`app/index.html` 的 35 个 `<script src>` 与 `app/sw.js` 的 `ASSETS` 对**所有 `app/js/**` 文件**都成立（两份清单完全一致，见第零节）。
- 路径简写：`js/x.js` = `app/js/x.js`；`views/x.js` = `app/js/views/x.js`；不带 `app/` 前缀的路径 = 项目根目录下的文件。
- **排除范围**（不属于项目源码，不逐行列出）：`.tmpapk/`（APK 解包副本）、`.tmp-edge-album/` `.tmp-edge-b2/` `.tmp-edge-profile/`（浏览器临时 profile，数千个文件）、根目录 git 元数据（`HEAD` `config` `objects/` `refs/` `hooks/` `info` `description`）、`shots/` 内 99 张同构截图（在静态资源组按一行汇总）。
- 本项目为**零构建纯本地 H5**：无 Vue/Vite/npm，`window.VP` 是唯一全局命名空间，文件间靠加载顺序 + `VP.*` 互相调用，没有 `import/export`。

## 零、全局加载关系（先读这节）

`app/index.html`（91 行）按以下顺序加载 35 个 JS（`app/sw.js` 的 `ASSETS` 是同一份清单，`CACHE='vpai-v88'`）：

```
util → perf → crypto → db → msgmodel → msgmenu → replyconfig → rules/behavior → apiclient
→ store → flow → beauty → clock → chatsdata → roledelete
→ views/desktop → views/chatapp → views/forum → lovememory
→ views/love → views/lovechat → views/profile → views/replylen → views/chat
→ views/worldtree → views/relationnet → views/apiconfig → views/apilogs → views/album
→ views/memory → views/settings → views/beauty → views/personalize → views/clockstyle → app
```

运行时挂载的 `VP` 命名空间（`文件 → 导出`）：

| 文件 | 挂载 |
| --- | --- |
| `js/util.js` | `window.VP` 基座 + 30 余个顶层工具 |
| `js/perf.js` | `VP.perf`、`VP.viewLife` |
| `js/crypto.js` / `js/db.js` / `js/msgmodel.js` / `js/msgmenu.js` / `js/replyconfig.js` / `js/apiclient.js` / `js/store.js` / `js/flow.js` / `js/beauty.js` / `js/clock.js` / `js/chatsdata.js` / `js/lovememory.js` | `VP.crypto` / `VP.db` / `VP.msgModel` / `VP.msgMenu` / `VP.replyCfg` / `VP.ai` / `VP.store` / `VP.flow` / `VP.beauty` / `VP.clock` / `VP.chatsData` / `VP.loveMem` |
| `js/rules/behavior.js` | `VP.rules.behavior`、`behaviorFallback`、`behaviorText()` |
| `js/roledelete.js` | `VP.roleState`、`VP.requests`、`VP.roleDelete` |
| `js/app.js` | `VP.go / back / home / router / toChats / toLove / rerender / applyTheme / applyBeautify / themeLayerRepaint / currentView` |
| `views/love.js` / `views/forum.js` / `views/desktop.js` / `views/personalize.js` / `views/profile.js` | `VP.love` / `VP.forum` / `VP.desktopDrag` / `VP.personalizeUI` / `VP.personaFields` |
| 全部 `views/*.js` | 通过 `VP.registerView(id, renderFn)` 注册 40 个视图 id |

> 视图除显式的 `VP.go('id')` 外，还会经 `views/desktop.js` 的图标 `data-key` 动态跳转、`app.js` 的 `home/toChats/toLove`、以及 `VP.rerender()` 原地刷新进入，表中合并简写为「桌面图标 / 导航入口」。

---

## 一、入口

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `app/index.html`（91 行） | H5 外壳：设备/状态栏 DOM、内联全局错误捕获、按序加载 35 个 JS、注册 Service Worker | 无函数导出；提供 `#screenRoot` `#content` `#toast` `#dialogGeneric` 挂载点与内联 `showErr()` | `serve.js`（静态返回）、`sw.js`（预缓存 `./index.html`）、浏览器 |
| `js/util.js`（425 行） | VP 命名空间基座 + 通用工具：DOM、弹窗、文件选择、头像、token 估算、docx 解析 | `window.VP`、`VP.h / registerView / _views / esc / toast / alert / confirm / feedback / pickTextFile(s) / pickImageFile(s) / avatarHtml / estimateTokens / loadScript / loadMammoth / extractDocxText / docxSizeHint` | 全部 30+ 模块；`esc`、`h`、`registerView`、`toast` 几乎每个 view 都调用 |
| `js/app.js`（268 行） | 视图注册中心 / 导航栈 / 状态栏时钟 / 启动引导 / 主题应用 | `VP.go / back / home / router / toChats / toLove / rerender / applyTheme / applyBeautify / themeLayerRepaint / currentView`；内部 `show()`、`tickStatus()` | 全部 views（go/back/rerender）、`chatsdata.js`、`views/chatapp.js`、`perf.js`、`beauty.js`、`views/settings.js`、`flow.js` |
| `js/perf.js`（255 行） | 首屏耗时日志 + 视图生命周期中枢（先挂载 DOM 再跑重活、切页自动清理订阅/定时器） | `VP.perf`（mark/time/timeEnd/report/firstPaintMs）、`VP.viewLife`（defer/timer/interval/on/leaveCurrent/cleanup） | `app.js`、`apiclient.js`、`clock.js`、`views/chat.js`、`views/desktop.js`、`views/forum.js`、`views/lovechat.js`、`views/relationnet.js` |

## 二、视图

### 2.1 `app/js/views/` 下的页面（18 个）

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `views/album.js`（55 行） | 相册 App：生图归档与占位记录 | `registerView('album')`；`renderAlbum()`、`draw()` | 桌面图标；`store`、`rerender` |
| `views/apiconfig.js`（346 行） | API 配置 App + 方案编辑页（模型单选/手动输入双模式） | `registerView('api','apiEdit')`；`renderApi / renderApiEdit / collect / fillModelSelect / syncModelMode / currentModelValue / currentModelSource` | `views/apilogs.js`（`go('api')`）、桌面图标；`apiclient.js`（testScheme/listModels）、`store.js`、`crypto.js` |
| `views/apilogs.js`（155 行） | API 日志列表 + 错误详情页 | `registerView('logs','logDetail')`；`renderLogs()`、`renderLogDetail()` | `views/apiconfig.js`、`views/chat.js`（`go('logs')`）、`apiclient.js`（`go('logDetail')`）；`db.js`、`crypto.js`、`VP.ai` |
| `views/beauty.js`（485 行） | 美化 App 三页：入口 / 主题美化 / 开屏（草稿式保存） | `registerView('beauty','beautyTheme','beautySplash')`；`renderBeauty / renderBeautyTheme / renderBeautySplash / checkSyntax / setDraft / syncTotal` | 桌面图标；`js/beauty.js`（`VP.beauty`）、`views/personalize.js`（`personalizeUI`）、`views/settings.js`、`clock.js`、`flow.js` |
| `views/chat.js`（2071 行 ⚠） | 聊天会话页：气泡 / 群聊 / 初遇 / 引用撤回 / 让 AI 先说 / 多句合并上屏 | `registerView('chat')`；`draw / appendUserBubble / appendAiBubble / enqueueAi / bubbleLine / flushMerge` | `views/chatapp.js`、`views/love.js`、`views/profile.js`（`go('chat')`）；依赖 `flow / msgModel / msgMenu / replyCfg / roleState / chatsData / viewLife` |
| `views/chatapp.js`（490 行） | 对话通讯 App：会话列表 / 通讯录 / 朋友圈 / 互相介绍 | `registerView('chats','contacts','moments')`；`renderChats / renderContacts / draw / bindTabs / openCreateGroup` | `app.js`（toChats/home）、桌面图标、`views/settings.js`（`go('contacts')`）；`chatsdata.js`、`flow.js` |
| `views/clockstyle.js`（193 行） | 桌面时钟小组件设置页（改动即刻落库） | `registerView('clockStyle')`；`syncUI()`、`commit()` | `views/beauty.js`、`views/personalize.js`（`go('clockStyle')`）；`VP.clock`、`store.js` |
| `views/desktop.js`（577 行 ⚠） | 桌面 + 锁屏 + 单页网格图标长按拖拽排序 | `registerView('desktop','lock')`；`VP.desktopDrag`（initIconDrag/handleIconLongPress/handleIconDragMove/handleIconDrop/normalizeOrder/cancelIconDrag/state） | `app.js`（`go('lock')`、home）、`views/personalize.js`（恢复默认排序）、`clock.js`、`store.js` |
| `views/forum.js`（1092 行 ⚠） | 论坛独立 App：板块 / 帖子 / 匿名 / 配置（独立 store） | `registerView('forum','forumPost')`；`VP.forum`；`getForumConfig / normalizeConfig / createPost / persist` | 桌面图标、自身 `go('forumPost')`；`VP.forum` **无外部消费者** |
| `views/love.js`（2538 行 ⚠） | 恋恋 App V2：首页 / 绑定邀请 / 我的 / 金币 / 记忆 / 状态回看 | `registerView('love','loveBind','loveMe','loveCoin','loveMemory','loveStatus')`；`VP.love`（detectLoveIntent / prepareInvite / inviteBind / getActiveProfile / getBond / syncRelations / listProfiles / getProfile） | `app.js`（toLove）、`views/chat.js`、`views/lovechat.js`、`views/relationnet.js`、`flow.js`；`lovememory.js` |
| `views/lovechat.js`（467 行） | 恋爱对话页（未绑定预览 / 已绑定）+ 礼物选择页 | `registerView('loveChat','loveGift')`；`renderLoveChat / showUnbindRequest / afterInviteAccepted / showErr` | `views/love.js`（`go('loveChat')`）、自身 `go('loveGift')`；`VP.love`、`VP.ai` |
| `views/memory.js`（817 行 ⚠） | 记忆档案 App：列表 + 单 Char 对话总结/特殊记忆 + 搜索 | `registerView('memory','memoryChar')`；`renderMemory / renderMemoryChar / highlight / summaryState / bindSummaryRows` | 桌面图标、自身 `go('memoryChar')`；`store.js`、`msgMenu.js`、`db.js` |
| `views/personalize.js`（315 行） | 个性化设置 + 自定义 CSS 编辑器 + 桌面布局/壁纸 | `registerView('personalize','css')`；`VP.personalizeUI`；`renderPersonalize / renderCss / openLayout / openSkins / checkSyntax` | `views/beauty.js`（读 `personalizeUI`）、`VP.desktopDrag`、`clock.js`、`flow.js`、`util.js`（导入导出） |
| `views/profile.js`（984 行 ⚠） | Char 详细资料页 + 新增/编辑角色（含人设「整理字段」解析） | `registerView('profile','roleEdit')`；`VP.personaFields`（FIELDS/parse/strip/spans/cleanValue/narrow/cuts/open）；`orgParse / orgNarrow / orgCuts / openOrganizePanel` | `views/chat.js`、`views/chatapp.js`（`go('profile')` / `go('roleEdit')`）、自身 `go('profile')`；`replyCfg`、`roleDelete`、`roleState`、`util.js`（docx 工具） |
| `views/relationnet.js`（904 行 ⚠） | 人物关系网：关系图 / 人物档案 / 人物详情 | `registerView('relationnet','relationProfile')`；`indexNodes / resolveEnds / readLayout / saveLayout / renderRelationNet` | 自身 `go('relationProfile')`、桌面图标；`VP.love`（关系数据）、`store.js`、`viewLife` |
| `views/replylen.js`（217 行） | Char 回复设置：角色 / 回复方式 / 长度限制 / 气泡 / 示例预览 | `registerView('replyLen')`；`renderReplyLen / paintMode / refreshPreview / doSave` | `views/profile.js`（`go('replyLen')`）；`VP.replyCfg`、`store.js`、`roleState` |
| `views/settings.js`（173 行） | 设置 App：功能开关 + 整机备份与恢复 | `registerView('settings','backup')`；`renderSettings / renderBackup / timerText` | 桌面图标；`store.js`、`db.js`、`beauty.js`、`flow.js`、`app.js`（applyTheme） |
| `views/worldtree.js`（514 行 ⚠） | 世界书（书 → 条目）管理 + 注入效果预览 + 批量 txt/docx 导入 | `registerView('worldtree','worldbook','worldtreePreview')`；`openBookDialog / openEntryDialog / importBatch / readLocalText / pickBookFromJson` | 桌面图标、自身三个子路由；`flow.js`（注入预览）、`util.js`（docx 工具）、`store.js` |

### 2.2 `app/js/` 下的视图配套核心（4 个，不在 `views/` 目录）

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `js/beauty.js`（271 行） | 美化核心：预设主题 / 自定义 CSS / 开屏动画 schema 与执行 | `VP.beauty`（setSplash / boot / playSplash / previewSplash / applyPreset）；`PRESETS / SPLASH_DEFAULT / SPLASH_TYPES / APP_ICON` | `views/beauty.js`、`views/settings.js`、`app.js`（applyTheme/themeLayerRepaint）、`flow.js`、`store.js` |
| `js/clock.js`（138 行） | 桌面时钟小组件：配置 → DOM → 定时刷新 | `VP.clock`（renderDesktopClockWidget / renderClockView / startClockTimer / applyClockStyle / formatTime / formatDate）、`SIZES / FONTS / DEFAULT` | `views/desktop.js`、`views/beauty.js`、`views/clockstyle.js`、`views/personalize.js`、`store.js` |
| `js/msgmenu.js`（267 行） | 消息气泡锚定式长按菜单（Popover，非居中 Dialog） | `VP.msgMenu`（open / close / layout / actionsFor / updateAnchor） | `views/chat.js`、`views/memory.js`、`app.js`（切页 close）、`msgmodel.js` |
| `js/roledelete.js`（129 行） | 删除角色流程中枢：页面状态 / 在途请求 / 级联清理编排 | `VP.roleState`（register）、`VP.requests`、`VP.roleDelete` | `flow.js`、`views/chat.js`、`views/chatapp.js`、`views/profile.js`、`views/replylen.js`、`apiclient.js`、`store.js` |

## 三、存储

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `js/db.js`（280 行） | IndexedDB 封装（`VirtualPhoneDB`，DB_VERSION 11）+ localStorage 降级 + 整机备份 | `VP.db`（init / mode / tables / getAll / get / put / bulkPut / del / delete / clear / purge / countWhere / exportBackup / importBackup）；`backupVersion` | `store / flow / apiclient / msgmodel / replyconfig / chatsdata`；`views/apilogs / chat / chatapp / forum / love / memory / personalize / settings` |
| `js/store.js`（1923 行 ⚠） | 业务数据层：角色 / 记忆 / 世界书 / 好友 / API 方案 / 相册 / 设置 / 皮肤，schema 唯一真相 | `VP.store`（getSettings / saveSettings / saveBeauty / normalizeSplash / normalizeClock / listRoles / createRole / saveRole / displayName / realName / genderOf / languageOf / newScheme / exportRole / importRole）；`BEAUTY_DEFAULT / BEAUTY_PRESETS / SPLASH_LIMITS / DEFAULT_ICON_ORDER / DEFAULT_DESKTOP_WALL` | 全部 18 个 views；`flow / beauty / clock / chatsdata / roledelete / apiclient / crypto / db`（与 db、flow 存在运行期互相调用） |
| `js/lovememory.js`（416 行） | 恋恋长期记忆档案：**独立** IndexedDB（`LoveMemoryDB`，主键 aiRoleId），解绑不清 | `VP.loveMem`（append / flush / flushAll / sealAll / list / count / stats / text / summarize） | `views/love.js`、`app.js`（切页 flush） |
| `js/chatsdata.js`（170 行） | 通讯首页首屏数据层：精简字段投影 + 内存/localStorage 缓存 + 在途去重 + 后台 diff 静默刷新 | `VP.chatsData`（load / preload / patchRole / diff / notify / hasCache / subs） | `views/chatapp.js`、`views/chat.js`、`views/love.js`、`app.js`、`db.js`、`store.js` |
| `js/crypto.js`（172 行） | API Key 本地编码（Base64 + 异或，兼容旧格式），不依赖安全上下文 | `VP.crypto`（encrypt / decrypt / normalize / isCurrent / isLegacy / mask） | `store.js`、`views/apiconfig.js`、`views/apilogs.js` |
| `js/msgmodel.js`（253 行） | 聊天消息状态与引用的**唯一读取口径**：编辑 / 撤回墓碑 / `replyTo` 动态解析 | `VP.msgModel`（readHistory / effectiveContent / quoteOf / preview / recallText / takeBack / stateOf）；`DELETED_TEXT` | `flow.js`、`views/chat.js`、`msgmenu.js`、`app.css`（注释） |

## 四、注入（提示词 / 上下文组装链路）

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `js/flow.js`（934 行 ⚠） | 业务流程 + `system` 提示词组装（人设 / 长期记忆 / 关系网 / 恋恋状态 / 世界书 / 行为规则）+ 消息收发两阶段 | `VP.flow`（buildSystemPrompt / buildMemoryText / buildRelationText / buildLoveText / withBehaviorRules / behaviorRules / rulesTokens / historyBudget / readHistory / trimHistory / sendMessage / prepareUserMessage / sendGroupMessage / letAiSpeak） | `views/chat.js`、`views/chatapp.js`、`views/love.js`、`views/beauty.js`、`views/settings.js`、`views/worldtree.js`、`store.js`、`chatsdata.js` |
| `js/rules/behavior.js`（36 行） | 聊天行为规则常量（10 条 + 3 条兜底），打包进 JS、运行时不做 fetch | `VP.rules.behavior`、`VP.rules.behaviorFallback`、`VP.rules.behaviorText()` | `flow.js`（`withBehaviorRules`）；`docs/chat-behavior-rules.md` 是同一份文本存档 |
| `js/replyconfig.js`（300 行） | 按角色的回复长度/回复模式/合并等待配置（独立表 `aiReplyConfig`，不写 `aiRoles`） | `VP.replyCfg`（effective / validate / coalesceMs / hasAnyLimit / normalizeMode / normalizeDelayInput）；`REPLY_MODES / LIMITS / DELAY_MIN / DELAY_MAX` | `flow.js`、`views/chat.js`、`views/profile.js`、`views/replylen.js`、`roledelete.js`、`db.js` |
| `js/apiclient.js`（401 行） | 对话/生图统一调用封装：每次调用必落 `apiLogs`，流式优先 + 失败降级非流式 | `VP.ai`（callChat / callChatStream / callImage / testScheme / listModels）；`joinUrl()`、`classify()` | `flow.js`、`views/apiconfig.js`、`views/apilogs.js`、`views/chat.js`、`views/chatapp.js`、`views/love.js`、`views/lovechat.js`、`store.js` |
| `docs/chat-behavior-rules.md`（22 行） | 行为规则正文的 Markdown 存档（与 `behavior.js` 双份维护） | 无（纯文档） | 仅 `js/rules/behavior.js` 头部注释指向，**代码不读取** |

> 世界书内容本身由 `views/worldtree.js` 维护并写入 `VP.store`，最终在 `flow.buildSystemPrompt()` 注入；关系网 / 恋恋状态由 `buildRelationText()` / `buildLoveText()` 生成，均属同一链路。

## 五、样式

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `app/css/app.css`（2582 行 ⚠） | 唯一全局样式表：手机外壳 / 桌面与时钟 / 卡片体系 / 4 套预设主题 + 夜间 / 开屏动画 / 图标拖拽 / 各 App 专用类 | 无 JS 导出；类体系 `.vp-scope` `.vcard` `.vrow` `.vr-k/.vr-v` `.vgroup-hd` `.app` `.clock` `.sp-*` `.pf-org-*`；CSS 变量 `--ink*` `--card` `--desk-*` `--bar` | `index.html`（`<link>`）、`sw.js`（ASSETS）、`js/beauty.js`（注入自定义 CSS）、`views/personalize.js`（CSS 编辑器）、`views/beauty.js` |

## 六、静态资源

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `app/icons/icon-192.png`（— 9,039 B） | PWA 192×192 图标 | 无 | `manifest.webmanifest`、`sw.js`（ASSETS） |
| `app/icons/icon-512.png`（— 30,826 B） | PWA 512×512 图标，同时是开屏默认 `logoType='app'` 的 logo | 无 | `manifest.webmanifest`、`sw.js`（ASSETS）、`js/beauty.js`（`APP_ICON`） |
| `app/icons/icon-maskable-512.png`（— 25,817 B） | PWA maskable 图标 | 无 | `manifest.webmanifest`；**未进 `sw.js` ASSETS** |
| `app/icons/apple-touch-icon.png`（— 8,414 B） | iOS 添加到主屏图标 | 无 | `index.html:12`；**未进 `sw.js` ASSETS** |
| `app/lib/mammoth.browser.min.js`（21 行，642,194 B 压缩长行） | 本地化的 docx 解析库（mammoth browser 版），无 CDN 依赖 | 全局 `mammoth` | `js/util.js` 的 `VP.loadMammoth()` 动态 `loadScript`；`sw.js`（ASSETS）；`views/profile.js`、`views/worldtree.js`（经 util 使用） |
| `app/lib/mammoth.LICENSE.txt`（22 行） | mammoth 许可证文本 | 无 | **无引用**（随库附带） |
| `app/_dom.txt`（0 行，空文件） | 疑似历史调试输出残留 | 无 | **无引用** |
| `虚拟小手机AI世界-需求文档.docx`（— 52,512 B） | 需求源文档（功能逻辑依据） | 无 | 人工查阅，**代码不读取** |
| `虚拟小手机AI世界-原型.html`（1064 行 ⚠） | 18 页视觉/交互蓝本，含整套 CSS 类体系 | 无（静态原型） | 人工对照，**代码不读取** |
| `恋恋-开发变更说明-v2.md`（640 行 ⚠） | 恋恋 V2 变更说明文档 | 无 | 人工查阅，**代码不读取** |
| `绵绵机-v1.1.apk`（— 351,818 B） | 已产出的 APK 安装包 | 无 | 发布产物，**代码不读取** |
| `shots/`（99 个 PNG，约 15 MB） | 各阶段验证截图（`01-boot.png` … ） | 无 | 验收留档，**代码不读取**；同构产物按一行汇总，未逐文件展开 |

## 七、构建配置 / 部署元数据

| 路径（行数） | 作用一句话 | 主要导出函数或类 | 被谁引用 |
| --- | --- | --- | --- |
| `app/serve.js`（38 行） | 零依赖静态服务器：端口 8412、`no-store` 响应头、打印局域网访问地址（同时是本地运行入口） | `http.createServer`；`PORT`、`MIME`、`root` | 命令行 `node serve.js` 启动，**无代码引用** |
| `app/sw.js`（45 行） | Service Worker：网络优先 + 离线兜底 + install 预缓存白名单 | `CACHE='vpai-v88'`、`ASSETS`（35 个 JS + CSS + 2 图标 + mammoth + manifest + index） | `index.html:86` 注册 |
| `app/manifest.webmanifest`（17 行） | PWA 清单：名称「绵绵机」、standalone、`start_url`、3 个图标 | 无 | `index.html:11`（`<link rel=manifest>`）、`sw.js`（ASSETS） |
| `app/.workbuddy/applications.yaml`（3 行） | WorkBuddy 应用卡登记（name + locator） | 无 | 平台读取；**代码不引用** |
| `app/.wbapp_POMmZhIN5Mv3VMBW5CH3tZ.genie`（5 行） | 应用卡元数据：appId / name / localDir / appType / entryHtml | 无 | `applications.yaml` 的 locator 指向；**代码不引用** |
| `genicons.js`（90 行） | 零依赖生成 PWA 图标（深色手机 + 绿色聊天气泡，zlib 直写 PNG） | `zlib` 内联 PNG 生成 | **无引用**（一次性脚本，产物已进 `icons/`） |
| `gen_cat_icon.py`（79 行） | 用用户给的猫图生成全套图标（黑底 + 白猫头，PIL） | `PIL.ImageDraw` 绘图脚本 | **无引用**（一次性脚本） |
| `gen_cat_icon2.py`（98 行） | 猫图图标第二版（浅灰底去背白猫贴纸） | `PIL` 绘图脚本 | **无引用**（与上一版互为替代） |
| `serve.log`（4 行） | 本地服务器运行日志 | 无 | **无引用**（运行产物） |
| `serve.err.log`（0 行） | 本地服务器错误日志（空） | 无 | **无引用**（运行产物） |

---

## 八、超过 500 行的文件（⚠ 单独汇总，共 13 个）

| 路径 | 行数 | 说明 |
| --- | --- | --- |
| `app/css/app.css` | 2582 | 单文件承载全部主题、桌面、各 App 样式 |
| `app/js/views/love.js` | 2538 | 恋恋 V2 六个视图 + `VP.love` 全在同一文件 |
| `app/js/views/chat.js` | 2071 | 单聊页：气泡、群聊、引用、撤回、合并、让 AI 先说 |
| `app/js/store.js` | 1923 | 全部业务表 + schema + 默认值 + 归一化 |
| `app/js/views/forum.js` | 1092 | 论坛 App 视图 + 独立配置 store |
| `虚拟小手机AI世界-原型.html` | 1064 | 静态蓝本（非运行时代码） |
| `app/js/views/profile.js` | 984 | 资料页/编辑页 + 整理字段解析器 |
| `app/js/flow.js` | 934 | 提示词组装 + 全部聊天/朋友圈业务流 |
| `app/js/views/relationnet.js` | 904 | 关系图 + 人物档案 |
| `app/js/views/memory.js` | 817 | 记忆档案列表 + 详情 + 搜索 |
| `恋恋-开发变更说明-v2.md` | 640 | 文档 |
| `app/js/views/desktop.js` | 577 | 桌面 + 锁屏 + 拖拽排序状态机 |
| `app/js/views/worldtree.js` | 514 | 世界书两级弹窗 + 批量导入 + 预览 |

> 接近阈值的：`views/chatapp.js` 490、`views/beauty.js` 485、`views/lovechat.js` 467。

## 九、疑似无人引用的文件 / 导出

**A. 文件级：无任何代码引用**

| 路径 | 判断依据 |
| --- | --- |
| `app/_dom.txt` | 0 行空文件，全项目无字符串引用 |
| `app/lib/mammoth.LICENSE.txt` | 仅随第三方库附带的许可证 |
| `genicons.js`、`gen_cat_icon.py`、`gen_cat_icon2.py` | 一次性图标生成脚本，产物 `icons/*.png` 已提交，运行时不加载 |
| `虚拟小手机AI世界-需求文档.docx`、`虚拟小手机AI世界-原型.html`、`恋恋-开发变更说明-v2.md` | 需求/蓝本/变更文档，仅供人工查阅 |
| `绵绵机-v1.1.apk`、`shots/`、`serve.log`、`serve.err.log` | 构建产物 / 验收截图 / 运行日志 |
| `app/.workbuddy/applications.yaml`、`app/.wbapp_*.genie` | 平台侧应用卡登记，浏览器代码不读 |
| `docs/chat-behavior-rules.md` | 只在 `behavior.js` 头部注释被提到，代码不读；但**改规则时须与 `behavior.js` 同步**，不能当死文件删 |

**B. 导出级：有加载、无外部消费者**

| 导出 | 位置 | 依据 |
| --- | --- | --- |
| `VP.personaFields` | `views/profile.js:335` | 全项目仅 `profile.js` 自身出现，疑似为调试/外部挂载预留 |
| `VP.forum` | `views/forum.js` | 全项目仅 `forum.js` 自身使用 |
| `VP.rules.behaviorFallback` | `rules/behavior.js` | 仅同文件 `behaviorText()` 内部兜底使用（属正常设计，非冗余） |

**C. 白名单缺口（会被引用，但离线拿不到）**

| 文件 | 问题 |
| --- | --- |
| `icons/icon-maskable-512.png` | `manifest.webmanifest:15` 引用，但不在 `sw.js` `ASSETS` |
| `icons/apple-touch-icon.png` | `index.html:12` 引用，但不在 `sw.js` `ASSETS` |

`sw.js` 是网络优先，联机时 `fetch` 成功会顺手写缓存，所以只有**离线首次安装/主屏图标**场景可能 404。

**D. 注释里的「幽灵 API」**

`js/chatsdata.js:2,158` 与 `views/chatapp.js:66` 的注释写 `VP.app.show()`，但全项目**没有 `VP.app` 这个对象**；真实实现是 `app.js` 闭包内的 `show()` 加 `VP.go/back/rerender`。按注释去找会找不到，见第十节。

## 十、命名相近、容易混淆的文件

| 易混组合 | 区分要点 |
| --- | --- |
| `js/beauty.js` ↔ `views/beauty.js` | **同名不同目录**：前者是核心（schema、`VP.beauty`、开屏执行），后者是三个设置视图；`index.html` 分别在第 58 行和第 78 行加载 |
| `views/chat.js` ↔ `views/chatapp.js` ↔ `views/lovechat.js` | 单聊会话页（2071 行）／通讯 App 首页+通讯录+朋友圈／恋恋恋爱对话页 |
| `views/love.js` ↔ `js/lovememory.js` ↔ `views/lovechat.js` | 恋恋主 App（定义 `VP.love`）／独立记忆库（定义 `VP.loveMem`）／恋爱对话页 |
| `views/memory.js` ↔ `js/lovememory.js` ↔ `flow.buildMemoryText()` | 记忆档案 App／恋恋长期记忆库／提示词里的记忆段，三者完全不同 |
| `js/apiclient.js` ↔ `views/apiconfig.js` ↔ `views/apilogs.js` | 调用封装 `VP.ai`／方案配置 UI／调用日志 UI |
| `js/clock.js` ↔ `views/clockstyle.js` | 时钟组件核心 `VP.clock`／时钟设置视图 |
| `views/settings.js` ↔ `views/personalize.js` ↔ `views/beauty.js` | 功能开关+整机备份／个性化+CSS 编辑器／主题+开屏 |
| `js/db.js` ↔ `js/store.js` ↔ `js/chatsdata.js` ↔ `js/msgmodel.js` | 四层数据：IndexedDB 封装／业务数据层（schema 真相）／首页缓存投影／消息读取口径 |
| `js/msgmodel.js` ↔ `js/msgmenu.js` | 只差一个字母：消息数据模型 `VP.msgModel`／长按菜单 `VP.msgMenu` |
| `views/worldtree.js` ↔ `js/rules/behavior.js` ↔ `docs/chat-behavior-rules.md` | 世界书（内容）／行为规则（常量）／规则文本存档；**规则正文是双份维护，改一处必须改两处** |
| `gen_cat_icon.py` ↔ `gen_cat_icon2.py` | 同一图标生成脚本的新旧两版，二选一，勿同时改 |
| `app/.workbuddy/applications.yaml` ↔ `app/.wbapp_*.genie` | 应用卡登记（locator）／应用卡元数据实体 |
| `VP.currentView`（`app.js`）↔ 注释里的 `VP.app.show()` | 前者是真实状态变量，后者是不存在的对象，仅出现在注释 |
| `js/roledelete.js` 的 `VP.roleState` / `VP.requests` / `VP.roleDelete` | 三个名字近似的导出同处一文件：状态注册 / 在途请求表 / 删除编排 |
