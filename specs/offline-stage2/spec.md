# 线下邂逅 阶段2 · 业务逻辑接入（Spec）

## 0. 目标与边界

在阶段1静态 UI 之上完成「线下邂逅」业务闭环，包含真实角色、邂逅存档、三种进入方式、对话请求、自动生图、背景、返回与重置。

**硬边界**
- 不修改 `app/js/views/chat.js`、`app/js/flow.js` 的线上通讯主流程。
- 保留 `offlineSettings` 原有页面结构、样式、路由；只在既有卡片上接入真实逻辑，并新增「本场对话背景」卡片。
- 所有新增业务代码集中在 `app/js/views/offline.js`。
- 数据库仅新增两张表，不改变既有表结构与数据。
- 复用线上气泡结构（`.mline` / `.bubble` / `.msg-img` / `.inputbar.wxbar`），不自造聊天外观。

## 1. 数据模型

### 1.1 新增 IndexedDB store（`app/js/db.js`）

- `DB_VERSION`：18 → 19（[db.js L14](file:///e:/xiaoshouji/app/js/db.js#L14)）。
- `TABLES` 末尾追加：`'offlineChats', 'offlineMessages'`（[db.js L17-L62](file:///e:/xiaoshouji/app/js/db.js#L17-L62)）。
- 顶部版本注释补一行：
  `v19：线下邂逅 —— offlineChats（邂逅会话）/ offlineMessages（邂逅消息，sceneType:'offline'）`。
- 升级逻辑沿用 L72-L77 的「缺失即补建」，无需额外迁移。

### 1.2 `offlineChats`（主会话表，`keyPath:'id'`）

用户指定字段全部保留：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | string | 邂逅会话 id（`VP.uuid()`） |
| aiRoleId | string | 角色 id |
| chatApiSchemeId | string | 对话 API 方案 id，`''` = 未选择 |
| imageApiSchemeId | string | 生图 API 方案 id，`''` = 未选择 |
| autoImage | boolean | 线下自动生图开关，默认 `true` |
| globalBackground | object\|null | 创建时的全局背景快照 `{type,value,opacity}` |
| sessionBackground | object\|null | 本场背景，优先级最高 |
| createdAt | number | `VP.now()` |
| updatedAt | number | `VP.now()` |

内部补充字段（实现需要，不改变上述语义）：
- `archived: boolean`：`false` = 可被「继续已有邂逅」选中；`true` = 已归入存档列表。
- `title: string`：`线下邂逅 - 角色名`。
- `lastText: string`：存档列表预览文案。

### 1.3 `offlineMessages`（消息表，`keyPath:'id'`）

严格按用户字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | string | 消息 id |
| chatId | string | 所属邂逅会话 id |
| role | `'user' \| 'ai'` | 发送方 |
| text | string | 文本；纯图片消息可为 `'[图片]'` |
| imageUrl | string | 图片 dataURL（本轮不写相册） |
| sceneType | `'offline'` | 固定线下标识 |
| createdAt | number | 时间戳 |

### 1.4 全局线下配置（复用既有 `offlineConfig`，单行 `id='offline'`）

```js
{ id:'offline',
  globalBackground:{type:'color'|'image', value:'', opacity:100},
  chatApiSchemeId:'', imageApiSchemeId:'', autoImage:true,
  updatedAt:0 }
```

- 首次读取不存在时自动写入默认值。
- 与 `store.js` 中「一角色一条」的 offlineConfig 语义不冲突（角色行 id 为 aiRoleId，全局行 id 固定 `offline`）。

### 1.5 背景优先级

渲染对话页时：
`sessionBackground` → 实时读取的 `offlineConfig.globalBackground` → 会话记录内 `globalBackground` 快照 → 无背景（保留 `.ol-bg` 默认渐变）。

## 2. 首页（`offlineHome` / `offline`）

### 2.1 真实角色
- `VP.db.getAll('aiRoles')`，按 `updatedAt` 倒序。
- 渲染：头像（`role.avatar` dataURL；无头像用 `role.avatarColor` 底色 + 单线人像图标）、`role.name`、`role.persona`（无则 `role.desc`，单行省略）。
- 空态：未创建角色时显示「暂无角色，请先在对话通讯中创建角色」。

### 2.2 搜索
- 顶部搜索按钮展开输入框；`input` 事件按角色名称本地实时筛选（同时匹配 persona 可选，不请求网络）。
- 保留阶段1的 `#olSearchBar / #olSearchInput` 结构与样式。

### 2.3 删除常驻「邂逅方式」
- 移除页面内 `.ol-radio` 三选区块、`#olSavedPanel`、`#olSavedCaret` 及底部提示。
- 页面只保留：搜索、角色列表、【开始邂逅】按钮。

### 2.4 选中与开始
- 点击角色选中并保存 `pickedRoleId`（再次点击取消）。
- 未选中时【开始邂逅】disabled。
- 点击【开始邂逅】弹出「选择邂逅方式」弹窗：
  1. 开启全新邂逅
  2. 继续已有邂逅
  3. 从已保存邂逅列表选择继续
- 弹窗内单选，默认「开启全新邂逅」；「确认」才进入下一步/跳转，「取消」关闭弹窗并停留在首页。

### 2.5 三种分支
- **开启全新邂逅**：先统计该角色现有邂逅段数，弹出二次确认：
  - 「保留旧存档」：把该角色全部旧会话 `archived=true`（保留消息）。
  - 「清除旧存档」：删除该角色全部 `offlineChats` 及其 `offlineMessages`。
  - 两种选择都创建新 `chatId`（复制 `/tmp` 全局配置），随后进入对话页。
  - 无可保留存档时跳过二次确认，直接新建。
- **继续已有邂逅**：取该角色 `archived !== true` 的最新会话；无则 `VP.toast('暂无进行中的邂逅，已为你开启全新邂逅')` 并走新建流程。
- **从已保存邂逅列表选择继续**：弹窗列出该角色全部会话（标题、更新时间、`lastText` 预览）；无存档提示「暂无已保存邂逅」；选中后把该会话 `archived=false`，进入对话页。

### 2.6 弹窗实现
- 在 offline.js 内新增本地 `olDialog({title, html, buttons:[{label, primary, danger, onClick}], onMount})`，复用 `#maskGeneric / #dialogGeneric` 与 `.dialog / .sel` 样式，不修改 `util.js`。

## 3. 对话页（`offlineChat`）

### 3.1 导航栏布局修正（重点）
- 左侧：仅返回箭头 `.back[data-back]`。
- 中间：`线下邂逅 - 角色名`，沿用 `.nav .title` 的绝对定位居中（[app.css L126-L130](file:///e:/xiaoshouji/app/css/app.css#L126-L130)）。
- 最右侧：`⋮` 按钮（`#olMore`，复用 `ICON.more`），点击 `VP.go('offlineSettings', {chatId, roleId, roleName})`。
- CSS 修正：`.ol-nav-btn` 追加 `margin-left:auto;position:relative;z-index:1`（[app.css L3045](file:///e:/xiaoshouji/app/css/app.css#L3045)），保证按钮固定在导航栏最右，禁止出现在返回箭头旁。

### 3.2 消息加载与渲染
- 进入时 `VP.db.getAll('offlineMessages')` 过滤 `chatId`，按 `createdAt` 升序渲染。
- 气泡复用阶段1 `line()`：
  - AI：`.mline` + 角色头像 + `.bubble`（`.who` 角色名）。
  - 用户：`.mline.me` + 用户占位头像 + 绿色气泡。
  - 文本：`<span class="msg-text"><span class="ol-chip">线下</span>正文</span>`。
  - 图片：`<div class="msg-img"><img src="imageUrl"></div>`，气泡加 `img-bubble`。
- 空记录显示 `.day`「线下邂逅 · 初次见面」。
- 新消息追加后 `scrollTop = scrollHeight`。

### 3.3 发送前校验
- 发送时**实时读取**会话记录（保证设置页改动下一轮生效，本轮不改旧请求）。
- `chatApiSchemeId` 为空 → 拦截发送，`VP.alert` 提示「请先选择对话 API」，提供「去选择」直达设置页；不写用户消息、不发请求。
- 方案解析：`VP.store.getScheme(id)` 读取方案，校验 `schemeType='chat'`、`status='active'`，`VP.crypto.decrypt(apiKeyEnc)` 得到 apiKey；方案失效同样拦截并提示重新选择。

### 3.4 对话请求
- 复用 `VP.ai.callChat`（[apiclient.js L88](file:///e:/xiaoshouji/app/js/apiclient.js#L88)）。
- 请求参数：
  - `scheme`：上述解析后的方案（含 apiKey）。
  - `messages`：`system` + 最近 24 条历史（`user → user`，`ai → assistant`，图片消息用 `text || '[图片]'`）。
  - `aiRoleId`、`aiName`。
- system prompt：
  - 角色人设：`role.persona`（空则用 `role.desc`）。
  - 线下场景提示词：`本次为线下二人现实碰面的邂逅互动，你们身处同一现实空间，可自然描写动作、神态、环境与语气；不要提及线上聊天、消息或手机。`
  - 可选发图指令（仅当 `autoImage !== false` 且有生图方案）：单独一行输出 `IMAGE: 画面描述`。
- 用户消息先写入 `offlineMessages` 并上屏；AI 回复期间显示打字/加载气泡（`.ol-typing`）。
- 请求成功：写入 `role:'ai'` 的文本消息并渲染。
- 请求失败：移除加载气泡，`VP.toast('回复失败，请检查对话 API 设置', true)`（`VP.ai` 自身仍会落 apiLogs）。
- `res.aborted`（离开页面/删除角色）时不再写库、不再渲染。

### 3.5 自动生图
- 条件：`chat.autoImage !== false` 且设置页已选生图方案（`imageApiSchemeId` 非空、active）。
- 解析 IMAGE 标记：本地实现与线上一致的 `parseImageMarker`（`/^\s*IMAGE\s*[:：]\s*(.*)$/i`，取第一处，剥离所有同类行，见 [flow.js L632-L645](file:///e:/xiaoshouji/app/js/flow.js#L632-L645)）。
- 生图调用：`VP.ai.callImage`（[apiclient.js L294](file:///e:/xiaoshouji/app/js/apiclient.js#L294)）：
  - `{scheme, prompt, aiRoleId: roleId, chatId: roleId, aiName, withRef:true}`（参考图继续复用线上 `chat_setting_{roleId}`，与阶段1「参考图配置与线上共用」一致）。
  - 生图 prompt：`线下邂逅纪录照片：围绕用户与角色的线下共同经历与互动分享，` + IMAGE 场景描述。
- loading：调用前在消息末尾插入生图加载气泡（`.ol-load`，文案「正在生成照片…」）。
- 成功：移除 loading，写入 `offlineMessages`：`text:'[图片]'`、`imageUrl:imageBase64`、`sceneType:'offline'`，渲染图片气泡。
- 失败：移除 loading，写入并渲染兜底文本 `IMAGE: 场景描述`（保留角色原文），`VP.toast` 提示生图失败。
- 生图参考图超限：沿用 `imgRes.refError` toast 提示。
- 相册写入本轮不做（`imageUrl` 已落库，阶段3再接入 `VP.store.addAlbumImage`）。

### 3.6 背景渲染
- `.ol-bg#olBgLayer` 按 1.5 优先级取背景：
  - `color`：`background:<value>`；`opacity:<opacity/100>`。
  - `image`：`background-image:url(<value>)`、`background-size:cover`、`background-position:center`、`opacity`。
- 无有效背景时保留 CSS 默认渐变。

### 3.7 退出与重置
- 返回：
  - `params.from === 'online'`：`VP.back()` 回原线上通讯界面。
  - 其他：`VP.go('offlineHome')`。
  - 两种情况都 `VP.toast('本次邂逅已自动保存')`（消息在发送时已实时落库）。
- 重置：
  - 设置页 `#olReset` → `VP.confirmDanger` 二次确认 → 清除当前 `chatId` 全部 `offlineMessages`（`VP.db.purge('offlineMessages', (t,row)=>row.chatId===chatId)`）→ 更新 `chat.updatedAt`、`lastText=''` → 清空对话页 DOM 或提示「已重置」。
  - 不影响角色资料、线上会话、`offlineChats` 记录本身。

## 4. 设置页（`offlineSettings`，保留原有结构与路由）

参数：`{chatId?, roleId?, roleName?}`。

### 4.1 全局背景卡片（原有）
- 读取 `offlineConfig.globalBackground` 回填类型、色块、透明度。
- 「纯色 / 上传图片」分段真实切换并持久化。
- 「更换背景」：
  - 纯色 → 隐藏 `<input type="color">` 触发取色，变更即保存。
  - 图片 → `VP.pickImageFile` + `VP.shrinkImage(dataUrl, 1080)` 压缩后保存。
- 透明度滑块：`input` 实时更新百分比，`change` 持久化。
- 保存后同步更新当前会话记录的 `globalBackground` 快照。

### 4.2 新增：本场对话背景卡片（仅当 `chatId` 存在）
- 分段：跟随全局 / 纯色 / 上传图片。
- 选择「跟随全局」→ `sessionBackground = null`。
- 选择纯色/图片 → 写入 `sessionBackground`（含 opacity），优先级高于全局。
- 复用同一个取色/上传/透明度控件逻辑。

### 4.3 对话 API / 生图 API（原有下拉）
- `VP.store.listSchemes()`（[store.js L1749](file:///e:/xiaoshouji/app/js/store.js#L1749)）按 `schemeType` 且 `status==='active'` 过滤。
- `VP.pick` 弹窗：第一项「未选择」（value `''`），其余显示方案名。
- 选择后同时写入当前会话记录与 `offlineConfig` 默认值；页面文案变为方案名，未选择显示「未选择」。
- 发送时才读取会话记录，因此「下一轮生效」自然成立。

### 4.4 自动生图开关（原有）
- 读取 `chat.autoImage !== false`（无 chatId 时读全局配置）回填 `.switch.on`。
- 点击持久化到会话记录与全局配置，toast 反馈。

### 4.5 重置（原有按钮）
- 按 3.7 执行。

## 5. 文件级变更清单

| 文件 | 变更 |
| --- | --- |
| `app/js/db.js` | `DB_VERSION` 18→19；`TABLES` 追加 `offlineChats`、`offlineMessages`；版本注释补 v19。 |
| `app/js/views/offline.js` | 重写为阶段2：可复用工具（`olDialog`、配置/会话/消息 CRUD、scheme 解析、prompt 构建、IMAGE 解析、背景样式）；首页真实角色与弹窗流程；对话页消息/请求/生图/保存/重置；设置页真实读写；删除阶段1占位注释与静态数据。 |
| `app/css/app.css` | `.ol-nav-btn` 增加 `margin-left:auto;position:relative;z-index:1`；新增 `.ol-ava img`、`.ol-typing`、`.ol-load`、`.ol-empty`、存档列表/模式弹窗少量样式；不改既有选择器。 |
| `app/sw.js` | `CACHE` 由 `vpai-v126` → `vpai-v127`（[sw.js L5](file:///e:/xiaoshouji/app/sw.js#L5)）。 |

**不改动**：`chat.js`、`flow.js`、`store.js`、`apiclient.js`、`util.js`、`app.js`、`index.html`、`desktop.js`。

## 6. 验收与测试矩阵

### 6.1 静态检查
1. `node --check app/js/views/offline.js`
2. `node --check app/js/db.js`
3. `node --check app/sw.js`

### 6.2 浏览器测试（桌面 → 线下邂逅）
| # | 用例 | 预期 |
| --- | --- | --- |
| 1 | 打开首页 | 显示真实角色头像/名称/persona；无「邂逅方式」常驻区块 |
| 2 | 搜索输入角色名 | 列表实时筛选；清空恢复 |
| 3 | 未选角色看【开始邂逅】 | disabled |
| 4 | 选中角色→开始邂逅 | 弹「选择邂逅方式」三选项；取消停留首页 |
| 5 | 选「开启全新邂逅」→确认 | 有旧存档时二次弹窗「保留/清除」；选择后进入对话页 |
| 6 | 选「继续已有邂逅」 | 进入最近未归档会话并加载历史消息 |
| 7 | 选「从已保存列表」 | 弹存档列表；选择后进入对应会话 |
| 8 | 对话页导航栏 | 左仅返回箭头，标题居中，⋮ 在最右；点击进设置页 |
| 9 | 未选对话 API 直接发送 | 拦截并提示去选择；不产生消息 |
| 10 | 选择对话 API 后发送 | 用户消息落库上屏；加载气泡；AI 回复带「线下」标识 |
| 11 | 对话中切换 API | 当前轮不受影响，下一轮使用新方案 |
| 12 | autoImage 开 + 生图方案 | 出现生图 loading；成功后显示图片并落库 imageUrl |
| 13 | 生图失败 | loading 消失；显示 `IMAGE: 场景描述` 原文气泡；提示失败 |
| 14 | autoImage 关 | 不解析 IMAGE、不请求生图，原文正常显示 |
| 15 | 全局背景改纯色/图片/透明度 | 对话页 `.ol-bg` 立即按新背景渲染 |
| 16 | 本场背景设置 | 覆盖全局背景；切「跟随全局」恢复全局 |
| 17 | 返回 | toast「本次邂逅已自动保存」；回角色选择首页 |
| 18 | 重置本次邂逅 | 二次确认；确认后消息清空，重新进入无历史 |
| 19 | SW 更新 | DevTools Application 缓存名变为 `vpai-v127`，离线可打开 offline 页面 |

### 6.3 汇报项
1. 新增数据库初始化代码位置：`db.js` DB_VERSION/TABLES 行号 + offline.js 内配置/会话/消息初始化函数位置。
2. 请求封装调用位置：`VP.ai.callChat` 调用行号。
3. 生图调用位置：`VP.ai.callImage` 调用行号。
4. 全部测试结果（逐条 PASS/FAIL + 失败原因）。

## 7. 风险与约束

- **不触碰线上链路**：不改 chat.js / flow.js；离线模块自带 prompt 与 IMAGE 解析，避免共享状态。
- **IndexedDB 升级**：版本 18→19 只新增 store，旧库打开时自动补建；localStorage 降级模式同样按 `TABLES` 读写。
- **方案中途切换**：发送时读会话记录，天然满足「下一轮生效」；同一轮内不重复解析。
- **离开页面中断**：`VP.viewLife` 会中断在途请求，`callChat` 返回 `aborted`，代码必须直接 return，避免写入半截 AI 消息。
- **大图体积**：背景图压缩到 1080 宽；生图 base64 直接存 `offlineMessages.imageUrl`，与线上消息存储方式一致。
- **角色删除**：本轮不额外处理；`offlineChats.aiRoleId` 成为悬空数据也不会影响页面（首页只展示存在的角色）。阶段3可补清理。

## 8. 需要用户确认的点

1. 设置页新增「本场对话背景」卡片（用于 sessionBackground），其余结构不动 —— 是否接受？
2. 退出时的「保存提示」用 `VP.toast('本次邂逅已自动保存')`，不弹阻塞对话框 —— 是否接受？
3. 「继续已有邂逅」在无未归档会话时自动转为新建（并提示）—— 是否接受？
