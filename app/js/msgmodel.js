/* ===== msgmodel.js · 通讯/聊天消息状态与引用关系的唯一数据源 =====
   需求：User 可撤回 / 编辑 / 引用 Chat 的消息，Chat 也可引用 User 的消息；
        Chat 读取聊天记录时，已编辑 → 读修改后的内容，未编辑 → 读原始内容；
        已撤回消息在「历史读取」与「相关引用」中给出一致且明确的结果；
        撤回后可在聊天页点「重新编辑」，把撤回前的正文放回输入框重新发送。

   数据兼容：不新增表、不修改既有字段语义，只在 chatMessages 行上追加可选字段：
     content          始终保存「当前有效正文」：未编辑=原始内容，已编辑=修改后的内容
     originalContent  首次编辑前的原始正文（仅编辑过才有，供查看原文/审计）
     editedAt / editCount
     deletedAt / deletedBy   撤回墓碑（软删除，保留引用链与正文，不物理删行）
     replyTo          { msgId, senderType, senderName }  引用目标（双向，不限发送方，不存正文快照；
                       旧版本行可能残留 preview 字段，解析时一律忽略）
   旧消息没有这些字段 → 一律视为「未编辑 / 未撤回 / 无引用」，行为与改动前完全相同。

   一致性约定：所有正文读取都必须经过本模块，禁止调用方直接取 msg.content。
     DELETED_TEXT 是历史读取、引用块、聊天页占位、会话预览共用的唯一文案。
     唯一例外是 recallText()：只在用户主动点击占位旁的「重新编辑」时调用，
     用于把正文放回输入框；它不参与任何历史 / 引用 / 预览读取，原内容不外泄。 */
