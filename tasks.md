# 阶段4 · 线下初识模块 任务清单

## [x] T1 数据库升级 `app/js/db.js`

1. `DB_VERSION` 由 `20` 改为 `21`，版本注释补 v21：
   - 新增 `offlineProspects`（初识临时档案，未写入 `aiRoles`，线上通讯录不可见）
   - `aiFriendRelations.friendOrigin` 为行内可选字段，IndexedDB 无字段 schema，无需建列
2. `TABLES` 末尾增加 `'offlineProspects'`，注释说明选择独立 store 的原因（`aiRoles` 直接等于通讯录数据源）。
3. 保留 `init()` 缺表自愈逻辑不变。

验收：`node --check app/js/db.js` 通过；刷新页面后 IndexedDB 中出现 `offlineProspects`。

## [x] T2 初识档案数据层（`app/js/views/offline.js`）

1. 新增常量 `PROSPECT_TABLE='offlineProspects'`、`FRIEND_ORIGIN='offlineMeet'`、`SELF_NODE_ID='offline-me'`。
2. 新增：
   - `normalizeProspect(p)`
   - `getProspect(id)` / `listProspects()`
   - `saveProspect(p)` / `deleteProspect(id)`
   - `getAnyRole(id)`：先 `aiRoles`，再 `offlineProspects`
   - `findRoleChat(roleId)`：取该角色最近一场未归档会话
3. `createChat(role, opts)` 支持 `opts.prospect === true`：标题 `初识邂逅 - 名称`，写 `prospectId`。

## [x] T3 首页按钮与「初识中」入口（`renderOfflineHome`）

1. `.ol-head-slot` 渲染 `<button class="ol-mini ol-head-btn" id="olNewProspect">＋新建邂逅角色（初识）</button>`，点击 `VP.go('offlineProspectForm')`。
2. 在「等待邂逅的角色」之前渲染「初识中 · 待加好友」区块：最新在前，每行头像 + 名称 + 初识背景摘要 + `›`，点击进入最近未归档会话（不存在则新建）。
3. 无档案时不渲染该区块；不影响原角色选择、搜索、开始邂逅逻辑。
4. 初识档案在通讯录不可见（因未写入 `aiRoles`）。

## [x] T4 新建初识表单视图 `offlineProspectForm`

1. `VP.registerView('offlineProspectForm', renderOfflineProspectForm)`。
2. 字段：
   - 头像（点击上传，`VP.pickImageFile` + `VP.shrinkImage(...,200)`）
   - 姓名（必填）
   - 年龄、性别（未填写/女/男/其他）
   - 简介、外貌、人设正文
   - 【二人初识背景】多行文本（必填）
3. 保存：`saveProspect` → `createChat(prospect,{prospect:true})` → `enterChat`。
4. 取消：`VP.back()`；有输入时可二次确认。

## [x] T5 初识对话兼容（`renderOfflineChat`）

1. 角色解析改为 `getAnyRole`，兼容 `offlineProspects`。
2. `buildSystemPrompt(role, allowImage, meetStory)` 增加：
   - `【二人初识背景】<meetStory>`
   - `【线下碰面场景】` 说明（沿用 `SCENE_PROMPT` 语义）
3. 初识态顶部/输入栏上方显示提示条：`初识中 · 尚未添加好友` +【互推名片】按钮；已好友不显示。
4. 复用现有生图、相册归档、背景、退出保存、重置逻辑，`sceneType` 保持 `offline`。

## [x] T6 互推名片与转正

1. `openCardExchange(prospect, chat)`：
   - 第一步选择方向：`user2chat`（我推名片给 TA）/ `chat2user`（请 TA 推名片给我）
   - 第二步双方确认：展示「TA 已接受你的名片」，用户点【接受并添加好友】或取消
2. `becomeOnlineFriend(prospect, chat)`：
   - 以同一 `id` 写 `aiRoles`（`roleStatus:'met'`、`friendOrigin:'offlineMeet'`、`meetStory` 保留）
   - 幂等写 `externalNodes` 的 `offline-me`
   - 写 `aiFriendRelations`：`endA=external:offline-me`、`endB=contact:roleId`、`aiRoleBId=roleId`、`relationStatus:'active'`、`friendOrigin:'offlineMeet'`
   - 删除 `offlineProspects` 档案
   - 更新 `offlineChats`：清 `prospectId`、标题改 `线下邂逅 - 名称`
   - 捕获异常：任一步失败给出 toast，不产生半成品（先写角色与关系，最后删档案）
3. 成功提示：`已添加好友，可前往线上通讯聊天`，提供【前往线上聊天】→ `VP.go('chat',{roleId})`；当前页刷新为已好友态。
4. 未确认退出：档案与会话保留。

## [x] T7 样式（`app/css/app.css`）

1. `.ol-head-slot` 改为 `flex:none`（去掉固定 112px 宽度），新增 `.ol-head-btn`（小号胶囊按钮、`white-space:nowrap`）。
2. `.ol-prospect-list` / `.ol-prospect` 行样式（复用卡片视觉）。
3. `.ol-card-bar` 初识提示条；`.ol-card-actions` 按钮组。
4. 深色主题适配沿用现有 CSS 变量，不新增主题分支除非必要。

## [x] T8 缓存版本（`app/sw.js`）

`CACHE = 'vpai-v130'` → `'vpai-v131'`。

## [x] T9 校验与汇报

1. `node --check app/js/views/offline.js app/js/db.js app/sw.js`
2. 浏览器六项验收：
   - 首页按钮显示、可打开表单
   - 保存后 `aiRoles` 无记录、通讯录无该好友、`offlineProspects` 有记录
   - 初识对话可打开，提示词含初识背景
   - 名片确认后 `friendOrigin='offlineMeet'`、通讯录新增、可进线上聊天
   - 名片未确认退出，档案保留并可继续
   - 原有线下邂逅、相册、线上聊天背景、`sceneType` 正常
3. 输出汇报：修改文件、关键行号、数据库升级说明、测试结果。
4. 清理测试注入数据。
