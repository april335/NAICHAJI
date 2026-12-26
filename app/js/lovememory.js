/* ===== lovememory.js · 恋恋「长期记忆档案」=====
   独立存储：不放在业务库 VirtualPhoneDB 里，解绑 / 清业务表都不会碰到它。
   - 主键 aiRoleId：一个 Char 只有一份档案，跨用户档案共享
   - entries append-only：永不删除，超过上限时压缩成 checkpoints
   - 写入路径：事件发生 → 同步追加 localStorage journal（退出也不丢）→ 异步合并进 IDB
   - 读取路径：Char 调用时由 love.js 的 buildAiContext() 读取，作为「历史」段注入
*/
VP.loveMem = (() => {
  const DB_NAME = 'LoveMemoryDB';
  const DB_VERSION = 1;
  const STORE = 'archives';
  const LS_ARCH = 'LVM_ARCHIVES_V1';
  const JOURNAL_PREFIX = 'love_journal_';
  const SESSION_PREFIX = 'love_session_';
  const JOURNAL_IDS = 'love_journal_ids';
  const MAX_ENTRIES = 200;

  let idb = null;
  let opening = null;
  let opened = false;
  let broken = false;

  /* ---------------- 存储：IndexedDB 优先，失败降级 localStorage ----------------
     打开连接加 2.5s 超时：多标签页升级 / 隐私模式下 indexedDB.open 可能
     既不 success 也不 error，旧实现会把 opened 提前置 true 并让所有
     getArchive 永久 pending，连带卡住 buildAiContext 与绑定邀请。
     超时后直接降级 localStorage，绝不无限等待。 */
  function openIdb() {
    return new Promise((resolve, reject) => {
      let req, timer = null, settled = false;
      const done = (fn, v) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fn(v);
      };
      try { req = indexedDB.open(DB_NAME, DB_VERSION); } catch (e) { return reject(e); }
      timer = setTimeout(() => done(reject, new Error('记忆库打开超时(2500ms)')), 2500);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'aiRoleId' });
        } catch (e) { /* 升级异常交给 onerror 处理 */ }
      };
      req.onsuccess = () => done(resolve, req.result);
      req.onerror = () => done(reject, req.error);
      req.onblocked = () => done(reject, new Error('记忆库被占用'));
    });
  }

  /* 并发调用复用同一个打开 Promise；opened 只在真正结束后置位 */
  function ensure() {
    if (opened) return Promise.resolve(idb);
    if (opening) return opening;
    opening = (async () => {
      try { idb = await openIdb(); }
      catch (e) { broken = true; idb = null; }
      finally { opened = true; opening = null; }
      return idb;
    })();
    return opening;
  }

  function blank(aiRoleId) {
    return { aiRoleId, version: 1, entries: [], checkpoints: [], updatedAt: 0 };
  }
  function normArchive(a, aiRoleId) {
    const out = Object.assign(blank(aiRoleId), a || {});
    out.aiRoleId = aiRoleId;
    if (!Array.isArray(out.entries)) out.entries = [];
    if (!Array.isArray(out.checkpoints)) out.checkpoints = [];
    return out;
  }

  /* ---- localStorage 兜底（整份档案） ---- */
  function lsAll() {
    try { return JSON.parse(localStorage.getItem(LS_ARCH) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function lsPut(archive) {
    const all = lsAll();
    all[archive.aiRoleId] = archive;
    localStorage.setItem(LS_ARCH, JSON.stringify(all));
  }
  function lsGet(aiRoleId) {
    const all = lsAll();
    return all[aiRoleId] ? normArchive(all[aiRoleId], aiRoleId) : null;
  }

  function idbGet(aiRoleId) {
    return new Promise((resolve, reject) => {
      const t = idb.transaction(STORE, 'readonly');
      const req = t.objectStore(STORE).get(aiRoleId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }
  function idbPut(archive) {
    return new Promise((resolve, reject) => {
      const t = idb.transaction(STORE, 'readwrite');
      t.objectStore(STORE).put(archive);
      t.oncomplete = () => resolve(archive);
      t.onerror = () => reject(t.error);
    });
  }

  async function getArchive(aiRoleId) {
    if (!aiRoleId) return blank('');
    const db = await ensure();
    if (db) {
      try {
        const a = await idbGet(aiRoleId);
        return normArchive(a, aiRoleId);
      } catch (e) { /* 落到 localStorage */ }
    }
    return lsGet(aiRoleId) || blank(aiRoleId);
  }
  async function putArchive(a) {
    const db = await ensure();
    if (db) {
      try { await idbPut(a); return a; } catch (e) { /* 落到 localStorage */ }
    }
    lsPut(a);
    return a;
  }

  /* ---------------- journal：同步兜底，保证退出不丢 ---------------- */
  function journalIds() {
    try { return JSON.parse(localStorage.getItem(JOURNAL_IDS) || '[]'); } catch (e) { return []; }
  }
  function journalTrack(aiRoleId) {
    try {
      const ids = journalIds();
      if (ids.indexOf(aiRoleId) < 0) { ids.push(aiRoleId); localStorage.setItem(JOURNAL_IDS, JSON.stringify(ids)); }
    } catch (e) { /* 忽略 */ }
  }
  function journalAdd(aiRoleId, entry) {
    if (!aiRoleId) return false;
    try {
      const key = JOURNAL_PREFIX + aiRoleId;
      let arr = [];
      try { arr = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { arr = []; }
      arr.push(entry);
      if (arr.length > 500) arr = arr.slice(arr.length - 500);
      localStorage.setItem(key, JSON.stringify(arr));
      journalTrack(aiRoleId);
      return true;
    } catch (e) { return false; }
  }
  function journalRead(aiRoleId) {
    try { return JSON.parse(localStorage.getItem(JOURNAL_PREFIX + aiRoleId) || '[]'); } catch (e) { return []; }
  }
  function journalClear(aiRoleId) {
    try { localStorage.removeItem(JOURNAL_PREFIX + aiRoleId); } catch (e) { /* 忽略 */ }
  }

  /* 本轮会话缓冲：flush 会清空 journal，所以「本轮小结」需要单独一份同步日志 */
  function sessionAdd(aiRoleId, entry) {
    if (!aiRoleId) return;
    try {
      const key = SESSION_PREFIX + aiRoleId;
      let arr = [];
      try { arr = JSON.parse(localStorage.getItem(key) || '[]'); } catch (e) { arr = []; }
      arr.push(entry);
      if (arr.length > 200) arr = arr.slice(arr.length - 200);
      localStorage.setItem(key, JSON.stringify(arr));
      journalTrack(aiRoleId);
    } catch (e) { /* 忽略 */ }
  }
  function sessionRead(aiRoleId) {
    try { return JSON.parse(localStorage.getItem(SESSION_PREFIX + aiRoleId) || '[]'); } catch (e) { return []; }
  }
  function sessionClear(aiRoleId) {
    try { localStorage.removeItem(SESSION_PREFIX + aiRoleId); } catch (e) { /* 忽略 */ }
  }

  /* ---------------- 事件归一化 ---------------- */
  const TYPES = ['bind', 'unbind', 'invite', 'chat', 'checkin', 'gift', 'task', 'status', 'milestone', 'session', 'preview'];

  function normalize(aiRoleId, ev) {
    const e = ev || {};
    return {
      id: e.id || VP.uuid(),
      aiRoleId,
      at: Number(e.at) || VP.now(),
      type: TYPES.indexOf(e.type) >= 0 ? e.type : 'chat',
      actor: e.actor === 'ai' ? 'ai' : e.actor === 'system' ? 'system' : 'user',
      userProfileId: e.userProfileId || '',
      scene: e.scene || '',
      title: String(e.title || '').slice(0, 24),
      content: String(e.content || '').slice(0, 160),
      refs: e.refs || {}
    };
  }

  /* ---------------- 压缩：保住事实，控制 token ---------------- */
  function compact(a) {
    if (a.entries.length <= MAX_ENTRIES) return a;
    const cut = a.entries.length - MAX_ENTRIES + 20;
    const old = a.entries.slice(0, cut);
    if (!old.length) return a;
    const summary = old.map(x => `${x.title || ''}${x.content ? '：' + x.content : ''}`).join('；').slice(0, 600);
    a.checkpoints = (a.checkpoints || []).concat([{
      id: VP.uuid(),
      at: old[old.length - 1].at,
      from: old[0].at,
      to: old[old.length - 1].at,
      count: old.length,
      summary
    }]);
    if (a.checkpoints.length > 20) a.checkpoints = a.checkpoints.slice(a.checkpoints.length - 20);
    a.entries = a.entries.slice(cut);
    return a;
  }

  /* ---------------- 对外：写入 ---------------- */
  async function append(aiRoleId, ev) {
    if (!aiRoleId) return null;
    const entry = normalize(aiRoleId, ev);
    journalAdd(aiRoleId, entry);      // 同步落 journal（退出/崩溃也不丢）
    sessionAdd(aiRoleId, entry);      // 同步落「本轮」缓冲，供退出时生成小结
    try { await flush(aiRoleId); } catch (e) { /* 下次启动再合并 */ }
    return entry;
  }

  async function flush(aiRoleId) {
    const pending = journalRead(aiRoleId);
    if (!pending.length) return 0;
    const a = await getArchive(aiRoleId);
    const known = {};
    a.entries.forEach(x => { known[x.id] = 1; });
    pending.forEach(x => { if (!known[x.id]) a.entries.push(x); });
    a.entries.sort((x, y) => (x.at || 0) - (y.at || 0));
    compact(a);
    a.updatedAt = VP.now();
    await putArchive(a);
    journalClear(aiRoleId);
    return pending.length;
  }

  /* 把某一 Char 的「本轮缓冲」压成一条 session 摘要并转入待入库队列 */
  function sealOne(aiRoleId) {
    let events = [];
    try { events = sessionRead(aiRoleId); } catch (e) { events = []; }
    if (!events.length) return 0;
    const summary = summarize(events);
    sessionClear(aiRoleId);
    if (!summary) return 0;
    const last = events[events.length - 1] || {};
    journalAdd(aiRoleId, normalize(aiRoleId, {
      type: 'session', actor: 'system', userProfileId: last.userProfileId || '',
      scene: 'exit', title: '本轮小结', content: summary, refs: { count: events.length }
    }));
    return 1;
  }

  async function flushAll() {
    const ids = journalIds();
    let n = 0;
    for (const id of ids) {
      try { sealOne(id); } catch (e) { /* 忽略 */ }
      try { n += await flush(id); } catch (e) { /* 忽略单条失败 */ }
    }
    return n;
  }

  /* 退出封口：把本轮事件压成一条 session 摘要，再尝试入库。
     入库失败也没关系——journal 已经是同步落盘的，下次启动 flushAll 会补上。 */
  function sealAll() {
    const ids = journalIds();
    let sealed = 0;
    ids.forEach(id => { try { sealed += sealOne(id); } catch (e) { /* 忽略 */ } });
    try {
      const p = flushAll();
      if (p && typeof p.catch === 'function') p.catch(() => { });
    } catch (e) { /* 忽略 */ }
    return sealed;
  }

  /* ---------------- 对外：读取 ---------------- */
  async function list(aiRoleId) {
    const a = await getArchive(aiRoleId);
    return a.entries.slice();
  }
  async function count(aiRoleId) {
    const a = await getArchive(aiRoleId);
    return a.entries.length + (a.checkpoints || []).reduce((s, c) => s + (c.count || 0), 0);
  }
  async function stats(aiRoleId) {
    const a = await getArchive(aiRoleId);
    return {
      entries: a.entries.length,
      checkpoints: a.checkpoints.length,
      total: a.entries.length + a.checkpoints.reduce((s, c) => s + (c.count || 0), 0),
      firstAt: a.entries.length ? a.entries[0].at : 0,
      lastAt: a.entries.length ? a.entries[a.entries.length - 1].at : 0,
      updatedAt: a.updatedAt || 0
    };
  }

  /* 生成给 Char 的【历史】段：最近 N 条 + 最近 M 条压缩摘要 */
  async function text(aiRoleId, opts) {
    if (!aiRoleId) return '（暂无记忆）';
    const limit = (opts && opts.limit) || 20;
    const cpLimit = (opts && opts.checkpoints) || 3;
    const a = await getArchive(aiRoleId);
    const lines = [];
    (a.checkpoints || []).slice(-cpLimit).forEach(c => {
      const d = new Date(c.from || c.at || 0);
      lines.push(`- [${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} 起] 早期记忆压缩：${c.summary}`);
    });
    a.entries.slice(-limit).forEach(e => {
      const d = new Date(e.at || 0);
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const who = e.actor === 'ai' ? '你' : e.actor === 'system' ? '系统' : '对方';
      lines.push(`- ${day}｜${who}｜${e.title || ''}${e.content ? '：' + e.content : ''}`);
    });
    if (!lines.length) return '（暂无记忆：你们还没有产生任何事件）';
    return lines.join('\n');
  }

  /* 本轮会话摘要：不调用 Char，纯本地聚合，退出时落一条 session 事件 */
  function summarize(events) {
    const list = (events || []).filter(Boolean);
    if (!list.length) return '';
    const chats = list.filter(e => e.type === 'chat');
    const acts = list.filter(e => e.type !== 'chat');
    const parts = [];
    if (chats.length) {
      const first = chats[0];
      const last = chats[chats.length - 1];
      parts.push(`聊了 ${chats.length} 句（${String(first.content || '').slice(0, 20)}… → ${String(last.content || '').slice(0, 20)}）`);
    }
    if (acts.length) parts.push('发生：' + acts.map(e => e.title || e.type).slice(0, 6).join('、'));
    return parts.join('；').slice(0, 160);
  }

  /* 用户手动删除单条记忆（记忆档案默认永不自动清理，只有这里会减少条目） */
  async function remove(aiRoleId, entryId) {
    if (!aiRoleId || !entryId) return 0;
    // 还没入库的 journal / 本轮缓冲里也删掉，否则下次 flush 会「复活」
    try {
      const left = journalRead(aiRoleId).filter(e => e.id !== entryId);
      localStorage.setItem(JOURNAL_PREFIX + aiRoleId, JSON.stringify(left));
    } catch (e) { /* 忽略 */ }
    try {
      const leftS = sessionRead(aiRoleId).filter(e => e.id !== entryId);
      localStorage.setItem(SESSION_PREFIX + aiRoleId, JSON.stringify(leftS));
    } catch (e) { /* 忽略 */ }
    const a = await getArchive(aiRoleId);
    const before = a.entries.length;
    a.entries = a.entries.filter(e => e.id !== entryId);
    if (a.entries.length === before) return 0;
    a.updatedAt = VP.now();
    await putArchive(a);
    // 档案本体也清掉，避免 IDB 写失败时又把它读回来
    return before - a.entries.length;
  }

  async function removeCheckpoint(aiRoleId, cpId) {
    if (!aiRoleId || !cpId) return 0;
    const a = await getArchive(aiRoleId);
    const before = (a.checkpoints || []).length;
    a.checkpoints = (a.checkpoints || []).filter(c => c.id !== cpId);
    if (a.checkpoints.length === before) return 0;
    a.updatedAt = VP.now();
    await putArchive(a);
    return before - a.checkpoints.length;
  }

  async function clearOne(aiRoleId) {
    if (!aiRoleId) return 0;
    journalClear(aiRoleId);
    sessionClear(aiRoleId);
    try {
      const all = lsAll();
      if (all[aiRoleId]) { delete all[aiRoleId]; localStorage.setItem(LS_ARCH, JSON.stringify(all)); }
    } catch (e) { /* 忽略 */ }
    const db = await ensure();
    if (!db) return 1;
    await new Promise((resolve) => {
      try {
        const t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).delete(aiRoleId);
        t.oncomplete = resolve;
        t.onerror = resolve;
      } catch (e) { resolve(); }
    });
    return 1;
  }

  async function clearAll() {
    try { localStorage.removeItem(LS_ARCH); } catch (e) { /* 忽略 */ }
    journalIds().forEach(id => { journalClear(id); sessionClear(id); });
    try { localStorage.removeItem(JOURNAL_IDS); } catch (e) { /* 忽略 */ }
    const db = await ensure();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).clear();
        t.oncomplete = resolve;
        t.onerror = resolve;
      } catch (e) { resolve(); }
    });
  }

  return {
    DB_NAME, STORE, MAX_ENTRIES,
    append, flush, flushAll, sealAll, list, count, stats, text, summarize, clearAll,
    remove, removeCheckpoint, clearOne, archive: getArchive,
    journalRead, journalAdd, journalClear,
    /* 测试用：暴露内部，便于在无 DOM 环境跑断言 */
    _internal: { getArchive, putArchive, blank, normalize, compact, journalIds }
  };
})();