(() => {
  'use strict';

  const DELETED_TEXT = '该消息已撤回';
  const REDO_TEXT = '重新编辑';
  const EDIT_FLAG = '已编辑';
  const PREVIEW_MAX = 40;
  const subs = new Set();

  /* ---------------- 状态判定（纯函数，便于验证） ---------------- */
  function isDeleted(m) {
    return !!(m && (m.deletedAt || m.deleted === true));
  }
  function isEdited(m) {
    return !!(m && (m.editedAt || (m.originalContent !== undefined && m.originalContent !== null)));
  }
  function stateOf(m) {
    if (isDeleted(m)) return 'deleted';
    if (isEdited(m)) return 'edited';
    return 'plain';
  }

  /* 当前有效正文：已撤回绝不再外泄原内容；已编辑取修改后的 content；未编辑取原始 content */
  function effectiveContent(m) {
    if (!m) return '';
    if (isDeleted(m)) return DELETED_TEXT;
    return String(m.content == null ? '' : m.content);
  }
  /* 原始正文：供「查看原文」，已撤回时同样不外泄 */
  function originalContent(m) {
    if (!m) return '';
    if (isDeleted(m)) return DELETED_TEXT;
    if (!isEdited(m)) return String(m.content == null ? '' : m.content);
    return String(m.originalContent == null ? (m.content == null ? '' : m.content) : m.originalContent);
  }
  /* Chat 读取聊天记录时单条消息的正文 */
  function historyText(m) {
    if (isDeleted(m)) return DELETED_TEXT;                 // 已撤回 → 一致且明确
    if (isEdited(m)) return String(m.content == null ? '' : m.content); // 已编辑 → 修改后
    return String(m.content == null ? '' : m.content);    // 未编辑 → 原始
  }
  function preview(m) {
    return historyText(m).replace(/\s+/g, ' ').slice(0, PREVIEW_MAX);
  }

  /* 「重新编辑」专用：取回撤回前的当前有效正文（若撤回前编辑过，就是修改后的内容）。
     这是全项目唯一允许读取撤回墓碑正文的入口，只由用户主动点击触发；
     不写库、不撤销撤回，且 effectiveContent / historyText / originalContent /
     preview / quoteOf / readHistory 依旧只返回 DELETED_TEXT。 */
  function recallText(m) {
    if (!isDeleted(m)) return '';
    return String(m.content == null ? '' : m.content);
  }

  /* ---------------- 引用关系 ---------------- */
  /* 生成引用描述：只存目标 id + 发送者，绝不存任何正文快照，
     这样引用目标随后被编辑 / 撤回时，所有引用它的消息都会同步变化。
     旧版本行上可能残留 preview 字段：normalizeRef 兼容读取，但解析一律忽略。 */
  function makeRef(msg, name) {
    if (!msg || !msg.id) return null;
    return {
      msgId: msg.id,
      senderType: msg.senderType || 'user',
      senderName: name || (msg.senderType === 'user' ? '我' : '对方')
    };
  }
  function normalizeRef(ref) {
    if (!ref) return null;
    if (typeof ref === 'string') return { msgId: ref, senderType: 'user', senderName: '我', preview: '' };
    if (!ref.msgId) return null;
    return {
      msgId: String(ref.msgId),
      senderType: ref.senderType || 'user',
      senderName: ref.senderName || (ref.senderType === 'user' ? '我' : '对方'),
      /* 旧版本行可能带 preview 摘要：只做兼容保留，任何读取路径都不得用它当正文 */
      preview: String(ref.preview || '')
    };
  }
  function indexOf(list) {
    const idx = new Map();
    (Array.isArray(list) ? list : []).forEach(m => { if (m && m.id) idx.set(m.id, m); });
    return idx;
  }

  /* 解析引用目标当前状态：
     目标已编辑 → 改后正文 + state=edited；已撤回/不存在 → 统一 DELETED_TEXT；
     index 可为 Map（本页消息索引）或消息数组。 */
  function quoteOf(m, index) {
    const ref = normalizeRef(m && m.replyTo ? m.replyTo : (m && m.msgId ? m : null));
    if (!ref) return { state: 'none', name: '', text: '', msgId: null, edited: false };
    const idx = (index instanceof Map) ? index : indexOf(index);
    const name = ref.senderName || (ref.senderType === 'user' ? '我' : '对方');
    const target = idx.get(ref.msgId);
    if (!target) {
      return { state: 'missing', name, text: DELETED_TEXT, msgId: ref.msgId, edited: false };
    }
    if (isDeleted(target)) {
      /* 撤回结果统一为占位，不再附带编辑标记：历史读取与所有引用表现完全一致 */
      return { state: 'deleted', name, text: DELETED_TEXT, msgId: ref.msgId, edited: false };
    }
    return {
      state: isEdited(target) ? 'edited' : 'ok',
      name, text: effectiveContent(target), msgId: ref.msgId, edited: isEdited(target)
    };
  }

  /* 注入给 Char 的引用上下文行：让 Chat 在读取历史时也能看到引用关系及其当前状态 */
  function quoteLine(m, index) {
    const q = quoteOf(m, index);
    if (q.state === 'none') return '';
    return `〔引用${q.name}：${q.text}${q.edited ? '（' + EDIT_FLAG + '）' : ''}〕\n`;
  }

  /* Chat 读取聊天记录的统一入口：
     - skipOpening：沿用原有「只保留首条开场白」过滤
     - toEntry(msg, text, quote) => { role, content }，供单聊/群聊定制角色映射
     - quotes=false 时不注入引用行（默认注入）
     返回 [{role, content}]，已撤回消息以 DELETED_TEXT 占位保留，不静默消失。 */
  function readHistory(allMsgs, opts) {
    opts = opts || {};
    const list = Array.isArray(allMsgs) ? allMsgs : [];
    const idx = indexOf(list);
    const first = list[0];
    const toEntry = opts.toEntry || ((m, text) => ({
      role: m.senderType === 'user' ? 'user' : 'assistant', content: text
    }));
    const out = [];
    list.forEach(m => {
      if (!m) return;
      if (opts.skipOpening && m.isOpening && !(first && m.createdAt === first.createdAt)) return;
      let text = historyText(m);
      const q = quoteOf(m, idx);
      if (opts.quotes !== false && q.state !== 'none') text = quoteLine(m, idx) + text;
      const entry = toEntry(m, text, q);
      if (entry) out.push(entry);
    });
    return out;
  }

  /* ---------------- 变更通知（消息状态同步） ---------------- */
  function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
  function emit(payload) {
    subs.forEach(fn => { try { fn(payload); } catch (e) { /* 单个订阅者异常不影响其它页面 */ } });
  }

  /* 会话预览同步：编辑/撤回最后一条后，首页列表读到的是当前有效正文或撤回占位。
     不改 lastMessageTime，避免编辑旧消息把会话顶到列表最前。 */
  async function syncSession(sessionId) {
    if (!sessionId) return null;
    const s = await VP.db.get('chatSessions', sessionId);
    if (!s) return null;
    const all = (await VP.db.getAll('chatMessages'))
      .filter(m => m.sessionId === sessionId)
      .sort((a, b) => a.createdAt - b.createdAt);
    const last = all[all.length - 1];
    /* 取回撤回消息后可能一条都不剩：此时预览清空，不留上一次的旧文案 */
    s.lastMessagePreview = last ? preview(last) : '';
    await VP.db.put('chatSessions', s);   // db.put 自动触发通讯首页缓存失效
    return s;
  }

  async function getMsg(id) {
    const m = await VP.db.get('chatMessages', id);
    if (!m) throw new Error('消息不存在或已被清除');
    return m;
  }

  /* 编辑：保留原始正文，content 改为修改后的内容（历史读取即读这个值） */
  async function editMessage(id, text) {
    const m = await getMsg(id);
    if (isDeleted(m)) throw new Error('已撤回的消息不能编辑');
    const next = String(text == null ? '' : text).trim();
    if (!next) throw new Error('消息内容不能为空');
    if (next === effectiveContent(m)) return m;
    const out = { ...m };
    if (!isEdited(out)) out.originalContent = String(m.content == null ? '' : m.content);
    out.content = next;
    out.editedAt = VP.now();
    out.editCount = (Number(m.editCount) || 0) + 1;
    await VP.db.put('chatMessages', out);
    await syncSession(out.sessionId);
    emit({ type: 'edit', id, msg: out });
    return out;
  }

  /* 撤回：软删除墓碑。原 content 留在库里仅作溯源 /「重新编辑」恢复，
     所有被动读取路径都不外泄；引用链完整保留，因此引用这条消息的地方
     能给出一致的「该消息已撤回」结果。函数名与通知 type 沿用旧值，不动调用方。 */
  async function deleteMessage(id) {
    const m = await getMsg(id);
    if (isDeleted(m)) return m;
    const out = { ...m, deletedAt: VP.now(), deletedBy: 'user' };
    await VP.db.put('chatMessages', out);
    await syncSession(out.sessionId);
    emit({ type: 'delete', id, msg: out });
    return out;
  }

  /* 「重新编辑」取回后再清场：把这一行撤回墓碑从库里彻底移除。
     语义是「内容已经交回输入框，聊天里那条『该消息已撤回 / 重新编辑』提示不再保留」，
     所以不是软删除、也不是恢复原文，而是连占位一起消失。
     引用它的消息不会漏正文：目标不存在时 quoteOf 的 missing 分支同样给 DELETED_TEXT。 */
  async function takeBack(id) {
    const m = await getMsg(id);
    if (!isDeleted(m)) return { text: '', removed: false };
    const text = recallText(m);
    const sessionId = m.sessionId;
    await VP.db.del('chatMessages', id);   // db.del 自动触发通讯首页缓存失效
    await syncSession(sessionId);
    emit({ type: 'delete', id, msg: { ...m, takenBack: true } });
    return { text, removed: true };
  }

  /* 建立引用：target 可为消息对象、引用描述对象或消息 id */
  async function setReplyTo(id, target) {
    const m = await getMsg(id);
    const ref = normalizeRef(target && target.id ? makeRef(target) : target);
    if (!ref) throw new Error('引用目标不存在');
    const out = { ...m, replyTo: ref };
    await VP.db.put('chatMessages', out);
    await syncSession(out.sessionId);
    emit({ type: 'reply', id, msg: out });
    return out;
  }

  VP.msgModel = {
    DELETED_TEXT, REDO_TEXT, EDIT_FLAG, PREVIEW_MAX,
    isDeleted, isEdited, stateOf,
    effectiveContent, originalContent, historyText, preview, recallText, takeBack,
    makeRef, normalizeRef, indexOf, quoteOf, quoteLine, readHistory,
    onChange, emit, syncSession,
    editMessage, deleteMessage, setReplyTo
  };
})();

