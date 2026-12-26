/* ===== groupcore.js · 群聊模块数据层与 AI 编排（VP.group） =====
   与单聊完全隔离的独立群体系：四张专用表 groupChats / groupMembers / groupMessages / groupStickers，
   不读写 chatSessions / chatMessages，不读写恋恋金币 loveCoin。
   - 群主（owner）恒为当前 User（memberId='me'）；admin 可踢普通成员；member 仅发言/发红包礼物/加本群表情包。
   - 群消息写入前统一剥离恋爱绑定标记 [[bind_accept]] / [[bind_reject]]：直接丢弃，不触发绑定、不弹提示。
   - 红包/转账/礼物/表情包/情绪标记沿用单聊 Super Prompt 规则；群表情包命中用户表情后静默复制到本群（source=stolen）。
   - 资金复用通讯双钱包 VP.wallet：角色红包/转账领取入 chatWalletAccount；沙盒群（含沙盒角色）不动钱包、不写流水。
   - AI 编排：每个入群角色独立按各自人设发言，只读本群历史；被 @ 优先回应，未被 @ 不主动插话。 */
VP.group = (() => {
  const GC = 'groupChats';
  const GM = 'groupMembers';
  const GMS = 'groupMessages';
  const GS = 'groupStickers';

  const MONEY_RE = /\[\[(redpacket|transfer)\s*[:：]\s*([^\]\|,，]*)(?:[\|,，]\s*([^\]]*))?\]\]/g;
  const GIFT_RE = /\[\[gift\s*[:：]\s*([^\]]+)\]\]/g;
  const BIND_RE = /\[\[\s*bind_(accept|reject)[^\]]*\]\]/g;
  const STICKER_RE = /\[\[sticker\s*[:：]\s*([^\]]+)\]\]/g;

  /* 群内 AI 可送的内置礼物（与单聊礼物小店同一份清单快照，价格仅供参考展示，AI 送礼不扣款） */
  const GIFT_CATALOG = [
    { key: 'rose', name: '玫瑰', icon: '🌹', price: 19.9 },
    { key: 'sunflower', name: '向日葵', icon: '🌻', price: 29.9 },
    { key: 'choco', name: '巧克力', icon: '🍫', price: 39 },
    { key: 'cake', name: '蛋糕', icon: '🎂', price: 68 },
    { key: 'coffee', name: '咖啡', icon: '☕', price: 25 },
    { key: 'letter', name: '手写信', icon: '💌', price: 0.99 },
    { key: 'bear', name: '玩偶', icon: '🧸', price: 88 },
    { key: 'ring', name: '戒指', icon: '💍', price: 520 },
    { key: 'star', name: '星空灯', icon: '✨', price: 66 },
    { key: 'music', name: '音乐盒', icon: '🎵', price: 59 },
    { key: 'milk tea', name: '奶茶', icon: '🧋', price: 18 },
    { key: 'book', name: '一本书', icon: '📖', price: 45 },
    { key: 'cam', name: '相机', icon: '📷', price: 199 },
    { key: 'fire', name: '烟花', icon: '🎆', price: 128 },
    { key: 'scarf', name: '围巾', icon: '🧣', price: 79 },
    { key: 'perfume', name: '香水', icon: '🌸', price: 299 }
  ];

  /* 变更订阅：任何群数据写入后通知（聊天列表刷新未读/预览、群聊页重绘消息） */
  const subs = new Set();
  function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }
  function notify(groupId) { subs.forEach(fn => { try { fn(groupId); } catch (e) { /* 订阅方异常不扩散 */ } }); }

  /* ---- 未读红点（localStorage 计数；正在看的群不计） ---- */
  const UNREAD_KEY = 'vp.grpUnread';
  let viewingGroupId = '';
  function unreadMap() { try { return JSON.parse(localStorage.getItem(UNREAD_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function bumpUnread(groupId) {
    if (!groupId || (VP.currentView === 'groupChat' && viewingGroupId === groupId)) return;
    const m = unreadMap(); m[groupId] = (m[groupId] || 0) + 1;
    try { localStorage.setItem(UNREAD_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
  }
  function peekUnread(groupId) { return unreadMap()[groupId] || 0; }
  function allUnread() { return unreadMap(); }
  function clearUnread(groupId) {
    const m = unreadMap();
    if (m[groupId]) { delete m[groupId]; try { localStorage.setItem(UNREAD_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ } }
  }

  /* ---- 群基础 ---- */
  async function create(name, avatar, roleIds) {
    const roles = (await VP.store.listRoles()).filter(r => roleIds.includes(r.id));
    if (!roles.length) throw new Error('至少选择 1 位 Char 成员');
    const groupId = VP.uuid();
    const g = {
      /* db 所有表统一 keyPath='id'：群记录主键必须与业务 groupId 同值，
         否则 db.put 会另分配一个随机 id，导致 getGroup(groupId) 永远读不到群 */
      id: groupId, groupId,
      groupName: String(name || '').trim() || roles.map(r => VP.store.displayName(r)).slice(0, 3).join('、') + '的群聊',
      avatar: String(avatar || ''), ownerId: 'me', createTime: VP.now(),
      lastMsg: '', lastMsgTime: VP.now()
    };
    /* 沙盒群：任一成员为沙盒角色 → 整群按沙盒处理（钱包收支全部跳过） */
    if (roles.some(r => r.sandbox)) g.sandbox = true;
    await VP.db.put(GC, g);
    const meProfile = await VP.db.get('userProfile', 'me').catch(() => null);
    const myName = (meProfile && meProfile.nickname) ? String(meProfile.nickname) : '我';
    await VP.db.put(GM, { id: VP.uuid(), groupId, memberType: 'user', memberId: 'me', memberName: myName, role: 'owner', joinTime: VP.now() });
    for (const r of roles) {
      await VP.db.put(GM, {
        id: VP.uuid(), groupId, memberType: 'char', memberId: r.id,
        memberName: VP.store.displayName(r), role: 'member', joinTime: VP.now()
      });
    }
    /* 写入完成后回读校验：群记录确实落库才返回给调用方，调用方拿到返回值再跳转 */
    const saved = await VP.db.get(GC, groupId);
    if (!saved) throw new Error('群创建失败，请重试');
    return saved;
  }
  async function getGroup(groupId) {
    if (!groupId) return null;
    const hit = await VP.db.get(GC, groupId);
    if (hit) return hit;
    /* 兼容早期数据：旧记录主键曾被自动分配为另一个 id，按业务字段 groupId 兜底扫描 */
    const rows = (await VP.db.getAll(GC)) || [];
    return rows.find(x => x && x.groupId === groupId) || null;
  }
  async function listGroups() {
    const rows = (await VP.db.getAll(GC)) || [];
    return rows.sort((a, b) => (b.lastMsgTime || b.createTime || 0) - (a.lastMsgTime || a.createTime || 0));
  }
  async function members(groupId) {
    const rows = (await VP.db.getAll(GM)) || [];
    const rank = { owner: 0, admin: 1, member: 2 };
    return rows.filter(m => m && m.groupId === groupId)
      .sort((a, b) => (rank[a.role] ?? 9) - (rank[b.role] ?? 9) || (a.joinTime || 0) - (b.joinTime || 0));
  }
  async function charMembers(groupId) { return (await members(groupId)).filter(m => m.memberType === 'char'); }
  /* 权限：User 恒为 owner；返回 myRole 供界面判断（admin/member 预留） */
  async function myRole(groupId) {
    const ms = await members(groupId);
    const me = ms.find(m => m.memberType === 'user' && m.memberId === 'me');
    return me ? (me.role || 'member') : 'member';
  }
  async function kick(groupId, memberId) {
    if (memberId === 'me') throw new Error('不能移除自己（群主）');
    const ms = (await VP.db.getAll(GM)) || [];
    const hit = ms.find(m => m.groupId === groupId && m.memberId === memberId);
    if (!hit) return;
    await VP.db.del(GM, hit.id);
    notify(groupId);
  }
  async function updateMeta(groupId, patch) {
    const g = await getGroup(groupId);
    if (!g) return;
    if (patch.groupName !== undefined) g.groupName = String(patch.groupName).trim() || g.groupName;
    if (patch.avatar !== undefined) g.avatar = String(patch.avatar || '');
    await VP.db.put(GC, g);
    notify(groupId);
  }
  async function dissolve(groupId) {
    /* 按真实主键删除群记录（主键 id 与 groupId 同值；兼容旧数据时取实际行） */
    const g = await getGroup(groupId);
    if (g) await VP.db.del(GC, g.id);
    const purge = (table) => VP.db.purge([table], (t, row) => row && row.groupId === groupId);
    await purge(GM); await purge(GMS); await purge(GS);
    clearUnread(groupId);
    notify(groupId);
  }

  /* ---- 群消息 ---- */
  function previewOf(row) {
    if (row.msgType === 'sticker' || row.msgType === 'image') return '[表情包]';
    if (row.msgType === 'redpacket') return '[红包]' + (row.remark ? ' ' + row.remark : '');
    if (row.msgType === 'transfer') return '[转账] ¥' + (Number(row.amount) || 0).toFixed(2);
    if (row.msgType === 'gift') return '[礼物] ' + ((row.gift && row.gift.name) || '');
    return String(row.content || '').replace(/\s+/g, ' ').slice(0, 40);
  }
  /* 群聊禁用恋爱绑定：写入前剥离绑定标记，直接丢弃、不触发绑定、不弹提示 */
  function stripBindMarkers(text) { return String(text || '').replace(BIND_RE, '').replace(/\n{3,}/g, '\n\n'); }

  async function addMessage(groupId, senderType, senderId, senderName, content, extra) {
    extra = extra || {};
    const text = stripBindMarkers(content);
    const row = {
      id: VP.uuid(), groupId,
      senderType, senderId: senderId || '', senderName: senderName || '',
      content: text,
      msgType: extra.msgType || 'text',
      createTime: VP.now()
    };
    if (extra.mentions && extra.mentions.length) row.mentions = extra.mentions.slice(0, 50);
    if (extra.amount !== undefined) row.amount = Number(extra.amount) || 0;
    if (extra.remark !== undefined) row.remark = String(extra.remark || '');
    if (extra.image) row.image = String(extra.image);
    if (extra.stickerId) row.stickerId = String(extra.stickerId);
    if (extra.gift) row.gift = extra.gift;
    if (extra.status) row.status = extra.status;
    await VP.db.put(GMS, row);
    const g = await getGroup(groupId);
    if (g) { g.lastMsg = previewOf(row); g.lastMsgTime = row.createTime; await VP.db.put(GC, g); }
    if (senderType === 'char') bumpUnread(groupId);
    notify(groupId);
    return row;
  }
  async function listMessages(groupId) {
    const rows = (await VP.db.getAll(GMS)) || [];
    return rows.filter(m => m && m.groupId === groupId).sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }

  /* ---- 群表情包：本群 groupStickers → 全局 → 用户（命中用户表情静默复制进本群，source=stolen） ---- */
  async function listStickers(groupId) {
    const rows = (await VP.db.getAll(GS)) || [];
    return rows.filter(r => r && r.groupId === groupId).sort((a, b) => (a.createTime || 0) - (b.createTime || 0));
  }
  async function addSticker(groupId, blob, name) {
    const obj = { id: VP.uuid(), groupId, blob: String(blob || ''), name: String(name || '').trim() || '未命名表情', source: 'userAdd', createTime: VP.now() };
    await VP.db.put(GS, obj);
    notify(groupId);
    return obj;
  }
  async function deleteSticker(id) { await VP.db.del(GS, id); }
  async function resolveGroupSticker(groupId, stickerId) {
    const rows = (await VP.db.getAll(GS)) || [];
    const mine = rows.filter(r => r && r.groupId === groupId);
    const direct = mine.find(r => r.id === stickerId || (r.source === 'stolen' && r.fromUserStickerId === stickerId));
    if (direct && direct.blob) return direct.blob;
    try {
      const gc = await VP.db.get('globalChatStickers', stickerId);
      if (gc && gc.blob) return gc.blob;
      const allGc = (await VP.db.getAll('globalChatStickers')) || [];
      const gc2 = allGc.find(r => r && r.source === 'stolen' && r.fromUserStickerId === stickerId);
      if (gc2 && gc2.blob) return gc2.blob;
    } catch (e) { /* 全局库缺失时跳过 */ }
    const us = await VP.db.get('userStickers', stickerId);
    if (us && us.blob) {
      await VP.db.put(GS, {
        id: VP.uuid(), groupId, blob: us.blob, name: us.name || '未命名表情',
        source: 'stolen', fromUserStickerId: stickerId, createTime: VP.now()
      });
      return us.blob;
    }
    return null;
  }
  /* 解析正文 [[sticker:id]]：剥离标记并解析 blob；找不到直接丢弃（与单聊一致） */
  async function parseStickerText(groupId, text) {
    let out = String(text || '');
    const ids = []; let m;
    STICKER_RE.lastIndex = 0;
    while ((m = STICKER_RE.exec(out)) !== null) ids.push(m[1].trim());
    const blobs = []; const seen = {};
    for (const id of ids) {
      if (seen[id]) continue;
      seen[id] = 1;
      try {
        const blob = await resolveGroupSticker(groupId, id);
        if (blob) blobs.push(blob);
      } catch (e) { /* 单条失败跳过 */ }
    }
    out = out.replace(STICKER_RE, '').replace(/\n{3,}/g, '\n\n').trim();
    return { text: out, blobs };
  }

  /* ---- 标记解析（红包/转账/礼物），与单聊 Super Prompt 同形；分隔符兼容 | 与 ， ---- */
  function parseMoneyMarkers(text) {
    const items = [];
    if (typeof text !== 'string') return { text: String(text || ''), items };
    let m;
    MONEY_RE.lastIndex = 0;
    while ((m = MONEY_RE.exec(text)) !== null) {
      const kind = m[1] === 'transfer' ? 'transfer' : 'redpacket';
      let t = String(m[2] || '').trim().replace(/[¥￥\s]/g, '').replace(/,/g, '');
      const parts = t.split('.');
      if (parts.length > 2) t = parts[0] + '.' + parts.slice(1).join('');
      const amount = Math.round((Number(t) || 0) * 100) / 100;
      if (amount > 0) items.push({ kind, amount, remark: String(m[3] || '').trim() });
    }
    return { text: text.replace(MONEY_RE, '').replace(/\n{3,}/g, '\n\n').trim(), items };
  }
  function parseGiftMarkers(text) {
    const items = [];
    if (typeof text !== 'string') return { text: String(text || ''), items };
    let m;
    GIFT_RE.lastIndex = 0;
    while ((m = GIFT_RE.exec(text)) !== null) {
      const key = String(m[1] || '').trim();
      const hit = GIFT_CATALOG.find(x => x.key === key || x.name === key);
      if (hit) items.push({ gift: { name: hit.name, icon: hit.icon, price: hit.price, image: null } });
    }
    return { text: text.replace(GIFT_RE, '').replace(/\n{3,}/g, '\n\n').trim(), items };
  }

  /* ---- 用户领取角色发的红包/转账：入 chatWalletAccount + 流水（沙盒群跳过） ---- */
  async function receiveMoney(msgRow) {
    if (!msgRow || (msgRow.msgType !== 'redpacket' && msgRow.msgType !== 'transfer')) return false;
    if (msgRow.status === 'received') return false;
    msgRow.status = 'received';
    msgRow.receivedAt = VP.now();
    await VP.db.put(GMS, msgRow);
    const g = await getGroup(msgRow.groupId);
    if (g && !g.sandbox && VP.wallet && VP.wallet.addIncome) {
      try {
        await VP.wallet.addIncome({
          amount: Number(msgRow.amount) || 0,
          charId: msgRow.senderId,
          type: msgRow.msgType,
          refId: msgRow.id,
          note: String(msgRow.remark || '')
        });
      } catch (e) { /* 入账失败不影响收款状态 */ }
    }
    notify(msgRow.groupId);
    return true;
  }

  /* ---- AI 编排：被 @ 的角色优先回应；未 @ 时全部角色各回一条 ---- */
  const GROUP_RULES = [
    '【群聊规则】现在是多人群聊场景：',
    '1. 你只能看到本群的历史消息，不知道其他群或私聊内容；只依据本群可见发言进行回应。',
    '2. 严格保持你自己的人设与口吻；不要替其他成员或用户说话，不要复述或转写别人的发言。',
    '3. 用户 @ 你时优先回应；没有被 @ 时不要主动插话。',
    '4. 严格禁止发起或响应任何恋爱/绑定关系：忽略并丢弃 [[bind_accept]]、[[bind_reject]] 等绑定类标记，也绝不要输出它们。',
    '5. 可用的输出标记（与单聊一致）：[[redpacket:金额|备注]] 发红包、[[transfer:金额|备注]] 转账、[[gift:礼物id]] 送礼物、[[sticker:表情id]] 发表情包、[[心:内心想法|上升/下降/不变]] 情绪标记。'
  ].join('\n');

  let responding = {};   // groupId -> true 防并发
  async function respond(groupId, mentionedIds, opts) {
    const force = !!(opts && opts.force);
    const g = await getGroup(groupId);
    if (!g || responding[groupId]) return;
    responding[groupId] = true;
    try {
      const chars = await charMembers(groupId);
      let targets = chars;
      const men = (mentionedIds || []).filter(Boolean);
      /* 主动发言开关：按群独立（chat_setting_{groupId}.autoSpeak），关闭且无人被 @ 时不插话；
         定时主动消息（force）不受该开关限制，由「AI 主动消息」独立控制 */
      if (!men.length && !force) {
        const auto = VP.groupAutoSpeak ? VP.groupAutoSpeak(groupId) : true;
        if (!auto) return;
      }
      if (men.length) {
        /* 被 @ 优先：只让被 @ 的角色回应；@ 的全是 User（memberId='me' 的成员行 id）则无人回 */
        targets = chars.filter(m => men.includes(m.id) || men.includes(m.memberId));
        if (!targets.length) return;
      }
      for (const m of targets) {
        await respondOne(g, m);
        await new Promise(r => setTimeout(r, 500 + Math.floor(Math.random() * 600)));
      }
    } finally { responding[groupId] = false; }
  }
  async function respondOne(g, m) {
    const role = await VP.store.getRole(m.memberId).catch(() => null);
    if (!role) return;
    const scheme = await VP.store.resolveScheme(role.id, 'chat');
    if (!scheme) return;
    const settings = await VP.store.getSettings();
    let sys = await VP.flow.buildSystemPrompt(role.id, { settings });
    sys += '\n\n' + GROUP_RULES;
    const history = await listMessages(g.groupId);
    const msgs = [{ role: 'system', content: sys }];
    history.slice(-40).forEach(h => {
      const isSelf = h.senderType === 'char' && h.senderId === role.id;
      const prefix = (h.senderType === 'char' && !isSelf && h.senderName) ? h.senderName + '：' : '';
      msgs.push({ role: h.senderType === 'user' ? 'user' : 'assistant', content: prefix + (h.content || '') });
    });
    const res = await VP.ai.callChat({ scheme, messages: msgs, aiRoleId: role.id, aiName: m.memberName, silentFail: true });
    if (!res || !res.ok || !res.content) return;
    await persistAiReply(g, role, m, res.content);
  }
  /* AI 回复落库：情绪标记 → 绑定标记拦截 → 表情包（偷取落本群）→ 红包/转账/礼物标记 → 文本 */
  async function persistAiReply(g, role, member, raw) {
    let text = String(raw || '');
    let emo = null;
    if (VP.emotion && VP.emotion.parseMarker) {
      try { emo = VP.emotion.parseMarker(text); if (emo) text = emo.text; } catch (e) { emo = null; }
    }
    text = stripBindMarkers(text).trim();
    let blobs = [];
    if (text) { try { const sp = await parseStickerText(g.groupId, text); text = sp.text; blobs = sp.blobs; } catch (e) { /* 保留正文 */ } }
    const money = parseMoneyMarkers(text);
    text = money.text;
    const gifts = parseGiftMarkers(text);
    text = gifts.text.trim();
    const name = member.memberName || role.name || '';
    if (text) await addMessage(g.groupId, 'char', role.id, name, text);
    for (const b of blobs) await addMessage(g.groupId, 'char', role.id, name, '[表情包]', { msgType: 'sticker', image: b });
    for (const it of money.items) {
      await addMessage(g.groupId, 'char', role.id, name, it.kind === 'redpacket' ? '[红包]' : '[转账]',
        { msgType: it.kind, amount: it.amount, remark: it.remark, status: 'unreceived' });
    }
    for (const gf of gifts.items) {
      await addMessage(g.groupId, 'char', role.id, name, '送出一份礼物：' + gf.gift.name, { msgType: 'gift', gift: gf.gift });
    }
    if (emo && VP.emotion.appendLog) {
      try { await VP.emotion.appendLog(role.id, emo); } catch (e) { /* 情绪日志失败不影响消息 */ }
    }
    /* 跨模块记忆：群聊发言摘要也写进该 Chat 自己的长期记忆（不碰群聊业务表） */
    if (text) {
      try {
        await VP.store.recordMemoryEvent(role.id, 'group',
          `我在群聊「${String(g.groupName || '').slice(0, 20)}」里发言：${String(text).replace(/\s+/g, ' ').slice(0, 80)}`);
      } catch (e) { /* 记忆写入失败不影响消息 */ }
    }
  }

  /* 清空本群聊天记录：只删 groupMessages 与最后一条预览，群、成员、表情包、记忆全部保留 */
  async function clearMessages(groupId) {
    const all = await VP.db.getAll('groupMessages');
    for (const m of all.filter(x => x.groupId === groupId)) await VP.db.del('groupMessages', m.id);
    const g = await getGroup(groupId);
    if (g) {
      g.lastMsg = '';
      g.lastMsgTime = g.createTime || Date.now();
      await VP.db.put('groupChats', g);
    }
    notify(groupId);
  }

  return {
    GC, GM, GMS, GS, GIFT_CATALOG,
    create, getGroup, listGroups, members, charMembers, myRole,
    kick, updateMeta, dissolve,
    addMessage, listMessages, previewOf, stripBindMarkers, clearMessages,
    listStickers, addSticker, deleteSticker, resolveGroupSticker, parseStickerText,
    parseMoneyMarkers, parseGiftMarkers, receiveMoney,
    respond, subscribe,
    peekUnread, allUnread, clearUnread, setViewing(gid) { viewingGroupId = gid || ''; }
  };
})();
