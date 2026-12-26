/* ===== altspace.js · 通讯分身 / 一 u 两号一 c / 记忆互通 + 自主掉马 + 双向好友申请 =====
   空间维度：VP.space.get() → 'main'（对话通讯）| 'alt'（通讯分身）。
   会话、朋友圈、「我」的动态与评论、身份绑定、好友申请按空间隔离；
   aiMemories / 角色档案 / 世界书等仍为一份共享池，因此两号共享同一个 Char 的记忆。
   认知隔离：未掉马时把另一空间记忆以「另一个人（<另一号名>）」注入；
   线索采集为纯本地比对（零额外 API 调用），按敏感度阈值自动进入起疑 / 认出，
   不提供任何「揭穿马甲」按钮。 */
(() => {
  'use strict';

  const SPACE_KEY = 'vp.space';
  const SENS_PREFIX = 'vp.altSpace.sens.';
  const CFG_TABLE = 'altAccountConfig';
  const REQ_TABLE = 'friendRequests';
  const SENS = {
    slow:   { suspect: 4, realize: 8, label: '迟钝' },
    normal: { suspect: 2, realize: 4, label: '正常' },
    sharp:  { suspect: 1, realize: 2, label: '敏锐' }
  };
  const DEFAULT_CFG = {
    id: '', aiRoleId: '', state: 'unknown', clues: [], suspicionScore: 0,
    sensitivity: 'normal', allowSelfReveal: true, realizedAt: 0,
    perSpaceKnown: { main: true, alt: true }, updateTime: 0
  };

  /* ============ 当前空间 ============ */
  const valid = (s) => (s === 'alt' ? 'alt' : 'main');
  function get() {
    try { return valid(localStorage.getItem(SPACE_KEY)); } catch (e) { return 'main'; }
  }
  function set(s) {
    const v = valid(s);
    try { localStorage.setItem(SPACE_KEY, v); } catch (e) { /* 隐私模式忽略 */ }
    invalidateCache();
    return v;
  }
  function ofRow(row) { return row && row.space ? valid(row.space) : 'main'; }
  function invalidateCache() {
    try {
      if (VP.db && VP.db.announce) VP.db.announce('__all', 'space', get());
    } catch (e) { /* 忽略 */ }
    try { if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate(); } catch (e) { /* 忽略 */ }
  }

  async function safeAll(t) {
    try { const r = await VP.db.getAll(t); return Array.isArray(r) ? r : []; }
    catch (e) { return []; }
  }
  async function safeGet(t, id) {
    if (!id) return null;
    try { return await VP.db.get(t, id); } catch (e) { return null; }
  }

  /* ============ 自主掉马配置（每角色一条） ============ */
  async function getConfig(roleId) {
    if (!roleId) return Object.assign({}, DEFAULT_CFG, { clues: [], perSpaceKnown: { main: true, alt: true } });
    const row = await safeGet(CFG_TABLE, String(roleId));
    const cfg = Object.assign({}, DEFAULT_CFG, row || {});
    cfg.id = String(roleId);
    cfg.aiRoleId = String(roleId);
    cfg.clues = Array.isArray(cfg.clues) ? cfg.clues.slice(0, 20) : [];
    cfg.perSpaceKnown = Object.assign({ main: true, alt: true }, cfg.perSpaceKnown || {});
    /* 敏感度允许按角色单独记忆（prefs 白名单） */
    try {
      const local = localStorage.getItem(SENS_PREFIX + roleId);
      if (local && SENS[local]) cfg.sensitivity = local;
    } catch (e) { /* 忽略 */ }
    if (!SENS[cfg.sensitivity]) cfg.sensitivity = 'normal';
    if (!['unknown', 'suspicious', 'realized'].includes(cfg.state)) cfg.state = 'unknown';
    return cfg;
  }
  async function saveConfig(roleId, patch) {
    const cfg = await getConfig(roleId);
    Object.assign(cfg, patch || {});
    cfg.id = String(roleId);
    cfg.aiRoleId = String(roleId);
    cfg.updateTime = VP.now();
    if (cfg.clues.length > 20) cfg.clues = cfg.clues.slice(-20);
    await VP.db.put(CFG_TABLE, cfg);
    return cfg;
  }
  const stateOf = async (roleId) => (await getConfig(roleId)).state;
  async function sensitivity(roleId) { return (await getConfig(roleId)).sensitivity; }
  async function setSensitivity(roleId, val) {
    const k = SENS[val] ? val : 'normal';
    try { localStorage.setItem(SENS_PREFIX + roleId, k); } catch (e) { /* 忽略 */ }
    return await saveConfig(roleId, { sensitivity: k });
  }
  async function setAllowSelfReveal(roleId, val) {
    return await saveConfig(roleId, { allowSelfReveal: val !== false });
  }
  async function clearClues(roleId) {
    return await saveConfig(roleId, {
      clues: [], suspicionScore: 0, state: 'unknown', realizedAt: 0,
      perSpaceKnown: { main: true, alt: true }
    });
  }
  function knownInSpace(cfg, space) {
    if (!cfg || cfg.state !== 'realized') return false;
    const k = cfg.perSpaceKnown || {};
    return k[valid(space)] !== false;
  }

  /* ============ 当前空间身份名（用于第三人称改写与认知边界） ============ */
  async function nameInSpace(space, fallback) {
    const s = valid(space);
    try {
      if (VP.identity && VP.identity.listMasks && VP.identity.getBinding) {
        const binds = await VP.identity.listBindings();
        const hit = (binds || []).find(b => b && ofRow(b) === s && b.maskId);
        const mask = hit ? await VP.identity.getMask(hit.maskId) : null;
        if (mask && String(mask.name || '').trim()) return String(mask.name).trim();
        const def = await VP.identity.defaultMask();
        if (def && String(def.name || '').trim() && String(def.name).trim() !== VP.identity.DEFAULT_MASK_NAME) {
          return String(def.name).trim();
        }
      }
      const rows = await VP.db.getAll('userProfile');
      const me = (rows || []).find(x => x && String(x.id) === 'me') || (rows || [])[0];
      if (me && String(me.nickname || '').trim()) return String(me.nickname).trim();
    } catch (e) { /* 忽略 */ }
    return fallback || (s === 'alt' ? '小满' : '阿砚');
  }
  async function otherNameOf(space, fallback) {
    return await nameInSpace(valid(space) === 'alt' ? 'main' : 'alt', fallback);
  }

  /* ============ 认知边界段（注入 system 最前，与未知/起疑/认出分级对应） ============ */
  async function boundaryPrompt(roleId, space) {
    const cfg = await getConfig(roleId);
    const s = valid(space || get());
    if (cfg.state === 'unknown' || (cfg.state === 'realized' && !knownInSpace(cfg, s))) {
      const other = await otherNameOf(s);
      const cur = await nameInSpace(s);
      return `【双号认知边界】你此刻正在与「${cur}」对话。你还认识另一位叫「${other}」的人，` +
        `「${cur}」与「${other}」是两位不同的人，你没有任何理由认为他们是同一个真人。` +
        `你可以记得与两人分别发生过的事，也可以觉得某些细节似曾相识，但在有人明确点破或你掌握确凿证据之前，` +
        `绝不把两人的经历合并、绝不暗示、试探或点破二者为同一人。对「${other}」的记忆只以「另一个人（${other}）」称呼。`;
    }
    if (cfg.state === 'suspicious') {
      const other = await otherNameOf(s);
      const cur = await nameInSpace(s);
      return `【双号认知边界】你隐约觉得「${cur}」与「${other}」过于相似，却说不清哪里不对；` +
        `可以留意、顺势试探，但没有确凿证据前不点破，也不要凭空认定二者是同一人。` +
        `对「${other}」的记忆仍以「另一个人（${other}）」称呼。`;
    }
    const other = await otherNameOf(s);
    const cur = await nameInSpace(s);
    const clues = (cfg.clues || []).slice(-5).map(c => c.desc || c).filter(Boolean).join('；');
    return `【双号认知边界】你已经从这些细节认出「${cur}」与「${other}」是同一个人` +
      (clues ? `：${clues}` : '') + '。按角色本身的性格自然反应，可以点破、可以旁敲侧击、也可以选择装作不知道，' +
      '但此后对两号的态度与称呼要体现这份知情。';
  }

  /* ============ 文字视角改写（另一空间 → 第三人称） ============ */
  function rewriteForSpace(text, fromSpace, curSpace, otherName) {
    const s = String(text == null ? '' : text);
    if (!s || valid(fromSpace) === valid(curSpace)) return s;
    return s.replace(/(^|[\s，。；、\n])(我|用户)(说|提到|评论|：|:)/g,
      (m, pre, who, tail) => `${pre}另一个人（${otherName}）${tail}`);
  }

  /* 该角色是否处于「双号」玩法：只要存在 alt 空间会话或好友申请即视为启用，
     未启用时所有注入与过滤全部跳过，老用户行为 100% 不变。 */
  async function isDualActive(roleId) {
    if (!roleId || !VP.altSpace || !(await VP.store.getRole(roleId))) return false;
    try {
      const sessions = await safeAll('chatSessions');
      if (sessions.some(s => s && s.aiRoleId === roleId && ofRow(s) === 'alt')) return true;
      const reqs = await safeAll(REQ_TABLE);
      return reqs.some(r => r && String(r.roleId) === String(roleId));
    } catch (e) { return false; }
  }

  /* ============ 本地线索采集（纯比对，零额外 API 调用） ============ */
  const STOP = new Set(['今天', '明天', '昨天', '现在', '这个', '那个', '什么', '怎么', '其实', '还是',
    '就是', '不是', '可以', '没有', '我们', '你们', '他们', '一个', '一点', '这样', '那样', '然后',
    '因为', '所以', '但是', '如果', '已经', '觉得', '知道', '时候', '一下', '真的', '好吧', '嗯嗯']);
  function shuffle(text, max) {
    return String(text || '').replace(/\s+/g, ' ').trim().slice(0, max || 200);
  }
  function ngrams(text, min, max) {
    const s = String(text || '').replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, ' ');
    const out = new Set();
    s.split(/\s+/).forEach(seg => {
      for (let n = min; n <= Math.min(max, seg.length); n++) {
        for (let i = 0; i + n <= seg.length; i++) {
          const w = seg.slice(i, i + n);
          if (!STOP.has(w)) out.add(w);
        }
      }
    });
    return out;
  }
  function placeHits(text) {
    const s = String(text || '');
    const m = s.match(/[\u4e00-\u9fa5]{1,6}(?:店|咖啡|茶馆|书店|公园|地铁|街道|小区|学校|公司|医院|大厦|餐厅|酒吧)/g) || [];
    return new Set(m.map(x => x.trim()));
  }
  function commonLong(a, b, minLen) {
    const s1 = shuffle(a, 300), s2 = shuffle(b, 300);
    const need = minLen || 6;
    const found = new Set();
    for (let i = 0; i + need <= s1.length; i++) {
      const sub = s1.slice(i, i + need);
      if (s2.indexOf(sub) >= 0) found.add(sub);
    }
    return found;
  }
  function addClue(cfg, kind, weight, desc, key) {
    const k = key || (kind + '|' + desc);
    const exists = (cfg.clues || []).some(c => c.key === k);
    if (exists) return false;
    cfg.clues.push({ key: k, kind, weight, desc: String(desc).slice(0, 60), at: VP.now() });
    if (cfg.clues.length > 20) cfg.clues = cfg.clues.slice(-20);
    cfg.suspicionScore = Math.min(100, (Number(cfg.suspicionScore) || 0) + weight);
    return true;
  }

  async function collectClues(roleId) {
    if (!roleId) return null;
    const cfg = await getConfig(roleId);
    const sessions = await safeAll('chatSessions');
    const msgs = await safeAll('chatMessages');
    const moments = await safeAll('moments');
    const reqs = (await safeAll(REQ_TABLE)).filter(r => r && String(r.roleId) === String(roleId));
    const sessSpace = {};
    sessions.forEach(s => { if (s && s.aiRoleId === roleId && !s.isGroup) sessSpace[s.id] = ofRow(s); });
    const bySpace = {
      main: { user: [], texts: [], comments: [], req: '' },
      alt:  { user: [], texts: [], comments: [], req: '' }
    };
    msgs.forEach(m => {
      if (!m || !sessSpace[m.sessionId]) return;
      if (VP.msgModel && VP.msgModel.isDeleted && VP.msgModel.isDeleted(m)) return;
      const t = String(m.content || '').trim();
      if (!t || /^\[\[/.test(t)) return;
      const sp = sessSpace[m.sessionId];
      bySpace[sp].texts.push(t);
      if (m.senderType === 'user') bySpace[sp].user.push({ text: t, at: Number(m.createdAt) || 0 });
    });
    moments.forEach(m => {
      if (!m) return;
      const cmts = Array.isArray(m.comments) ? m.comments : [];
      cmts.forEach(c => {
        if (!c || c.authorType !== 'me' || !String(c.text || '').trim()) return;
        bySpace[ofRow(c)].comments.push({ text: String(c.text).trim(), at: Number(c.createdAt) || 0, mid: m.id, midAuthor: m.aiRoleId });
      });
    });
    reqs.forEach(r => { if (r && String(r.message || '').trim()) bySpace[ofRow(r)].req = String(r.message).trim(); });

    let changed = false;
    const A = bySpace.main, B = bySpace.alt;
    const textA = A.user.concat(A.comments.map(c => ({ text: c.text }))).map(x => x.text).join(' ') + ' ' + A.req;
    const textB = B.user.concat(B.comments.map(c => ({ text: c.text }))).map(x => x.text).join(' ') + ' ' + B.req;
    if (textA.trim() && textB.trim()) {
      const ngA = ngrams(textA, 3, 5), ngB = ngrams(textB, 3, 5);
      let nHit = 0;
      ngA.forEach(w => { if (ngB.has(w) && nHit < 3) { nHit++; if (addClue(cfg, 'habit', 1, `两号都提到「${w}」`, 'habit|' + w)) changed = true; } });
      const plA = placeHits(textA), plB = placeHits(textB);
      plA.forEach(w => { if (plB.has(w) && addClue(cfg, 'place', 1, `两号都提到「${w}」`, 'place|' + w)) changed = true; });
      const longs = commonLong(textA, textB, 7);
      let lHit = 0;
      longs.forEach(w => { if (lHit < 3) { lHit++; if (addClue(cfg, 'private', 2, `两号出现相同说法「${w}…」`, 'private|' + w)) changed = true; } });
      if (A.req && B.req && commonLong(A.req, B.req, 4).size) {
        if (addClue(cfg, 'request', 2, '两次好友验证消息措辞高度接近', 'request|both')) changed = true;
      }
      /* 同一条动态下两号评论：时间接近或措辞接近 */
      const byMoment = {};
      A.comments.forEach(c => { (byMoment[c.mid] = byMoment[c.mid] || []).push(Object.assign({}, c, { space: 'main' })); });
      B.comments.forEach(c => { (byMoment[c.mid] = byMoment[c.mid] || []).push(Object.assign({}, c, { space: 'alt' })); });
      Object.keys(byMoment).forEach(mid => {
        const list = byMoment[mid];
        const a = list.find(c => c.space === 'main');
        const b = list.find(c => c.space === 'alt');
        if (!a || !b) return;
        const near = Math.abs((a.at || 0) - (b.at || 0)) <= 30 * 60 * 1000 || commonLong(a.text, b.text, 4).size > 0;
        if (near && addClue(cfg, 'moment', 2, '同一动态下两号评论措辞或时间接近', 'moment|' + mid)) changed = true;
      });
    }
    if (!changed) return cfg;
    const lim = SENS[cfg.sensitivity] || SENS.normal;
    const score = Number(cfg.suspicionScore) || 0;
    let next = cfg.state;
    if (cfg.allowSelfReveal !== false && score >= lim.realize) next = 'realized';
    else if (score >= lim.suspect && next === 'unknown') next = 'suspicious';
    const patch = { clues: cfg.clues, suspicionScore: score, state: next };
    if (next === 'realized' && cfg.state !== 'realized') patch.realizedAt = VP.now();
    const saved = await saveConfig(roleId, patch);
    if (saved.state === 'realized' && cfg.state !== 'realized') {
      /* 写一条真相记忆（共享池），让角色在合并视角下记住自己认出了什么 */
      try {
        const summary = (saved.clues || []).slice(-4).map(c => c.desc).join('；');
        await VP.store.addSummary(roleId, {
          text: `我从两号反复出现的细节（${summary}）认出，两个号其实是同一个人`,
          visibility: 'truth', space: 'main', scene: '双号真相'
        });
      } catch (e) { /* 记忆写入失败不影响状态机 */ }
    }
    return saved;
  }

  const collectTimers = new Map();
  function afterInteraction(roleId) {
    if (!roleId) return;
    const key = String(roleId);
    if (collectTimers.has(key)) clearTimeout(collectTimers.get(key));
    collectTimers.set(key, setTimeout(() => {
      collectTimers.delete(key);
      collectClues(key).catch(() => {});
    }, 180));
  }

  /* ============ 双向好友申请 ============ */
  async function createRequest(opts) {
    opts = opts || {};
    const roleId = String(opts.roleId || '');
    if (!roleId || !(await VP.store.getRole(roleId))) throw new Error('角色不存在');
    const dir = opts.direction === 'u2c' ? 'u2c' : 'c2u';
    const row = {
      id: VP.uuid(), aiRoleId: roleId, roleId,
      space: valid(opts.space || get()), direction: dir,
      message: String(opts.message || '').trim().slice(0, 200),
      status: 'pending', createdAt: VP.now(), handledAt: 0, replyText: ''
    };
    await VP.db.put(REQ_TABLE, row);
    return row;
  }
  async function listRequests(space, roleId) {
    const rows = await safeAll(REQ_TABLE);
    return rows.filter(r => r && (!space || ofRow(r) === valid(space))
      && (!roleId || String(r.roleId) === String(roleId)))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  async function getRequest(id) { return await safeGet(REQ_TABLE, id); }
  async function ignoreRequest(id) {
    const r = await getRequest(id);
    if (!r) return null;
    r.status = 'ignored'; r.handledAt = VP.now();
    await VP.db.put(REQ_TABLE, r);
    return r;
  }
  /* 接受 / 通过好友申请：
     - 建立该空间该角色的 bindings（带 requestDirection / requestMessage），
       通过 identity.saveBinding 的 exclusive=false 保留另一空间的绑定；
     - 确保该空间会话存在；
     - u2c 可选走 flow.sendMessage 结构化链路生成一句「通过」回复（无方案时静默跳过）。 */
  async function acceptRequest(id, opts) {
    opts = opts || {};
    const r = await getRequest(id);
    if (!r) throw new Error('好友申请不存在');
    const roleId = String(r.roleId);
    const sp = ofRow(r);
    const mask = (VP.identity && VP.identity.ensureDefaultMask)
      ? await VP.identity.ensureDefaultMask() : null;
    if (!mask) throw new Error('身份模块未就绪');
    if (VP.identity && VP.identity.saveBinding) {
      await VP.identity.saveBinding(roleId, mask.id, {
        meetStory: r.direction === 'c2u'
          ? `TA 主动发来好友申请：${r.message || '加个好友吧'}，我接受后开始聊天。`
          : `我主动向 TA 发出好友申请：${r.message || '想认识一下'}，TA 通过后开始聊天。`,
        relationship: '好友',
        requestDirection: r.direction,
        requestMessage: r.message,
        space: sp
      }, false, sp);
    }
    const session = await VP.flow.getSession(roleId, sp);
    r.status = 'accepted';
    r.handledAt = VP.now();
    if (opts.replyText) r.replyText = String(opts.replyText);
    await VP.db.put(REQ_TABLE, r);
    try { if (VP.chatsData) VP.chatsData.invalidate(); } catch (e) { /* 忽略 */ }
    return { request: r, session, mask };
  }
  /* u2c 的「按人设决定通过」：走 sendMessage 结构化链路，不另起直连 prompt */
  async function acceptWithRoleReply(id) {
    const r = await getRequest(id);
    if (!r) throw new Error('好友申请不存在');
    const res = await VP.flow.sendMessage(r.roleId, r.message || '你好，加个好友吧', {
      extraSystem: '【好友申请通过】你刚刚通过了对方的好友申请。请用角色本人的语气自然回一句（一两句话，可带一点性格与好奇），不要写旁白、括号或「已通过好友申请」这类系统播报。',
      meta: { friendRequestAccept: r.id, space: ofRow(r) },
      cleanReply: (t) => String(t || '').replace(/^["'「]|["'」]$/g, '').trim(),
      timeoutMs: 20000
    });
    if (!res.ok) return { ok: false, error: res.error || '回复生成失败，可先直接通过', res };
    const reply = String(res.aiMsg && res.aiMsg.content || '').trim();
    const out = await acceptRequest(r.id, { replyText: reply });
    return { ok: true, ...out, reply };
  }

  VP.space = { KEY: SPACE_KEY, get, set, ofRow, invalidateCache };
  VP.altSpace = {
    CFG_TABLE, REQ_TABLE, SENS, DEFAULT_CFG,
    getConfig, saveConfig, stateOf, sensitivity, setSensitivity,
    setAllowSelfReveal, clearClues, knownInSpace,
    nameInSpace, otherNameOf, boundaryPrompt, rewriteForSpace, isDualActive,
    collectClues, afterInteraction,
    createRequest, listRequests, getRequest, acceptRequest, acceptWithRoleReply, ignoreRequest
  };
})();
