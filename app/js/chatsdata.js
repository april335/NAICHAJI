/* ===== chatsdata.js · 通讯首页首屏数据层（精简投影 / 本地缓存 / 请求去重 / 静默增量刷新） =====
   定位（原「onMounted」等价物）：VP.app.show() 会先清空 content 再 await 视图渲染函数，
   旧 renderChats 是 async，串行 await VP.flow.listSessions() → VP.store.listRoles() 才返回 view，
   角色表还带人设全文，所以这两次全表读取期间整屏空白。
   本模块把「首屏数据」独立出来：
     1) 只保留列表渲染必需字段，人设 / 回复长度 / 离线配置等详情数据不进首页请求，
        仍由 profile.js、replylen.js 进入角色详情页时按需读取；
     2) 结果缓存到内存 + localStorage，进入页面同步读缓存立即上屏；
     3) 同一时刻只发一个请求，预加载与首屏 load 复用同一 Promise，短时窗口内不重复拉；
     4) 后台拉到最新数据后做增量 diff，只在有变化时通知视图更新。
   约束：不新增/修改任何业务表，不改变数据结构与写入逻辑。 */
(() => {
  'use strict';

  const KEY = 'vp.chatsFirstScreen.v1';
  const VERSION = 1;
  const STALE_MS = 1500;                 // 预加载与首屏之间的去重窗口
  /* 首屏列表只需要这些字段；不要在这里追加 persona / aiReplyConfig / offlineConfig 等详情字段 */
  const ROLE_FIELDS = ['id', 'name', 'remark', 'avatar', 'avatarColor'];
  const SESSION_FIELDS = ['id', 'aiRoleId', 'isGroup', 'groupName', 'memberIds',
    'lastMessagePreview', 'lastMessageTime', 'space'];

  let mem = null;                        // 内存快照（比 localStorage 快）
  let inflight = null;                   // 在途 Promise（请求去重）
  let lastFetchAt = 0;
  let dirty = false;                     // 有写操作 → 后台必须重新拉一次
  const subs = new Set();

  function pick(obj, fields) {
    const o = {};
    for (const f of fields) if (obj[f] !== undefined) o[f] = obj[f];
    return o;
  }

  function readCache() {
    if (mem) return mem;
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || s.v !== VERSION || !Array.isArray(s.roles) || !Array.isArray(s.sessions)) return null;
      mem = s;
      return mem;
    } catch (e) { return null; }
  }

  function writeCache(s) {
    mem = s;
    try { localStorage.setItem(KEY, JSON.stringify(s)); }
    catch (e) { /* 容量不足时内存缓存依然可用 */ }
  }

  /* 增量对比：区分「需要重建列表」与「只需更新某几行文本」 */
  function diff(oldS, newS) {
    const out = { changed: false, rebuild: false, added: [], removed: [], updated: [] };
    if (!oldS) {
      out.changed = true; out.rebuild = true;
      out.added = newS.sessions.map(s => s.id);
      return out;
    }
    const oldRoles = new Map(oldS.roles.map(r => [r.id, r]));
    const newRoles = new Map(newS.roles.map(r => [r.id, r]));
    if (oldRoles.size !== newRoles.size) { out.changed = true; out.rebuild = true; }
    else {
      for (const [id, r] of newRoles) {
        const o = oldRoles.get(id);
        if (!o || JSON.stringify(o) !== JSON.stringify(r)) { out.changed = true; out.rebuild = true; break; }
      }
    }
    const oldIds = oldS.sessions.map(s => s.id);
    const newIds = newS.sessions.map(s => s.id);
    if (oldIds.length !== newIds.length || oldIds.some((id, i) => id !== newIds[i])) {
      out.changed = true; out.rebuild = true;
      out.added = newIds.filter(id => oldIds.indexOf(id) < 0);
      out.removed = oldIds.filter(id => newIds.indexOf(id) < 0);
    }
    const oldMap = new Map(oldS.sessions.map(s => [s.id, s]));
    newS.sessions.forEach(s => {
      const o = oldMap.get(s.id);
      if (o && JSON.stringify(o) !== JSON.stringify(s)) {
        out.changed = true;
        if (!out.rebuild) out.updated.push(s);
      }
    });
    return out;
  }

  async function fetchFresh() {
    /* 两张表并行读（原来是串行），且立刻投影丢弃详情字段：
       缓存里不会写入人设正文，首页拿到的对象也只有列表必需字段。 */
    const [roleRows, sessionRows] = await Promise.all([
      VP.db.getAll('aiRoles'), VP.db.getAll('chatSessions')
    ]);
    const roles = (roleRows || []).slice()
      .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0))
      .map(r => pick(r, ROLE_FIELDS));
    const sessions = (sessionRows || [])
      .filter(s => s.lastMessageTime)
      .sort((a, b) => b.lastMessageTime - a.lastMessageTime)
      .map(s => pick(s, SESSION_FIELDS));
    return { v: VERSION, at: Date.now(), roles, sessions };
  }

  function notify(snap, d) {
    subs.forEach(fn => { try { fn(snap, d); } catch (e) { /* 单个订阅者异常不影响其它页面 */ } });
  }

  /* 唯一的读取入口：预加载、首屏、后台刷新全部走它，天然去重 */
  function load() {
    if (inflight) return inflight;                       // 同一时刻只发一次
    const cached = readCache();
    if (cached && !dirty && (Date.now() - lastFetchAt) < STALE_MS) {
      return Promise.resolve(cached);                    // 刚预加载过 → 不重复请求
    }
    inflight = (async () => {
      const before = readCache();
      const fresh = await fetchFresh();
      const d = diff(before, fresh);
      writeCache(fresh);
      dirty = false;
      lastFetchAt = Date.now();
      if (d.changed) notify(fresh, d);                  // 静默增量通知，不阻塞首屏
      return fresh;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  /* 点击事件里调用：触发请求后立刻返回，与路由跳转并行，不 await */
  function preload() {
    try { const p = load(); if (p && p.catch) p.catch(() => {}); }
    catch (e) { /* 预加载失败绝不阻断跳转 */ }
    return true;
  }

  function snapshot() { return readCache(); }           // 同步，可能 null（首次冷启动）
  function invalidate() { dirty = true; }               // 保留缓存，后台强制拉新

  /* 单个角色改名（备注 / 姓名 / 头像）后立刻回写缓存投影：
     返回通讯首页时首屏就是新名字，不必等后台请求；同时标脏让 load() 再校准一次。 */
  function patchRole(role) {
    if (!role || !role.id) return;
    const s = readCache();
    if (!s) { dirty = true; return; }
    const proj = pick(role, ROLE_FIELDS);
    const i = s.roles.findIndex(r => r.id === role.id);
    const before = i >= 0 ? s.roles[i] : null;
    if (before && JSON.stringify(before) === JSON.stringify(proj)) return;
    if (i >= 0) s.roles[i] = proj; else s.roles.push(proj);
    writeCache(s);
    dirty = true;
    notify(s, { changed: true, rebuild: true, added: [], removed: [], updated: [] });
  }
  function drop() {                                    // 批量删除后立刻丢弃，避免旧行残留
    mem = null; dirty = true;
    try { localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ }
  }
  function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
  /* 视图切换时由 VP.app.show() 统一清空旧页面的订阅：
     避免已卸载页面残留订阅，也让回调不必依赖 isConnected（刷新可能早于挂载完成） */
  function resetSubscribers() { subs.clear(); }
  function stats() {
    return { hasCache: !!readCache(), inflight: !!inflight, dirty, lastFetchAt, subs: subs.size };
  }

  VP.chatsData = {
    KEY, VERSION, STALE_MS,
    ROLE_FIELDS, SESSION_FIELDS,
    preload, load, snapshot, invalidate, drop, subscribe, resetSubscribers, diff, stats, patchRole
  };
})();
