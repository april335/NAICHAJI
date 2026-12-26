# 任务清单：线上剧情触发转入线下邂逅申请

## T1 标记解析与生成提示（flow.js）
- [x] 新增 `OFFLINE_APPLY_PROMPT`（申请触发规则、标记格式、示例、拒绝后不重复）
- [x] 新增 `parseOfflineApplyMarker(text)`
- [x] 单聊普通回复注入 Prompt（`!extraSystem && !cleanReply && !meta`）
- [x] 回复解析：剥离标记，生成 `kind='offlineApply'` 消息（applyText / sceneHint / status='pending'）
- 验证：`node --check app/js/flow.js` 通过

## T2 线上总结游标隔离（store.js）
- [x] `lastSummarizedId` 跳过 `scene === '线下邂逅'` 的条目
- 验证：`node --check app/js/store.js` 通过；`maybeSummarize` 仍取线上游标

## T3 邂逅结束总结与会话接口（offline.js）
- [x] `normalizeChat` 增 `endingSummaryAt`；`createChat` 初始化该字段
- [x] 新增 `summarizeEncounter(chatId)`：标记结束 → 全量消息 → 生成总结 → `addSummary(scene='线下邂逅')`，幂等
- [x] 设置页「结束本次邂逅事件」改调用 `summarizeEncounter`
- [x] `enterChat(chat, role, from)` 支持 `from`，默认 `'home'`
- [x] 导出 `VP.offline = { listRoleChats, getChat, createChat, enterChat, summarizeEncounter }`
- 验证：`node --check app/js/views/offline.js` 通过

## T4 申请卡片与同意分支（chat.js）
- [x] `bubbleLine` 增 `offlineApply` 卡片（pending/accepted/rejected 三态）
- [x] 按钮点击拦截 `[data-apply]`，走 `ctx.onApply`
- [x] `msgCtx` 增 `onApply`
- [x] `handleOfflineApply` / `setApplyStatus` / `acceptOfflineApply` / `rejectOfflineApply`
- [x] 无进行中 → 新建并 `from:'online'` 进入
- [x] 有进行中 → `VP.pick` 三选一（结束 / 进入 / 新建）
- [x] 拒绝 → 状态持久化、不跳转
- 验证：`node --check app/js/views/chat.js` 通过

## T5 样式（app.css）
- [x] 追加 `.ofa-*` 卡片样式（黑白灰，沿用卡片圆角与按钮风格）
- 验证：浏览器截图确认卡片布局正常

## T6 缓存版本（sw.js）
- [x] `vpai-v173` → `vpai-v174`

## T7 浏览器验证
- [x] 构造 `kind='offlineApply'` 消息可渲染卡片（临时验证页写入 IndexedDB，已删除临时页）
- [x] 拒绝：卡片变已拒绝、不跳转
- [x] 无进行中：同意 → 进入 `offlineChat`（代码路径核对：`ongoingOfflineChats()` 为空时直接 `createChat` + `enterChat(...,'online')`；实机测试环境始终存在进行中会话，未覆盖此分支）
- [x] 有进行中：三选一弹窗与分支（实机验证「进入当前邂逅」与「结束当前邂逅」；「新建邂逅对话」与结束分支共用 `startOfflineChat`，仅跳过总结，代码路径核对）
- [x] 设置页结束按钮写 `eventEnded` 并出现「本次邂逅已结束」
- [x] 互推名片、线上普通回复不受影响（未改动相关代码，控制台无报错）
- [x] 控制台无报错
- 说明：环境无对话 API，结束总结的 AI 文本生成本身无法端到端验证；无 API 时静默降级且不阻塞新建 / 跳转

## T8 汇报
- [x] 汇总改动文件与行号、申请识别位置、卡片组件、进行中判断、三选一、总结写入、跳转逻辑、结构化字段接入情况
- [x] 说明无对话 API 导致 AI 生成无法端到端验证的限制
