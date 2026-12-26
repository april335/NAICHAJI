/* ===== roledelete.js · 删除角色流程中枢：页面状态 / 在途请求 / 删除编排 =====
   加载位置：js/flow.js 之后、各 views 之前；运行时依赖 app.js 的 VP.router。 */
(() => {

  /* ---------- 角色相关的页面状态 ----------
     各视图把「编辑态未保存内容、输入草稿、延迟气泡定时器」注册到这里。
     删除时统一 clear()，保证跳转前没有任何残留状态被下一个页面读到。 */
  const buckets = new Map(); // roleId -> { data: Map, cleaners: Set }
  function bucket(roleId, create) {
    if (!roleId) return null;
    let b = buckets.get(roleId);
    if (!b && create) { b = { data: new Map(), cleaners: new Set() }; buckets.set(roleId, b); }
    return b || null;
  }

  VP.roleState = {
    set(roleId, key, value) { const b = bucket(roleId, true); b.data.set(key, value); return value; },
    get(roleId, key) { const b = bucket(roleId); return b ? b.data.get(key) : undefined; },
    /* 注册「作废清理器」，返回取消注册函数；cleaner 在删除成功时统一执行 */
    register(roleId, fn) {
      const b = bucket(roleId, true);
      if (typeof fn !== 'function') return () => {};
      b.cleaners.add(fn);
      return () => { b.cleaners.delete(fn); };
    },
    clear(roleId) {
      const b = buckets.get(roleId);
      if (!b) return 0;
      let n = 0;
      b.cleaners.forEach(fn => {
        try { fn(); n++; } catch (e) { console.warn('[VP] 角色页面状态清理失败', e); }
      });
      b.cleaners.clear();
      b.data.clear();
      buckets.delete(roleId);
      return n;
    },
    has(roleId) { return buckets.has(roleId); }
  };

  /* ---------- 在途 Char 请求 ----------
     apiclient 发起请求时 register(roleId, AbortController)；
     删除角色前先 abort 该角色的全部请求并等待收尾，再动数据库。 */
  const active = new Set();
  VP.requests = {
    register(roleId, ctrl) {
      if (!roleId || !ctrl || typeof ctrl.abort !== 'function') return null;
      let resolve;
      const settled = new Promise(r => { resolve = r; });
      const h = { roleId, ctrl, settled, cancelledByDelete: false, done: null };
      h.done = () => { if (active.delete(h)) resolve(); };
      active.add(h);
      return h;
    },
    /* 返回被中断的请求数；最多等 waitMs，避免某个请求卡死删除流程 */
    async abortRole(roleId, waitMs) {
      const hit = [...active].filter(h => h.roleId === roleId);
      if (!hit.length) return 0;
      hit.forEach(h => {
        h.cancelledByDelete = true;
        try { h.ctrl.abort(); } catch (e) { /* 已结束的请求忽略 */ }
      });
      let timer = null;
      await Promise.race([
        Promise.all(hit.map(h => h.settled)),
        new Promise(r => { timer = setTimeout(r, Math.max(0, waitMs == null ? 2000 : waitMs)); })
      ]);
      if (timer) clearTimeout(timer);
      return hit.length;
    },
    count(roleId) { return roleId ? [...active].filter(h => h.roleId === roleId).length : active.size; }
  };

  /* ---------- 删除态标记 ----------
     从「开始删除」到「删除结束」之间，flow 层拒绝再向该角色会话写入消息或重建会话。 */
  const deleting = new Set();

  VP.roleDelete = {
    isDeleting(roleId) { return !!roleId && deleting.has(roleId); },

    /* 二次确认：固定文案；取消不做任何事；确认时不提示保存编辑态，直接作废 */
    confirm(role, opts) {
      if (!role || !role.id) return;
      opts = opts || {};
      VP.alert({
        title: '删除角色',
        html: `<div style="padding:2px 0 8px;font-size:13.5px">确定删除「${VP.esc(VP.store.displayName(role))}」吗？</div>
          <div style="color:#c0564f;font-size:13px;line-height:1.7">删除后该角色的聊天记录与配置一并清除，且无法恢复</div>
          <p style="margin:10px 0 0;color:#8a929b;font-size:11.5px;line-height:1.6">将同时清理：角色资料、会话与全部消息、回复长度设置、离线配置、独立记忆、朋友圈、好友关系与关系网节点、专属世界书规则与条目、相册图片、查手机记录、所在群聊的成员身份与消息、线下邂逅会话、情绪状态、身份绑定、恋恋业务数据，以及该角色的本地设置与聊天背景。此操作不可撤销。</p>`,
        okText: '确认删除',
        onOk: () => { VP.roleDelete.execute(role.id, opts); }
      });
    },

    /* 完整删除流程：
       中断在途请求 → 级联删除 → 清空页面状态 → 显式路由跳转 / 列表原地刷新 → 顶部轻提示
       任一步报错：停留当前页，提示「删除失败，请重试」，不跳转、不刷新。 */
    async execute(roleId, opts) {
      opts = opts || {};
      if (!roleId || deleting.has(roleId)) return false;
      deleting.add(roleId);
      try {
        /* 1. 对话进行中：先中断当前请求流并等收尾，避免回调把消息写进已删除的会话 */
        await VP.requests.abortRole(roleId, 2000);
        /* 2. 级联删除（单事务；数据库报错会抛异常） */
        await VP.store.deleteRole(roleId);
      } catch (e) {
        deleting.delete(roleId);
        console.error('[VP] 删除角色失败', e);
        VP.toast('删除失败，请重试', true);
        return false;
      }
      deleting.delete(roleId);

      /* 3. 跳转前清空该角色相关的页面状态（编辑态未保存内容一并作废） */
      VP.roleState.clear(roleId);
      if (VP.replyCfg && typeof VP.replyCfg.invalidate === 'function') VP.replyCfg.invalidate(roleId);

      /* 4. 详情页入口：显式路由替换，不保留详情页；
            列表左滑入口：停留在首页，只刷新列表，其余不变 */
      if (opts.from === 'list') VP.rerender();
      else VP.router.replace('/chat');

      /* 5. 首页顶部轻提示 */
      VP.toast('角色已删除', false, { top: true });
      return true;
    }
  };
})();