/* ===== langDisplay · 「翻译形式」角色级显示偏好 =====
   只影响聊天气泡的展示，不写任何提示词、不参与 buildSystemPrompt / readHistory，
   也不改动 aiRoles.language 字段与注入逻辑。
   存储：aiRoles 行上的普通可选属性 languageDisplay，'orig' | 'both' | 'trans'，缺省 'both'。
   语言 = 中文时三个选项一律不生效，只显示原文（UI 置灰）。
   译文：消息行上的可选字段 translation / translatedText / trans（供后续翻译流程写入）；
   当前项目没有翻译产出，因此无译文时 both 不渲染空译文块、trans 回退显示原文。 */
(() => {
  'use strict';

  const OPTIONS = [
    { key: 'orig', label: '此语言' },
    { key: 'both', label: '此语言+翻译' },
    { key: 'trans', label: '纯翻译' }
  ];
  const DEFAULT = 'both';
  const KEYS = OPTIONS.map(o => o.key);
  const subs = new Set();

  function normalize(v) {
    const s = String(v == null ? '' : v).trim();
    return KEYS.indexOf(s) >= 0 ? s : DEFAULT;
  }
  function of(role) { return normalize(role && role.languageDisplay); }
  function isChinese(role) {
    return VP.store.languageOf(role) === '中文';
  }
  /* 实际生效的模式：中文一律按 orig 处理 */
  function active(role) { return isChinese(role) ? 'orig' : of(role); }
  function labelOf(role) {
    if (isChinese(role)) return '不生效';
    const k = of(role);
    return (OPTIONS.find(o => o.key === k) || OPTIONS[1]).label;
  }
  function translationOf(msg) {
    if (!msg) return '';
    const v = msg.translation != null ? msg.translation
      : (msg.translatedText != null ? msg.translatedText
        : (msg.trans != null ? msg.trans : ''));
    return String(v == null ? '' : v).trim();
  }
  /* orig 由调用方经 VP.msgModel.effectiveContent 取得，本模块不再读 msg.content */
  function resolve(msg, role, origText) {
    const orig = String(origText == null ? '' : origText);
    const trans = translationOf(msg);
    if (isChinese(role)) return { orig, trans, showOrig: true, showTrans: false };
    const mode = of(role);
    if (mode === 'orig') return { orig, trans, showOrig: true, showTrans: false };
    /* 纯翻译：有译文只显示译文，无译文回退原文 */
    if (mode === 'trans') return { orig, trans, showOrig: !trans, showTrans: !!trans };
    /* 此语言+翻译：原文一行，译文块在下方；无译文时不留空块 */
    return { orig, trans, showOrig: true, showTrans: !!trans };
  }
  function bodyHtml(msg, role, origText) {
    const r = resolve(msg, role, origText);
    const esc = (t) => String(VP.esc(t)).replace(/\n/g, '<br>');
    let html = '';
    if (r.showOrig) html += `<span class="msg-text">${esc(r.orig)}</span>`;
    if (r.showTrans) {
      html += `<div class="msg-trans"><span class="msg-trans-tag">译文</span>` +
        `<span class="msg-trans-text">${esc(r.trans)}</span></div>`;
    }
    return html;
  }
  /* 点击选项即刻落库并广播：无需点页面保存按钮，也不用重新进入页面 */
  function set(roleId, value) {
    const v = normalize(value);
    return VP.store.updateRole(roleId, { languageDisplay: v }).then(() => {
      emit({ roleId, value: v });
      return v;
    });
  }
  function onChange(fn) { subs.add(fn); return () => subs.delete(fn); }
  function emit(payload) {
    subs.forEach(fn => { try { fn(payload); } catch (e) { /* 单个订阅者异常不影响其它页面 */ } });
  }

  VP.langDisplay = {
    OPTIONS, DEFAULT, normalize, of, isChinese, active, labelOf,
    translationOf, resolve, bodyHtml, set, onChange, emit
  };
})();
