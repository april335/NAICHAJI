# 线下邂逅 阶段2 · 任务清单（tasks.md）

> 依赖顺序执行；每完成一项勾选并记录验证证据。所有改动限定在 offline 模块与 db/sw/css 的最小必要范围。
>
> 补充：开发中发现「线下邂逅两表缺表」导致 `NotFoundError`，`DB_VERSION` 最终为 20，并加了缺表自愈；SW 缓存最终为 `vpai-v128`。

## T1 数据库建表与升版
- [x] `app/js/db.js`：`DB_VERSION` 18 → 19（因修复升级中断缺表，最终 20）
- [x] `TABLES` 追加 `'offlineChats', 'offlineMessages'`
- [x] 顶部版本注释补 v19 / v20（线下邂逅两表 + 缺表修复）
- [x] `node --check app/js/db.js`
- 验收：两张表已注册；打开旧库会触发升级补建；缺表时 init 自动再升一版补建。

## T2 offline.js 基础层
- [x] 本地 `olDialog({title, html, buttons, onMount})`（复用 `#maskGeneric/#dialogGeneric`）
- [x] `getConfig/saveConfig`（`offlineConfig` id=`offline`，默认空 API、autoImage=true）
- [x] `getChat/listRoleChats/createChat/updateChat/archiveRoleChats/deleteRoleChats`
- [x] `listMessages/addMessage/clearChatMessages`（严格字段：id/chatId/role/text/imageUrl/sceneType:'offline'/createdAt）
- [x] `resolveScheme(id, type)`（getScheme + status + decrypt）
- [x] `parseImageMarker` 本地实现
- [x] `buildSystemPrompt(role, allowImage)`
- [x] `normalizeBg/bgCss/effectiveBg` 与背景优先级解析
- 验收：`node --check app/js/views/offline.js` 通过。

## T3 首页改造
- [x] 删除常驻「邂逅方式」三单选、`#olSavedPanel`、`#olSavedCaret` 与静态提示
- [x] `VP.db.getAll('aiRoles')` 真实角色，按 updatedAt 倒序
- [x] 渲染真实头像（avatar dataURL / avatarColor + 图标）、名称、persona 简介
- [x] 搜索框本地实时筛选
- [x] 选中角色保存 `picked`，控制【开始邂逅】disabled
- [x] 【开始邂逅】→「选择邂逅方式」弹窗（三项，默认全新，确认/取消）
- [x] 开启全新 → 二次弹窗「保留旧存档 / 清除旧存档」→ 新建 chatId
- [x] 继续已有 → 最近 `archived!==true` 会话；无则提示并新建
- [x] 从已保存列表 → 存档弹窗选择进入
- 验收：用例 1-7、17（浏览器 PASS）。

## T4 对话页业务
- [x] 导航栏：左返回、标题居中、⋮ 最右（CSS `.ol-nav-btn{margin-left:auto}`）
- [x] ⋮ → `VP.go('offlineSettings',{chatId,roleId,roleName})`
- [x] 加载 `offlineMessages` 并按序渲染（文本/图片、线下 chip、角色头像）
- [x] 发送：实时读会话 → 未选/失效对话 API 拦截并直达设置
- [x] 写用户消息 + 打字气泡 + `VP.ai.callChat`（人设 + 线下场景 + 历史 24 条）
- [x] 成功写 AI 消息；失败移除气泡并 toast；`aborted` 直接返回
- [x] 自动生图：条件判断、loading 气泡、`callImage`、成功写 imageUrl、失败回写 `IMAGE:` 原文、refError 提示
- [x] 背景按 session > global 渲染
- [x] 返回：`from==='online'` → `VP.back()`；否则 `VP.go('offlineHome')`；均 toast 自动保存
- 验收：用例 8-14、17；其中 10-14 因当前浏览器无可用 API 方案，仅完成代码与静态核对（运行时报 BLOCKED）。

## T5 设置页真实逻辑
- [x] 全局背景：类型切换、取色、上传压缩、透明度持久化
- [x] 新增「本场对话背景」（仅 chatId）：跟随全局/纯色/图片/透明度
- [x] 对话 API / 生图 API：`listSchemes` 过滤 active+type，`VP.pick`，默认空，写入会话+全局配置
- [x] autoImage 开关真实回填与持久化
- [x] 重置：二次确认 → `purge offlineMessages` → 更新会话 updatedAt/lastText
- 验收：用例 15、18 浏览器 PASS；16 见 checklist 说明。

## T6 样式与 SW
- [x] `app/css/app.css`：修正 `.ol-nav-btn` 右侧固定；新增 `.ol-ava img`、`.ol-typing`、`.ol-load`、存档/模式弹窗辅助样式
- [x] `app/sw.js`：`CACHE` v126 → v128（含 db.js 修复）
- [x] `node --check app/sw.js`
- 验收：导航栏 ⋮ 在最右已浏览器 PASS。

## T7 全量验证与汇报
- [x] 三条 `node --check`
- [x] 浏览器执行 6.2 测试矩阵，结果见 `checklist.md`（API 相关 5 项因无可用方案 BLOCKED）
- [x] 汇报四项：数据库初始化位置、callChat 调用位置、callImage 调用位置、测试结果
- 验收：测试结果逐条有证据；BLOCKED 项已写明原因与复测方法。
