# 规格：线上剧情触发转入线下邂逅申请（含邂逅结束总结记忆）

## 1. 目标与范围
在线上单聊中，由 AI 根据剧情自然生成「转入线下邂逅」申请，聊天流渲染自定义申请卡片（同意 / 拒绝）；
同意时按当前 Chat 是否已有进行中邂逅分支；结束旧邂逅时自动生成整段邂逅总结并写入全局 `aiMemories`，
同时修复「线下邂逅记忆在线上读不到」（根因：结束邂逅时从未生成整段总结，只有阈值分段总结）。

不做：礼物、头像同步、回复字数、主动消息、结束按钮外观、重生成/编辑/删除、阈值自动总结、图片预览删除、恋恋/论坛/朋友圈、互推名片。

## 2. 现状结论（已确认的代码位置）
- `app/js/flow.js`
  - `sendMessage(roleId, text, opts)` L650；单聊唯一回复落库入口（群聊走独立 `sendGroup`，恋恋邀请带 `extraSystem`）。
  - 标记解析：`parseMoneyMarkers` L618、`parseImageMarker` L633；回复正文处理 L775-L908；附加卡片消息 L858-L867。
  - 记忆注入：`buildMemoryText` L288，已读取 `summaryList` 并输出 `【对话回顾 · 序号】（场景）`（L315-L330）。
- `app/js/store.js`
  - `addSummary` L709（含 `scene`）；`generateSummaryText` L1249；`lastSummarizedId` L695。
  - `maybeSummarize` L1358 用 `lastSummarizedId` 作为线上总结游标。
- `app/js/views/offline.js`
  - `createChat` L217；`listRoleChats` L208；`getChat` L203；`enterChat` L1330（`VP.go('offlineChat',{..., from:'home'})`）。
  - `generateOfflineSummary` L325、`autoMemoryTick` L349（阈值分段总结，已存在）。
  - 结束按钮 L2913-L2933（只写 `eventEnded`，未生成总结）。
  - `offlineChat` 返回逻辑 L1944-L1949：`params.from === 'online'` → `VP.back()`，否则回 `offlineHome`。
- `app/js/views/chat.js`
  - `bubbleLine` L182（`kind` 分支 L235-L295；气泡点击 L319-L344）；`msgCtx` L775；`paintAiReply` L1215。
- `app/css/app.css`：卡片样式所在文件。
- `app/sw.js` L5：`CACHE = 'vpai-v173'`。

## 3. 设计决定
### 3.1 AI 结构化返回（标记 → 消息字段）
- 新增标记行（必须单独一行，正文之外）：
  - `[[offlineApply:申请描述|场景词]]`
- 兼容行式写法：`OFFLINE_APPLY: 申请描述 | 场景词`（便于模型不稳定时兜底）。
- 解析结果映射为消息字段：
  - `kind: 'offlineApply'`
  - `applyText`（申请描述，贴合剧情）
  - `sceneHint`（吃饭 / 散步 / 图书馆 / 见面…）
  - `status: 'pending' | 'accepted' | 'rejected'`
- 标记只从展示正文剥离；不写入长期记忆；不触发额外总结。

### 3.2 触发 Prompt
仅在单聊普通回复时追加（与 IMAGE 指令同条件：`!opts.extraSystem && !opts.cleanReply && !opts.meta`），
要求「剧情合适才触发、贴合当前剧情、用户拒绝后不要立刻重复」，并给出上述标记格式与示例。

### 3.3 申请卡片
- `bubbleLine` 新增 `msg.kind === 'offlineApply'` 分支：
  - 标题「线下邂逅邀请」，主内容 `applyText`，小字「将转入线下邂逅场景」。 
  - pending：同意 / 拒绝 两个按钮（`data-apply="accept|reject"`）。
  - accepted：状态「已同意，正在进入线下邂逅」。
  - rejected：状态「已拒绝」。
- 按钮点击在气泡通用 `onclick` 内优先拦截，不打开长按菜单，也不触发红包/语音等分支。
- 气泡长按菜单保持原样（仍可引用 / 撤回）。

