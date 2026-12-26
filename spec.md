# 阶段4 · 线下初识模块 规格说明

## 一、目标与范围

在现有纯本地 H5（入口 `app/index.html`，本地服务 `node app/serve.js`，端口 8412）上增量实现「新建邂逅角色（初识）→ 线下初识对话 → 互推名片 → 转为线上好友」闭环。

约束：

- 保留阶段 1/2/3 全部功能：已好友的线下邂逅、相册、线上聊天背景、`sceneType` 标记。
- 新增业务代码集中在 `app/js/views/offline.js`，不改 `chat.js` / `flow.js` 线上主流程。
- 仅允许改动：`app/js/views/offline.js`、`app/js/db.js`、`app/css/app.css`、`app/sw.js`。

## 二、现状结论（已核对）

- `app/js/db.js`
  - `DB_VERSION = 20`（L17）；`TABLES` 末尾为 `offlineChats` / `offlineMessages`（L20-105）。
  - `openIdb()` 的 `onupgradeneeded` 会按 `TABLES` 自动补建缺失 store（L107 起）。
  - `init()` 有缺表自愈：版本已到但缺表时再升一版补建（L165-175）。
  - IndexedDB 为无字段 schema（仅 keyPath `id`），新增普通字段（如 `friendOrigin`）不需要单独建列，只需升级版本以补建新 store。
- `app/js/store.js`
  - 联系人列表来源为 `listRoles()`（L322），`chatapp.js` 通讯录 L326 直接展示全部 `aiRoles`。→ 初识档案若写入 `aiRoles` 会立刻出现在通讯录，不符合要求。
  - 好友关系表 `aiFriendRelations`：`listRelations` L1465，`relate` L1540-1562，`relationEndpoints` L1531，`pruneDanglingRelations` L1594（端点不存在的行会被清理）。
  - 删除角色级联：`deleteRole` L355-400，按 `aiRoleAId/aiRoleBId` 清关系。
  - 角色默认字段 `newRole` L253-286（含 `roleStatus`）；`deleteRole` 只清理 `aiRoles`。
- `app/js/views/offline.js`
  - `renderOfflineHome` L343-425，标题行 L355-358 已有 `.ol-head-slot` 占位；列表外层 `.ol-role-wrap` L359。
  - `renderOfflineChat` L538-777；提示词 `buildSystemPrompt` L237-245；会话创建 `createChat` L139-157；`enterChat` L526-533。
  - 生图/相册归档/背景/重置逻辑可直接复用。
- `app/css/app.css` L3044 起为线下邂逅样式，`.ol-head-slot` L3053。
- `app/sw.js` L5 `CACHE='vpai-v130'`，资源清单已含 `./js/views/offline.js`。

## 三、方案决策

### D1 初识档案存储：独立 object store `offlineProspects`

新增 store `offlineProspects`，字段与 `aiRoles` 基础资料对齐，并增加：

- `meetStory`：二人初识背景（核心专属字段）
- `isPreFriend: true`：待加好友标记（便于检索与后续兼容）

理由：通讯录/群聊/朋友圈等模块均直接读取 `aiRoles`，把未加好友的角色放进 `aiRoles` 会污染线上通讯录，需要改动多处过滤逻辑，违背「尽量解耦、不改核心流程」。独立 store 读写只发生在 `offline.js`，成为好友时再整体合并进 `aiRoles`。

### D2 好友关系写入 `aiFriendRelations` + `friendOrigin`

成为好友时写入一行：

```
{
  id: uuid,
  endA: { type: 'external', id: 'offline-me' },   // 代表「我」的外部节点
  endB: { type: 'contact',  id: role.id },
  aiRoleAId: null,
  aiRoleBId: role.id,
  relationStatus: 'active',
  friendOrigin: 'offlineMeet',
  note: '线下初识',
  createdAt: now,
  revokedAt: null
}
```

- 同时幂等创建 `externalNodes` 行 `{ id:'offline-me', name: 用户昵称或'我', note:'线下初识 · 你自己' }`，保证 `pruneDanglingRelations` 不会清掉关系行。
- 选择外部「我」节点而非「角色与角色自连」：自连会在关系图产生零长度自环，外部节点方案语义正确且可被既有清理逻辑识别。
- 已知副作用：关系图会出现一个「我」节点与好友连线（与恋恋模块的自我节点一致），不影响通讯录与聊天。
- `friendOrigin` 无需建列（IndexedDB 无字段 schema），但必须写入并保留。

