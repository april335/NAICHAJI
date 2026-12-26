# 线下邂逅 阶段2 · 验收清单（checklist.md）

> 环境：本地 `http://127.0.0.1:8412/index.html`（`node app/serve.js`）。
> 说明：当前浏览器档案中**没有任何 active 的对话/生图 API 方案**（设置页弹出列表仅有「未选择」），因此真实请求类用例无法发起，标记 BLOCKED，并给出复测方法。

## 静态检查

- [x] `node --check app/js/views/offline.js` → 通过
- [x] `node --check app/js/db.js` → 通过
- [x] `node --check app/sw.js` → 通过

## 浏览器测试矩阵

- [x] 1. 首页真实角色：显示 4 条 `aiRoles` 真实记录（姓名/简介），无「角色名称占位」，无「邂逅方式」常驻三单选。PASS
- [x] 2. 搜索筛选：输入不匹配词显示「没有匹配的角色」，清空恢复全部。PASS
- [x] 3. 未选角色时【开始邂逅】disabled。PASS
- [x] 4. 选中角色后按钮可用；点击弹出「选择邂逅方式」三项；取消停留首页。PASS
- [x] 5. 开启全新邂逅：有旧存档时弹「是否保留原有邂逅」，点「保留旧存档」后进入新会话。PASS
- [x] 6. 继续已有邂逅：进入当前未归档会话。PASS
- [x] 7. 从已保存列表：弹出「已保存的邂逅」2 条，点击进入对应会话。PASS
- [x] 8. 对话页导航：左仅有返回箭头、标题「线下邂逅 - 测试角色」居中、⋮ 在导航栏最右侧；点 ⋮ 进入设置页。PASS
- [x] 9. 未选对话 API 发送「你好」：弹出「未选择对话 API」，对话区无新增气泡。PASS
- [ ] 10. 选对话 API 后发送：BLOCKED —— 无 active 对话方案可测。复测：对话通讯 → 我的 → 设置 → API 方案，配置并启用一套对话 API 后重试。
- [ ] 11. 中途切换 API 下一轮生效：BLOCKED —— 同上。代码保证每轮 `doSend` 重新 `getChat` 并解析方案。
- [ ] 12. 自动生图 loading / 成功写 imageUrl：BLOCKED —— 无 active 生图方案。
- [ ] 13. 生图失败回写 `IMAGE: 场景`：BLOCKED —— 无生图方案触发；代码路径已静态核对。
- [ ] 14. autoImage 关闭：BLOCKED（运行时）—— 开关与持久化代码已核对；无生图方案无法观察差异。
- [x] 15. 全局背景切「纯色」保存后，返回对话页 `.ol-bg` 为纯色（evaluate：`bgImage:none`）。PASS
- [ ] 16. 本场背景覆盖全局 / 切回跟随全局：BLOCKED（本轮浏览器验证被中断）；代码已实现 session > global，可复测。
- [x] 17. 退出对话页：出现「本次邂逅已自动保存」，回到角色选择首页；再次「继续已有邂逅」可恢复。PASS
- [x] 18. 重置：弹出二次确认，确认后提示「本次邂逅已重置」，返回对话页消息区为空（「线下邂逅 · 初次见面」）。PASS
- [x] 19. SW：`CACHE` 已升到 `vpai-v128`（静态核对）。运行时缓存名可在 DevTools → Application → Cache Storage 复测。

## 本次修复：NotFoundError（缺表）

- 现象：`NotFoundError: Failed to execute 'transaction' on 'IDBDatabase': One of the specified object stores was not found.`
- 原因：数据库版本已升到目标值但 `offlineChats / offlineMessages` 未成功建表（升级中断/版本已到 19 未触发 onupgradeneeded），后续事务访问缺表。
- 修复：
  1. `db.js` `DB_VERSION` 19 → 20，强制再触发一次升级补建两表；
  2. `db.js` `init()` 增加缺表自愈：打开后校验 `TABLES`，缺表则关闭连接、版本 +1 再打开补建；
  3. `db.js` 连接增加 `onversionchange`，多标签页时主动让出连接，避免升级 blocked；
  4. `sw.js` 缓存升到 `vpai-v128`，确保拿到新 `db.js`。
- 处置建议：**关闭其它旧标签页 → 强制刷新（Ctrl+F5）一次**；之后首页与存档操作恢复正常。