### 3.4 同意后的分支（chat.js 内实现）
查询 `VP.offline.listRoleChats(role.id)`，进行中定义：`archived !== true && eventEnded !== true`。
- 无进行中：`createChat(role)` → 状态 accepted → `enterChat(chat, role, 'online')`。
- 有进行中：`VP.pick` 三选一，标题固定：
  「当前已经有进行中的线下邂逅，你希望怎么处理？」
  - `结束当前邂逅`：旧会话 `summarizeEncounter(old.id)`（内部先标记 `eventEnded`，再整段总结写 `aiMemories`）→ `createChat(role)` → 进入新会话。
  - `进入当前邂逅`：不新建、不总结 → 进入旧会话。
  - `新建邂逅对话`：旧会话保持进行中、不总结 → `createChat(role)` → 进入新会话。
- 三个选项都先将申请消息状态置 `accepted` 并持久化。
- 从线上进入统一传 `from:'online'`，返回键回到原线上聊天页（不做强制跳转）。

### 3.5 拒绝
- 申请消息 `status='rejected'` 持久化，卡片就地更新为已拒绝。
- 不跳转、不新建、不总结；同一申请不可再次操作。

### 3.6 结束邂逅自动总结（offline.js 统一逻辑）
新增 `summarizeEncounter(chatId)`：
1. `getChat` → 若 `eventEnded` 已为 true 仍可继续（幂等保护：同一会话只写一条结束总结，见 3.7）。
2. 标记 `eventEnded=true`、`eventEndedAt=now`、`autoMsg=false`，写库。
3. `listMessages(chatId)` 全部消息；为空则返回。
4. `getAnyRole(aiRoleId)` → `generateOfflineSummary(role, chat, msgs)`（现有函数，scene 文案「线下邂逅」）。
5. 成功则 `VP.store.addSummary(aiRoleId, { text, fromMessageId:首条.id, toMessageId:末条.id, scene:'线下邂逅' })`。
6. 失败/无 API 静默返回，不阻塞后续「新建并进入」；原始 `offlineMessages` 不删除。
- 设置页「结束本次邂逅事件」按钮改为调用 `summarizeEncounter(chat.id)`，保持同一逻辑。
- 与阈值自动总结（`autoMemoryTick`）共存：前者是整段总结，后者是分段总结，互不改写对方游标。

### 3.7 幂等
`offlineChats` 增加 `endingSummaryAt`（结束总结写入时间）。`summarizeEncounter` 若已存在该字段则跳过生成，避免重复点击 / 双路径写重复总结。
`normalizeChat` 补默认 `endingSummaryAt: 0`。

### 3.8 线上可读取（修复专项）
- 结束总结写入 `aiMemories.summaryList`，`scene='线下邂逅'`；`buildMemoryText` 已能读取并标注场景，无需改读取逻辑。
- 修复冲突：`lastSummarizedId` 跳过 `scene === '线下邂逅'` 的条目。
  原因：线下总结的 `from/toMessageId` 是 `offlineMessages` 的 id，若被线上 `maybeSummarize` 当作游标，
  会因在 `chatMessages` 中找不到而令线上总结永久停摆。跳过后两套总结互不干扰。

### 3.9 对外接口
`offline.js` 末尾新增最小导出（不改变既有行为）：
```js
VP.offline = {
  listRoleChats, getChat, createChat,
  enterChat: (chat, role, from) => enterChat(chat, role, from),
  summarizeEncounter
};
```
`enterChat(chat, role, from)` 新增第三参数，默认 `'home'`，兼容所有旧调用点。

## 4. 精确改动清单
1. `app/js/flow.js`
   - 在 `parseImageMarker` 后新增 `parseOfflineApplyMarker(text)`：
     - 正则 `\[\[offlineApply\s*[:：]\s*([^\]\|]*)(?:\|([^\]]*))?\]\]`；
     - 行式 `/^\s*OFFLINE_APPLY\s*[:：]\s*(.*)$/i`，按 `|` 拆场景；
     - 去掉所有匹配行，返回 `{ text, applyText, sceneHint }`。
   - `sendMessage` 内 IMAGE Prompt 之后（约 L690）追加 `OFFLINE_APPLY_PROMPT`（常量放 `parseImageMarker` 附近）。
   - 回复处理中，在 IMAGE 解析之后（约 L818）解析申请标记并从 `base` 剥离（条件 `!opts.cleanReply && !opts.meta`）。
   - 在附加卡片消息段（约 L858-L867）之后追加申请消息：
     `addMessage(session,'ai', '[线下邂逅申请] '+applyText, false, undefined, { kind:'offlineApply', applyText, sceneHint, status:'pending' })`；加入 `aiMsgs`；若 `!aiMsg` 则赋值为该消息。