### D3 转正合并规则

用户确认互推名片后：

1. 以初识档案同一 `id` 写入 `aiRoles`（保证已有 `offlineChats.aiRoleId` 继续有效）。
2. `roleStatus: 'met'`（线下已初遇，线上不再触发初遇开场白）。
3. 额外落 `friendOrigin: 'offlineMeet'`、`meetStory` 便于追溯。
4. 写入 `aiFriendRelations` 行（见 D2）。
5. 删除 `offlineProspects` 档案；更新对应 `offlineChats`：清 `prospectId`，标题改为 `线下邂逅 - 名称`。
6. 通过 `VP.db.put('aiRoles', ...)` 触发 `touchChatsCache('aiRoles')`，通讯首页缓存自动失效，通讯录出现该好友。

### D4 页面与交互

1. 首页 `.ol-head-slot` 渲染按钮【+新建邂逅角色（初识）】，点击 `VP.go('offlineProspectForm')`。
2. 首页新增「初识中 · 待加好友」区块（仅有档案时显示），列出未加好友的初识角色，点击继续最近一场未归档初识对话；用于中途退出后续聊。
3. 新表单视图 `offlineProspectForm`：
   - 头像（`VP.pickImageFile` + `VP.shrinkImage` 200px）
   - 姓名（必填）、年龄、性别、简介、外貌、人设正文
   - 【二人初识背景】多行文本（必填）
   - 保存：写 `offlineProspects` → `createChat(role, { prospect: true })` → 进入 `offlineChat`；取消返回上一页。
4. `renderOfflineChat` 兼容初识档案：
   - 角色解析顺序：`aiRoles` → `offlineProspects`。
   - 初识态在输入栏上方显示提示条「初识中 · 尚未添加好友」+【互推名片】。
   - 提示词：`buildSystemPrompt(role, allowImage, meetStory)` 追加
     `【二人初识背景】…` 与 `【线下碰面场景】…`（沿用 `SCENE_PROMPT`）。
   - 生图/背景/退出保存/重置沿用原逻辑；`sceneType` 仍为 `offline`。
5. 互推名片弹窗（两步）：
   - 第一步选择方向：「把我的名片推给 TA」/「请 TA 把名片推给我」。
   - 第二步双方确认：「TA 已接受你的名片，是否接受 TA 的名片并添加好友？」→【接受并添加好友】。
   - 成功后提示「已添加好友，可前往线上通讯聊天」，并提供【前往线上聊天】入口 `VP.go('chat', { roleId })`。
   - 未确认直接退出：档案与会话均保留，可从首页「初识中」继续。
6. `sw.js` 缓存版本 `vpai-v130` → `vpai-v131`。

## 四、涉及文件与改动点

| 文件 | 改动 |
| --- | --- |
| `app/js/db.js` | `DB_VERSION 20→21`；`TABLES` 增加 `offlineProspects`；更新版本注释（说明 friendOrigin 为行字段、无需建列） |
| `app/js/views/offline.js` | 初识档案 CRUD、表单视图、首页按钮与「初识中」列表、对话页兼容、提示词注入、名片互推与转正逻辑 |
| `app/css/app.css` | `.ol-head-slot` 改为自适应宽度；新增初识按钮 / 初识列表 / 对话提示条 / 名片弹窗样式 |
| `app/sw.js` | 缓存版本 `v131` |

不改动：`chat.js`、`flow.js`、`store.js`、`chatapp.js`、相册/背景模块。

## 五、验证方案

1. `node --check app/js/views/offline.js app/js/db.js app/sw.js`
2. 启动 `node app/serve.js`，浏览器打开 `http://localhost:8412`
3. 六项验收：
   - 首页标题右侧按钮显示且可进入表单
   - 填写保存后：`aiRoles` 无该角色、通讯录无该好友、`offlineProspects` 有档案
   - 初识对话打开，控制台核对系统提示词含【二人初识背景】
   - 名片确认后：`aiRoles` 新增、`aiFriendRelations.friendOrigin='offlineMeet'`、通讯录出现、可进线上聊天
   - 名片未确认退出：档案保留，首页「初识中」可再次进入
   - 原有已好友线下邂逅、相册归档、线上聊天背景、`sceneType` 正常
4. 测试数据测后清理。

## 六、需要确认

- 同意「初识档案独立 store + 转正时同 id 合并进 `aiRoles`」方案。
- 同意关系行使用外部「我」节点（关系图会出现「我」节点）。