2. `app/js/store.js`
   - `lastSummarizedId` L695-L700：跳过 `scene === '线下邂逅'` 的条目（附注释说明）。
3. `app/js/views/offline.js`
   - `normalizeChat` 增 `c.endingSummaryAt = Number(c.endingSummaryAt) || 0;`。
   - `createChat` 初始对象增 `endingSummaryAt: 0`。
   - `autoMemoryTick` 之后新增 `summarizeEncounter(chatId)`（见 3.6/3.7）。
   - `enterChat(chat, role, from)` 第三参数，`VP.go` 的 `from` 使用 `from || 'home'`。
   - 设置页结束按钮 `onOk`（L2921-L2930）改为 `await summarizeEncounter(chat.id)`，toast「本次邂逅已结束，已生成邂逅总结记忆」。
   - 文件末尾 `registerView` 前导出 `VP.offline`。
4. `app/js/views/chat.js`
   - `bubbleLine` L235-L295 增 `offlineApply` 卡片 HTML。
   - 气泡 `onclick`（L319-L344）最前加入 `[data-apply]` 拦截，调用 `ctx.onApply(msg, action)`。
   - `msgCtx`（L775）增 `onApply: (m, action) => handleOfflineApply(m, action)`。
   - `renderChat` 内新增 `handleOfflineApply`、`setApplyStatus`、`acceptOfflineApply`、`rejectOfflineApply`：
     - `setApplyStatus`：写库 `status`，并就地更新卡片按钮/状态文案（失败 toast）。
     - `acceptOfflineApply`：按 3.4 分支；`accepted` 先持久化再跳转。
     - `rejectOfflineApply`：按 3.5。
   - 三选一使用 `VP.pick`（标题固定文案），回调内执行对应分支。
5. `app/css/app.css`
   - 文件末尾新增 `.ofa-bubble / .ofa-card / .ofa-head / .ofa-text / .ofa-note / .ofa-btns / .ofa-btn / .ofa-btn.primary / .ofa-state`，
     沿用黑白灰与既有卡片圆角、字号、按钮风格。
6. `app/sw.js`
   - `vpai-v173` → `vpai-v174`。

## 5. 校验步骤（对应需求 13 条）
1. 有 API：合适剧情回复中出现申请标记 → 卡片展示 `applyText`，正文不残留标记。
2. 无进行中：同意 → 新建并进入 `offlineChat`，返回键回线上聊天页。
3. 有进行中：同意 → 三选一弹窗标题与三个选项文案正确。
4. 结束当前邂逅：旧会话 `eventEnded=true`、`endingSummaryAt>0`；`aiMemories.summaryList` 新增 `scene='线下邂逅'` 整段总结；随后新会话创建并进入；旧 `offlineMessages` 数量不变。
5. 进入当前邂逅：不新建会话、不新增总结。
6. 新建邂逅对话：旧会话仍 `eventEnded=false`、无新增总结；新会话独立 `id`。
7. 设置页结束按钮：同样生成一条 `scene='线下邂逅'` 总结；重复点击不重复生成。
8. 回到线上聊天发一条消息：请求 system 中包含该条「【对话回顾 · N】（线下邂逅）」，即线上可读取。
9. 拒绝：卡片变「已拒绝」，不跳转；同一条不可再点。
10. 互推名片：`from:'online'` 返回线上、名片流程不变。
11. 线上自动回复/手动回复/记忆读取不受影响；`maybeSummarize` 仍按线上游标工作（`node --check` + 逻辑核对）。
12. 控制台无报错（浏览器验证）。
13. `sw.js` 版本递增，刷新后新资源生效。

## 6. 验证限制
当前环境无对话 API，无法端到端生成真实 AI 回复。可验证：标记解析、卡片渲染、三选一、状态持久化、会话创建/跳转、结束按钮写库、总结链路在无 API 时静默降级且不阻塞、控制台无报错。需如实汇报该项限制。

## 7. 审批
请确认以上规格后开始实施；实施完成后按「改动文件 / 行号 / 各逻辑位置 / 结构化字段接入情况」汇报。
