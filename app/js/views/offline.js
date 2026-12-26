/* ===== offline.js · 线下邂逅（阶段2 业务逻辑 + 阶段4 线下初识） =====
   ------------------------------------------------------------------
   页面：
     offlineHome     角色选择首页（真实 aiRoles + 搜索 + 邂逅方式弹窗 + 初识入口）
     offlineProspectForm 新建初识角色（阶段4）
     offlineChat     线下邂逅对话页（存档 / 对话 / 生图 / 背景 / 互推名片）
     offlineSettings 线下邂逅设置（背景 / API / 自动生图 / 重置）
   数据：
     offlineConfig   全局线下配置（单行 id='offline'）
     offlineChats    邂逅主会话
     offlineMessages 邂逅消息（sceneType:'offline'）
     offlineProspects 初识角色临时档案（阶段4；未加好友前不进 aiRoles / 通讯录）
   说明：
     · 复用线上 .mline / .bubble / .msg-img / .inputbar.wxbar 结构与样式；
     · 不改 chat.js / flow.js 的线上主流程，所有逻辑集中在本文件。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  /* 单线小图标（搜索 / 更多 / 头像占位 / 表情 / 加号） */
  const ICON = {
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="11" cy="11" r="6.2"/><path d="M15.6 15.6L20 20"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5.4" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="18.6" r="1.7"/></svg>',
    person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.6" r="3.5"/><path d="M5 19.4c.7-3.4 3.6-5.4 7-5.4s6.3 2 7 5.4"/></svg>',
    gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="8.4" width="16.8" height="4" rx="1"/><path d="M5.2 12.4v6.4a1.6 1.6 0 001.6 1.6h10.4a1.6 1.6 0 001.6-1.6v-6.4"/><path d="M12 8.4v12"/><path d="M12 8.4S10.9 4.4 9 4.4a2.2 2.2 0 000 4.4M12 8.4s1.1-4 3-4a2.2 2.2 0 010 4.4"/></svg>'
  };

  const CFG_ID = 'offline';
  const DEFAULT_BG_COLOR = '#dfe9f2';
  const MAX_HISTORY = 24;
  /* 线下场景提示词：用户指定「本次为线下二人现实碰面邂逅互动」 */
  const SCENE_PROMPT = '【场景】本次为线下二人现实碰面的邂逅互动。你们此刻身处同一个现实空间，请以角色第一人称自然回应，可以描写动作、神态、环境与语气，像真实见面一样互动；不要提及线上聊天、消息、手机或应用。';
  /* 动作描写格式：不再强制圆括号包裹，动作神态直接融入正文（仅线下邂逅使用，线上单聊/群聊不受影响）。
     模型偶尔输出括号时不拦截、不报错，保持兼容。 */
  const ACTION_STYLE_PROMPT = '【动作描写格式】动作、神态、肢体与环境细节直接融入正文自然行文，不要再用圆括号 () 或（）包裹动作，也不要大量堆砌括号式动作；需要时把动作自然穿插在台词前后，保持叙事流畅，仍可正常描写角色的动作与神态。';
  const IMAGE_INSTRUCTION = '【发照片】如果此刻适合记录一张你们线下共同经历的瞬间，可以单独输出一行「IMAGE: 画面描述」（15~40字，只描述画面，不要写人名）。不需要时不要输出这一行。';
  /* Chat 回复字数档位：按单个邂逅会话保存在 offlineChats.replyLength（short / medium / long）。
     只是篇幅引导，不硬截断、不覆盖人设 / 记忆 / 场景边界规则。 */
  const REPLY_LENGTHS = ['short', 'medium', 'long'];
  const REPLY_LENGTH_TEXT = {
    short: '简短：单条回复控制在 1~2 句话，点到为止，像随口接话。',
    medium: '适中：单条回复 3~5 句话，自然展开，不要写成大段独白。',
    long: '较长：单条回复 6~10 句话，把话说完整、带一点细节，但不要跑题注水。'
  };
  const normalizeReplyLength = (v) => (REPLY_LENGTHS.indexOf(v) >= 0 ? v : 'medium');
  const replyLengthPrompt = (v) =>
    `【本轮回复篇幅】${REPLY_LENGTH_TEXT[normalizeReplyLength(v)]}\n` +
    '篇幅只是引导：自然控制句子长短，不要为凑句数生硬断句，也不要机械复述记忆；人设、场景边界与记忆规则优先于篇幅要求。';

  /* ===== Chat 主动发消息 =====
     按单个邂逅会话保存在 offlineChats：
       autoMsg     总开关（默认关闭）
       autoMsgGap  触发间隔（秒：60 / 180 / 300 / 600，默认 180）
     触发条件（只在会话页打开时调度，离开页面即由 viewLife 销毁）：
       1) 本场邂逅仍在进行中（未归档 / 未结束）；
       2) 用户超过 autoMsgGap 未回复，且最后一条消息是 Chat 自己发的；
       3) 每句用户发言后最多主动补一条（末尾连续 AI 消息 ≥ 2 时不再触发），不无限连发。
     生成沿用 buildSystemPrompt（跨模块记忆 / 活人感 / 邂逅场景边界）与回复字数档位。 */
  const AUTO_MSG_GAPS = [60, 180, 300, 600];
  const AUTO_MSG_GAP_DEFAULT = 180;
  const AUTO_MSG_TICK = 5000;
  const normalizeAutoGap = (v) => {
    const n = Number(v);
    return AUTO_MSG_GAPS.indexOf(n) >= 0 ? n : AUTO_MSG_GAP_DEFAULT;
  };

  /* ===== 自动总结记忆（按单个邂逅会话独立保存） =====
     autoMem        开关（默认关闭）
     autoMemEvery   触发条数（1~200，默认 10）
     autoMemPending 当前累计条数（只统计开启之后新增的消息）
     autoMemCursor  上一批已总结到的消息 id
     达标后取「游标之后的一批消息」调 AI 生成摘要，写入该角色长期记忆（aiMemories），
     原始消息不改；总结成功清零计数并前移游标，失败也只清零、绝不写半条。 */
  const AUTO_MEM_EVERY_DEFAULT = 10;
  const AUTO_MEM_LIMIT = 200;
  const normalizeAutoMemEvery = (v) =>
    Math.min(AUTO_MEM_LIMIT, Math.max(1, Math.round(Number(v) || AUTO_MEM_EVERY_DEFAULT)));
  const AUTO_MEM_BUSY = new Set();
  const PROACTIVE_PROMPT = '【主动开口】用户已经有一段时间没有回应了。请你以角色第一人称自然主动发一条消息：延续刚才的话题、提到此刻现场的一个细节，或轻轻开启一个新话题都可以；只发这一条，不要解释自己为什么主动，不要连续追问，不要提及线上聊天、消息或手机。';
  const IMAGE_SCENE_PREFIX = '线下邂逅纪录照片：围绕用户与角色的线下共同经历与互动分享，';
  /* Chat 主动推名片：仅在初识态注入该提示词；角色在合适氛围里输出单独一行「CARD: 邀请语」标记，
     前端解析后弹窗询问用户同意/拒绝（只给同意/拒绝，模式由前端固定为 Chat→User）。
     为避免刷屏，提示词要求克制 + 前端再做一次概率与「本会话仅一次」的闸门。 */
  const CARD_INVITE_PROMPT = '【主动递名片】如果此刻的线下氛围自然推进到想继续联系（例如聊到联系方式、下次见面、想再见到对方），你可以主动提出交换名片。需要主动递名片时，请在正文之外单独一行输出「CARD: 一句自然的邀请」，正文照常回应，不要解释这一行、也不要每轮都提，同一场见面最多提一次。';
  const CARD_MARK_RE = /^\s*CARD\s*[:：]\s*(.*)$/i;
  /* 概率闸门：即使模型输出了标记，也有一定概率不真正触发，避免频繁弹窗 */
  const CARD_INVITE_RATE = 0.5;

  /* ===== 阶段4：线下初识 ===== */
  const PROSPECT_TABLE = 'offlineProspects';
  const FRIEND_ORIGIN = 'offlineMeet';
  /* 关系行里代表「你」的外部节点（与恋恋自我节点同样的建模方式） */
  const SELF_NODE_ID = 'offline-me';
  const SELF_NODE_NOTE = '线下初识 · 你自己';
  /* 初识场景提示词：覆盖二人如何线下认识，并保持现实碰面语境 */
  const MEET_PROMPT = '【二人初识背景】你们二人是这样认识的：';
  const MEET_SCENE_PROMPT = '【线下碰面场景】此刻你们正在线下现实碰面，请延续初识背景中的关系与氛围，以角色第一人称自然互动。';

  const esc = (s) => VP.esc(s);
  const NAV = (title, extra, cls) => `
    <div class="nav${cls ? ' ' + cls : ''}">
      <button class="back" data-back>←</button>
      <div class="title">${title}</div>
      ${extra || ''}
    </div>`;

  /* ================================================================
     通用弹窗（复用全局 #maskGeneric / #dialogGeneric）
     buttons: [{ label, primary, danger, onClick }]
     ================================================================ */
  function olDialog(opt) {
    opt = opt || {};
    const mask = document.getElementById('maskGeneric');
    const dlg = document.getElementById('dialogGeneric');
    if (!mask || !dlg) return;
    const buttons = opt.buttons && opt.buttons.length ? opt.buttons : [{ label: '取消' }];
    dlg.innerHTML = `
      ${opt.title ? `<div class="h">${esc(opt.title)}</div>` : ''}
      <div class="c">${opt.html || ''}</div>
      <div class="foot">
        ${buttons.map((b, i) => `<button type="button" data-i="${i}" class="${b.primary ? 'primary' : ''}"${b.danger ? ' style="color:#e5484d"' : ''}>${esc(b.label)}</button>`).join('')}
      </div>`;
    mask.classList.add('show');
    const close = () => mask.classList.remove('show');
    dlg.onclick = (e) => {
      const el = e.target.closest('[data-i]');
      if (!el) return;
      const b = buttons[Number(el.dataset.i)];
      if (!b) return;
      const r = b.onClick ? b.onClick() : undefined;
      if (r === false) return;
      close();
    };
    mask.onclick = (e) => { if (e.target === mask) close(); };
    if (typeof opt.onMount === 'function') {
      try { opt.onMount(dlg, close); } catch (e) { console.warn('[线下邂逅] 弹窗挂载失败', e); }
    }
  }

  /* ================================================================
     线下文游舞台配置（offlineConfig.stage，一份配置驱动两个入口）
       setupDone      是否完成过「开场准备」；true 时转线下直接进舞台
       showSprite     显示立绘（无参考图时自动退回纯文字）
       statusBubble   角色状态气泡
       dlgStyle       'card' 白卡 / 'clear' 透明
       fontSize       对白字号 14~22
       textSpeed      文字速度 0~1（0 慢 → 1 快）
       autoPlay       每段对白停顿后自动继续
       outfit         当前服装（cf 常服 / sy 睡衣 / cx 春夏 / qd 秋冬）
       outfitsByRole  { [roleId]: { cf, sy, cx, qd } } 每套单独换过的参考图；
                      空串 = 沿用该角色当前参考图（一张图也能四套都穿）
       scene          内置场景 book 旧书店 / night 雨夜便利店 / custom 自定义
       customScene    自定义场景图片（上传或 AI 生成）
       customSceneName 自定义场景名称（AI 描述摘要）
     ================================================================ */
  const OUTFITS = [
    { key: 'cf', name: '常服', short: '参考图', desc: '白衬衫 · 百褶裙' },
    { key: 'sy', name: '睡衣', short: '沿用', desc: '棉质睡衣 · 家居' },
    { key: 'cx', name: '春夏', short: '沿用', desc: '轻薄春装 · 微风' },
    { key: 'qd', name: '秋冬', short: '沿用', desc: '厚外套 · 微凉' }
  ];
  const SCENES = [
    { key: 'book', name: '旧书店', place: '旧书店 · 傍晚有雨', sub: '内置默认', icon: 'ovbg-book' },
    { key: 'night', name: '雨夜便利店', place: '雨夜便利店 · 雨夜', sub: '内置场景', icon: 'ovbg-night' }
  ];
  const isOutfitKey = (k) => OUTFITS.some(o => o.key === k);
  const outfitOf = (k) => OUTFITS.find(o => o.key === k) || OUTFITS[0];
  const sceneOf = (k) => SCENES.find(s => s.key === k) || null;
  function defaultStage() {
    return {
      setupDone: false,
      showSprite: true,
      statusBubble: true,
      dlgStyle: 'card',
      fontSize: 17,
      textSpeed: 0.56,
      autoPlay: false,
      outfit: 'cf',
      outfitsByRole: {},
      scene: 'book',
      customScene: '',
      customSceneName: ''
    };
  }
  function normalizeOutfitMap(src) {
    const out = {};
    OUTFITS.forEach(o => { out[o.key] = typeof (src && src[o.key]) === 'string' ? src[o.key] : ''; });
    return out;
  }
  function normalizeStage(s) {
    const d = defaultStage();
    if (!s || typeof s !== 'object') return d;
    const n = Object.assign({}, d, s);
    n.setupDone = s.setupDone === true;
    n.showSprite = s.showSprite !== false;
    n.statusBubble = s.statusBubble !== false;
    n.dlgStyle = s.dlgStyle === 'clear' ? 'clear' : 'card';
    const fs = Number(s.fontSize);
    n.fontSize = isFinite(fs) ? Math.max(14, Math.min(22, Math.round(fs))) : d.fontSize;
    const ts = Number(s.textSpeed);
    n.textSpeed = isFinite(ts) ? Math.max(0, Math.min(1, ts)) : d.textSpeed;
    n.autoPlay = s.autoPlay === true;
    n.outfit = isOutfitKey(s.outfit) ? s.outfit : 'cf';
    const map = (s.outfitsByRole && typeof s.outfitsByRole === 'object') ? s.outfitsByRole : {};
    n.outfitsByRole = {};
    Object.keys(map).forEach(rid => {
      if (!rid) return;
      const m = normalizeOutfitMap(map[rid]);
      if (OUTFITS.some(o => m[o.key])) n.outfitsByRole[rid] = m;
    });
    n.customScene = typeof s.customScene === 'string' ? s.customScene : '';
    n.customSceneName = typeof s.customSceneName === 'string' ? s.customSceneName.slice(0, 24) : '';
    n.scene = (s.scene === 'night' || s.scene === 'custom') ? s.scene : 'book';
    if (n.scene === 'custom' && !n.customScene) n.scene = 'book';
    return n;
  }
  /* 某角色某套服装实际使用的参考图：单独换过 → 用它；否则沿用角色当前参考图 */
  function roleRefImage(roleId) {
    if (!roleId) return '';
    try { return String((VP.chatSetting(roleId) || {}).refImage || ''); } catch (e) { return ''; }
  }
  function stageOutfitImage(stage, roleId, key) {
    const own = stage && stage.outfitsByRole && stage.outfitsByRole[roleId]
      ? String(stage.outfitsByRole[roleId][key] || '') : '';
    return own || roleRefImage(roleId) || '';
  }
  function stageSceneName(stage) {
    if (!stage) return '旧书店 · 傍晚有雨';
    if (stage.scene === 'night') return '雨夜便利店 · 雨夜';
    if (stage.scene === 'custom') {
      const n = String(stage.customSceneName || '').trim();
      return (n || '自定义场景');
    }
    return '旧书店 · 傍晚有雨';
  }

  /* ================================================================
     全局线下配置（offlineConfig 单行 id='offline'）
     ================================================================ */
  function defaultConfig() {
    return {
      id: CFG_ID,
      globalBackground: { type: 'color', value: '', opacity: 100 },
      chatApiSchemeId: '',
      imageApiSchemeId: '',
      autoImage: true,
      stage: defaultStage(),
      updatedAt: VP.now()
    };
  }

  async function getConfig() {
    let c = null;
    try { c = await VP.db.get('offlineConfig', CFG_ID); } catch (e) { c = null; }
    if (!c) {
      c = defaultConfig();
      try { await VP.db.put('offlineConfig', c); } catch (e) { /* 降级环境忽略 */ }
      return c;
    }
    c.globalBackground = normalizeBg(c.globalBackground) || { type: 'color', value: '', opacity: 100 };
    c.chatApiSchemeId = c.chatApiSchemeId || '';
    c.imageApiSchemeId = c.imageApiSchemeId || '';
    c.autoImage = c.autoImage !== false;
    c.stage = normalizeStage(c.stage);
    return c;
  }

  async function saveConfig(patch) {
    const cur = await getConfig();
    const next = Object.assign({}, cur, patch || {}, { id: CFG_ID, updatedAt: VP.now() });
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'stage')) next.stage = normalizeStage(patch.stage);
    await VP.db.put('offlineConfig', next);
    return next;
  }

  /* ================================================================
     邂逅会话 / 消息
     ================================================================ */
  function normalizeChat(c) {
    if (!c) return null;
    c.chatApiSchemeId = c.chatApiSchemeId || '';
    c.imageApiSchemeId = c.imageApiSchemeId || '';
    c.autoImage = c.autoImage !== false;
    c.archived = c.archived === true;
    c.lastText = c.lastText || '';
    c.prospectId = c.prospectId || '';
    /* Chat 回复字数（按会话独立保存，缺省适中；旧会话自动补默认值，不改动其他字段） */
    c.replyLength = normalizeReplyLength(c.replyLength);
    /* Chat 主动发消息（按会话独立保存，默认关闭；触发间隔缺省 3 分钟） */
    c.autoMsg = c.autoMsg === true;
    c.autoMsgGap = normalizeAutoGap(c.autoMsgGap);
    /* 邂逅事件结束标记：结束后停用主动消息，聊天记录与手动对话保留，重进仍有效 */
    c.eventEnded = c.eventEnded === true;
    c.eventEndedAt = Number(c.eventEndedAt) || 0;
    /* 结束邂逅时写入整段总结的时间；有值即表示该会话已写过结束总结（幂等，不重复生成） */
    c.endingSummaryAt = Number(c.endingSummaryAt) || 0;
    /* 自动总结记忆：开关 / 阈值 / 当前累计 / 已总结游标（按会话独立，刷新后保留） */
    c.autoMem = c.autoMem === true;
    c.autoMemEvery = normalizeAutoMemEvery(c.autoMemEvery);
    c.autoMemPending = Math.max(0, Math.round(Number(c.autoMemPending) || 0));
    c.autoMemCursor = String(c.autoMemCursor || '');
    return c;
  }

  async function getChat(id) {
    if (!id) return null;
    return normalizeChat(await VP.db.get('offlineChats', id));
  }

  async function listRoleChats(roleId) {
    if (!roleId) return [];
    const all = await VP.db.getAll('offlineChats');
    return all
      .filter(c => c && c.aiRoleId === roleId)
      .map(normalizeChat)
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  }

  async function createChat(role, opts) {
    opts = opts || {};
    const cfg = await getConfig();
    const chat = {
      id: VP.uuid(),
      aiRoleId: role.id,
      title: (opts.prospect ? '初识邂逅 - ' : '线下邂逅 - ') + (role.name || '角色'),
      /* 初识会话标记：互推名片成功后清空；仅作来源标记，不影响原有邂逅逻辑 */
      prospectId: opts.prospect ? role.id : '',
      /* 初识表单里选的 API 方案优先落到本场邂逅，未选则沿用线下全局配置 */
      chatApiSchemeId: opts.chatApiSchemeId || cfg.chatApiSchemeId || '',
      imageApiSchemeId: opts.imageApiSchemeId || cfg.imageApiSchemeId || '',
      autoImage: cfg.autoImage !== false,
      globalBackground: cfg.globalBackground || null,
      sessionBackground: null,
      archived: false,
      lastText: '',
      replyLength: 'medium',
      autoMsg: false,
      autoMsgGap: AUTO_MSG_GAP_DEFAULT,
      eventEnded: false,
      eventEndedAt: 0,
      endingSummaryAt: 0,
      autoMem: false,
      autoMemEvery: AUTO_MEM_EVERY_DEFAULT,
      autoMemPending: 0,
      autoMemCursor: '',
      createdAt: VP.now(),
      updatedAt: VP.now()
    };
    await VP.db.put('offlineChats', chat);
    return chat;
  }

  async function updateChat(id, patch) {
    const c = await getChat(id);
    if (!c) return null;
    Object.assign(c, patch || {}, { updatedAt: VP.now() });
    await VP.db.put('offlineChats', c);
    return c;
  }

  async function archiveRoleChats(roleId) {
    const chats = await listRoleChats(roleId);
    if (!chats.length) return;
    chats.forEach(c => { c.archived = true; });
    await VP.db.bulkPut('offlineChats', chats);
  }

  async function deleteRoleChats(roleId) {
    const chats = await listRoleChats(roleId);
    if (!chats.length) return;
    const ids = chats.map(c => c.id);
    await VP.db.purge(['offlineChats', 'offlineMessages'], (t, row) => {
      if (t === 'offlineChats') return row.aiRoleId === roleId;
      return ids.indexOf(row.chatId) >= 0;
    });
  }

  async function listMessages(chatId) {
    if (!chatId) return [];
    const all = await VP.db.getAll('offlineMessages');
    return all
      .filter(m => m && m.chatId === chatId)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  async function addMessage(chatId, role, text, imageUrl, extra) {
    /* 图片统一走媒体管线：压缩 + 去重存 mediaAssets，消息里只留 media:<id> 引用 */
    let imgRef = String(imageUrl || '');
    if (imgRef && VP.media && !VP.media.isToken(imgRef)) {
      try { imgRef = await VP.media.save(imgRef); } catch (e) { /* 保存失败原样保留 */ }
    }
    const msg = {
      id: VP.uuid(),
      chatId,
      role: role === 'user' ? 'user' : 'ai',
      text: String(text || ''),
      imageUrl: imgRef,
      sceneType: 'offline',
      createdAt: VP.now()
    };
    /* 舞台选项随消息落库（仅在显式传入非空选项时写入，旧消息无该字段） */
    if (extra && Array.isArray(extra.options) && extra.options.length) {
      msg.options = extra.options.map(x => String(x || '').trim()).filter(Boolean).slice(0, 3);
      if (!msg.options.length) delete msg.options;
    }
    await VP.db.put('offlineMessages', msg);
    try {
      const c = await getChat(chatId);
      if (c) {
        c.updatedAt = msg.createdAt;
        const preview = String(text || (imageUrl ? '[图片]' : '')).replace(/\s+/g, ' ').trim();
        c.lastText = preview.slice(0, 60);
        await VP.db.put('offlineChats', c);
      }
    } catch (e) { /* 预览更新失败不影响消息本身 */ }
    /* 阈值自动总结：每条新增消息计一次；异步执行，不阻塞消息上屏，失败也不影响聊天 */
    autoMemoryTick(chatId).catch(() => {});
    return msg;
  }

  /* ================================================================
     阈值自动总结记忆（线下邂逅）
     计数：当前会话内 User / Chat 新增消息各计 1 条，只统计开关开启之后新增的；
     达标：取 autoMemCursor 之后的一批消息，用本场对话 API 生成摘要并写入角色长期记忆；
     结束后（eventEnded）不再计数与触发；不同会话各自独立计数。
     ================================================================ */
  function offlineTranscript(roleName, msgs) {
    return msgs
      .map(m => {
        const body = String(m.text || '').trim() || (m.imageUrl ? '[图片]' : '');
        if (!body) return '';
        return `${m.role === 'user' ? '用户' : (roleName || '角色')}：${body.slice(0, 400)}`;
      })
      .filter(Boolean)
      .join('\n');
  }

  async function generateOfflineSummary(role, chat, msgs) {
    const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
    if (!scheme) return '';
    const transcript = offlineTranscript(role && role.name, msgs);
    if (!transcript.trim()) return '';
    const res = await VP.ai.callChat({
      scheme,
      schemeId: scheme.id,
      schemeName: scheme.schemeName,
      messages: [{
        role: 'user',
        content: `请阅读以下线下邂逅的对话记录，为角色「${(role && role.name) || '角色'}」写一条长期记忆总结。\n`
          + '场景：线下邂逅\n'
          + '要求：只总结这段记录里发生的事，要点式，保留时间线与关键事实、关系变化，去掉寒暄与重复；'
          + '不超过 400 字；直接输出总结正文，不要任何前后缀、不要标题。\n\n对话记录：\n' + transcript
      }],
      aiRoleId: (role && role.id) || chat.aiRoleId,
      aiName: (role && role.name) || '',
      silentFail: true              // 失败静默，不弹全局错误
    });
    if (!res || !res.ok) return '';
    return String(res.content || '').trim().slice(0, 400);
  }

  async function autoMemoryTick(chatId) {
    if (!chatId) return null;
    const c = await getChat(chatId);
    if (!c || !c.autoMem) return null;
    if (c.eventEnded) return null;                 // 邂逅已结束：停止计数、不再触发
    const every = normalizeAutoMemEvery(c.autoMemEvery);
    const pending = Math.max(0, Math.round(Number(c.autoMemPending) || 0)) + 1;
    if (pending < every) {
      c.autoMemPending = pending;
      c.autoMemEvery = every;
      await VP.db.put('offlineChats', c);
      return null;
    }
    if (AUTO_MEM_BUSY.has(chatId)) return null;
    AUTO_MEM_BUSY.add(chatId);
    try {
      const role = await getAnyRole(c.aiRoleId);
      const msgs = await listMessages(chatId);
      let start = 0;
      if (c.autoMemCursor) {
        const i = msgs.findIndex(x => x.id === c.autoMemCursor);
        start = i >= 0 ? i + 1 : msgs.length;
      }
      const win = msgs.slice(start);
      const text = (role && win.length) ? await generateOfflineSummary(role, c, win) : '';
      /* 失败 / 无新消息都只清零，绝不写半条摘要 */
      if (text && VP.store && VP.store.addSummary) {
        await VP.store.addSummary(c.aiRoleId, {
          text,
          fromMessageId: win[0].id,
          toMessageId: win[win.length - 1].id,
          scene: '线下邂逅',
          manualEdited: false
        });
      }
      const fresh = (await getChat(chatId)) || c;
      fresh.autoMemEvery = every;
      if (text && win.length) {
        fresh.autoMemCursor = win[win.length - 1].id;
        /* 总结期间新到的消息继续累计，避免计数被清零丢失 */
        try {
          const latest = await listMessages(chatId);
          const li = latest.findIndex(x => x.id === fresh.autoMemCursor);
          fresh.autoMemPending = li >= 0 ? latest.length - li - 1 : 0;
        } catch (e) { fresh.autoMemPending = 0; }
      } else {
        fresh.autoMemPending = 0;
        /* 游标失效 / 消息被删导致没有新消息时，把游标移到当前最后一条，避免后续永远不触发 */
        if (!win.length && msgs.length) fresh.autoMemCursor = msgs[msgs.length - 1].id;
      }
      await VP.db.put('offlineChats', fresh);
      return text || null;
    } catch (e) {
      try {
        const f = await getChat(chatId);
        if (f) { f.autoMemPending = 0; await VP.db.put('offlineChats', f); }
      } catch (e2) { /* 兜底失败忽略 */ }
      return null;
    } finally {
      AUTO_MEM_BUSY.delete(chatId);
    }
  }

  /* ===== 结束邂逅总结记忆（整段，设置页结束按钮与线上申请三选一共用） =====
     先把会话标记结束，再读取该场邂逅的全部消息生成整段总结，写入该角色 aiMemories（scene=线下邂逅），
     线上聊天通过 summaryList 的「对话回顾」即可读到。原始 offlineMessages 保留不删。
     无消息 / 无可用 API 时静默跳过，不阻塞「新建并进入下一场邂逅」。 */
  async function summarizeEncounter(chatId) {
    if (!chatId) return null;
    const c = await getChat(chatId);
    if (!c) return null;
    if (!c.eventEnded) {
      c.eventEnded = true;
      c.eventEndedAt = VP.now();
      c.autoMsg = false;                     // 与主动发消息联动：结束即停用
      c.updatedAt = VP.now();
      await VP.db.put('offlineChats', c);
    }
    if (c.endingSummaryAt) return null;      // 已写过结束总结：幂等，不重复生成
    const msgs = await listMessages(chatId);
    if (!msgs.length) return null;
    const role = await getAnyRole(c.aiRoleId);
    let text = '';
    try { text = role ? await generateOfflineSummary(role, c, msgs) : ''; }
    catch (e) { text = ''; }                 // 生成失败不阻塞新建 / 跳转
    if (!text || !VP.store || !VP.store.addSummary) return null;
    const item = await VP.store.addSummary(c.aiRoleId, {
      text,
      fromMessageId: msgs[0].id,
      toMessageId: msgs[msgs.length - 1].id,
      scene: '线下邂逅',
      manualEdited: false
    });
    if (item) {
      const fresh = (await getChat(chatId)) || c;
      fresh.endingSummaryAt = VP.now();
      await VP.db.put('offlineChats', fresh);
    }
    return item;
  }

  async function clearChatMessages(chatId) {
    if (!chatId) return;
    await VP.db.purge('offlineMessages', (t, row) => row.chatId === chatId);
  }

  /* ================================================================
     阶段4：初识角色档案（offlineProspects）
     选型说明：初识档案单独建表，不写 aiRoles。
     线上通讯录 / 群聊 / 朋友圈都直接读取 aiRoles，未加好友的档案若先写 aiRoles
     会立刻出现在通讯录；独立表把影响范围收敛在 offline.js，互推名片成功后再合并。
     档案字段与 aiRoles 基础资料保持一致，另加 meetStory（二人初识背景）
     与 isPreFriend（待加好友标记，便于检索）。
     ================================================================ */
  function normalizeProspect(p) {
    if (!p) return null;
    p.name = String(p.name || '').trim() || '未命名角色';
    /* 以下字段与 aiRoles 基础资料逐项对齐（线上新建角色有什么，初识档案就有什么），
       转正时原样迁移进 aiRoles；meetStory 是线下独有附加字段。 */
    p.remark = String(p.remark || '');
    p.avatar = String(p.avatar || '');
    p.avatarColor = String(p.avatarColor || '');
    p.age = p.age == null ? '' : String(p.age);
    p.gender = VP.store && VP.store.roleForm ? VP.store.roleForm.gender(p.gender) : String(p.gender || '未填写');
    p.language = String(p.language || '中文');
    p.languageDisplay = VP.langDisplay ? VP.langDisplay.normalize(p.languageDisplay) : 'both';
    p.intro = String(p.intro || '');
    p.appearance = String(p.appearance || '');
    p.persona = String(p.persona || '');
    p.enableOpening = p.enableOpening === true;
    p.openingScript = String(p.openingScript || '');
    p.worldTreeEnabled = p.worldTreeEnabled !== false;
    p.worldBookIds = Array.isArray(p.worldBookIds) ? p.worldBookIds.filter(x => typeof x === 'string' && x) : [];
    p.disabledGlobalIds = Array.isArray(p.disabledGlobalIds) ? p.disabledGlobalIds.filter(x => typeof x === 'string' && x) : [];
    p.chatApiSchemeId = p.chatApiSchemeId || null;
    p.imageApiSchemeId = p.imageApiSchemeId || null;
    p.momentAutoPublish = p.momentAutoPublish === true;
    p.bindMaskDraft = (p.bindMaskDraft && p.bindMaskDraft.maskId) ? p.bindMaskDraft : null;
    p.meetStory = String(p.meetStory || '');
    p.isPreFriend = true;
    return p;
  }

  async function getProspect(id) {
    if (!id) return null;
    return normalizeProspect(await VP.db.get(PROSPECT_TABLE, id));
  }

  async function listProspects() {
    let rows = [];
    try { rows = await VP.db.getAll(PROSPECT_TABLE); } catch (e) { rows = []; }
    return (rows || []).map(normalizeProspect)
      .filter(Boolean)
      .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
  }

  async function saveProspect(p) {
    const row = normalizeProspect(Object.assign({}, p || {}));
    row.id = row.id || VP.uuid();
    row.isPreFriend = true;
    row.updatedAt = VP.now();
    row.createdAt = row.createdAt || row.updatedAt;
    await VP.db.put(PROSPECT_TABLE, row);
    return row;
  }

  async function deleteProspect(id) {
    if (!id) return;
    await VP.db.del(PROSPECT_TABLE, id);
  }

  /* 对话页角色解析：先正式角色，再初识档案（初识档案带 isProspect 标记）
     注意：转正时档案是整体迁进 aiRoles 的，历史数据里可能残留 isProspect 字段，
     所以从 aiRoles 取到的一律显式置为 false，避免已加好友的会话仍显示初识态。 */
  async function getAnyRole(id) {
    if (!id) return null;
    let role = null;
    try { role = await VP.store.getRole(id); } catch (e) { role = null; }
    if (role) { role.isProspect = false; return role; }
    const p = await getProspect(id);
    if (!p) return null;
    p.isProspect = true;
    return p;
  }

  /* 某角色最近一场未归档邂逅（初识续聊用） */
  async function latestRoleChat(roleId) {
    const chats = await listRoleChats(roleId);
    return chats.find(c => c.archived !== true) || chats[0] || null;
  }

  /* ================================================================
     API 方案解析（发送时实时读取，保证「下一轮生效」）
     ================================================================ */
  async function resolveScheme(id, type) {
    if (!id) return null;
    const s = await VP.store.getScheme(id);
    if (!s) return null;
    if (type && s.schemeType !== type) return null;
    if (s.status !== 'active') return null;
    let apiKey = '';
    try { apiKey = (await VP.crypto.decrypt(s.apiKeyEnc)) || ''; } catch (e) { apiKey = ''; }
    return Object.assign({}, s, { apiKey });
  }

  /* ================================================================
     世界书：与线上共用同一套读取逻辑（VP.store.effectiveEntryGroups）
     未转正时 role.id 就是 offlineProspects 的主键 id（转正后原样迁移进 aiRoles，
     同一 id），因此「prospectId → 角色 id」天然一致：线上线下读到的是同一套世界书。
     线下不提供任何世界书编辑入口，只读取线上配置。
     ================================================================ */
  async function loadWorldBook(role, scanText) {
    if (!role || !role.id || role.worldTreeEnabled === false) return null;
    if (!VP.store || typeof VP.store.effectiveEntryGroups !== 'function') return null;
    try {
      return await VP.store.effectiveEntryGroups(role.id, scanText || '');
    } catch (e) {
      console.warn('[线下邂逅] 世界书读取失败', e);
      return null;
    }
  }

  /* 分段注入：与线上 flow.js 的位置顺序保持一致（前条目 → 人设 → 书级内容 → 后条目 …） */
  function worldBookSections(wb) {
    const g = (wb && wb.groups) || {};
    const at = (k) => (Array.isArray(g[k]) ? g[k] : []);
    const books = ((wb && wb.books) || [])
      .filter(b => b && b.content)
      .map(b => `〔${b.title}〕\n${b.content}`);
    const block = (list, head) => (list.length ? head + '\n' + list.map(e => `· ${e.content}`).join('\n') : '');
    return {
      beforeRole: block(at('beforeRole'), '【世界书 · 角色设定前】'),
      books: books.length ? '【世界书 · 书级内容】\n' + books.join('\n\n') : '',
      afterRole: block(at('afterRole'), '【世界书 · 角色设定后】'),
      beforeExample: block(at('beforeExample'), '【世界书 · 示例对话前】'),
      afterExample: block(at('afterExample'), '【世界书 · 示例对话后】'),
      beforeMemory: block(at('beforeMemory'), '【世界书 · 记忆前】'),
      afterMemory: block(at('afterMemory'), '【世界书 · 记忆后】'),
      chatLog: block(at('chatLog'), '【世界书 · 聊天记录片段】')
    };
  }

  async function buildSystemPrompt(role, allowImage, meetStory, scanText, allowCard, replyLength) {
    const name = (role && role.name) || '角色';
    const persona = String((role && (role.persona || role.desc)) || '').trim();
    const wb = await loadWorldBook(role, scanText);
    const sec = worldBookSections(wb);

    const parts = [];
    if (sec.beforeRole) parts.push(sec.beforeRole);
    parts.push(`你是「${name}」。`);
    if (persona) parts.push(`【人设】${persona}`);
    if (sec.books) parts.push(sec.books);
    [sec.afterRole, sec.beforeExample, sec.afterExample, sec.beforeMemory, sec.chatLog, sec.afterMemory]
      .forEach(t => { if (t) parts.push(t); });
    /* 跨模块记忆：线下邂逅也读该 Chat 自己的汇总记忆（各场景交互汇总，不读其他角色）。
       路人 / 尚未成为 Chat 的临时对象没有记忆行，聚合结果为空，不注入。 */
    try {
      const mem = await VP.store.buildCrossModuleMemory(role, { skip: ['offline'], limit: 2400 });
      if (mem) parts.push('【你的长期记忆（各场景汇总，仅作背景，不要逐条复述）】\n' + mem);
    } catch (e) { /* 记忆读取失败不影响对话 */ }
    /* 活人感规范：紧跟聚合记忆注入 */
    if (VP.store.MEMORY_PROMPT) parts.push(VP.store.MEMORY_PROMPT);
    /* 初识角色：必须带入二人初识背景 + 线下碰面场景（阶段4） */
    const meet = String(meetStory || (role && role.meetStory) || '').trim();
    if (meet) {
      parts.push(MEET_PROMPT + meet);
      parts.push(MEET_SCENE_PROMPT);
    }
    parts.push(SCENE_PROMPT);
    parts.push(ACTION_STYLE_PROMPT);
    /* Chat 回复字数：只附加篇幅引导，排在场景 / 记忆规则之后，不覆盖人设与边界 */
    parts.push(replyLengthPrompt(replyLength));
    if (allowImage) parts.push(IMAGE_INSTRUCTION);
    /* 仅初识态（尚未成为好友）才允许角色主动递名片 */
    if (allowCard) parts.push(CARD_INVITE_PROMPT);
    return parts.join('\n');
  }

  /* 与线上 flow.js 的 IMAGE 解析保持一致：单独一行「IMAGE: 场景」，取第一处并剥离全部同类行 */
  function parseImageMarker(text) {
    if (typeof text !== 'string') return { text: '', scene: '' };
    let scene = '';
    const out = [];
    text.split('\n').forEach(line => {
      const m = line.match(/^\s*IMAGE\s*[:：]\s*(.*)$/i);
      if (m) {
        if (!scene) scene = String(m[1] || '').trim();
        return;
      }
      out.push(line);
    });
    return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), scene };
  }

  /* 解析角色主动递名片标记「CARD: 邀请语」：取第一处邀请语，并从正文中剥离该行 */
  function parseCardMarker(text) {
    if (typeof text !== 'string') return { text: '', invite: '' };
    let invite = '';
    const out = [];
    text.split('\n').forEach(line => {
      const m = line.match(CARD_MARK_RE);
      if (m) {
        if (!invite) invite = String(m[1] || '').trim();
        return;
      }
      out.push(line);
    });
    return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), invite };
  }

  function normalizeBg(bg) {
    if (!bg || !bg.value) return null;
    const type = bg.type === 'image' ? 'image' : 'color';
    const n = Number(bg.opacity == null ? 100 : bg.opacity);
    return {
      type,
      value: String(bg.value),
      opacity: Math.max(0, Math.min(100, isFinite(n) ? n : 100))
    };
  }

  function bgCss(bg) {
    const b = normalizeBg(bg);
    if (!b) return '';
    const op = b.opacity / 100;
    if (b.type === 'image') {
      return `background-image:url("${b.value}");background-size:cover;background-position:center;background-repeat:no-repeat;opacity:${op}`;
    }
    return `background:${b.value};opacity:${op}`;
  }

  function effectiveBg(chat, cfg) {
    return normalizeBg(chat && chat.sessionBackground)
      || normalizeBg(cfg && cfg.globalBackground)
      || normalizeBg(chat && chat.globalBackground)
      || null;
  }

  /* ================================================================
     渲染小工具
     ================================================================ */
  function avatarHtml(role, cls) {
    const av = role && role.avatar ? String(role.avatar) : '';
    const color = role && /^#[0-9a-f]{3,8}$/i.test(String(role.avatarColor || '')) ? role.avatarColor : '';
    return `<span class="${cls || 'ol-ava'}"${color ? ` style="background:${esc(color)}"` : ''}>` +
      (av ? `<img src="${esc(av)}" alt="">` : ICON.person) + '</span>';
  }

  /* 头像同步（只同步头像，面具名字 / 人设 / 邂逅流程一律不动）：
     · User 侧：与线上聊天页同一个数据源 —— 身份面具统一使用的全局头像
       （VP.identity.userAvatar：userProfile 里 id='me' 那一行优先，其次 appSettings 内嵌）。
     · Chat 侧：与线上聊天页同一个数据源 —— 该角色在 aiRoles 里的头像；
       初识档案尚未成为 Chat、线上没有头像，沿用档案自己的头像兜底。
     每次打开页面 / 切换邂逅会话都重新读库，不缓存旧头像；头像为空时由 avatarHtml 回落默认占位。 */
  async function loadSyncAvatars(role) {
    let userAvatar = '';
    try {
      if (VP.identity && typeof VP.identity.userAvatar === 'function') userAvatar = await VP.identity.userAvatar();
    } catch (e) { userAvatar = ''; }
    if (!userAvatar) {
      /* identity 模块不可用时直接读同一份数据源，保证两处头像一致 */
      try {
        const rows = await VP.db.getAll('userProfile');
        const list = Array.isArray(rows) ? rows : [];
        const me = list.find(x => x && String(x.id) === 'me') || list[0] || null;
        if (me && String(me.avatar || '').trim()) userAvatar = String(me.avatar).trim();
      } catch (e) { /* 表不存在 / 读不到就用默认占位 */ }
    }
    let chatAvatar = '';
    let chatColor = '';
    let synced = false;
    if (role && role.id && role.isProspect !== true) {
      try {
        const fresh = await VP.store.getRole(role.id);
        if (fresh) {
          chatAvatar = String(fresh.avatar || '');
          chatColor = String(fresh.avatarColor || '');
          synced = true;
        }
      } catch (e) { /* 读失败时回落到本次解析到的角色对象 */ }
    }
    if (!synced) {
      chatAvatar = String((role && role.avatar) || '');
      chatColor = String((role && role.avatarColor) || '');
    }
    return { userAvatar, chatAvatar, chatColor };
  }

  function fmtTime(ts) {
    const d = new Date(Number(ts) || Date.now());
    const p2 = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  }

  function personaText(role) {
    return String((role && (role.persona || role.desc)) || '').replace(/\s+/g, ' ').trim();
  }

  /* 选色：临时 input[type=color]，不改页面结构 */
  function pickColor(initial, cb) {
    const inp = document.createElement('input');
    inp.type = 'color';
    inp.value = /^#[0-9a-f]{6}$/i.test(String(initial || '')) ? initial : DEFAULT_BG_COLOR;
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0';
    document.body.appendChild(inp);
    const done = () => { try { inp.remove(); } catch (e) { /* 忽略 */ } };
    inp.addEventListener('change', () => { const v = inp.value; done(); cb(v); });
    inp.addEventListener('cancel', done);
    try { inp.click(); } catch (e) { done(); }
  }

  /* 选图 + 压缩（背景图控制在 1080 宽） */
  function pickBgImage(cb) {
    VP.pickImageFile((file, dataUrl) => {
      if (!dataUrl) return;
      VP.shrinkImage(dataUrl, 1080, out => cb(out || dataUrl));
    });
  }

  function schemeLabel(id, activeList, allList) {
    if (!id) return '未选择';
    const s = (allList || []).find(x => x.id === id);
    if (!s) return '方案已失效';
    const usable = (activeList || []).some(x => x.id === id);
    return (s.schemeName || s.modelName || '未命名方案') + (usable ? '' : '（不可用）');
  }

  /* ================================================================
     页面1：线下邂逅角色选择首页
     ================================================================ */
  async function renderOfflineHome() {
    let roles = [];
    try { roles = await VP.db.getAll('aiRoles'); } catch (e) { roles = []; }
    roles = (roles || []).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    /* 初识中（待加好友）的临时档案：只在首页展示，不进线上通讯录 */
    const prospects = await listProspects();

    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('线下邂逅', `<button class="ol-nav-btn" id="olSearchBtn" type="button" aria-label="搜索">${ICON.search}</button>`)}
      <div class="ol-search" id="olSearchBar" hidden>
        <input id="olSearchInput" type="search" placeholder="想要邂逅的角色" autocomplete="off">
      </div>
      <div class="body">
        ${prospects.length ? `
        <div class="sec-head ol-list-head">
          <span>初识中 · 待加好友</span>
        </div>
        <div class="ol-prospect-list" id="olProspectList">
          ${prospects.map(p => `
            <div class="ol-prospect" data-prospect="${esc(p.id)}">
              ${avatarHtml(p)}
              <div class="ol-role-tx"><b>${esc(p.name || '未命名角色')}</b><span>${esc(String(p.meetStory || '尚未填写初识背景').replace(/\s+/g, ' '))}</span></div>
              <span class="ol-arrow">›</span>
            </div>`).join('')}
        </div>` : ''}
        <div class="sec-head ol-list-head">
          <span>等待邂逅的角色</span>
          <span class="ol-head-slot"><button class="ol-mini ol-head-btn" id="olNewProspect" type="button">＋新建邂逅角色（初识）</button></span>
        </div>
        <div class="ol-role-wrap">
          <div id="olRoleList">
            ${roles.length ? roles.map(r => `
              <div class="ol-role" data-role="${esc(r.id)}" data-name="${esc(r.name || '')}" data-desc="${esc(personaText(r))}">
                ${avatarHtml(r)}
                <div class="ol-role-tx"><b>${esc(r.name || '未命名角色')}</b><span>${esc(personaText(r) || '暂无简介')}</span></div>
                <span class="ol-check" aria-hidden="true"></span>
              </div>`).join('') : '<div class="ol-empty">暂无角色，请先在「对话通讯」中创建角色</div>'}
          </div>
        </div>
        <div class="ol-empty" id="olSearchEmpty" hidden>没有匹配的角色</div>
        <div class="ol-foot">
          <button class="btn primary block" id="olStart" type="button" disabled>开始邂逅</button>
        </div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.home();

    /* 新建初识角色：独立入口，不经过「开始邂逅」方式弹窗 */
    view.querySelector('#olNewProspect').onclick = () => VP.go('offlineProspectForm');

    /* 初识中角色：继续最近一场未归档初识对话（退出后档案保留，可续聊） */
    view.querySelectorAll('.ol-prospect').forEach(el => {
      el.onclick = async () => {
        const p = prospects.find(x => x.id === el.dataset.prospect);
        if (!p) return;
        const chat = await latestRoleChat(p.id) || await createChat(p, { prospect: true });
        enterChat(chat, p);
      };
    });

    /* 搜索栏展开 / 收起 + 本地实时筛选 */
    const bar = view.querySelector('#olSearchBar');
    const input = view.querySelector('#olSearchInput');
    const emptyTip = view.querySelector('#olSearchEmpty');
    view.querySelector('#olSearchBtn').onclick = () => {
      bar.hidden = !bar.hidden;
      if (!bar.hidden) input.focus();
    };
    input.oninput = () => {
      const kw = input.value.trim().toLowerCase();
      let visible = 0;
      view.querySelectorAll('.ol-role').forEach(el => {
        const hit = !kw
          || String(el.dataset.name || '').toLowerCase().indexOf(kw) >= 0
          || String(el.dataset.desc || '').toLowerCase().indexOf(kw) >= 0;
        el.style.display = hit ? '' : 'none';
        if (hit) visible++;
      });
      emptyTip.hidden = !(kw && roles.length && visible === 0);
    };

    /* 选中角色：再次点击取消 */
    let picked = '';
    const startBtn = view.querySelector('#olStart');
    view.querySelectorAll('.ol-role').forEach(el => {
      el.onclick = () => {
        const id = el.dataset.role;
        if (picked === id) {
          picked = '';
          el.classList.remove('is-on');
        } else {
          picked = id;
          view.querySelectorAll('.ol-role').forEach(x => x.classList.toggle('is-on', x === el));
        }
        startBtn.disabled = !picked;
      };
    });

    /* 开始邂逅 → 选择邂逅方式弹窗 */
    startBtn.onclick = () => {
      const role = roles.find(r => r.id === picked);
      if (role) openModeDialog(role);
    };

    return view;
  }
  VP.registerView('offlineHome', renderOfflineHome);
  /* 桌面图标入口沿用 app key（desktop.js 里 VP.go('offline')），指向同一个首页 */
  VP.registerView('offline', renderOfflineHome);

  /* ================================================================
     页面1.5：新建初识角色（阶段4）
     档案写 offlineProspects，保存后直接进入初次线下相识对话；
     此时未写入 aiRoles，线上通讯录不可见。
     ================================================================ */
  async function renderOfflineProspectForm() {
    let avatarData = '';
    /* 语言 / 翻译形式 / 整理字段全部复用线上新增角色页的同一份实现（profile.js 暴露） */
    const RF = VP.roleFormUI || {};
    const LANG_PRESETS = RF.LANG_PRESETS || ['中文', '英语', '韩语', '日语'];
    const LANG_CUSTOM = RF.LANG_CUSTOM || '__vp_lang_custom__';
    const LANG_DEFAULT = RF.LANG_DEFAULT || '中文';
    const LANG_MAX = RF.LANG_MAX || 20;
    const langFormValue = RF.langFormValue || ((sel, custom) => {
      const v = String((sel && sel.value) || '');
      const cv = String((custom && custom.value) || '').trim().slice(0, LANG_MAX);
      if (v === LANG_CUSTOM) return cv || LANG_DEFAULT;
      return LANG_PRESETS.indexOf(v) >= 0 ? v : LANG_DEFAULT;
    });
    const LD_OPTIONS = (VP.langDisplay && VP.langDisplay.OPTIONS) || [
      { key: 'orig', label: '此语言' }, { key: 'both', label: '此语言+翻译' }, { key: 'trans', label: '纯翻译' }
    ];
    let curLangDisplay = VP.langDisplay ? VP.langDisplay.normalize('') : 'both';

    let schemes = [];
    try { schemes = await VP.store.listSchemes(); } catch (e) { schemes = []; }
    const chatSchemes = schemes.filter(s => s.schemeType === 'chat');
    const imgSchemes = schemes.filter(s => s.schemeType === 'image');
    const opt = (list, allowEmpty, emptyLabel) =>
      (allowEmpty ? `<option value="" selected>${emptyLabel}</option>` : '') +
      list.map(s => `<option value="${s.id}">${esc(s.schemeName)}${s.status !== 'active' ? '（已停用）' : ''}</option>`).join('');

    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('新建初识角色', '<button class="act" id="pSaveTop" type="button">保存</button>')}
      <div class="body">
        <div class="vcard vcard-hero">
          <div class="hero-avatar" id="pAvatarBox" title="点击更换头像">
            ${VP.avatarHtml({ name: '新', avatarColor: '#7d8f9e' }, 'lg')}
            <button class="hero-avatar-clear" id="pClrAvatar" type="button" hidden>×</button>
          </div>
          <div class="hero-lines">
            <input class="hero-name" id="pName" placeholder="姓名" autocomplete="off">
            <input class="hero-remark" id="pRemark" placeholder="备注" autocomplete="off">
          </div>
        </div>
        <div class="vcard">
          <div class="vrow"><div class="vr-k">性别</div><div class="vr-v vrow-ctl">
            <select class="vsel" id="pGender">
              ${['未填写', '女', '男', '其他'].map(g => `<option value="${g}">${g}</option>`).join('')}
            </select>
          </div></div>
          <div class="vrow"><div class="vr-k">年龄</div><div class="vr-v vrow-ctl">
            <input class="vinp" id="pAge" type="number" inputmode="numeric" min="1" step="1" placeholder="选填，仅数字">
          </div></div>
          <div class="vrow"><div class="vr-k">语言</div><div class="vr-v vrow-ctl">
            <select class="vsel" id="pLang">
              ${LANG_PRESETS.map(l => `<option value="${l}"${l === LANG_DEFAULT ? ' selected' : ''}>${l}</option>`).join('')}
              <option value="${LANG_CUSTOM}">自定义</option>
            </select>
          </div></div>
          <div class="vrow" id="pLangCustomRow" style="display:none">
            <div class="vr-k"></div>
            <div class="vr-v vrow-ctl">
              <input class="vinp" id="pLangCustom" type="text" maxlength="${LANG_MAX}" style="width:190px;max-width:100%" placeholder="输入语言名称，例如法语、泰语" autocomplete="off">
            </div>
          </div>
          <div class="vrow ld-row" id="pLdRow">
            <div class="vr-k">翻译形式</div>
            <div class="vr-v vrow-ctl ld-opts" id="pLdOpts">${LD_OPTIONS
              .map(o => `<button type="button" class="ld-opt${o.key === curLangDisplay ? ' is-on' : ''}" data-ld="${o.key}" aria-pressed="false">${esc(o.label)}</button>`).join('')}</div>
          </div>
          <div class="vrow" id="pRowBindMask" style="cursor:pointer"><div class="vr-k">绑定 User 面具</div><div class="vr-v" id="pBindMaskVal">默认身份 ›</div></div>
        </div>
        <div class="vgroup-hd">简介（通讯录不显示，仅资料页可见）</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta" id="pIntro" placeholder="一句话介绍"></textarea>
        </div></div>
        <div class="vgroup-hd">外貌</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta" id="pLook" placeholder="填写长相、穿着、体态等外观描述"></textarea>
        </div></div>
        <div class="vgroup-hd is-row">
          <span>人设正文</span>
          <span class="vgroup-hd-tools"><span class="persona-counter"><span id="pCount">0</span> / 10000 字</span><button class="btn sm" id="pOrg" disabled>整理字段</button></span>
        </div>
        <div class="vcard">
          <div class="vcard-body">
            <textarea class="vcard-ta is-tall" id="pPersona" placeholder="多行输入，系统不提供任何示例人设"></textarea>
            <div class="persona-warn" id="pWarn" hidden>人设较长，会压缩世界书与记忆的可用空间</div>
          </div>
          <div class="vcard-foot">
            <div class="vcard-foot-btns"><button class="btn" id="pImpPersona">从文件导入人设</button><span class="chip">txt</span><span class="chip">docx</span></div>
            <p>支持 txt 与 docx（旧版 .doc 不支持）；docx 仅提取正文文字，不保留表格与样式。读取结果会填入上方文本框，仍可手动编辑。</p>
          </div>
        </div>
        <div class="vgroup-hd">二人初识背景（必填）</div>
        <div class="vcard"><div class="vcard-body">
          <textarea class="vcard-ta is-tall" id="pMeet" placeholder="例如：周末在旧书店躲雨，你伸手帮她拿高处的书，两人因此聊了起来……"></textarea>
        </div></div>
        <div class="vgroup-hd">记忆与上下文设置</div>
        <div class="vcard">
          <div class="field"><div class="rowline"><label style="margin:0">初遇开场白</label><button class="switch" id="pSwOpen"></button></div>
            <p style="margin:6px 0 0;font-size:11.5px;color:#9aa1a9;line-height:1.5">开启后，首次进入聊天自动作为第一条 Char 消息展示，并写入该 Char 独立初始记忆；关闭则空会话，由用户先说第一句。</p></div>
          <div class="field"><textarea class="inp" id="pOpening" style="min-height:88px" placeholder="初遇剧情文本"></textarea></div>
        </div>
        <div class="vcard">
          <div class="field"><label>对话 API 方案</label>
            <select class="inp" id="pChatApi">${opt(chatSchemes, true, '跟随全局默认')}</select></div>
          <div class="field"><label>生图 API 方案</label>
            <select class="inp" id="pImgApi">${opt(imgSchemes, true, '未绑定 · 动态走场景文字占位')}</select></div>
          <div class="field"><div class="rowline"><label style="margin:0">朋友圈自动发布（独立开关）</label><button class="switch" id="pSwAuto"></button></div></div>
        </div>
        <div class="note">初识档案不会进入线上通讯录；在初识对话内互推名片并双方确认后，才会成为线上好友。世界书沿用线上配置，线下不提供编辑入口。</div>
        <div class="btns">
          <button class="btn primary block" id="pSave" type="button">保存并开始初识</button>
          <button class="btn block" id="pCancel" type="button">取消</button>
        </div>
      </div>`;

    const nameEl = view.querySelector('#pName');
    const avBox = view.querySelector('#pAvatarBox');
    const clrAvatar = view.querySelector('#pClrAvatar');

    const paintAvatar = () => {
      const box = avBox.querySelector('.avatar');
      const r = { name: nameEl.value.trim() || '新', avatar: avatarData, avatarColor: '#7d8f9e' };
      if (box) box.outerHTML = VP.avatarHtml(r, 'lg');
      else avBox.insertAdjacentHTML('afterbegin', VP.avatarHtml(r, 'lg'));
      clrAvatar.hidden = !avatarData;
    };
    nameEl.oninput = paintAvatar;
    avBox.onclick = (ev) => {
      if (ev.target.closest('#pClrAvatar')) return;
      VP.pickImageFile((f, dataUrl) => {
        if (!dataUrl) return;
        VP.shrinkImage(dataUrl, 240, out => { avatarData = out || dataUrl; paintAvatar(); });
      });
    };
    clrAvatar.onclick = (ev) => { ev.stopPropagation(); avatarData = ''; paintAvatar(); };

    /* ===== 语言 + 翻译形式（与线上新增角色同一套即时逻辑） ===== */
    const fLang = view.querySelector('#pLang');
    const fLangCustom = view.querySelector('#pLangCustom');
    const langCustomRow = view.querySelector('#pLangCustomRow');
    const ldRow = view.querySelector('#pLdRow');
    const ldOpts = view.querySelector('#pLdOpts');
    const ldChinese = () => langFormValue(fLang, fLangCustom) === LANG_DEFAULT;
    function paintLangDisplay() {
      const off = ldChinese();
      ldRow.classList.toggle('is-off', off);
      ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
        const on = btn.dataset.ld === curLangDisplay;
        btn.classList.toggle('is-on', on);
        btn.disabled = off;
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    const paintLangCustom = () => { langCustomRow.style.display = fLang.value === LANG_CUSTOM ? '' : 'none'; };
    fLang.addEventListener('change', () => { paintLangCustom(); paintLangDisplay(); });
    fLangCustom.addEventListener('input', paintLangDisplay);
    ldOpts.querySelectorAll('[data-ld]').forEach(btn => {
      btn.onclick = () => {
        if (ldChinese() || btn.dataset.ld === curLangDisplay) return;
        curLangDisplay = VP.langDisplay ? VP.langDisplay.normalize(btn.dataset.ld) : btn.dataset.ld;
        paintLangDisplay();
      };
    });
    paintLangCustom();
    paintLangDisplay();

    /* ===== 绑定 User 面具（与线上新增角色一致：草稿态，转正写入 bindings） ===== */
    let bindDraft = null;
    const bindMaskRow = view.querySelector('#pRowBindMask');
    const bindMaskVal = view.querySelector('#pBindMaskVal');
    const paintBindMask = () => {
      if (!bindMaskVal) return;
      const defName = (VP.identity && VP.identity.DEFAULT_MASK_NAME) || '默认身份';
      bindMaskVal.textContent = (bindDraft && bindDraft.maskId)
        ? (String(bindDraft.maskName || '').trim() || defName) + ' ›'
        : defName + ' ›';
    };
    if (bindMaskRow) bindMaskRow.onclick = () => {
      if (!VP.identity || !VP.identity.openBindDialog) { VP.toast('身份模块未加载', true); return; }
      VP.identity.openBindDialog('', (draft) => {
        bindDraft = (draft && draft.maskId) ? draft : null;
        paintBindMask();
        VP.toast(bindDraft ? '已选择身份，转正为线上好友后生效' : '已设为默认身份');
      }, { draft: true, title: '绑定 User 面具', initial: bindDraft });
    };
    paintBindMask();

    /* ===== 人设正文：字数统计 / 上限截断 / 提示 / 整理字段（全部复用线上规则） ===== */
    const PERSONA_MAX = (VP.store.roleForm && VP.store.roleForm.limits.personaMax) || 10000;
    const PERSONA_WARN = (VP.store.roleForm && VP.store.roleForm.limits.personaWarn) || 5000;
    const pArea = view.querySelector('#pPersona');
    const pCount = view.querySelector('#pCount');
    const pWarn = view.querySelector('#pWarn');
    const orgBtn = view.querySelector('#pOrg');
    const syncOrgBtn = () => { orgBtn.disabled = !pArea.value.trim(); };
    const setPersona = (text) => {
      const r = VP.store.roleForm
        ? VP.store.roleForm.persona(text)
        : { text: String(text == null ? '' : text).slice(0, PERSONA_MAX), clipped: false };
      if (r.clipped) VP.toast(`人设正文最多 ${PERSONA_MAX} 字，超出的部分已截去`, true);
      pArea.value = r.text;
      pCount.textContent = String(r.text.length);
      pCount.style.color = r.text.length >= PERSONA_MAX ? '#c0564f' : '';
      pWarn.hidden = r.text.length <= PERSONA_WARN;
      syncOrgBtn();
    };
    pCount.textContent = String(pArea.value.length);
    pArea.addEventListener('input', () => setPersona(pArea.value));
    syncOrgBtn();

    if (orgBtn) orgBtn.onclick = () => {
      if (!RF.openOrganizePanel) { VP.toast('整理字段模块未加载', true); return; }
      const raw = pArea.value;
      if (!raw.trim()) { VP.toast('人设正文为空，没有可整理的内容', true); return; }
      RF.openOrganizePanel({
        raw,
        current: {
          name: nameEl.value,
          remark: view.querySelector('#pRemark').value,
          age: view.querySelector('#pAge').value,
          gender: view.querySelector('#pGender').value,
          language: langFormValue(fLang, fLangCustom),
          appearance: view.querySelector('#pLook').value
        },
        onApply: (set, rest) => {
          const touched = [];
          if (set.name != null) { nameEl.value = set.name; if (set.name) touched.push('名字'); }
          if (set.remark != null) {
            view.querySelector('#pRemark').value = set.remark;
            if (set.remark) touched.push('备注');
          }
          if (set.age != null) {
            view.querySelector('#pAge').value = set.age;
            if (set.age) touched.push('年龄');
          }
          if (set.gender != null) {
            view.querySelector('#pGender').value = set.gender || '未填写';
            if (set.gender && set.gender !== '未填写') touched.push('性别');
          }
          if (set.language != null) {
            const custom = LANG_PRESETS.indexOf(set.language) < 0;
            fLang.value = custom ? LANG_CUSTOM : set.language;
            fLangCustom.value = custom ? set.language : '';
            paintLangCustom();
            paintLangDisplay();
            if (set.language) touched.push('语言');
          }
          if (set.appearance != null) {
            view.querySelector('#pLook').value = set.appearance;
            if (set.appearance) touched.push('外貌');
          }
          setPersona(set.persona != null ? set.persona : rest);
          VP.toast(touched.length ? `已整理：${touched.join(' / ')}` : '已删除对应段落');
        }
      });
    };

    /* ===== 从文件导入人设（txt 直读 / docx 本地解析，与线上同一套） ===== */
    view.querySelector('#pImpPersona').onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.txt,.docx';
      inp.onchange = async () => {
        const f = inp.files[0];
        if (!f) return;
        const ext = f.name.split('.').pop().toLowerCase();
        if (ext === 'txt') {
          try {
            const text = await f.text();
            setPersona(text);
            VP.toast(`已导入 ${f.name}（${text.length} 字）`);
          } catch (e) { VP.toast('文件读取失败，请重试或换个文件', true); }
          return;
        }
        if (ext === 'docx') {
          VP.busy('正在本地解析 docx' + VP.docxSizeHint(f) + '…');
          let text = '', errText = '';
          try { text = await VP.extractDocxText(f); }
          catch (e) { errText = VP.docxErrorText(e) || 'docx 解析失败，可另存为 txt 或 md 后再导入'; }
          finally { VP.busyEnd(); }
          if (errText) { VP.toast(errText, true); return; }
          if (!String(text).trim()) { VP.toast('这份 docx 没有可提取的正文文字（可能只有图片）', true); return; }
          setPersona(text);
          VP.toast(`已导入 ${f.name}（${text.length} 字，仅提取正文文字）`);
          return;
        }
        VP.toast('仅支持 txt 与 docx；docx 只提取正文文字，旧版 .doc 不支持', true);
      };
      inp.style.position = 'fixed';
      inp.style.left = '-9999px';
      inp.style.opacity = '0';
      document.body.appendChild(inp);
      inp._cleanup = () => { if (inp.parentNode) inp.parentNode.removeChild(inp); };
      setTimeout(inp._cleanup, 1000 * 60 * 5);
      try { inp.click(); } catch (e) { inp._cleanup(); }
    };

    /* 开关：与线上一致，切换只改样式，保存时读 class */
    const sw = (id) => {
      const b = view.querySelector(id);
      b.onclick = () => b.classList.toggle('on');
      return b;
    };
    const swOpen = sw('#pSwOpen');
    const swAuto = sw('#pSwAuto');

    const dirty = () => {
      const vals = [
        nameEl.value, view.querySelector('#pRemark').value, view.querySelector('#pAge').value,
        view.querySelector('#pLangCustom').value, view.querySelector('#pIntro').value,
        view.querySelector('#pLook').value, pArea.value, view.querySelector('#pMeet').value,
        view.querySelector('#pOpening').value, avatarData
      ];
      if (vals.join('').trim() !== '') return true;
      if (swOpen.classList.contains('on') || swAuto.classList.contains('on')) return true;
      return !!(bindDraft && bindDraft.maskId);
    };

    /* 离开守卫统一交给 viewLife：返回 / Esc / Home / replace 都先确认，保存后豁免 */
    if (VP.viewLife && VP.viewLife.setGuard) VP.viewLife.setGuard(() => dirty());
    const cancel = () => { VP.back(); };

    const save = async () => {
      const name = nameEl.value.trim();
      /* 必填 / 长度校验：与线上新增角色共用 VP.store.roleForm.validate */
      const formErr = VP.store.roleForm.validate({ name, persona: pArea.value });
      if (formErr) { VP.toast(formErr, true); return; }
      const meetStory = view.querySelector('#pMeet').value.trim();
      if (!meetStory) { VP.toast('请填写二人初识背景', true); return; }
      const data = {
        name,
        remark: view.querySelector('#pRemark').value.trim(),
        avatar: avatarData,
        avatarColor: '#7d8f9e',
        gender: VP.store.roleForm.gender(view.querySelector('#pGender').value),
        age: VP.store.roleForm.age(view.querySelector('#pAge').value),
        language: langFormValue(fLang, fLangCustom),
        languageDisplay: curLangDisplay,
        intro: view.querySelector('#pIntro').value.trim(),
        appearance: view.querySelector('#pLook').value.trim(),
        persona: pArea.value.trim(),
        enableOpening: swOpen.classList.contains('on'),
        openingScript: view.querySelector('#pOpening').value.trim(),
        worldTreeEnabled: true,
        chatApiSchemeId: view.querySelector('#pChatApi').value || null,
        imageApiSchemeId: view.querySelector('#pImgApi').value || null,
        momentAutoPublish: swAuto.classList.contains('on'),
        /* 面具绑定草稿：转正写入 aiRoles 后落到 bindings */
        bindMaskDraft: bindDraft ? Object.assign({}, bindDraft) : null,
        meetStory
      };
      const prospect = await saveProspect(data);
      /* 表单里选的 API 方案直接作为本场邂逅的会话配置 */
      const chat = await createChat(prospect, {
        prospect: true,
        chatApiSchemeId: data.chatApiSchemeId,
        imageApiSchemeId: data.imageApiSchemeId
      });
      VP.toast('初识角色已保存');
      if (VP.viewLife && VP.viewLife.clearGuard) VP.viewLife.clearGuard();
      enterChat(chat, prospect);
    };

    view.querySelector('[data-back]').onclick = cancel;
    view.querySelector('#pCancel').onclick = cancel;
    view.querySelector('#pSave').onclick = save;
    view.querySelector('#pSaveTop').onclick = save;
    return view;
  }
  VP.registerView('offlineProspectForm', renderOfflineProspectForm);

  /* ---------------- 首页弹窗流程 ---------------- */
  function openModeDialog(role) {
    let mode = 'new';
    olDialog({
      title: '选择邂逅方式',
      html: `
        <div class="sel ol-mode on" data-mode="new">
          <span><b>开启全新邂逅</b><i>从零开始一段线下相遇</i></span><span class="ol-dot on"></span>
        </div>
        <div class="sel ol-mode" data-mode="continue">
          <span><b>继续已有邂逅</b><i>接着最近一次未归档的邂逅继续</i></span><span class="ol-dot"></span>
        </div>
        <div class="sel ol-mode" data-mode="saved">
          <span><b>从已保存邂逅列表选择继续</b><i>查看该角色的全部邂逅存档</i></span><span class="ol-dot"></span>
        </div>`,
      buttons: [
        { label: '取消' },
        { label: '确认', primary: true, onClick: () => { handleMode(role, mode); } }
      ],
      onMount: (dlg) => {
        dlg.querySelectorAll('.ol-mode').forEach(row => {
          row.onclick = () => {
            mode = row.dataset.mode;
            dlg.querySelectorAll('.ol-mode').forEach(r => {
              const on = r === row;
              r.classList.toggle('on', on);
              r.querySelector('.ol-dot').classList.toggle('on', on);
            });
          };
        });
      }
    });
  }

  async function handleMode(role, mode) {
    if (mode === 'continue') {
      const chats = await listRoleChats(role.id);
      const cur = chats.find(c => c.archived !== true);
      if (cur) return enterChat(cur, role);
      VP.toast('暂无进行中的邂逅，已为你开启全新邂逅');
      return startNewChat(role);
    }
    if (mode === 'saved') {
      const chats = await listRoleChats(role.id);
      if (!chats.length) { VP.toast('暂无已保存邂逅'); return; }
      return openSavedDialog(role, chats);
    }
    return startNewChat(role);
  }

  async function startNewChat(role) {
    const chats = await listRoleChats(role.id);
    if (!chats.length) {
      const chat = await createChat(role);
      return enterChat(chat, role);
    }
    olDialog({
      title: '是否保留原有邂逅？',
      html: `<div class="ol-note" style="margin:0">检测到该角色已有 ${chats.length} 段邂逅存档。开启全新邂逅后，原有存档要保留吗？</div>`,
      buttons: [
        {
          label: '清除旧存档', danger: true, onClick: async () => {
            await deleteRoleChats(role.id);
            enterChat(await createChat(role), role);
          }
        },
        {
          label: '保留旧存档', primary: true, onClick: async () => {
            await archiveRoleChats(role.id);
            enterChat(await createChat(role), role);
          }
        }
      ]
    });
  }

  function openSavedDialog(role, chats) {
    olDialog({
      title: '已保存的邂逅',
      html: chats.map(c => `
        <div class="sel ol-save" data-id="${esc(c.id)}">
          <span><b>${esc(c.title || ('线下邂逅 - ' + (role.name || '角色')))}</b><i>${esc(fmtTime(c.updatedAt || c.createdAt))} · ${esc(c.lastText || '暂无消息')}</i></span>
          <span class="ol-arrow">›</span>
        </div>`).join(''),
      buttons: [{ label: '取消' }],
      onMount: (dlg, close) => {
        dlg.querySelectorAll('.ol-save').forEach(row => {
          row.onclick = async () => {
            const c = chats.find(x => x.id === row.dataset.id);
            if (!c) return;
            close();
            await updateChat(c.id, { archived: false });
            enterChat(c, role);
          };
        });
      }
    });
  }

  /* from：'home'（角色选择首页进入）/ 'online'（线上聊天申请进入，返回键回原线上聊天页）
     转线下分流（2026-12-22）：读 offlineConfig.stage.setupDone ——
       false → 先进「开场准备」向导（可跳过，默认占位）→ 完成后进文游舞台；
       true  → 跳过向导，直接进舞台沿用已有配置。 */
  function enterChat(chat, role, from) {
    const params = {
      chatId: chat.id,
      roleId: chat.aiRoleId || (role && role.id) || '',
      roleName: (role && role.name) || '角色',
      from: from || 'home'
    };
    getConfig().then((cfg) => {
      if (cfg && cfg.stage && cfg.stage.setupDone === true) VP.go('offlineStage', params);
      else VP.go('offlineGuide', params);
    }).catch(() => VP.go('offlineGuide', params));
  }

  /* ================================================================
     阶段4：互推名片 → 转正为线上好友
     流程：选择方向（User→Chat / Chat→User）→ 双方确认接受 → 写入好友关系
     ================================================================ */
  /* 推名片事件存档：写在会话记录 cardPushes 里，by 标记发起方（user = 用户主动 / role = 角色主动） */
  async function logCardPush(chat, by, dir, invite) {
    if (!chat || !chat.id) return;
    try {
      const cur = (await getChat(chat.id)) || chat;
      const list = Array.isArray(cur.cardPushes) ? cur.cardPushes.slice() : [];
      list.push({
        id: VP.uuid(),
        by: by === 'role' ? 'role' : 'user',
        dir: String(dir || ''),
        status: 'pending',
        invite: String(invite || ''),
        at: VP.now()
      });
      cur.cardPushes = list.slice(-20);
      await VP.db.put('offlineChats', cur);
    } catch (e) { /* 存档失败不阻断互推流程 */ }
  }

  /* 回写最近一条 pending 事件的最终结果（accepted / declined） */
  async function markCardPushResult(chat, status) {
    if (!chat || !chat.id) return;
    try {
      const cur = (await getChat(chat.id)) || chat;
      const list = Array.isArray(cur.cardPushes) ? cur.cardPushes.slice() : [];
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].status === 'pending') {
          list[i].status = status;
          list[i].resolvedAt = VP.now();
          break;
        }
      }
      cur.cardPushes = list;
      await VP.db.put('offlineChats', cur);
    } catch (e) { /* 忽略 */ }
  }

  /* Chat 主动推名片：弹窗只给「同意 / 拒绝」，不提供方向选择（方向固定为角色 → 你）
     同意 → 走原有 acceptCardExchange 转正流程；拒绝 → 关闭弹窗继续对话，本会话不再触发 */
  function askCardFromRole(prospect, chat, invite) {
    const name = prospect.name || '角色';
    olDialog({
      title: '名片推送',
      html: `
        <div class="ol-note" style="margin:0 0 8px">「${esc(name)}」向你推送了名片${invite ? '：' + esc(invite) : '。'}</div>
        <div class="ol-note" style="margin:0">同意后双方互为好友，${esc(name)} 会出现在线上通讯录，并解锁线上聊天。</div>`,
      buttons: [
        {
          label: '拒绝',
          onClick: () => { markCardPushResult(chat, 'declined'); }
        },
        {
          label: '同意', primary: true,
          onClick: () => { setTimeout(() => acceptCardExchange(prospect, chat), 0); }
        }
      ]
    });
  }

  function openCardExchange(prospect, chat) {
    const name = prospect.name || '角色';
    let dir = 'user2chat';
    olDialog({
      title: '互推名片',
      html: `
        <div class="ol-note" style="margin:0 0 8px">双方确认接受名片后，${esc(name)} 才会成为你的线上好友。</div>
        <div class="sel ol-mode on" data-dir="user2chat">
          <span><b>把我的名片推给 TA</b><i>你先把名片递给 ${esc(name)}</i></span><span class="ol-dot on"></span>
        </div>
        <div class="sel ol-mode" data-dir="chat2user">
          <span><b>请 TA 把名片推给我</b><i>由 ${esc(name)} 把自己的名片递给你</i></span><span class="ol-dot"></span>
        </div>`,
      buttons: [
        { label: '取消' },
        {
          label: '下一步', primary: true,
          onClick: () => {
            /* 用户主动发起：先落一条 by='user' 的推名片记录，再打开二次确认 */
            logCardPush(chat, 'user', dir, '');
            /* 先让当前弹窗关闭，再打开二次确认（两层弹窗共用同一个 mask） */
            setTimeout(() => confirmCardExchange(prospect, chat, dir), 0);
          }
        }
      ],
      onMount: (dlg) => {
        dlg.querySelectorAll('.ol-mode').forEach(row => {
          row.onclick = () => {
            dir = row.dataset.dir;
            dlg.querySelectorAll('.ol-mode').forEach(r => {
              const on = r === row;
              r.classList.toggle('on', on);
              r.querySelector('.ol-dot').classList.toggle('on', on);
            });
          };
        });
      }
    });
  }

  /* 第二步：双方确认接受（对方已接受你的名片 / 你接受对方的名片） */
  function confirmCardExchange(prospect, chat, dir) {
    const name = prospect.name || '角色';
    const mine = dir === 'user2chat';
    olDialog({
      title: '确认互推名片',
      html: `
        <div class="ol-note" style="margin:0 0 10px">${mine
          ? `你已把名片递给「${esc(name)}」，「${esc(name)}」接受了你的名片。`
          : `「${esc(name)}」把名片递给了你，等待你的确认。`}</div>
        <div class="ol-note" style="margin:0">确认后双方互为好友，${esc(name)} 会出现在线上通讯录，并解锁线上聊天。</div>`,
      buttons: [
        { label: '取消' },
        {
          label: '接受并添加好友', primary: true,
          onClick: () => { setTimeout(() => acceptCardExchange(prospect, chat), 0); }
        }
      ]
    });
  }

  async function acceptCardExchange(prospect, chat) {
    try {
      await markCardPushResult(chat, 'accepted');
      const role = await becomeOnlineFriend(prospect, chat);
      /* 当前页刷新为已好友态（去掉初识提示条）；提示层在跳转后弹出。
         转正后直接回到文游舞台（不再跳回旧聊天页），由舞台右上角「名片」或设置继续。 */
      VP.replaceTop('offlineStage', { chatId: chat.id, roleId: role.id, roleName: role.name, from: 'home' });
      setTimeout(() => {
        VP.alert({
          title: '已添加好友',
          html: '已添加好友，可前往线上通讯聊天。',
          okText: '前往线上聊天',
          onOk: () => VP.go('chat', {
            roleId: role.id,
            /* 携带来源与原邂逅 id：线上页返回时据此回到这场邂逅，而不是默认回会话列表。
               邂逅保持原状态（进行中 / 已结束都不在这里改动），不触发结束总结。 */
            from: 'offlineEncounter',
            encounterId: chat.id
          })
        });
      }, 80);
    } catch (e) {
      console.warn('[线下初识] 添加好友失败', e);
      VP.toast('添加好友失败：' + (e.message || '未知错误'), true);
    }
  }

  /* 幂等创建代表「你」的外部节点：关系行需要有效端点，否则会被 pruneDanglingRelations 清理 */
  async function ensureSelfNode() {
    try {
      const old = await VP.db.get('externalNodes', SELF_NODE_ID);
      if (old) return;
      let name = '我';
      try {
        const me = await VP.db.get('userProfile', 'me');
        const nick = String((me && me.nickname) || '').trim();
        if (nick) name = nick.slice(0, 12);
      } catch (e) { /* 昵称读取失败用默认「我」 */ }
      await VP.db.put('externalNodes', {
        id: SELF_NODE_ID, name, note: SELF_NODE_NOTE, linkContactId: null, createdAt: VP.now()
      });
    } catch (e) { /* 外部节点写入失败不阻断加好友 */ }
  }

  /* 转正：初识档案 → aiRoles（同一 id，保留会话关联）+ 好友关系 + 清理临时档案
     存储隔离的核心：初识阶段只写 offlineProspects；转正时把该档案里的完整角色数据
     原样迁移进 aiRoles（同一 id），再删除临时档案 —— 转正后与线上创建的角色无区别。 */
  async function becomeOnlineFriend(prospect, chat) {
    const now = VP.now();
    const rf = VP.store.roleForm;
    const role = Object.assign({}, prospect, {
      id: prospect.id,
      name: prospect.name || '未命名角色',
      remark: String(prospect.remark || ''),
      avatar: String(prospect.avatar || ''),
      avatarColor: prospect.avatarColor || '#7d8f9e',
      age: rf ? rf.age(prospect.age) : String(prospect.age || ''),
      gender: rf ? rf.gender(prospect.gender) : String(prospect.gender || '未填写'),
      language: String(prospect.language || '中文'),
      intro: String(prospect.intro || ''),
      appearance: String(prospect.appearance || ''),
      persona: String(prospect.persona || ''),
      enableOpening: prospect.enableOpening === true,
      openingScript: String(prospect.openingScript || ''),
      worldTreeEnabled: prospect.worldTreeEnabled !== false,
      /* 线上世界书绑定字段（线下未开放编辑 → 保持默认：全部全局书生效） */
      worldBookId: null,
      worldTreeId: [],
      worldBookIds: Array.isArray(prospect.worldBookIds) ? prospect.worldBookIds.slice() : [],
      disabledGlobalIds: Array.isArray(prospect.disabledGlobalIds) ? prospect.disabledGlobalIds.slice() : [],
      chatApiSchemeId: prospect.chatApiSchemeId || null,
      imageApiSchemeId: prospect.imageApiSchemeId || null,
      momentAutoPublish: prospect.momentAutoPublish === true,
      /* 线下已初遇：线上不再触发初遇开场白 */
      roleStatus: 'met',
      summaryTriggerRounds: Number(prospect.summaryTriggerRounds) > 0 ? Math.round(Number(prospect.summaryTriggerRounds)) : 10,
      summaryExtraRounds: Number(prospect.summaryExtraRounds) >= 0 ? Math.round(Number(prospect.summaryExtraRounds)) : 8,
      /* 追溯字段：初识背景与好友来源 */
      meetStory: String(prospect.meetStory || ''),
      friendOrigin: FRIEND_ORIGIN,
      createdAt: prospect.createdAt || now,
      updatedAt: now
    });
    /* 临时档案标记不属于线上角色 */
    delete role.isPreFriend;
    /* 面具绑定草稿只用于转正时写 bindings，不留在 aiRoles 行上 */
    const bindMaskDraft = (prospect.bindMaskDraft && prospect.bindMaskDraft.maskId) ? prospect.bindMaskDraft : null;
    delete role.bindMaskDraft;
    /* put aiRoles 会触发 chatsData 缓存失效，通讯录立即出现该好友 */
    await VP.db.put('aiRoles', role);
    /* 转正前选过 User 面具：拿到真实 charId 后补写绑定记录 */
    if (bindMaskDraft && VP.identity && VP.identity.applyDraftBinding) {
      try { await VP.identity.applyDraftBinding(role.id, bindMaskDraft); }
      catch (e) { console.warn('[线下初识] 身份绑定写入失败', e); }
    }
    await ensureSelfNode();
    await VP.db.put('aiFriendRelations', {
      id: 'offline-friend-' + role.id,
      endA: { type: 'external', id: SELF_NODE_ID },
      endB: { type: 'contact', id: role.id },
      aiRoleAId: null,
      aiRoleBId: role.id,
      relationStatus: 'active',
      friendOrigin: FRIEND_ORIGIN,
      note: '线下初识',
      createdAt: now,
      revokedAt: null
    });
    /* 最后清理临时档案，避免中途失败出现「既非初识也非好友」的半成品 */
    await deleteProspect(prospect.id);
    if (chat && chat.id) {
      await updateChat(chat.id, {
        prospectId: '',
        title: '线下邂逅 - ' + role.name,
        archived: false
      });
    }
    return role;
  }

  /* ================================================================
     页面2：线下邂逅对话页
     ================================================================ */
  async function renderOfflineChat(params) {
    const p = params || {};
    let chat = await getChat(p.chatId);
    /* 角色解析：正式角色优先，其次初识档案（阶段4） */
    let role = p.roleId ? await getAnyRole(p.roleId) : null;
    if (!role && chat) role = await getAnyRole(chat.aiRoleId);
    if (!chat && role) chat = await createChat(role, { prospect: !!role.isProspect });

    if (!chat) {
      const view = VP.h('view');
      view.innerHTML = `${NAV('线下邂逅')}<div class="body"><div class="empty">邂逅会话不存在或已被删除</div></div>`;
      view.querySelector('[data-back]').onclick = () => VP.go('offlineHome');
      return view;
    }
    role = role || { id: chat.aiRoleId, name: p.roleName || '角色' };
    const roleName = role.name || p.roleName || '角色';
    /* 初识态：角色还在 offlineProspects（未加好友） */
    const isProspect = role.isProspect === true;
    /* 进入即视为「进行中」，保证「继续已有邂逅」能命中 */
    if (chat.archived) await updateChat(chat.id, { archived: false });

    const cfg = await getConfig();
    const bg = effectiveBg(chat, cfg);
    const messages = await listMessages(chat.id);
    /* 头像同步：每次打开页面 / 切换邂逅会话都重新拉取面具头像，线上改完这里立刻生效 */
    const syncAva = await loadSyncAvatars(role);
    const meAva = { name: '我', avatar: syncAva.userAvatar, avatarColor: '#3f4a57' };
    const chatAva = { name: roleName, avatar: syncAva.chatAvatar, avatarColor: syncAva.chatColor || '#7d8f9e' };

    const view = VP.h('view');
    view.innerHTML = `
      ${NAV(`${isProspect ? '初识邂逅' : '线下邂逅'} - ${esc(roleName)}`,
        `<button class="ol-nav-btn" id="olMore" type="button" aria-label="线下邂逅设置">${ICON.more}</button>`,
        'ol-nav')}
      ${chat.eventEnded ? `
      <div class="ol-card-bar" id="olEndedBar">
        <span>本次邂逅已结束 · 记录保留，仍可继续对话</span>
      </div>` : ''}
      ${isProspect ? `
      <div class="ol-card-bar" id="olCardBar">
        <span>初识中 · 尚未添加好友</span>
        <button class="ol-mini" id="olCardEntry" type="button">互推名片</button>
      </div>` : ''}
      <div class="ol-bg" id="olBgLayer" style="${bgCss(bg)}"></div>
      <div class="chat-body ol-body" id="olChatBody"></div>
      <div class="inputbar wxbar ol-inputbar">
        <div class="wx-row">
          <button class="wx-ico" id="olGiftBtn" type="button" aria-label="送礼物">${ICON.gift}</button>
          <div class="wx-field"><textarea id="olInput" rows="1" placeholder="输入消息…"></textarea></div>
          <button class="wx-ico wx-ai" id="olNudge" type="button" title="让 Char 回复" aria-label="让 Char 回复">
            <svg class="wx-ai-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M20.3 11.3c0 3.5-3.5 6.3-7.9 6.3-.9 0-1.8-.12-2.6-.34L5.3 19.3l1-3.3a5.7 5.7 0 01-2.4-4.7c0-3.5 3.5-6.3 7.9-6.3.92 0 1.81.11 2.62.32"
                    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path>
              <path d="M18.9 2.4l.62 1.67 1.68.62-1.68.62-.62 1.67-.62-1.67-1.68-.62 1.68-.62z"
                    fill="currentColor" stroke="none"></path>
            </svg>
            <span class="wx-ai-ring" aria-hidden="true"></span>
          </button>
          <button class="wx-send ol-send-btn" id="olSend" type="button">发送</button>
        </div>
      </div>
      <div class="ol-gift-panel" id="olGiftPanel">
        <div class="ol-gift-head">
          <span class="ol-gift-title">选择礼物</span>
          <button class="ol-gift-tool" id="olGiftRefresh" type="button">刷新</button>
          <button class="ol-gift-tool" id="olGiftAdd" type="button">＋ 添加</button>
        </div>
        <div class="ol-gift-grid" id="olGiftGrid"></div>
        <div class="ol-gift-foot"><span id="olGiftCoin">金币余额 0</span><button class="ol-gift-close" id="olGiftClose" type="button">收起</button></div>
      </div>`;

    const body = view.querySelector('#olChatBody');
    const input = view.querySelector('#olInput');
    const sendBtn = view.querySelector('#olSend');
    const nudgeBtn = view.querySelector('#olNudge');
    /* 线下邂逅礼物面板：礼物数据与开关状态只存在于本页闭包；
       余额统一读项目钱包 VP.wallet（Chat 收益余额 + 自有余额，与线上通讯钱包同一份数据），
       送礼按用户选择的资金池扣减并写 walletLogs 流水，不再保留独立金币存储。 */
    const giftBtn = view.querySelector('#olGiftBtn');
    const giftPanel = view.querySelector('#olGiftPanel');
    const giftGrid = view.querySelector('#olGiftGrid');
    const giftCoin = view.querySelector('#olGiftCoin');
    /* 礼物清单：日常线下见面随手能送的小物件，价格即钱包扣减金额（元） */
    const GIFT_LIST = [
      { id: 'g1', name: '瓶装矿泉水', emoji: '💧', price: 10 },
      { id: 'g2', name: '原味面包', emoji: '🍞', price: 20 },
      { id: 'g3', name: '冰美式咖啡', emoji: '☕', price: 30 },
      { id: 'g4', name: '鲜榨果汁', emoji: '🧃', price: 40 },
      { id: 'g5', name: '奶茶', emoji: '🧋', price: 50 },
      { id: 'g6', name: '一小盒糖果', emoji: '🍬', price: 70 },
      { id: 'g7', name: '饭团便当', emoji: '🍙', price: 99 },
      { id: 'g8', name: '帆布笔记本', emoji: '📓', price: 120 },
      { id: 'g9', name: '便携雨伞', emoji: '☂️', price: 160 },
      { id: 'g10', name: '护手霜', emoji: '🧴', price: 199 },
      { id: 'g11', name: '香氛护手套装', emoji: '🌿', price: 260 },
      { id: 'g12', name: '保温杯', emoji: '🥤', price: 320 }
    ];
    let giftOpen = false;
    /* 自定义礼物：仅线下邂逅模块独立持久化（localStorage），刷新不清空；
       结构 { id, name, emoji, price }，自定义礼物 price 固定 0（心意赠送，不走钱包） */
    const CUSTOM_GIFT_KEY = 'offline_custom_gifts';
    function loadCustomGifts() {
      try {
        const raw = JSON.parse(localStorage.getItem(CUSTOM_GIFT_KEY) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw.filter(g => g && String(g.name || '').trim()).map(g => ({
          id: String(g.id || ('c' + Math.random().toString(36).slice(2, 8))),
          name: String(g.name).trim().slice(0, 20),
          emoji: String(g.emoji || '🎁').slice(0, 4),
          price: 0,
          custom: true
        }));
      } catch (e) { return []; }
    }
    function saveCustomGifts(list) {
      try { localStorage.setItem(CUSTOM_GIFT_KEY, JSON.stringify(list)); }
      catch (e) { /* 存储不可用时仅本次页面有效 */ }
    }
    let giftList = [];
    /* 刷新礼物列表：内置清单 + 重新读取用户自定义礼物（不会清掉已添加的） */
    function renderGiftGrid() {
      giftList = GIFT_LIST.concat(loadCustomGifts());
      giftGrid.innerHTML = giftList.map(g => `
        <button type="button" class="ol-gift-item" data-gift="${esc(g.id)}">
          <span class="ol-gift-emoji">${esc(g.emoji)}</span>
          <span class="ol-gift-name">${esc(g.name)}</span>
          <span class="ol-gift-price">${g.custom ? '自定义' : '¥' + g.price}</span>
        </button>`).join('');
    }
    renderGiftGrid();

    const money = (n) => '¥' + (Number(n) || 0).toFixed(2);
    /* 统一钱包余额：直接读 VP.wallet.getBalances()，Chat 收益余额与自有余额两个资金池都可支付 */
    async function walletBalances() {
      if (!VP.wallet || !VP.wallet.getBalances) return { chatWallet: 0, selfWallet: 0 };
      try {
        const bals = await VP.wallet.getBalances();
        return { chatWallet: Number(bals && bals.chatWallet) || 0, selfWallet: Number(bals && bals.selfWallet) || 0 };
      } catch (e) { return { chatWallet: 0, selfWallet: 0 }; }
    }
    async function refreshGiftCoin() {
      const b = await walletBalances();
      giftCoin.textContent = `Chat 收益 ${money(b.chatWallet)} · 自有 ${money(b.selfWallet)}`;
    }
    function setGiftOpen(open) {
      giftOpen = !!open;
      giftPanel.classList.toggle('is-open', giftOpen);
      giftBtn.classList.toggle('is-on', giftOpen);
      if (giftOpen) { refreshGiftCoin(); setTimeout(scrollBottom, 220); }
    }
    /* 送礼：校验统一钱包总余额 → 选资金来源（Chat 收益 / 自有）扣减并记流水 → 会话追加礼物气泡（不触发 AI 回复） */
    async function giveGift(id) {
      const gift = giftList.find(g => g.id === id);
      if (!gift) return;
      try {
        /* 内置礼物走钱包扣款；自定义礼物 price=0，直接送出 */
        if (gift.price > 0) {
          const bals = await walletBalances();
          const total = bals.chatWallet + bals.selfWallet;
          if (total < gift.price) { VP.toast('钱包余额不足，还差 ' + money(gift.price - total)); return; }
          /* 两个资金池都能用：弹项目现有资金选择框（余额 ≥ 价格才可选），取消则不扣款 */
          let source = bals.chatWallet >= gift.price ? 'chatWallet' : 'selfWallet';
          if (VP.wallet && VP.wallet.pickSource) {
            try {
              source = await VP.wallet.pickSource({ amount: gift.price, type: 'gift', title: '购买礼物' });
            } catch (e) { return; }
          }
          await VP.wallet.spend({
            source,
            amount: gift.price,
            type: 'gift',
            refId: chat.id,
            note: '线下邂逅送出「' + gift.name + '」'
          });
        }
        const tip = gift.price > 0 ? `（${money(gift.price)}）` : '';
        const msg = await addMessage(chat.id, 'user', `🎁 赠送「${gift.name}」 · 赠送人：我${tip}`);
        body.insertAdjacentHTML('beforeend', line(msg));
        scrollBottom();
        if (gift.price > 0) refreshGiftCoin();
        VP.toast(gift.price > 0
          ? `已送出「${gift.name}」，钱包 -${money(gift.price)}`
          : `已送出「${gift.name}」`);
      } catch (e) {
        VP.toast('送礼失败：' + ((e && e.message) || '请稍后再试'));
      }
    }

    /* 添加自定义礼物：名称必填、图标可选；保存后立即出现在当前列表，并写入线下邂逅独立存储 */
    function openAddGift() {
      let nameEl = null, emojiEl = null;
      VP.alert({
        title: '添加自定义礼物',
        html: `<div class="ol-gift-form">
          <label>礼物名称<input id="olGiftName" maxlength="20" placeholder="例如：一束向日葵"></label>
          <label>图标（可选）<input id="olGiftEmoji" maxlength="4" placeholder="例如：🌻"></label>
        </div>`,
        okText: '保存',
        onMount: (dlg) => {
          nameEl = dlg.querySelector('#olGiftName');
          emojiEl = dlg.querySelector('#olGiftEmoji');
          if (nameEl) nameEl.focus();
        },
        onOk: () => {
          const name = String((nameEl && nameEl.value) || '').trim();
          if (!name) { VP.toast('请填写礼物名称'); return false; }
          const emoji = String((emojiEl && emojiEl.value) || '').trim() || '🎁';
          const list = loadCustomGifts();
          list.push({
            id: 'c' + Date.now().toString(36),
            name: name.slice(0, 20),
            emoji: emoji.slice(0, 4),
            price: 0,
            custom: true
          });
          saveCustomGifts(list);
          renderGiftGrid();
          VP.toast('已添加「' + name.slice(0, 20) + '」');
        }
      });
    }

    const scrollBottom = () => { body.scrollTop = body.scrollHeight; };

    /* ---------- 进入会话自动定位到最新一条 ----------
       渲染函数返回后视图才被 appendChild 挂载，此时直接设置 scrollTop 无效，
       因此在挂载后的下一帧再滚，并做短延时兜底（覆盖图片撑高、字体排版）。
       用户一旦手动上滑（touchmove / wheel）立即停止补偿，不做持续强制回弹。 */
    let openScrollCancelled = false;
    const cancelOpenScroll = () => { openScrollCancelled = true; };
    body.addEventListener('touchmove', cancelOpenScroll, { passive: true });
    body.addEventListener('wheel', cancelOpenScroll, { passive: true });

    function scrollToLatestOnOpen(attempt) {
      if (openScrollCancelled || !body.isConnected) return;
      body.scrollTop = body.scrollHeight;
      if (attempt > 0) requestAnimationFrame(() => scrollToLatestOnOpen(attempt - 1));
    }

    function autoScrollOnOpen() {
      if (!messages.length) return;                    // 空会话：不滚动、不报错
      requestAnimationFrame(() => scrollToLatestOnOpen(2));
      setTimeout(() => {
        if (!openScrollCancelled && body.isConnected) body.scrollTop = body.scrollHeight;
      }, 90);
      setTimeout(() => {
        if (!openScrollCancelled && body.isConnected) body.scrollTop = body.scrollHeight;
      }, 300);
      /* 首屏图片懒加载完成后高度会变化，仍在贴底状态时补一次 */
      body.querySelectorAll('.msg-img img').forEach(img => {
        if (img.complete) return;
        img.addEventListener('load', () => {
          if (!openScrollCancelled && body.isConnected) body.scrollTop = body.scrollHeight;
        }, { once: true });
      });
    }

    /* 图片大图预览：全屏半透明黑底，图片按原始比例适配屏幕（object-fit:contain 不拉伸）；
       点遮罩任意位置或按 Esc 关闭。仅线下邂逅使用，组件样式复用 .img-viewer。 */
    function openImageViewer(src) {
      if (!src || typeof document === 'undefined' || !document.body) return;
      const mask = document.createElement('div');
      mask.className = 'img-viewer';
      const img = document.createElement('img');
      img.src = src;
      img.alt = '邂逅照片';
      mask.appendChild(img);
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { /* 忽略 */ }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
      mask.addEventListener('click', close);
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(mask);
    }

    /* 图片消息交互：点击看大图；长按 / 右键唤出原有气泡菜单（菜单内保留删除）。
       已结束的邂逅同样可用，这里不做 eventEnded 判断。 */
    let imgPressSuppress = 0;
    function bindImageMessage(el, m) {
      const box = el.querySelector('.msg-img');
      const img = box && box.querySelector('img');
      if (!box || !img) return;
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (Date.now() < imgPressSuppress) return;   // 长按后浏览器补发的 click 不再触发预览
        openImageViewer(m.imageUrl);
      });
      img.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        imgPressSuppress = Date.now() + 700;
        showMsgMenu(el, m);
      });
      let timer = null, sx = 0, sy = 0;
      const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
      box.addEventListener('touchstart', (e) => {
        const t = (e.touches && e.touches[0]) || {};
        sx = Number(t.clientX) || 0; sy = Number(t.clientY) || 0;
        cancel();
        timer = setTimeout(() => {
          timer = null;
          imgPressSuppress = Date.now() + 700;
          showMsgMenu(el, m);
        }, 450);
      }, { passive: true });
      box.addEventListener('touchmove', (e) => {
        const t = (e.touches && e.touches[0]) || {};
        if (Math.abs((Number(t.clientX) || 0) - sx) > 10 || Math.abs((Number(t.clientY) || 0) - sy) > 10) cancel();
      }, { passive: true });
      ['touchend', 'touchcancel'].forEach(t => box.addEventListener(t, cancel, { passive: true }));
    }

    const line = (m) => {
      const me = m.role === 'user';
      const ava = me ? avatarHtml(meAva) : avatarHtml(chatAva);
      if (m.imageUrl) {
        return `<div class="mline${me ? ' me' : ''}" data-mid="${esc(m.id)}">
          ${ava}
          <div class="bubble img-bubble">
            <span class="msg-text"></span>
            <div class="msg-img"><img src="${esc(m.imageUrl)}" alt="邂逅照片" loading="lazy"></div>
          </div>
        </div>`;
      }
      return `<div class="mline${me ? ' me' : ''}" data-mid="${esc(m.id)}">
        ${ava}
        <div class="bubble">
          ${!me ? `<div class="who">${esc(roleName)}</div>` : ''}
          <span class="msg-text">${esc(m.text || '')}</span>
        </div>
      </div>`;
    };

    const appendLine = (m) => {
      const day = body.querySelector('.day');
      if (day) day.remove();
      const wrap = document.createElement('div');
      wrap.innerHTML = line(m);
      const el = wrap.firstElementChild;
      body.appendChild(el);
      if (m.imageUrl) bindImageMessage(el, m);
      scrollBottom();
      return el;
    };

    const appendTyping = (text, isLoad) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = `<div class="mline">
        ${avatarHtml(chatAva)}
        <div class="bubble"><span class="${isLoad ? 'ol-load' : 'ol-typing'}">${esc(text)}</span></div>
      </div>`;
      const el = wrap.firstElementChild;
      body.appendChild(el);
      scrollBottom();
      return el;
    };

    if (messages.length) messages.forEach(m => appendLine(m));
    else body.innerHTML = '<div class="day">线下邂逅 · 初次见面</div>';

    /* 返回：线上通讯邀请进入 → 回原线上聊天页；从舞台/舞台设置进入完整记录 → 原路返回；独立进入 → 回角色选择首页 */
    view.querySelector('[data-back]').onclick = () => {
      VP.toast('本次邂逅已自动保存');
      if (p.from === 'online' || p.from === 'stage') VP.back();
      else VP.go('offlineHome');
    };

    /* 右上角三点：跳独立设置页（固定在导航栏最右侧） */
    view.querySelector('#olMore').onclick = () => VP.go('offlineSettings', {
      chatId: chat.id,
      roleId: chat.aiRoleId || role.id,
      roleName
    });

    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        doSend();
      }
    };

    let busy = false;
    const goSelectApi = () => VP.go('offlineSettings', {
      chatId: chat.id,
      roleId: chat.aiRoleId || role.id,
      roleName
    });

    /* ---------- 单条消息操作：重新生成 / 编辑 / 删除 ----------
       点击气泡弹出统一弹窗菜单（VP.pick），沿用黑白灰样式；
       只改 offlineMessages 本身，不同步长期记忆（记忆同步为后续独立功能）；
       已结束的邂逅同样可操作；重新生成时上下文只取该消息之前的历史，
       已删除的消息自然不在 listMessages 结果里，不会被再次读取。 */
    const findMsgEl = (id) => body.querySelector(`.mline[data-mid="${id}"]`);

    /* 消息增删改后同步会话列表的「最后一条」预览 */
    async function refreshLastPreview() {
      try {
        const all = await listMessages(chat.id);
        const last = all[all.length - 1];
        const preview = last ? String(last.text || (last.imageUrl ? '[图片]' : '')).replace(/\s+/g, ' ').trim() : '';
        chat.lastText = preview.slice(0, 60);
        await VP.db.put('offlineChats', chat);
      } catch (e) { /* 预览同步失败不影响消息本身 */ }
    }

    /* 气泡旁的下拉操作菜单：固定在点击的那条消息旁边，不用居中弹窗 */
    let msgMenuEl = null;
    let msgMenuCleanup = null;

    function closeMsgMenu() {
      if (msgMenuCleanup) { msgMenuCleanup(); msgMenuCleanup = null; }
      if (msgMenuEl && msgMenuEl.parentNode) msgMenuEl.parentNode.removeChild(msgMenuEl);
      msgMenuEl = null;
    }

    function showMsgMenu(lineEl, row) {
      closeMsgMenu();
      const anchor = lineEl.querySelector('.bubble') || lineEl;
      const acts = [];
      /* 重新生成只对 Chat 文本消息开放；图片消息只保留删除 */
      if (row.role === 'ai' && !row.imageUrl) acts.push({ act: 'regen', label: '重新生成' });
      if (!row.imageUrl) acts.push({ act: 'edit', label: '编辑' });
      /* 单条存入记忆：直接入库、不摘要，与阈值自动总结互相独立 */
      if (!row.imageUrl && String(row.text || '').trim()) acts.push({ act: 'mem', label: '存入记忆' });
      acts.push({ act: 'del', label: '删除' });

      const menu = document.createElement('div');
      menu.className = 'ol-msg-menu';
      menu.id = 'olMsgMenu';
      menu.innerHTML = acts.map(a => `<button type="button" data-act="${a.act}">${a.label}</button>`).join('');
      document.body.appendChild(menu);

      /* 贴着气泡定位：自己发的靠右对齐，对方发的靠左对齐；上方空间不足时翻到下方 */
      const r = anchor.getBoundingClientRect();
      const mw = menu.offsetWidth;
      const mh = menu.offsetHeight;
      let left = row.role === 'user' ? r.right - mw : r.left;
      left = Math.max(8, Math.min(left, window.innerWidth - mw - 8));
      let top = r.top - mh - 8;
      if (top < 8) top = Math.min(window.innerHeight - mh - 8, r.bottom + 8);
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      msgMenuEl = menu;

      menu.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.getAttribute('data-act');
        closeMsgMenu();
        if (act === 'regen') regenerateMessage(row);
        else if (act === 'edit') openMsgEditor(row);
        else if (act === 'mem') saveMsgToMemory(row);
        else if (act === 'del') confirmDeleteMessage(row);
      });

      /* 点别处 / 滚动消息列表 / 缩放 / Esc 都收起菜单 */
      const onDocDown = (e) => {
        if (msgMenuEl && msgMenuEl.contains(e.target)) return;
        closeMsgMenu();
      };
      const onScroll = () => closeMsgMenu();
      const onKey = (e) => { if (e.key === 'Escape') closeMsgMenu(); };
      document.addEventListener('pointerdown', onDocDown, true);
      body.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll);
      document.addEventListener('keydown', onKey, true);
      msgMenuCleanup = () => {
        document.removeEventListener('pointerdown', onDocDown, true);
        body.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onScroll);
        document.removeEventListener('keydown', onKey, true);
      };
    }

    async function openMsgMenu(mid, lineEl) {
      const row = await VP.db.get('offlineMessages', mid);
      if (!row) return;
      showMsgMenu(lineEl, row);
    }

    async function regenerateMessage(msg) {
      if (busy) { VP.toast('正在生成中，请稍候'); return; }
      chat = (await getChat(chat.id)) || chat;
      if (!chat.chatApiSchemeId) {
        VP.alert({
          title: '未选择对话 API',
          html: '请先在「线下邂逅设置」中选择一套对话 API，再重新生成。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
      if (!scheme) {
        VP.alert({
          title: '对话 API 不可用',
          html: '当前选择的对话 API 已失效或被停用，请重新选择。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      busy = true;
      const typing = appendTyping('正在重新生成…', true);
      try {
        const history = await listMessages(chat.id);
        const idx = history.findIndex(m => m && m.id === msg.id);
        if (idx < 0) { VP.toast('这条消息已被删除', true); return; }
        /* 只用这条消息之前的上下文重新生成；本条及之后的内容都不参与 */
        const context = history.slice(0, idx);
        const imgScheme = (chat.autoImage !== false && chat.imageApiSchemeId)
          ? await resolveScheme(chat.imageApiSchemeId, 'image')
          : null;
        const scanText = context.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n');
        const systemPrompt = await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, chat.replyLength);
        const res = await callChatApi(context, systemPrompt, scheme);
        if (res && res.aborted) return;
        if (!res || !res.ok) { VP.toast('重新生成失败，请检查对话 API 设置', true); return; }
        /* 标记行剥离后只替换正文，不新增消息、不触发额外生图 / 名片流程 */
        let content = String(res.content || '').trim();
        if (imgScheme) content = parseImageMarker(content).text;
        if (isProspect) content = parseCardMarker(content).text;
        if (!content) { VP.toast('生成内容为空，请重试', true); return; }
        const fresh = await VP.db.get('offlineMessages', msg.id);
        if (!fresh) { VP.toast('这条消息已被删除', true); return; }
        fresh.text = content;              // 覆盖原文；id / createdAt 等原字段保持不变
        await VP.db.put('offlineMessages', fresh);
        const el = findMsgEl(msg.id);
        const textEl = el && el.querySelector('.msg-text');
        if (textEl) textEl.textContent = content;
        if (history[history.length - 1].id === msg.id) await refreshLastPreview();
      } catch (e) {
        VP.toast('重新生成失败：' + ((e && e.message) || '未知错误'), true);
      } finally {
        typing.remove();
        busy = false;
        scrollBottom();
      }
    }

    function openMsgEditor(msg) {
      let ta = null;
      VP.alert({
        title: '编辑消息',
        html: '<textarea id="olMsgEdit" rows="6" style="width:100%;box-sizing:border-box;min-height:110px;padding:10px;border:1px solid var(--line);border-radius:10px;background:transparent;color:var(--ink);font-family:inherit;font-size:13.5px;line-height:1.6;resize:vertical"></textarea>',
        okText: '保存',
        onMount: (dlg) => {
          ta = dlg.querySelector('#olMsgEdit');
          if (!ta) return;
          ta.value = String(msg.text || '');
          try { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) { /* 忽略 */ }
        },
        /* 同步校验：空内容不关闭弹窗；保存动作异步执行 */
        onOk: () => {
          const v = String((ta && ta.value) || '').trim();
          if (!v) { VP.toast('内容不能为空'); return false; }
          saveEditedMessage(msg, v);
        }
      });
    }

    async function saveEditedMessage(msg, text) {
      try {
        const fresh = await VP.db.get('offlineMessages', msg.id);
        if (!fresh) { VP.toast('这条消息已被删除', true); return; }
        fresh.text = text;                 // 保留原时间戳，仅更新文本
        await VP.db.put('offlineMessages', fresh);
        const el = findMsgEl(msg.id);
        const textEl = el && el.querySelector('.msg-text');
        if (textEl) textEl.textContent = text;
        const all = await listMessages(chat.id);
        if (all.length && all[all.length - 1].id === msg.id) await refreshLastPreview();
        VP.toast('已保存修改');
      } catch (e) {
        VP.toast('保存失败：' + ((e && e.message) || '未知错误'), true);
      }
    }

    /* 单条存入记忆：直接把这条消息正文写进该角色长期记忆，不调用 AI 摘要、不改原始消息 */
    async function saveMsgToMemory(msg) {
      const text = String(msg.text || '').trim();
      if (!text) { VP.toast('这条消息没有可保存的文字', true); return; }
      if (!VP.store || !VP.store.addSummary) { VP.toast('记忆功能不可用', true); return; }
      try {
        await VP.store.addSummary(chat.aiRoleId, {
          text,
          /* 单条手动入库不带区间，避免影响按区间自动总结的游标 */
          fromMessageId: '',
          toMessageId: '',
          scene: '线下邂逅',
          manualEdited: false
        });
        VP.toast('已存入长期记忆');
      } catch (e) {
        VP.toast('存入记忆失败', true);
      }
    }

    function confirmDeleteMessage(msg) {
      VP.alert({
        title: '删除这条对话',
        html: '确认删除这条对话？',
        okText: '删除',
        onOk: () => { deleteMessage(msg); }
      });
    }

    async function deleteMessage(msg) {
      try {
        await VP.db.del('offlineMessages', msg.id);
        const el = findMsgEl(msg.id);
        if (el) el.remove();
        const all = await listMessages(chat.id);
        if (!all.length) body.innerHTML = '<div class="day">线下邂逅 · 初次见面</div>';
        await refreshLastPreview();
        VP.toast('已删除这条对话');
      } catch (e) {
        VP.toast('删除失败：' + ((e && e.message) || '未知错误'), true);
      }
    }

    /* 点击任意消息气泡（含图片）在该气泡旁唤起操作菜单 */
    body.addEventListener('click', (e) => {
      if (e.target.closest('#olMsgMenu')) return;
      const lineEl = e.target.closest('.mline[data-mid]');
      if (!lineEl) return;
      openMsgMenu(lineEl.getAttribute('data-mid'), lineEl);
    });

    /* 统一发起一次对话生成：用户回复与主动消息共用同一套参数（API / 历史 / 记忆 / 字数档位） */
    async function callChatApi(history, systemPrompt, scheme) {
      const msgs = [{ role: 'system', content: systemPrompt }]
        .concat(history.slice(-MAX_HISTORY).map(m => ({
          role: m.role === 'ai' ? 'assistant' : 'user',
          content: m.text || (m.imageUrl ? '[图片]' : '')
        })).filter(m => m.content));
      return VP.ai.callChat({
        scheme,
        schemeId: scheme.id,
        schemeName: scheme.schemeName,
        messages: msgs,
        aiRoleId: chat.aiRoleId || role.id,
        aiName: roleName,
        silentFail: true
      });
    }

    /* 统一处理一条 AI 原文：标记解析 → 落库 → 渲染 → 记忆 → 生图 → 名片
       opts.userText   用户本轮输入（主动消息不传）
       opts.proactive  是否主动消息（只影响写入记忆时的措辞） */
    async function applyAiContent(rawContent, imgScheme, opts) {
      opts = opts || {};
      let content = String(rawContent || '').trim();
      let scene = '';
      if (imgScheme) {
        const parsed = parseImageMarker(content);
        content = parsed.text;
        scene = parsed.scene;
      }
      /* 初识态才解析角色主动递名片标记；标记行始终从正文剥离，不展示给用户 */
      let cardInvite = '';
      if (isProspect) {
        const parsedCard = parseCardMarker(content);
        content = parsedCard.text;
        cardInvite = parsedCard.invite;
      }
      if (content) {
        const aiMsg = await addMessage(chat.id, 'ai', content);
        appendLine(aiMsg);
        /* 跨模块记忆：线下交互摘要写进该 Chat 自己的长期记忆（临时对象 / 路人不写） */
        if (!isProspect) {
          try {
            const mine = String(content).replace(/\s+/g, ' ').slice(0, 80);
            await VP.store.recordMemoryEvent(chat.aiRoleId || role.id, 'offline',
              opts.proactive
                ? `我主动开口：${mine}`
                : (opts.nudge
                  ? `我补充回应：${mine}`
                  : `用户：${String(opts.userText || '').replace(/\s+/g, ' ').slice(0, 50)}｜我：${mine}`));
          } catch (e) { /* 记忆写入失败不影响对话 */ }
        }
      }
      if (scene && imgScheme) {
        const loading = appendTyping('正在生成线下照片…', true);
        const imgRes = await VP.ai.callImage({
          scheme: imgScheme,
          schemeId: imgScheme.id,
          schemeName: imgScheme.schemeName,
          prompt: IMAGE_SCENE_PREFIX + scene,
          aiRoleId: chat.aiRoleId || role.id,
          chatId: chat.aiRoleId || role.id,
          aiName: roleName,
          withRef: true
        });
        loading.remove();
        if (imgRes && imgRes.ok && imgRes.imageBase64) {
          const im = await addMessage(chat.id, 'ai', '[图片]', imgRes.imageBase64);
          appendLine(im);
          /* 相册归档：线下邂逅生图（sceneType:'offline'），失败不影响对话 */
          try {
            await VP.store.addAlbumImage(chat.aiRoleId || role.id, imgRes.imageBase64,
              scene || '线下邂逅照片', 'chat', 'offline');
          } catch (e) { /* 归档失败忽略 */ }
        } else {
          /* 失败兜底：保留角色原文 IMAGE 标记，避免场景描述凭空消失 */
          const fb = await addMessage(chat.id, 'ai', 'IMAGE: ' + scene);
          appendLine(fb);
          VP.toast('生图失败，已保留场景描述', true);
        }
        if (imgRes && imgRes.refError) VP.toast(imgRes.refError, true);
      }
      /* Chat 主动推名片：初识态 + 本会话未推过 + 概率命中才弹窗，避免刷屏 */
      if (cardInvite && isProspect) {
        const fresh = (await getChat(chat.id)) || chat;
        if (!fresh.cardAiDone && Math.random() < CARD_INVITE_RATE) {
          fresh.cardAiDone = true;
          fresh.updatedAt = VP.now();
          await VP.db.put('offlineChats', fresh);
          chat = fresh;
          logCardPush(fresh, 'role', 'chat2user', cardInvite);
          setTimeout(() => askCardFromRole(role, chat, cardInvite), 260);
        }
      }
    }

    async function doSend() {
      if (busy) return;
      const txt = input.value.trim();
      if (!txt) return;

      /* 每轮发送时重新读会话记录：设置页中途修改 → 下一轮生效 */
      chat = (await getChat(chat.id)) || chat;
      if (!chat.chatApiSchemeId) {
        VP.alert({
          title: '未选择对话 API',
          html: '请先在「线下邂逅设置」中选择一套对话 API，再发送消息。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
      if (!scheme) {
        VP.alert({
          title: '对话 API 不可用',
          html: '当前选择的对话 API 已失效或被停用，请重新选择。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      const imgScheme = (chat.autoImage !== false && chat.imageApiSchemeId)
        ? await resolveScheme(chat.imageApiSchemeId, 'image')
        : null;

      busy = true;
      input.value = '';
      sendBtn.disabled = false;

      const userMsg = await addMessage(chat.id, 'user', txt);
      appendLine(userMsg);
      const typing = appendTyping('对方正在输入…');

      try {
        const history = await listMessages(chat.id);
        /* 世界书触发词：最近几条对话 + 本轮用户输入（与线上 flow.js 判定口径一致） */
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n') + '\n' + txt;
        const systemPrompt = await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, chat.replyLength);
        const res = await callChatApi(history, systemPrompt, scheme);
        typing.remove();

        if (res && res.aborted) return;
        if (!res || !res.ok) {
          VP.toast('回复失败，请检查对话 API 设置', true);
          return;
        }
        await applyAiContent(res.content, imgScheme, { userText: txt });
      } catch (e) {
        console.warn('[线下邂逅] 发送失败', e);
        typing.remove();
        VP.toast('发送失败：' + (e.message || '未知错误'), true);
      } finally {
        busy = false;
        scrollBottom();
      }
    }

    sendBtn.onclick = doSend;

    /* ---------- 让TA回复：不新增用户消息，基于当前上下文手动唤起一次应答 ----------
       与「Chat 主动发消息」独立：不看沉默时长、不限制末尾 AI 条数；
       即使邂逅已标记结束，也仍然可用（结束后只是不再主动发消息）。 */
    async function doNudgeReply() {
      if (busy) { VP.toast('正在生成中，请稍候'); return; }
      chat = (await getChat(chat.id)) || chat;
      if (!chat.chatApiSchemeId) {
        VP.alert({
          title: '未选择对话 API',
          html: '请先在「线下邂逅设置」中选择一套对话 API，再让 TA 回复。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
      if (!scheme) {
        VP.alert({
          title: '对话 API 不可用',
          html: '当前选择的对话 API 已失效或被停用，请重新选择。',
          okText: '去选择',
          onOk: goSelectApi
        });
        return;
      }
      const imgScheme = (chat.autoImage !== false && chat.imageApiSchemeId)
        ? await resolveScheme(chat.imageApiSchemeId, 'image')
        : null;
      const history = await listMessages(chat.id);
      if (!history.length) { VP.toast('还没有对话，先说一句吧', true); return; }

      busy = true;
      nudgeBtn.disabled = true;
      const typing = appendTyping('对方正在输入…');
      try {
        /* 世界书触发词与本场上下文：与正常发送口径一致 */
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n');
        const systemPrompt = await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, chat.replyLength);
        const res = await callChatApi(history, systemPrompt, scheme);
        typing.remove();
        if (res && res.aborted) return;
        if (!res || !res.ok) { VP.toast('生成失败，请检查对话 API 设置', true); return; }
        /* 与正常回复共用同一落库 / 渲染 / 记忆 / 生图流程 */
        await applyAiContent(res.content, imgScheme, { nudge: true });
      } catch (e) {
        console.warn('[线下邂逅] 让TA回复失败', e);
        typing.remove();
        VP.toast('生成失败：' + (e.message || '未知错误'), true);
      } finally {
        busy = false;
        nudgeBtn.disabled = false;
        scrollBottom();
      }
    }

    nudgeBtn.onclick = doNudgeReply;

    /* ---------- Chat 主动发消息 ----------
       只在本次邂逅页打开期间调度，切页 / 重绘由 viewLife 自动清掉定时器；
       每次检查都重新读会话配置，设置页开启后无需重进即可生效。
       触发条件见文件头部常量注释：仍在进行中 + 超过间隔未回复 + 每轮最多补一条。 */
    const pageOpenAt = Date.now();
    async function maybePushProactive() {
      if (busy) return;
      if (document.visibilityState === 'hidden') return;
      if (input.value.trim()) return;               // 用户正在输入，不打断
      if (Date.now() - pageOpenAt < AUTO_MSG_TICK) return;
      const fresh = (await getChat(chat.id)) || chat;
      chat = fresh;
      /* 邂逅事件已归档 / 已结束：不再主动发消息 */
      if (fresh.archived === true || fresh.eventEnded === true) return;
      if (fresh.autoMsg !== true) return;
      if (!fresh.chatApiSchemeId) return;
      const history = await listMessages(chat.id);
      if (!history.length) return;
      if (!history.some(m => m.role === 'user')) return;   // 至少有过一轮用户发言
      const last = history[history.length - 1];
      if (!last || last.role !== 'ai') return;             // 用户刚说完，先等正常回复
      /* 末尾连续 AI 消息 ≥ 2：本轮已经主动补过，等用户再次开口再说，避免无限连发 */
      let tail = 0;
      for (let i = history.length - 1; i >= 0 && history[i].role === 'ai'; i--) tail++;
      if (tail !== 1) return;
      if (Date.now() - Number(last.createdAt || 0) < normalizeAutoGap(fresh.autoMsgGap) * 1000) return;
      const scheme = await resolveScheme(fresh.chatApiSchemeId, 'chat');
      if (!scheme) return;

      busy = true;
      const typing = appendTyping('对方正在输入…');
      try {
        const imgScheme = (fresh.autoImage !== false && fresh.imageApiSchemeId)
          ? await resolveScheme(fresh.imageApiSchemeId, 'image')
          : null;
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n');
        const systemPrompt = (await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, fresh.replyLength))
          + '\n' + PROACTIVE_PROMPT;
        const res = await callChatApi(history, systemPrompt, scheme);
        typing.remove();
        if (!res || res.aborted || !res.ok) return;
        /* 与用户手动发送共用同一条消息流：写入 offlineMessages 后立即追加渲染 */
        await applyAiContent(res.content, imgScheme, { proactive: true });
      } catch (e) {
        typing.remove();
        console.warn('[线下邂逅] 主动消息生成失败', e);
      } finally {
        busy = false;
        scrollBottom();
      }
    }
    if (VP.viewLife && VP.viewLife.interval) {
      VP.viewLife.interval(view, () => { maybePushProactive().catch(() => { }); }, AUTO_MSG_TICK);
    }
    /* 礼物面板：独立开关，仅作用于本页；面板内点选礼物即扣金币并追加礼物气泡 */
    giftBtn.onclick = (e) => {
      e.stopPropagation();
      setGiftOpen(!giftOpen);
    };
    giftPanel.onclick = (e) => e.stopPropagation();
    giftGrid.onclick = (e) => {
      const item = e.target.closest('.ol-gift-item');
      if (item) giveGift(item.dataset.gift);
    };
    /* 刷新：重新读取并渲染礼物列表，自定义礼物不会被清空 */
    view.querySelector('#olGiftRefresh').onclick = () => {
      renderGiftGrid();
      VP.toast('礼物列表已刷新');
    };
    view.querySelector('#olGiftAdd').onclick = () => openAddGift();
    view.querySelector('#olGiftClose').onclick = () => setGiftOpen(false);
    /* 点页面空白处收起面板 */
    view.addEventListener('click', () => {
      if (giftOpen) setGiftOpen(false);
    });
    if (isProspect) {
      const cardEntry = view.querySelector('#olCardEntry');
      if (cardEntry) cardEntry.onclick = () => openCardExchange(role, chat);
    }
    scrollBottom();
    /* 打开 / 切换邂逅会话后定位到最新聊天记录（挂载完成后执行） */
    autoScrollOnOpen();
    return view;
  }
  VP.registerView('offlineChat', renderOfflineChat);

  /* ================================================================
     页面3：线下邂逅设置（独立页面）
     ================================================================ */
  async function renderOfflineSettings(params) {
    const p = params || {};
    const cfg = await getConfig();
    let chat = p.chatId ? await getChat(p.chatId) : null;
    let schemes = [];
    try { schemes = await VP.store.listSchemes(); } catch (e) { schemes = []; }
    const chatSchemes = schemes.filter(s => s.schemeType === 'chat' && s.status === 'active');
    const imgSchemes = schemes.filter(s => s.schemeType === 'image' && s.status === 'active');

    const gbg = normalizeBg(cfg.globalBackground) || { type: 'color', value: '', opacity: 100 };
    const sbg = chat ? normalizeBg(chat.sessionBackground) : null;
    const autoOn = chat ? chat.autoImage !== false : cfg.autoImage !== false;
    const chatApiId = chat ? chat.chatApiSchemeId : cfg.chatApiSchemeId;
    const imgApiId = chat ? chat.imageApiSchemeId : cfg.imageApiSchemeId;
    const sessOpacity = sbg ? sbg.opacity : gbg.opacity;

    const view = VP.h('view');
    view.innerHTML = `
      ${NAV('线下邂逅设置')}
      <div class="body">
        <div class="ol-card">
          <div class="ol-h">全局对话背景设置</div>
          <div class="ol-seg" id="olBgType">
            <button type="button" class="${gbg.type === 'color' ? 'on' : ''}" data-bgt="color">纯色</button>
            <button type="button" class="${gbg.type === 'image' ? 'on' : ''}" data-bgt="image">上传图片</button>
          </div>
          <div class="ol-row">
            <span>当前背景</span>
            <span style="display:flex;align-items:center;gap:8px">
              <span class="ol-swab" id="olSwab"></span>
              <button class="ol-mini" id="olBgChange" type="button">更换背景</button>
            </span>
          </div>
          <div class="ol-row">
            <span>透明度</span>
            <span style="display:flex;align-items:center;gap:8px;flex:1;max-width:170px">
              <input type="range" id="olOpacity" min="0" max="100" value="${gbg.opacity}" style="flex:1">
              <span id="olOpacityVal" style="font-size:12px;color:var(--ink-3);width:34px;text-align:right">${gbg.opacity}%</span>
            </span>
          </div>
          <div class="ol-note">单场对话单独设置背景优先级更高。</div>
        </div>

        ${chat ? `
        <div class="ol-card">
          <div class="ol-h">本场对话背景</div>
          <div class="ol-seg" id="olSessType">
            <button type="button" class="${!sbg ? 'on' : ''}" data-sbt="inherit">跟随全局</button>
            <button type="button" class="${sbg && sbg.type === 'color' ? 'on' : ''}" data-sbt="color">纯色</button>
            <button type="button" class="${sbg && sbg.type === 'image' ? 'on' : ''}" data-sbt="image">上传图片</button>
          </div>
          <div class="ol-row">
            <span>当前背景</span>
            <span style="display:flex;align-items:center;gap:8px">
              <span class="ol-swab" id="olSessSwab"></span>
              <button class="ol-mini" id="olSessChange" type="button">更换背景</button>
            </span>
          </div>
          <div class="ol-row">
            <span>透明度</span>
            <span style="display:flex;align-items:center;gap:8px;flex:1;max-width:170px">
              <input type="range" id="olSessOpacity" min="0" max="100" value="${sessOpacity}" style="flex:1">
              <span id="olSessOpacityVal" style="font-size:12px;color:var(--ink-3);width:34px;text-align:right">${sessOpacity}%</span>
            </span>
          </div>
          <div class="ol-note">本场背景优先级高于全局背景。</div>
        </div>` : ''}

        <div class="ol-card">
          <div class="ol-h">对话 API 选择</div>
          <div class="ol-row ol-select" id="olChatApi">
            <span class="ol-ph">${esc(schemeLabel(chatApiId, chatSchemes, schemes))}</span><span class="ol-arrow">›</span>
          </div>
          <div class="ol-note">调用主界面已配置的多套对话 API，修改后下一轮对话生效。</div>
        </div>

        ${chat ? `
        <div class="ol-card">
          <div class="ol-h">Chat 回复字数</div>
          <div class="ol-seg" id="olReplyLen">
            <button type="button" class="${normalizeReplyLength(chat.replyLength) === 'short' ? 'on' : ''}" data-rl="short">简短</button>
            <button type="button" class="${normalizeReplyLength(chat.replyLength) === 'medium' ? 'on' : ''}" data-rl="medium">适中</button>
            <button type="button" class="${normalizeReplyLength(chat.replyLength) === 'long' ? 'on' : ''}" data-rl="long">较长</button>
          </div>
          <div class="ol-note">简短 1~2 句 · 适中 3~5 句 · 较长 6~10 句。仅对本场邂逅生效，下一轮回复开始生效。</div>
        </div>

        <div class="ol-card">
          <div class="ol-row" style="border-top:0">
            <div class="grow">
              <div class="t">Chat 主动发消息</div>
              <div class="s" style="font-size:11.5px;color:var(--ink-3);margin-top:3px;line-height:1.5">你一段时间没回复时，Chat 会主动发来一条消息</div>
            </div>
            <button class="switch${chat.autoMsg ? ' on' : ''}" id="olAutoMsg" type="button"${chat.eventEnded ? ' disabled' : ''}></button>
          </div>
          <div class="ol-seg" id="olAutoGap" style="margin-top:10px">
            <button type="button" class="${normalizeAutoGap(chat.autoMsgGap) === 60 ? 'on' : ''}" data-gap="60"${chat.eventEnded ? ' disabled' : ''}>1分钟</button>
            <button type="button" class="${normalizeAutoGap(chat.autoMsgGap) === 180 ? 'on' : ''}" data-gap="180"${chat.eventEnded ? ' disabled' : ''}>3分钟</button>
            <button type="button" class="${normalizeAutoGap(chat.autoMsgGap) === 300 ? 'on' : ''}" data-gap="300"${chat.eventEnded ? ' disabled' : ''}>5分钟</button>
            <button type="button" class="${normalizeAutoGap(chat.autoMsgGap) === 600 ? 'on' : ''}" data-gap="600"${chat.eventEnded ? ' disabled' : ''}>10分钟</button>
          </div>
          <div class="ol-note">触发条件：仅在本场邂逅页停留时计时，你超过所选时间未回复，Chat 才会主动补一条；你每说一句最多主动一次，不会无限连发。${chat.eventEnded ? '本次邂逅已结束，主动消息已停用。' : '邂逅事件结束后不再触发。'}</div>
        </div>

        <div class="ol-card">
          <div class="ol-row" style="border-top:0">
            <div class="grow">
              <div class="t">自动总结记忆</div>
              <div class="s" style="font-size:11.5px;color:var(--ink-3);margin-top:3px;line-height:1.5">本场新增消息累计达到设定条数后，自动生成摘要存入该角色长期记忆</div>
            </div>
            <button class="switch${chat.autoMem ? ' on' : ''}" id="olAutoMem" type="button"${chat.eventEnded ? ' disabled' : ''}></button>
          </div>
          <div class="ol-row">
            <span>触发条数</span>
            <span style="display:flex;align-items:center;gap:8px">
              <input id="olAutoMemEvery" type="number" min="1" max="200" inputmode="numeric" value="${chat.autoMemEvery}"
                style="width:64px;text-align:center;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:transparent;color:var(--ink);font:inherit;font-size:13px">
              <span style="font-size:12px;color:var(--ink-3)">条</span>
            </span>
          </div>
          <div class="ol-note">只统计开启之后新增的 User 与 Chat 消息；达标总结后计数清零、重新累计，原始消息不改。本场已累计 ${chat.autoMemPending} / ${chat.autoMemEvery} 条。${chat.eventEnded ? '本次邂逅已结束，自动总结已停用。' : ''}</div>
        </div>` : ''}

        <div class="ol-card">
          <div class="ol-h">生图 API 选择</div>
          <div class="ol-row ol-select" id="olImageApi">
            <span class="ol-ph">${esc(schemeLabel(imgApiId, imgSchemes, schemes))}</span><span class="ol-arrow">›</span>
          </div>
          <div class="ol-note">调用主界面已配置的多套生图 API，修改后下一轮对话生效。</div>
        </div>

        <div class="ol-card">
          <div class="ol-row" style="border-top:0">
            <div class="grow">
              <div class="t">线下 AI 自动生图</div>
              <div class="s" style="font-size:11.5px;color:var(--ink-3);margin-top:3px;line-height:1.5">生图内容围绕用户与角色线下二人共同经历互动分享</div>
            </div>
            <button class="switch${autoOn ? ' on' : ''}" id="olAutoImage" type="button"></button>
          </div>
          <div class="ol-note">参考图配置与线上共用。</div>
        </div>

        <div class="ol-card">
          <div class="ol-h">结束本次邂逅事件</div>
          <div class="ol-note" style="margin-top:0">${chat && chat.eventEnded
            ? '本次邂逅已结束，不再触发 Chat 主动发消息；聊天记录完整保留，仍可继续手动对话。'
            : '结束后本次邂逅不再触发 Chat 主动发消息；聊天记录会完整保留，仍可继续手动对话。'}</div>
          <button class="ol-reset" id="olEndEvent" type="button"${!chat || chat.eventEnded ? ' disabled' : ''}>${chat && chat.eventEnded ? '本次邂逅已结束' : '结束本次邂逅事件'}</button>
        </div>

        <div class="ol-card">
          <div class="ol-h">重置本次邂逅对话</div>
          <div class="ol-note" style="margin-top:0">清空本次线下邂逅的消息记录，不影响角色资料与线上会话。</div>
          <button class="ol-reset" id="olReset" type="button"${chat ? '' : ' disabled'}>重置本次邂逅对话</button>
        </div>
      </div>`;

    view.querySelector('[data-back]').onclick = () => VP.back();

    /* ---------- 全局背景 ---------- */
    const gState = { type: gbg.type, value: gbg.value || '', opacity: gbg.opacity };
    const swab = view.querySelector('#olSwab');
    const paintSwab = (el, bg) => {
      if (!el) return;
      const b = normalizeBg(bg);
      if (!b) { el.style.background = ''; }
      else if (b.type === 'image') { el.style.background = `url("${b.value}") center/cover no-repeat`; }
      else { el.style.background = b.value; }
    };
    paintSwab(swab, gState);

    const saveGlobalBg = async () => {
      const next = { type: gState.type, value: gState.value, opacity: gState.opacity };
      await saveConfig({ globalBackground: next });
      if (chat) {
        chat.globalBackground = next;
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
      }
      paintSwab(swab, next);
    };

    view.querySelectorAll('#olBgType button').forEach(btn => {
      btn.onclick = async () => {
        gState.type = btn.dataset.bgt;
        view.querySelectorAll('#olBgType button').forEach(b => b.classList.toggle('on', b === btn));
        if (gState.type === 'color' && !gState.value) gState.value = DEFAULT_BG_COLOR;
        await saveGlobalBg();
        if (gState.type === 'image' && !gState.value) {
          pickBgImage(async v => { gState.value = v; await saveGlobalBg(); });
        }
      };
    });
    view.querySelector('#olBgChange').onclick = () => {
      if (gState.type === 'image') {
        pickBgImage(async v => { gState.value = v; await saveGlobalBg(); });
      } else {
        pickColor(gState.value, async v => { gState.value = v; await saveGlobalBg(); });
      }
    };
    const gOp = view.querySelector('#olOpacity');
    const gOpVal = view.querySelector('#olOpacityVal');
    gOp.oninput = () => {
      gState.opacity = Number(gOp.value);
      gOpVal.textContent = gOp.value + '%';
    };
    gOp.onchange = () => { saveGlobalBg(); };

    /* ---------- 本场背景（仅对话页进入时存在） ---------- */
    if (chat) {
      let sState = sbg ? { type: sbg.type, value: sbg.value, opacity: sbg.opacity } : null;
      const sSwab = view.querySelector('#olSessSwab');
      const sChange = view.querySelector('#olSessChange');
      const sOp = view.querySelector('#olSessOpacity');
      const sOpVal = view.querySelector('#olSessOpacityVal');

      const paintSess = () => paintSwab(sSwab, sState || gState);
      paintSess();

      const saveSession = async () => {
        chat.sessionBackground = sState ? { type: sState.type, value: sState.value, opacity: sState.opacity } : null;
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
        paintSess();
      };

      view.querySelectorAll('#olSessType button').forEach(btn => {
        btn.onclick = async () => {
          const t = btn.dataset.sbt;
          view.querySelectorAll('#olSessType button').forEach(b => b.classList.toggle('on', b === btn));
          if (t === 'inherit') {
            sState = null;
          } else {
            const keepValue = sState && sState.type === t ? sState.value : (t === 'color' ? DEFAULT_BG_COLOR : '');
            sState = { type: t, value: keepValue, opacity: (sState && sState.opacity) || 100 };
          }
          sOp.disabled = !sState;
          sChange.disabled = !sState;
          await saveSession();
          if (sState && sState.type === 'image' && !sState.value) {
            pickBgImage(async v => { sState.value = v; await saveSession(); });
          }
        };
      });
      sChange.onclick = () => {
        if (!sState) return;
        if (sState.type === 'image') {
          pickBgImage(async v => { sState.value = v; await saveSession(); });
        } else {
          pickColor(sState.value, async v => { sState.value = v; await saveSession(); });
        }
      };
      sOp.oninput = () => {
        if (!sState) return;
        sState.opacity = Number(sOp.value);
        sOpVal.textContent = sOp.value + '%';
      };
      sOp.onchange = () => { if (sState) saveSession(); };
      sOp.disabled = !sState;
      sChange.disabled = !sState;
    }

    /* ---------- 对话 / 生图 API 选择 ---------- */
    const chatApiRow = view.querySelector('#olChatApi');
    const imgApiRow = view.querySelector('#olImageApi');

    const pickScheme = (type, activeList, currentId, apply) => {
      VP.pick({
        title: type === 'chat' ? '选择对话 API' : '选择生图 API',
        value: currentId || '',
        options: [{ value: '', label: '未选择' }].concat(activeList.map(s => ({
          value: s.id,
          label: s.schemeName || s.modelName || '未命名方案'
        }))),
        onPick: (v) => { apply(v); }
      });
    };

    chatApiRow.onclick = () => {
      const cur = chat ? chat.chatApiSchemeId : cfg.chatApiSchemeId;
      pickScheme('chat', chatSchemes, cur, async (v) => {
        if (chat) {
          chat.chatApiSchemeId = v;
          chat.updatedAt = VP.now();
          await VP.db.put('offlineChats', chat);
        }
        await saveConfig({ chatApiSchemeId: v });
        chatApiRow.querySelector('.ol-ph').textContent = schemeLabel(v, chatSchemes, schemes);
        VP.toast(v ? '对话 API 已选择（下一轮生效）' : '已取消对话 API 选择');
      });
    };
    imgApiRow.onclick = () => {
      const cur = chat ? chat.imageApiSchemeId : cfg.imageApiSchemeId;
      pickScheme('image', imgSchemes, cur, async (v) => {
        if (chat) {
          chat.imageApiSchemeId = v;
          chat.updatedAt = VP.now();
          await VP.db.put('offlineChats', chat);
        }
        await saveConfig({ imageApiSchemeId: v });
        imgApiRow.querySelector('.ol-ph').textContent = schemeLabel(v, imgSchemes, schemes);
        VP.toast(v ? '生图 API 已选择（下一轮生效）' : '已取消生图 API 选择');
      });
    };

    /* ---------- 自动生图开关 ---------- */
    const aiSw = view.querySelector('#olAutoImage');
    aiSw.onclick = async () => {
      const on = aiSw.classList.toggle('on');
      if (chat) {
        chat.autoImage = on;
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
      }
      await saveConfig({ autoImage: on });
      VP.toast(on ? '已开启线下 AI 自动生图' : '已关闭线下 AI 自动生图');
    };

    /* ---------- Chat 回复字数（按邂逅会话独立保存，互不干扰） ---------- */
    const replySeg = view.querySelector('#olReplyLen');
    if (replySeg && chat) {
      const REPLY_LABEL = { short: '简短', medium: '适中', long: '较长' };
      replySeg.querySelectorAll('button').forEach((btn) => {
        btn.onclick = async () => {
          const v = normalizeReplyLength(btn.getAttribute('data-rl'));
          replySeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
          chat.replyLength = v;
          chat.updatedAt = VP.now();
          await VP.db.put('offlineChats', chat);
          VP.toast('回复字数已设为' + (REPLY_LABEL[v] || '适中'));
        };
      });
    }

    /* ---------- Chat 主动发消息（总开关 + 触发间隔，按邂逅会话独立保存） ---------- */
    const autoMsgSw = view.querySelector('#olAutoMsg');
    if (autoMsgSw && chat) {
      autoMsgSw.onclick = async () => {
        const on = autoMsgSw.classList.toggle('on');
        chat.autoMsg = on;
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
        VP.toast(on ? '已开启 Chat 主动发消息' : '已关闭 Chat 主动发消息');
      };
    }
    const autoGapSeg = view.querySelector('#olAutoGap');
    if (autoGapSeg && chat) {
      autoGapSeg.querySelectorAll('button').forEach((btn) => {
        btn.onclick = async () => {
          const v = normalizeAutoGap(btn.getAttribute('data-gap'));
          autoGapSeg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
          chat.autoMsgGap = v;
          chat.updatedAt = VP.now();
          await VP.db.put('offlineChats', chat);
          VP.toast('主动消息触发间隔已设为' + (v / 60) + '分钟');
        };
      });
    }

    /* ---------- 自动总结记忆（开关 + 触发条数，按邂逅会话独立保存） ---------- */
    const autoMemSw = view.querySelector('#olAutoMem');
    if (autoMemSw && chat) {
      autoMemSw.onclick = async () => {
        const on = autoMemSw.classList.toggle('on');
        chat.autoMem = on;
        if (on) {
          /* 开启时以当前最后一条消息为起点，开启之前的消息不补算 */
          const msgs = await listMessages(chat.id);
          const last = msgs[msgs.length - 1];
          chat.autoMemPending = 0;
          chat.autoMemCursor = last ? last.id : '';
        } else {
          chat.autoMemPending = 0;
        }
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
        VP.toast(on ? '已开启自动总结记忆' : '已关闭自动总结记忆');
      };
    }
    const autoMemInp = view.querySelector('#olAutoMemEvery');
    if (autoMemInp && chat) {
      autoMemInp.onchange = async () => {
        const v = normalizeAutoMemEvery(autoMemInp.value);
        autoMemInp.value = v;
        chat.autoMemEvery = v;
        chat.updatedAt = VP.now();
        await VP.db.put('offlineChats', chat);
        VP.toast('触发条数已更新为 ' + v);
      };
    }

    /* ---------- 结束本次邂逅事件（只作用于当前会话；状态持久化，聊天记录保留） ---------- */
    const endEventBtn = view.querySelector('#olEndEvent');
    if (endEventBtn && chat) {
      endEventBtn.onclick = () => {
        if (chat.eventEnded) return;
        VP.alert({
          title: '结束本次邂逅事件',
          html: '确认结束本次邂逅事件？结束后将不再触发 Chat 主动发消息。<br>聊天记录会完整保留，仍可继续手动对话。',
          okText: '结束邂逅',
          onOk: async () => {
            /* 与线上申请三选一「结束当前邂逅」共用同一套逻辑：
               标记结束 → 整段总结写入 aiMemories（scene=线下邂逅）→ 原始消息保留 */
            const item = await summarizeEncounter(chat.id);
            VP.toast(item ? '本次邂逅已结束，已生成邂逅总结记忆' : '本次邂逅已结束');
            VP.rerender();
          }
        });
      };
    }

    /* ---------- 重置本次邂逅 ---------- */
    view.querySelector('#olReset').onclick = () => {
      if (!chat) { VP.toast('当前没有可重置的邂逅'); return; }
      VP.confirmDanger('重置本次邂逅对话',
        '将清空本次邂逅的全部消息记录，角色资料与线上会话不受影响。确定继续？',
        async () => {
          await clearChatMessages(chat.id);
          chat.lastText = '';
          chat.updatedAt = VP.now();
          await VP.db.put('offlineChats', chat);
          VP.toast('本次邂逅已重置');
        });
    };

    return view;
  }
  VP.registerView('offlineSettings', renderOfflineSettings);

  /* ================================================================
     线下文游舞台（2026-12-22 定稿，按 design/offline-ui-v5.html 实现）
       offlineGuide          开场准备 3 步向导（立绘 / 场景 / 预览，可跳过）
       offlineStage          文游主舞台（全屏场景 + 立绘 + 对白卡 + 选项 + 自由行动）
       offlineStageSettings  文游设置（画面 / 剧情 / 素材 / 更多）
     数据：offlineConfig.stage（见文件顶部 defaultStage / normalizeStage）
     入口：enterChat() 读 stage.setupDone 分流；舞台内 ⚙ / 换装 / 换景 / 换参考图
           全部写回同一份配置并即时重绘；参考图与线上生图共用 chat_setting_{roleId}.refImage。
     ================================================================ */
  const OV_IC = (name, cls) => `<svg class="ov-icon${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#ovic-${name}"/></svg>`;
  const OV_FONT_PRESETS_NOTE = '内置旧书店 / 雨夜便利店两套默认场景，零素材可直接开演。';
  const OV_OPTIONS_PROMPT = '【文游选项】当叙事来到适合停顿、让用户决定下一步的地方时，在正文之后另起一行输出「OPTIONS: 选项一 | 选项二 | 选项三」（2~3 个，每条 6~18 字，是用户可以直接执行的动作或台词，不要编号、不要加引号或括号）；不需要选项时不要输出这一行，正文里也不要再重复这些选项。';
  const OV_OPENING_PROMPT = '【开场】演出刚开始，还没有任何对话。请以角色第一人称写一段自然的开场：交代此刻的场景氛围与你的动作神态，并说出第一句话或做出一个等待回应的动作。只演这一小段，把下一步交给用户。';
  const OV_CONTINUE_PROMPT = '【继续演出】用户轻触后，请你顺着刚才的情节自然继续演下去：推进一小步（一个新动作、一句新台词或环境变化），不要替用户行动或说话，也不要重复已经说过的内容。';
  const OV_ACT_SUGS = ['点点头，等对方继续说', '顺着刚才的话追问一句', '先沉默片刻，看看对方的反应'];

  /* ---------- 场景 / 立绘 片段 ---------- */
  function ovSceneInner(stage) {
    if (stage.scene === 'custom' && stage.customScene) {
      return `<img src="${esc(stage.customScene)}" alt="">`;
    }
    const sym = stage.scene === 'night' ? 'ovbg-night' : 'ovbg-book';
    return `<svg viewBox="0 0 375 772" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#${sym}"/></svg>`;
  }
  function ovSceneShort(stage) {
    if (stage.scene === 'night') return '雨夜便利店 · 雨夜';
    if (stage.scene === 'custom') return String(stage.customSceneName || '').trim() || '自定义场景';
    return '旧书店 · 傍晚';
  }
  function ovSceneLabel(stage) {
    if (stage.scene === 'night') return '雨夜便利店';
    if (stage.scene === 'custom') return String(stage.customSceneName || '').trim() || '自定义场景';
    return '旧书店';
  }
  function ovOwnImage(stage, roleId, key) {
    const m = stage && stage.outfitsByRole && stage.outfitsByRole[roleId];
    return m ? String(m[key] || '') : '';
  }
  function ovSetOutfitOwn(stage, roleId, key, img) {
    if (!stage.outfitsByRole || typeof stage.outfitsByRole !== 'object') stage.outfitsByRole = {};
    const m = stage.outfitsByRole[roleId] || (stage.outfitsByRole[roleId] = normalizeOutfitMap(null));
    m[key] = String(img || '');
  }
  function ovPreviewHtml(stage, roleId, key) {
    const img = stageOutfitImage(stage, roleId, key);
    if (img) return `<img src="${esc(img)}" alt="">`;
    return `<svg class="ov-of-${key}" viewBox="0 0 168 300" aria-hidden="true"><use href="#ovsp"/></svg>`;
  }
  function ovRefCount(stage, roleId) {
    const set = {};
    const r = roleRefImage(roleId); if (r) set[r] = 1;
    OUTFITS.forEach(o => { const v = ovOwnImage(stage, roleId, o.key); if (v) set[v] = 1; });
    return Object.keys(set).length;
  }
  function ovPutChatRef(roleId, img) {
    const cur = (VP.chatSetting && VP.chatSetting(roleId)) || {};
    const patch = { refImage: String(img || '') };
    if (img) patch.refEnabled = true;
    if (VP.saveChatSetting) VP.saveChatSetting(roleId, patch);
  }
  /* 当前角色是否已是线上正式好友（初识档案未转正前不在 aiRoles） */
  async function ovIsOnlineFriend(roleId) {
    if (!roleId || !VP.store || !VP.store.getRole) return null;
    try { return await VP.store.getRole(roleId); } catch (e) { return null; }
  }
  function ovStageParams(p, extra) {
    return Object.assign({
      chatId: p.chatId,
      roleId: p.roleId || '',
      roleName: p.roleName || '角色',
      from: p.from || 'home'
    }, extra || {});
  }
  function ovExitOnline(p) {
    (async () => {
      const real = await ovIsOnlineFriend(p.roleId);
      if (real && real.id) { VP.router.replaceTo('chats', 'chat', { roleId: real.id }); return; }
      VP.toast('初识角色还不是线上好友，先在舞台里「互推名片」吧');
    })();
  }

  /* ---------- 生成图片（上传/AI 共用；带 withRef 时角色形象类生图） ---------- */
  async function ovGenImage(chatObj, roleId, prompt, opts) {
    opts = opts || {};
    const cfg = await getConfig();
    const id = (chatObj && chatObj.imageApiSchemeId) || cfg.imageApiSchemeId || '';
    if (!id) return { ok: false, error: '还没有绑定生图 API，请在设置里选择一套' };
    const scheme = await resolveScheme(id, 'image');
    if (!scheme) return { ok: false, error: '生图 API 不可用，请检查方案配置' };
    try {
      const res = await VP.ai.callImage({
        scheme, schemeId: scheme.id, schemeName: scheme.schemeName,
        prompt, aiRoleId: roleId, chatId: roleId, aiName: '', withRef: opts.withRef === true
      });
      if (res && res.ok && res.imageBase64) return { ok: true, image: res.imageBase64, res };
      return { ok: false, error: '生成失败，请检查生图 API 设置' };
    } catch (e) {
      return { ok: false, error: '生成失败：' + ((e && e.message) || '未知错误') };
    }
  }
  function ovShrinkPicked(dataUrl, maxW, cb) {
    if (VP.shrinkImage) VP.shrinkImage(dataUrl, maxW, (out) => cb(out || dataUrl));
    else cb(dataUrl);
  }

  /* ---------- 选项标记解析：OPTIONS: A | B | C / [[OPTIONS: ...]] / 选项：...（支持后续编号行） ---------- */
  function parseStageOptions(text) {
    if (typeof text !== 'string') return { text: '', options: [] };
    const lines = text.split('\n');
    const out = [];
    let options = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(/^\s*(?:\[\[\s*)?(?:OPTIONS?|选项)\s*(?:[:：]|\]\])\s*(.*)$/i);
      if (!m) { out.push(line); continue; }
      let rest = String(m[1] || '').replace(/\]\]\s*$/, '').trim();
      const picked = [];
      if (rest) {
        rest.split(/\s*[|｜]\s*/).forEach(s => {
          const v = s.trim().replace(/^\[\[|\]\]$/g, '').replace(/^\d+[\.、)）]\s*/, '').trim();
          if (v) picked.push(v);
        });
      } else {
        /* 标记行后跟编号/项目符号列表 */
        for (let j = i + 1; j < lines.length && picked.length < 3; j++) {
          const lm = lines[j].match(/^\s*(?:\d+\s*[\.、)）]|[-•·*])\s*(.+?)\s*$/);
          if (!lm) break;
          const v = lm[1].replace(/^\[\[|\]\]$/g, '').trim();
          if (!v) break;
          picked.push(v);
          i = j;
        }
      }
      if (picked.length && !options.length) options = picked.slice(0, 3);
      else if (!picked.length) { /* 无法解析的标记行直接剥离，不展示给用户 */ }
    }
    return { text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(), options };
  }
  function ovStatusText(txt) {
    let s = String(txt || '').replace(/^\s*(?:IMAGE|CARD|OPTIONS?|选项)\s*[:：].*$/gim, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^[「“"']+/, '');
    if (!s) return '';
    const first = s.split(/[。！？!?…\n]/)[0] || s;
    const cut = first.length > 16 ? first.slice(0, 16) + '…' : first + (s.length > first.length ? '…' : '');
    return `「${cut}」`;
  }

  /* ---------- 覆盖层（抽屉）通用容器：挂到宿主 .view 上，点遮罩 / × 关闭 ---------- */
  function ovOpenSheet(host, opts, onMount) {
    opts = opts || {};
    const wrap = document.createElement('div');
    wrap.className = 'ov-ovlwrap';
    wrap.innerHTML = `<div class="ov-veil"></div><div class="ov-sheet${opts.cls ? ' ' + opts.cls : ''}"></div>`;
    host.appendChild(wrap);
    const veil = wrap.querySelector('.ov-veil');
    const sheet = wrap.querySelector('.ov-sheet');
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try { wrap.remove(); } catch (e) { }
      if (typeof opts.onClose === 'function') { try { opts.onClose(); } catch (e) { } }
    };
    veil.onclick = close;
    if (typeof onMount === 'function') {
      try { onMount(sheet, close, wrap); } catch (e) { console.warn('[线下舞台] 覆盖层挂载失败', e); close(); }
    }
    return { wrap, veil, sheet, close };
  }

  /* ---------- 换参考图选择器（舞台 / 向导 / 设置页共用） ----------
     opt: { role, roleId, stage, target:'ref'|服装key, chat, onDone(value, mode) } */
  function ovOpenRefPicker(host, opt) {
    const role = opt.role || {};
    const roleId = opt.roleId || role.id;
    const target = opt.target || 'ref';
    const isRef = target === 'ref';
    const o = isRef ? null : outfitOf(target);
    const stage = opt.stage;
    const curRef = roleRefImage(roleId);
    const curOwn = isRef ? '' : ovOwnImage(stage, roleId, target);
    const curVal = isRef ? curRef : (curOwn || curRef);
    const avatar = String(role.avatar || '');
    const presets = [];
    if (avatar) presets.push({ img: avatar, label: '头像' });
    if (curRef) presets.push({ img: curRef, label: '参考图' });
    const st = { mode: 'keep', pending: '', presetIdx: -1, gBusy: false, aiText: '' };
    ovOpenSheet(host, {}, (sheet, close) => {
      const paint = () => {
        let thumb = '';
        if (st.mode === 'keep') thumb = curVal;
        else if (st.mode !== 'keep') thumb = st.pending;
        const headSub = isRef ? '角色参考图 · 立绘形象参考' : (o.name + ' · 立绘形象参考');
        sheet.innerHTML = `<span class="ov-grab"></span>
          <div class="ov-shead">
            <div><h4>更换参考图</h4><p>${esc(headSub)}</p></div>
            <button class="ov-sclose" type="button" data-ovclose>${OV_IC('x')}</button>
          </div>
          <div class="ov-radios">
            <div class="ov-radio${st.mode === 'keep' ? ' is-on' : ''}">
              <button type="button" class="ov-rline" data-pickmode="keep">
                <span class="ov-rdot"></span><span class="ov-rlab">沿用当前图</span>
                ${curVal ? `<span class="ov-rthumb"><img src="${esc(curVal)}" alt=""></span>` : ''}
              </button>
              <div class="ov-rsub">${isRef ? '继续用这张，不改动' : (curOwn ? '改回沿用角色当前参考图' : '继续用当前参考图，不改动')}</div>
            </div>
            <div class="ov-radio${st.mode === 'upload' ? ' is-on' : ''}">
              <div class="ov-rline">
                <button type="button" class="ov-rline" style="flex:1;min-width:0" data-pickmode="upload">
                  <span class="ov-rdot"></span><span class="ov-rlab">上传图片</span>
                </button>
                <span class="ov-rright">
                  ${st.mode === 'upload' && st.pending ? `<span class="ov-rthumb"><img src="${esc(st.pending)}" alt=""></span>` : ''}
                  <button type="button" class="ov-mini" data-upload>${st.mode === 'upload' && st.pending ? '重选' : '上传'}</button>
                </span>
              </div>
            </div>
            <div class="ov-radio${st.mode === 'preset' ? ' is-on' : ''}">
              <button type="button" class="ov-rline" data-pickmode="preset">
                <span class="ov-rdot"></span><span class="ov-rlab">从预设选</span>
              </button>
              ${presets.length ? `<div class="ov-presets">${presets.map((pr, i) => `
                <button type="button" class="ov-pset${st.mode === 'preset' && st.presetIdx === i ? ' is-on' : ''}" data-preset="${i}">
                  <img src="${esc(pr.img)}" alt=""><span>${esc(pr.label)}</span>
                </button>`).join('')}</div>` : `<div class="ov-rsub">暂无可选预设，可直接上传或让 AI 生成。</div>`}
            </div>
            <div class="ov-radio${st.mode === 'ai' ? ' is-on' : ''}">
              <button type="button" class="ov-rline" data-pickmode="ai">
                <span class="ov-rdot"></span><span class="ov-rlab">让 AI 生成</span>
              </button>
              <div class="ov-rgen">
                <textarea class="ov-rta" id="ovRefPrompt" maxlength="200" placeholder="描述你想要的形象，如：白衬衫、齐肩短发、温柔安静">${esc(st.aiText)}</textarea>
                <button type="button" class="ov-ok-btn" id="ovRefGen"${st.gBusy ? ' disabled' : ''}>${st.gBusy ? '生成中…' : '生成'}</button>
              </div>
              ${st.mode === 'ai' && st.pending ? `<div class="ov-presets"><span class="ov-pset is-on" style="width:56px"><img src="${esc(st.pending)}" alt=""><span>生成结果</span></span></div>` : ''}
            </div>
          </div>
          <button type="button" class="ov-cta" id="ovRefOk">确定</button>
          <p class="ov-snote">${isRef
            ? '参考图与线上生图共用同一份；换过后立绘与生图都会同步。'
            : '单独换过的服装会用它自己的参考图；没单独换过的服装继续沿用角色当前参考图。'}</p>`;
        bind();
      };
      const doUpload = () => {
        VP.pickImageFile((f, dataUrl) => {
          if (!dataUrl) return;
          ovShrinkPicked(dataUrl, 512, (out) => {
            if (!sheet.isConnected) return;
            st.pending = out;
            st.mode = 'upload';
            st.presetIdx = -1;
            paint();
          });
        });
      };
      const doGen = async () => {
        if (st.gBusy) return;
        const desc = String(st.aiText || '').trim();
        if (!desc) { VP.toast('先写一句你想要的形象描述', true); return; }
        st.gBusy = true;
        paint();
        const r = await ovGenImage(opt.chat, roleId, '角色立绘参考图：' + desc, { withRef: true });
        st.gBusy = false;
        if (!sheet.isConnected) return;
        if (r.ok) { st.pending = r.image; st.mode = 'ai'; st.presetIdx = -1; paint(); }
        else { VP.toast(r.error || '生成失败', true); paint(); }
      };
      const doOk = () => {
        let value;
        if (st.mode === 'keep') {
          if (isRef) { close(); return; }
          value = '';
        } else {
          if (!st.pending) { VP.toast(st.mode === 'ai' ? '先生成一张，或选其他方式' : '请先选择一张图片', true); return; }
          value = st.pending;
        }
        try {
          if (isRef) ovPutChatRef(roleId, value);
          else ovSetOutfitOwn(stage, roleId, target, value);
        } catch (e) { console.warn('[线下舞台] 保存参考图失败', e); }
        if (typeof opt.onDone === 'function') opt.onDone(value, st.mode);
        close();
      };
      const bind = () => {
        sheet.querySelectorAll('[data-ovclose]').forEach(b => { b.onclick = close; });
        sheet.querySelectorAll('[data-pickmode]').forEach(b => {
          b.onclick = (e) => {
            e.preventDefault();
            const m = b.dataset.pickmode;
            if (m === 'upload') { doUpload(); return; }
            if (m === 'keep') { st.mode = 'keep'; paint(); return; }
            if (m === 'preset') { if (!presets.length) { VP.toast('暂无可选预设，可直接上传或让 AI 生成'); return; } st.mode = 'preset'; paint(); return; }
            if (m === 'ai') { st.mode = 'ai'; paint(); }
          };
        });
        sheet.querySelectorAll('[data-upload]').forEach(b => { b.onclick = (e) => { e.stopPropagation(); doUpload(); }; });
        sheet.querySelectorAll('[data-preset]').forEach(b => {
          b.onclick = () => {
            const i = Number(b.dataset.preset);
            if (!presets[i]) return;
            st.mode = 'preset'; st.presetIdx = i; st.pending = presets[i].img; paint();
          };
        });
        const ta = sheet.querySelector('#ovRefPrompt');
        if (ta) ta.oninput = () => { st.aiText = ta.value; };
        const gen = sheet.querySelector('#ovRefGen');
        if (gen) gen.onclick = doGen;
        const ok = sheet.querySelector('#ovRefOk');
        if (ok) ok.onclick = doOk;
      };
      paint();
    });
  }

  /* ---------- 换装覆盖层 ---------- */
  function ovOpenOutfitSheet(host, ctx) {
    let curOpen = null;
    const draw = (sheet, close) => {
      const stage = ctx.stage;
      sheet.innerHTML = `<span class="ov-grab"></span>
        <div class="ov-shead">
          <div><h4>换装</h4><p>点一张就换，舞台立刻重绘</p></div>
          <button class="ov-sclose" type="button" data-ovclose>${OV_IC('x')}</button>
        </div>
        <div class="ov-ogrid">
          ${OUTFITS.map(o => {
            const own = ovOwnImage(stage, ctx.roleId, o.key);
            const sel = stage.outfit === o.key;
            return `<div class="ov-ocard ov-og-${o.key}${sel ? ' is-sel' : ''}">
              ${sel ? `<span class="ov-chk">${OV_IC('check')}</span>` : ''}
              <button type="button" class="ov-opv" data-wear="${o.key}" style="border:0;padding:0;width:100%">${ovPreviewHtml(stage, ctx.roleId, o.key)}</button>
              <div class="ov-orow">
                <button type="button" class="ov-onm" data-wear="${o.key}" style="border:0;background:transparent;padding:0;text-align:left">${o.name}</button>
                <span class="ov-otags">
                  <span class="ov-tag ${own ? 'ov-ref' : 'ov-inh'}">${own ? '参考图' : '沿用参考图'}</span>
                  <button type="button" class="ov-oreimg" data-oreimg="${o.key}">换图</button>
                </span>
              </div>
              <div class="ov-odesc">${esc(o.desc)} <i>· ${sel ? '正在穿' : (own ? '已单独更换' : '未单独更换 · 同一张')}</i></div>
            </div>`;
          }).join('')}
        </div>
        <p class="ov-snote">只上传过<b>一张参考图</b>也没关系：没单独换过的服装会沿用同一张，点了就能穿，不会卡在空槽。</p>
        <button type="button" class="ov-cta" data-ovclose>就这样</button>`;
      sheet.querySelectorAll('[data-ovclose]').forEach(b => { b.onclick = close; });
      sheet.querySelectorAll('[data-wear]').forEach(b => {
        b.onclick = () => {
          const key = b.dataset.wear;
          if (stage.outfit === key) return;
          stage.outfit = key;
          ctx.onChange();
          draw(sheet, close);
        };
      });
      sheet.querySelectorAll('[data-oreimg]').forEach(b => {
        b.onclick = (e) => {
          e.stopPropagation();
          const key = b.dataset.oreimg;
          ovOpenRefPicker(host, {
            role: ctx.role, roleId: ctx.roleId, stage, target: key, chat: ctx.chat,
            onDone: () => { ctx.onChange(); if (sheet.isConnected) draw(sheet, close); }
          });
        };
      });
    };
    ovOpenSheet(host, {}, (sheet, close) => { draw(sheet, close); });
  }

  /* ---------- 换景覆盖层 ---------- */
  function ovOpenSceneSheet(host, ctx) {
    const stage = ctx.stage;
    let gBusy = false;
    let promptText = '';
    const draw = (sheet, close) => {
      const customCard = stage.customScene
        ? `<button type="button" class="ov-scard${stage.scene === 'custom' ? ' is-sel' : ''}" data-scene="custom">
            ${stage.scene === 'custom' ? `<span class="ov-chk">${OV_IC('check')}</span>` : ''}
            <div class="ov-spv"><img src="${esc(stage.customScene)}" alt=""></div>
            <div class="ov-snm">${esc(stage.customSceneName || '自定义')}</div>
          </button>`
        : `<button type="button" class="ov-scard ov-add" data-addcustom="1">${OV_IC('plus')}<span>自定义</span></button>`;
      sheet.innerHTML = `<span class="ov-grab"></span>
        <div class="ov-shead">
          <div><h4>换景</h4><p>选一个舞台背景 · 之后可随时再换</p></div>
          <button class="ov-sclose" type="button" data-ovclose>${OV_IC('x')}</button>
        </div>
        <div class="ov-sgrid">
          ${SCENES.map(sc => `
            <button type="button" class="ov-scard${stage.scene === sc.key ? ' is-sel' : ''}" data-scene="${sc.key}">
              ${stage.scene === sc.key ? `<span class="ov-chk">${OV_IC('check')}</span>` : ''}
              <div class="ov-spv">${sc.key === 'night'
                ? `<svg viewBox="0 0 375 772" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#ovbg-night"/></svg>`
                : `<svg viewBox="0 0 375 772" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#ovbg-book"/></svg>`}</div>
              <div class="ov-snm">${sc.name}</div>
            </button>`).join('')}
          ${customCard}
        </div>
        <div class="ov-urow">
          <button type="button" class="ov-obtn" id="ovScUpload">${OV_IC('up')}上传图片</button>
          <input class="ov-ainput" id="ovScPrompt" placeholder="让 AI 生成：如“凌晨的天台”" value="${esc(promptText)}">
          <button type="button" class="ov-ok-btn" id="ovScGen"${gBusy ? ' disabled' : ''}>${gBusy ? '生成中…' : '生成'}</button>
        </div>
        <p class="ov-snote">${OV_FONT_PRESETS_NOTE}</p>
        <button type="button" class="ov-cta" data-ovclose>切换场景</button>`;
      bind(sheet, close);
    };
    const upload = (sheet, close) => {
      VP.pickImageFile((f, dataUrl) => {
        if (!dataUrl) return;
        ovShrinkPicked(dataUrl, 900, (out) => {
          if (!sheet.isConnected) return;
          stage.customScene = out;
          stage.customSceneName = '';
          stage.scene = 'custom';
          ctx.onChange();
          draw(sheet, close);
        });
      });
    };
    const gen = async (sheet, close) => {
      if (gBusy) return;
      const desc = String(promptText || '').trim();
      if (!desc) { VP.toast('先写一句场景描述', true); return; }
      gBusy = true;
      draw(sheet, close);
      const r = await ovGenImage(ctx.chat, ctx.roleId, '线下邂逅场景背景：' + desc, { withRef: false });
      gBusy = false;
      if (!sheet.isConnected) return;
      if (r.ok) {
        stage.customScene = r.image;
        stage.customSceneName = desc.slice(0, 14);
        stage.scene = 'custom';
        ctx.onChange();
        draw(sheet, close);
      } else {
        VP.toast(r.error || '生成失败', true);
        draw(sheet, close);
      }
    };
    const bind = (sheet, close) => {
      sheet.querySelectorAll('[data-ovclose]').forEach(b => { b.onclick = close; });
      sheet.querySelectorAll('[data-scene]').forEach(b => {
        b.onclick = () => {
          const key = b.dataset.scene;
          if (key !== 'custom' && stage.scene === key) return;
          stage.scene = key;
          ctx.onChange();
          draw(sheet, close);
        };
      });
      const add = sheet.querySelector('[data-addcustom]');
      if (add) add.onclick = () => upload(sheet, close);
      const up = sheet.querySelector('#ovScUpload');
      if (up) up.onclick = () => upload(sheet, close);
      const inp = sheet.querySelector('#ovScPrompt');
      if (inp) inp.oninput = () => { promptText = inp.value; };
      const gb = sheet.querySelector('#ovScGen');
      if (gb) gb.onclick = () => gen(sheet, close);
    };
    ovOpenSheet(host, {}, (sheet, close) => { draw(sheet, close); });
  }

  /* ================================================================
     视图：offlineStage · 文游主舞台
     ================================================================ */
  async function renderOfflineStage(params) {
    const p = params || {};
    let chat = await getChat(p.chatId);
    let role = p.roleId ? await getAnyRole(p.roleId) : null;
    if (!role && chat) role = await getAnyRole(chat.aiRoleId);
    if (!chat && role) chat = await createChat(role, { prospect: !!role.isProspect });
    if (!chat) {
      const view = VP.h('view ov-root ov-page');
      view.innerHTML = `${VP.STAGE_DEFS}<div class="ov-gx"><div class="ov-gnav2"><button class="ov-iconbtn" type="button" id="ovMissBack">${OV_IC('back')}</button><span></span></div><div class="ov-gmain"><p class="ov-gnote">邂逅会话不存在或已被删除。</p></div></div>`;
      view.querySelector('#ovMissBack').onclick = () => VP.go('offlineHome');
      return view;
    }
    role = role || { id: p.roleId || chat.aiRoleId, name: p.roleName || '角色' };
    const roleId = role.id || chat.aiRoleId || p.roleId || '';
    const roleName = role.name || p.roleName || '角色';
    const isProspect = role.isProspect === true;
    if (chat.archived) await updateChat(chat.id, { archived: false });
    const cfg = await getConfig();
    let stage = normalizeStage(cfg.stage);
    let messages = await listMessages(chat.id);

    let busy = false;
    let actOpen = false;
    let revealDone = true;
    let revealToken = 0;
    let currentBeatId = '';
    let forceReveal = p.replay === true || p.replay === 1 || p.replay === '1';
    let autoTimer = null;

    const view = VP.h('view ov-root ov-stage');
    view.innerHTML = `${VP.STAGE_DEFS}
      <div class="ov-scene" id="ovScene"></div>
      <div class="ov-veil-top"></div>
      <div class="ov-hud">
        <span class="ov-hchip" id="ovPlace">${OV_IC('pin')}<span id="ovPlaceTx"></span></span>
        <span class="ov-hright">
          ${isProspect ? `<button class="ov-hchip ov-cardchip" id="ovCardBtn" type="button">互推名片</button>` : ''}
          <span class="ov-favor" title="互动次数">${OV_IC('heart')}<span id="ovFavor">0</span></span>
          <button class="ov-rbtn" id="ovGear" type="button" aria-label="文游设置">${OV_IC('gear')}</button>
        </span>
      </div>
      <div class="ov-sprite is-empty" id="ovSprite"></div>
      <div class="ov-status is-off" id="ovStatus"></div>
      <div class="ov-dlg" id="ovDlg"></div>
      <button class="ov-caret" id="ovCaret" type="button" aria-label="轻触继续"><i></i><em>轻触</em></button>
      <div class="ov-tools" id="ovTools">
        <button class="ov-tool is-primary" id="ovSay" type="button">${OV_IC('edit')}说句话</button>
        <button class="ov-tool" id="ovOutfitBtn" type="button">${OV_IC('shirt')}换装</button>
        <button class="ov-tool" id="ovSceneBtn" type="button">${OV_IC('frame')}换景</button>
        <button class="ov-tool" id="ovExitBtn" type="button">${OV_IC('out')}回线上</button>
      </div>
      <div class="ov-veil ov-actveil" id="ovActVeil" hidden></div>
      <div class="ov-act" id="ovAct" hidden>
        <span class="ov-grab"></span>
        <div class="ov-row1"><b>自由行动</b><button class="ov-sclose" id="ovActClose" type="button" aria-label="收起">${OV_IC('x')}</button></div>
        <div class="ov-ata">
          <textarea id="ovActInput" maxlength="120" rows="3" placeholder="写你想做的动作，或想说的话…"></textarea>
          <span class="ov-cnt" id="ovActCnt">0 / 120</span>
        </div>
        <div class="ov-sugs" id="ovSugs"></div>
        <div class="ov-row2">
          <span class="ov-hint">写你想做的动作或想说的话，<br>AI 会接着演下去</span>
          <button class="ov-actbtn" id="ovActSend" type="button">${OV_IC('send')}行动</button>
        </div>
      </div>`;

    const sceneEl = view.querySelector('#ovScene');
    const placeTx = view.querySelector('#ovPlaceTx');
    const favorEl = view.querySelector('#ovFavor');
    const spriteEl = view.querySelector('#ovSprite');
    const statusEl = view.querySelector('#ovStatus');
    const dlgEl = view.querySelector('#ovDlg');
    const caretEl = view.querySelector('#ovCaret');
    const actEl = view.querySelector('#ovAct');
    const actVeil = view.querySelector('#ovActVeil');
    const actInput = view.querySelector('#ovActInput');
    const actCnt = view.querySelector('#ovActCnt');
    const sugsEl = view.querySelector('#ovSugs');

    const persistStage = async () => {
      try { await saveConfig({ stage }); } catch (e) { console.warn('[线下舞台] 保存舞台配置失败', e); }
    };
    const promptSelectApi = (title, html, lead) => {
      VP.alert({
        title: title,
        html: html,
        okText: '去设置',
        onOk: () => VP.go('offlineSettings', { chatId: chat.id, roleId: roleId, roleName: roleName, from: p.from || 'home' })
      });
    };
    async function ovCallChat(history, systemPrompt, scheme) {
      const msgs = [{ role: 'system', content: systemPrompt }]
        .concat(history.slice(-MAX_HISTORY).map(m => ({
          role: m.role === 'ai' ? 'assistant' : 'user',
          content: m.text || (m.imageUrl ? '[图片]' : '')
        })).filter(m => m.content));
      return VP.ai.callChat({
        scheme, schemeId: scheme.id, schemeName: scheme.schemeName,
        messages: msgs, aiRoleId: chat.aiRoleId || roleId, aiName: roleName, silentFail: true
      });
    }

    /* ---------- 画面绘制 ---------- */
    function paintScene() {
      sceneEl.innerHTML = ovSceneInner(stage);
      placeTx.textContent = stageSceneName(stage);
    }
    function paintSprite() {
      const img = stage.showSprite ? stageOutfitImage(stage, roleId, stage.outfit) : '';
      if (!img) { spriteEl.classList.add('is-empty'); spriteEl.innerHTML = ''; spriteEl.dataset.src = ''; return; }
      spriteEl.classList.remove('is-empty');
      if (spriteEl.dataset.src !== img) {
        spriteEl.innerHTML = `<img src="${esc(img)}" alt="${esc(roleName)}">`;
        spriteEl.dataset.src = img;
      }
    }
    function paintHud() {
      favorEl.textContent = String(messages.filter(m => m.role === 'user').length);
    }
    function updateCaret() {
      const last = messages[messages.length - 1];
      const hasOptions = !!(last && last.role === 'ai' && Array.isArray(last.options) && last.options.length);
      const show = !actOpen && !busy && revealDone && !hasOptions && !view.classList.contains('is-choices');
      caretEl.style.display = show ? '' : 'none';
      const em = caretEl.querySelector('em');
      if (em) em.textContent = (last && last.role === 'user') ? '轻触 · 回应' : '轻触';
    }
    function finishRevealNow() {
      revealToken++;
      revealDone = true;
      const el = view.querySelector('#ovDtxt');
      if (el && el.dataset.full != null) el.textContent = el.dataset.full;
      updateCaret();
      scheduleAuto();
    }
    function startReveal(el, full) {
      const token = ++revealToken;
      revealDone = false;
      if (!full) { revealDone = true; updateCaret(); scheduleAuto(); return; }
      const speed = isFinite(Number(stage.textSpeed)) ? Math.max(0, Math.min(1, Number(stage.textSpeed))) : 0.56;
      const dur = Math.max(280, Math.min(2600, full.length * (32 - 29 * speed)));
      const t0 = performance.now();
      el.textContent = '';
      const tick = (now) => {
        if (token !== revealToken || !el.isConnected) return;
        const r = Math.min(1, (now - t0) / dur);
        el.textContent = full.slice(0, Math.ceil(full.length * r));
        if (r < 1) requestAnimationFrame(tick);
        else { el.textContent = full; revealDone = true; updateCaret(); scheduleAuto(); }
      };
      requestAnimationFrame(tick);
    }

    /* 对白卡：唯一显示当前「节拍」的地方（最新消息 / 选项 / 图片 / 等待态） */
    function paintDlg() {
      const last = messages[messages.length - 1];
      const fs = Math.max(14, Math.min(22, Math.round(Number(stage.fontSize) || 17)));
      view.style.setProperty('--ov-fs', fs + 'px');
      dlgEl.classList.toggle('is-clear', stage.dlgStyle === 'clear');
      clearAuto();
      let mode = 'normal';
      if (!messages.length) {
        revealDone = true;
        currentBeatId = '';
        dlgEl.classList.remove('is-wait');
        dlgEl.innerHTML = `<div class="ov-dname">${esc(roleName)}</div>
          <p class="ov-dtxt">把你想做的、想说的话，交给我。<br>轻触，或点「说句话」开始这段相遇。</p>`;
      } else if (last.role === 'user') {
        revealDone = true;
        mode = 'wait';
        currentBeatId = last.id;
        dlgEl.classList.add('is-wait');
        dlgEl.innerHTML = `<div class="ov-dname">你</div>
          <p class="ov-dtxt">${esc(last.text || '（递出一个小动作）')}</p>
          ${busy
            ? `<div class="ov-typing" style="margin-top:8px"><i></i><i></i><i></i></div>`
            : `<p class="ov-dtxt" style="margin-top:6px;font-size:12px;color:var(--ink-3)">轻触，让对方回应。</p>`}`;
      } else if (last.imageUrl) {
        revealDone = true;
        dlgEl.classList.remove('is-wait');
        const prev = messages.length >= 2 ? messages[messages.length - 2] : null;
        const opts = (prev && prev.role === 'ai' && Array.isArray(prev.options)) ? prev.options.slice(0, 3) : [];
        if (opts.length) mode = 'choices';
        currentBeatId = last.id;
        dlgEl.innerHTML = `<div class="ov-dname">${esc(roleName)}</div>
          <div class="ov-imgbeat"><img id="ovBeatImg" src="${esc(last.imageUrl)}" alt="邂逅照片"></div>
          ${prev && prev.role === 'ai' && String(prev.text || '').trim()
            ? `<p class="ov-dtxt">${esc(prev.text)}</p>` : ''}
          ${opts.length ? `<div class="ov-choices">${opts.map((o, i) => `
            <button type="button" class="ov-choice" data-choice="${i}"><span class="ov-k">${i + 1}</span><span class="ov-ct">${esc(o)}</span><span class="ov-ar">›</span></button>`).join('')}</div>
            <button type="button" class="ov-freeline" id="ovFreeLine">${OV_IC('edit')}或者，写下你想做的事…<b>自由行动</b></button>` : ''}`;
        const bi = dlgEl.querySelector('#ovBeatImg');
        if (bi) bi.onclick = (e) => { e.stopPropagation(); ovOpenPhotoView(view, last.imageUrl); };
      } else {
        dlgEl.classList.remove('is-wait');
        const opts = Array.isArray(last.options) ? last.options.slice(0, 3) : [];
        if (opts.length) mode = 'choices';
        const txt = String(last.text || '');
        const isNewBeat = last.id !== currentBeatId || forceReveal;
        forceReveal = false;
        if (!isNewBeat && !revealDone) {
          /* 正在打字：保留当前对白 DOM 与播放进度，只同步选项模式（不重置动画） */
          if (opts.length) mode = 'choices';
          view.classList.toggle('is-choices', mode === 'choices');
          updateCaret();
          return;
        }
        currentBeatId = last.id;
        dlgEl.innerHTML = `<div class="ov-dname">${esc(roleName)}</div>
          <p class="ov-dtxt" id="ovDtxt" data-full="${esc(txt)}">${isNewBeat ? '' : esc(txt)}</p>
          ${opts.length ? `<div class="ov-choices">${opts.map((o, i) => `
            <button type="button" class="ov-choice" data-choice="${i}"><span class="ov-k">${i + 1}</span><span class="ov-ct">${esc(o)}</span><span class="ov-ar">›</span></button>`).join('')}</div>
            <button type="button" class="ov-freeline" id="ovFreeLine">${OV_IC('edit')}或者，写下你想做的事…<b>自由行动</b></button>` : ''}
          ${busy && !isNewBeat ? `<div class="ov-typing" style="margin-top:8px"><i></i><i></i><i></i></div>` : ''}`;
        if (isNewBeat) {
          const el = dlgEl.querySelector('#ovDtxt');
          if (el) startReveal(el, txt);
        } else {
          revealDone = true;
        }
      }
      view.classList.toggle('is-choices', mode === 'choices');
      updateCaret();
    }
    function placeStatus() {
      const last = messages[messages.length - 1];
      let txt = '';
      if (stage.statusBubble && last && last.role === 'ai' && !last.imageUrl) txt = ovStatusText(last.text);
      if (!txt) { statusEl.classList.add('is-off'); return; }
      statusEl.classList.remove('is-off');
      statusEl.textContent = txt;
      requestAnimationFrame(() => {
        if (!statusEl.isConnected) return;
        const h = view.clientHeight;
        const bottom = h - dlgEl.offsetTop + 8;
        if (bottom > h - 70) { statusEl.classList.add('is-off'); return; }
        statusEl.style.bottom = bottom + 'px';
      });
    }
    function paintAll() {
      paintScene();
      paintSprite();
      paintDlg();
      paintHud();
      placeStatus();
      updateCaret();
      scheduleAuto();
    }

    /* ---------- 自动播放 / 轻触继续 ---------- */
    function clearAuto() {
      if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
    }
    function scheduleAuto() {
      clearAuto();
      if (!stage.autoPlay || busy || actOpen || !revealDone) return;
      const last = messages[messages.length - 1];
      if (!last || last.role !== 'ai') return;
      if (Array.isArray(last.options) && last.options.length) return;
      let tail = 0;
      for (let i = messages.length - 1; i >= 0 && messages[i].role === 'ai'; i--) tail++;
      if (tail !== 1) return;
      autoTimer = VP.viewLife.timer(view, () => {
        autoTimer = null;
        if (!view.isConnected || busy || actOpen) return;
        continueStory();
      }, 1500);
    }
    function tapContinue() {
      if (busy || actOpen) return;
      if (!revealDone) { finishRevealNow(); return; }
      const last = messages[messages.length - 1];
      if (last && last.role === 'ai' && Array.isArray(last.options) && last.options.length) return;
      if (view.classList.contains('is-choices')) return;
      clearAuto();
      continueStory({ opening: !messages.length });
    }

    /* ---------- 自由行动面板 ---------- */
    function updateActCnt() {
      actCnt.textContent = `${actInput.value.length} / 120`;
    }
    function renderSugs() {
      const last = messages[messages.length - 1];
      const opts = (last && last.role === 'ai' && Array.isArray(last.options) && last.options.length)
        ? last.options.slice(0, 3) : OV_ACT_SUGS;
      sugsEl.innerHTML = opts.map(s =>
        `<button type="button" class="ov-sug" data-sug="${esc(s)}">${OV_IC('edit')}${esc(s)}</button>`).join('');
      sugsEl.querySelectorAll('[data-sug]').forEach(b => {
        b.onclick = () => {
          actInput.value = b.dataset.sug;
          updateActCnt();
          try { actInput.focus(); } catch (e) { }
        };
      });
    }
    function openAct() {
      if (busy) { VP.toast('正在生成中，请稍候'); return; }
      if (!revealDone) finishRevealNow();
      clearAuto();
      actOpen = true;
      view.classList.add('is-act');
      actEl.hidden = false;
      actVeil.hidden = false;
      actInput.value = '';
      updateActCnt();
      renderSugs();
      updateCaret();
      setTimeout(() => { try { actInput.focus(); } catch (e) { } }, 60);
    }
    function closeAct() {
      if (!actOpen) return;
      actOpen = false;
      view.classList.remove('is-act');
      actEl.hidden = true;
      actVeil.hidden = true;
      updateCaret();
      scheduleAuto();
    }
    actVeil.onclick = closeAct;
    view.querySelector('#ovActClose').onclick = closeAct;
    actInput.oninput = updateActCnt;
    actInput.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        if (e.isComposing || e.keyCode === 229) return;
        e.preventDefault();
        sendAction(actInput.value);
      }
    };
    view.querySelector('#ovActSend').onclick = () => sendAction(actInput.value);

    /* ---------- AI 内容落库（选项解析 / 记忆 / 生图 / 名片） ---------- */
    async function applyStageAi(rawContent, imgScheme, opts) {
      opts = opts || {};
      let content = String(rawContent || '').trim();
      let scene = '';
      if (imgScheme) {
        const parsed = parseImageMarker(content);
        content = parsed.text;
        scene = parsed.scene;
      }
      let cardInvite = '';
      if (isProspect) {
        const parsedCard = parseCardMarker(content);
        content = parsedCard.text;
        cardInvite = parsedCard.invite;
      }
      const parsedOpts = parseStageOptions(content);
      content = parsedOpts.text;
      if (content) {
        const aiMsg = await addMessage(chat.id, 'ai', content, '', parsedOpts.options.length ? { options: parsedOpts.options } : null);
        messages.push(aiMsg);
        currentBeatId = '';
        if (!isProspect) {
          try {
            const mine = String(content).replace(/\s+/g, ' ').slice(0, 80);
            await VP.store.recordMemoryEvent(chat.aiRoleId || roleId, 'offline',
              opts.proactive ? `我主动开口：${mine}`
                : (opts.nudge ? `我补充回应：${mine}`
                  : `用户：${String(opts.userText || '').replace(/\s+/g, ' ').slice(0, 50)}｜我：${mine}`));
          } catch (e) { /* 记忆写入失败不影响对话 */ }
        }
        if (view.isConnected) { paintDlg(); paintHud(); placeStatus(); }
      }
      if (scene && imgScheme) {
        try {
          const imgRes = await VP.ai.callImage({
            scheme: imgScheme, schemeId: imgScheme.id, schemeName: imgScheme.schemeName,
            prompt: IMAGE_SCENE_PREFIX + scene, aiRoleId: chat.aiRoleId || roleId,
            chatId: chat.aiRoleId || roleId, aiName: roleName, withRef: true
          });
          if (imgRes && imgRes.ok && imgRes.imageBase64) {
            const im = await addMessage(chat.id, 'ai', '[图片]', imgRes.imageBase64);
            messages.push(im);
            try {
              await VP.store.addAlbumImage(chat.aiRoleId || roleId, imgRes.imageBase64, scene || '线下邂逅照片', 'chat', 'offline');
            } catch (e) { /* 归档失败忽略 */ }
            if (view.isConnected) { paintDlg(); placeStatus(); }
          } else {
            const fb = await addMessage(chat.id, 'ai', 'IMAGE: ' + scene);
            messages.push(fb);
            if (view.isConnected) { paintDlg(); placeStatus(); }
            VP.toast('生图失败，已保留场景描述', true);
          }
          if (imgRes && imgRes.refError) VP.toast(imgRes.refError, true);
        } catch (e) { console.warn('[线下舞台] 生图失败', e); }
      }
      if (cardInvite && isProspect) {
        const fresh = (await getChat(chat.id)) || chat;
        if (!fresh.cardAiDone && Math.random() < CARD_INVITE_RATE) {
          fresh.cardAiDone = true;
          fresh.updatedAt = VP.now();
          await VP.db.put('offlineChats', fresh);
          chat = fresh;
          logCardPush(fresh, 'role', 'chat2user', cardInvite);
          setTimeout(() => askCardFromRole(role, chat, cardInvite), 260);
        }
      }
    }

    /* ---------- 发送自由行动 / 选项 ---------- */
    async function sendAction(raw) {
      if (busy) return;
      const txt = String(raw || '').trim().slice(0, 120);
      if (!txt) { VP.toast('先写一句想做的事，或选一个选项'); return; }
      closeAct();
      clearAuto();
      chat = (await getChat(chat.id)) || chat;
      if (!chat.chatApiSchemeId) {
        promptSelectApi('未选择对话 API', '请先在设置里选择一套对话 API，再开始演出。');
        return;
      }
      const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
      if (!scheme) {
        promptSelectApi('对话 API 不可用', '当前选择的对话 API 已失效或被停用，请重新选择。');
        return;
      }
      const imgScheme = (chat.autoImage !== false && chat.imageApiSchemeId)
        ? await resolveScheme(chat.imageApiSchemeId, 'image') : null;
      busy = true;
      clearAuto();
      try {
        const userMsg = await addMessage(chat.id, 'user', txt);
        messages.push(userMsg);
        paintDlg(); paintHud(); placeStatus(); updateCaret();
        const history = await listMessages(chat.id);
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n') + '\n' + txt;
        const systemPrompt = (await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, chat.replyLength))
          + '\n' + OV_OPTIONS_PROMPT;
        const res = await ovCallChat(history, systemPrompt, scheme);
        if (res && res.aborted) return;
        if (!res || !res.ok) { VP.toast('回复失败，请检查对话 API 设置', true); return; }
        await applyStageAi(res.content, imgScheme, { userText: txt });
      } catch (e) {
        console.warn('[线下舞台] 发送失败', e);
        VP.toast('发送失败：' + ((e && e.message) || '未知错误'), true);
      } finally {
        busy = false;
        if (view.isConnected) paintAll();
      }
    }
    function sendChoice(idx) {
      if (busy) return;
      const last = messages[messages.length - 1];
      let opts = null;
      if (last && last.role === 'ai' && Array.isArray(last.options)) opts = last.options;
      else if (last && last.imageUrl && messages.length >= 2) {
        const prev = messages[messages.length - 2];
        if (prev && prev.role === 'ai' && Array.isArray(prev.options)) opts = prev.options;
      }
      if (!opts || !opts[idx]) return;
      sendAction(opts[idx]);
    }

    /* ---------- 轻触继续 / 开场 / 重试 ---------- */
    async function continueStory(opts) {
      opts = opts || {};
      if (busy) return;
      clearAuto();
      chat = (await getChat(chat.id)) || chat;
      if (!chat.chatApiSchemeId) {
        promptSelectApi('未选择对话 API', '请先在设置里选择一套对话 API，再继续剧情。');
        return;
      }
      const scheme = await resolveScheme(chat.chatApiSchemeId, 'chat');
      if (!scheme) {
        promptSelectApi('对话 API 不可用', '当前选择的对话 API 已失效或被停用，请重新选择。');
        return;
      }
      const imgScheme = (chat.autoImage !== false && chat.imageApiSchemeId)
        ? await resolveScheme(chat.imageApiSchemeId, 'image') : null;
      const history = await listMessages(chat.id);
      if (!history.length) opts.opening = true;
      busy = true;
      revealDone = true;
      try {
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n');
        let systemPrompt = await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, chat.replyLength);
        if (opts.opening) {
          systemPrompt += '\n' + OV_OPENING_PROMPT + '\n' + OV_OPTIONS_PROMPT;
        } else {
          const last = history[history.length - 1];
          if (last && last.role === 'ai') systemPrompt += '\n' + OV_CONTINUE_PROMPT;
          systemPrompt += '\n' + OV_OPTIONS_PROMPT;
        }
        paintDlg(); updateCaret();
        const res = await ovCallChat(history, systemPrompt, scheme);
        if (res && res.aborted) return;
        if (!res || !res.ok) { VP.toast('生成失败，请检查对话 API 设置', true); return; }
        await applyStageAi(res.content, imgScheme, { nudge: true, opening: !!opts.opening });
      } catch (e) {
        console.warn('[线下舞台] 继续失败', e);
        VP.toast('生成失败：' + ((e && e.message) || '未知错误'), true);
      } finally {
        busy = false;
        if (view.isConnected) paintAll();
      }
    }

    /* ---------- Chat 主动发消息（复用原规则：仅页面停留 + 进行中 + 沉默超时 + 每轮最多补一条） ---------- */
    const pageOpenAt = Date.now();
    async function maybeProactive() {
      if (busy || actOpen) return;
      if (document.visibilityState === 'hidden') return;
      if (view.querySelector('.ov-sheet')) return;       // 覆盖层打开时不打断
      if (actInput.value.trim()) return;
      if (Date.now() - pageOpenAt < AUTO_MSG_TICK) return;
      const fresh = (await getChat(chat.id)) || chat;
      chat = fresh;
      if (fresh.archived === true || fresh.eventEnded === true) return;
      if (fresh.autoMsg !== true) return;
      if (!fresh.chatApiSchemeId) return;
      const history = await listMessages(chat.id);
      if (!history.length) return;
      if (!history.some(m => m.role === 'user')) return;
      const last = history[history.length - 1];
      if (!last || last.role !== 'ai') return;
      let tail = 0;
      for (let i = history.length - 1; i >= 0 && history[i].role === 'ai'; i--) tail++;
      if (tail !== 1) return;
      if (Date.now() - Number(last.createdAt || 0) < normalizeAutoGap(fresh.autoMsgGap) * 1000) return;
      const scheme = await resolveScheme(fresh.chatApiSchemeId, 'chat');
      if (!scheme) return;
      busy = true;
      try {
        const imgScheme = (fresh.autoImage !== false && fresh.imageApiSchemeId)
          ? await resolveScheme(fresh.imageApiSchemeId, 'image') : null;
        const scanText = history.slice(-6).map(m => m.text || (m.imageUrl ? '[图片]' : '')).join('\n');
        const systemPrompt = (await buildSystemPrompt(role, !!imgScheme, role.meetStory, scanText, isProspect, fresh.replyLength))
          + '\n' + PROACTIVE_PROMPT + '\n' + OV_OPTIONS_PROMPT;
        paintDlg(); updateCaret();
        const res = await ovCallChat(history, systemPrompt, scheme);
        if (!res || res.aborted || !res.ok) return;
        await applyStageAi(res.content, imgScheme, { proactive: true });
      } catch (e) {
        console.warn('[线下舞台] 主动消息生成失败', e);
      } finally {
        busy = false;
        if (view.isConnected) paintAll();
      }
    }
    if (VP.viewLife && VP.viewLife.interval) {
      VP.viewLife.interval(view, () => { maybeProactive().catch(() => { }); }, AUTO_MSG_TICK);
    }

    /* ---------- 交互绑定 ---------- */
    dlgEl.onclick = (e) => {
      const img = e.target.closest('#ovBeatImg');
      if (img) return;
      const choice = e.target.closest('[data-choice]');
      if (choice) { e.stopPropagation(); sendChoice(Number(choice.dataset.choice)); return; }
      if (e.target.closest('#ovFreeLine')) { e.stopPropagation(); openAct(); return; }
      if (!revealDone) { finishRevealNow(); return; }
      tapContinue();
    };
    caretEl.onclick = () => tapContinue();
    view.querySelector('#ovSay').onclick = openAct;
    view.querySelector('#ovOutfitBtn').onclick = () => {
      clearAuto();
      ovOpenOutfitSheet(view, {
        stage, role, roleId, chat,
        onChange: () => { paintScene(); paintSprite(); placeStatus(); persistStage(); }
      });
    };
    view.querySelector('#ovSceneBtn').onclick = () => {
      clearAuto();
      ovOpenSceneSheet(view, {
        stage, role, roleId, chat,
        onChange: () => { paintScene(); placeStatus(); persistStage(); }
      });
    };
    view.querySelector('#ovExitBtn').onclick = () => ovExitOnline({ roleId, from: p.from });
    view.querySelector('#ovGear').onclick = () => {
      clearAuto();
      VP.go('offlineStageSettings', ovStageParams(p, { chatId: chat.id, roleId, roleName }));
    };
    const cardBtn = view.querySelector('#ovCardBtn');
    if (cardBtn) cardBtn.onclick = () => openCardExchange(role, chat);

    view.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && actOpen) closeAct();
    });

    paintAll();
    return view;
  }
  VP.registerView('offlineStage', renderOfflineStage);

  /* 图片大图预览（舞台内点击照片） */
  function ovOpenPhotoView(host, src) {
    if (!src) return;
    const mask = document.createElement('div');
    mask.className = 'ov-photoview';
    mask.style.cssText = 'position:absolute;inset:0;z-index:40;background:rgba(6,9,14,.9);display:flex;align-items:center;justify-content:center;padding:18px';
    const img = document.createElement('img');
    img.src = src; img.alt = '邂逅照片';
    img.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;border-radius:10px';
    mask.appendChild(img);
    const close = () => { try { mask.remove(); } catch (e) { } document.removeEventListener('keydown', onKey, true); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    mask.onclick = close;
    document.addEventListener('keydown', onKey, true);
    host.appendChild(mask);
  }

  /* ================================================================
     视图：offlineStageSettings · 文游设置（⚙）
     ================================================================ */
  async function renderOfflineStageSettings(params) {
    const p = params || {};
    let chat = await getChat(p.chatId);
    let role = p.roleId ? await getAnyRole(p.roleId) : null;
    if (!role && chat) role = await getAnyRole(chat.aiRoleId);
    role = role || { id: p.roleId || (chat && chat.aiRoleId) || '', name: p.roleName || '角色' };
    const roleId = role.id || (chat && chat.aiRoleId) || '';
    const roleName = role.name || p.roleName || '角色';
    const isProspect = role.isProspect === true;
    const cfg = await getConfig();
    const stage = normalizeStage(cfg.stage);
    const saveSoon = (() => {
      let tid = null;
      return () => { if (tid) clearTimeout(tid); tid = setTimeout(() => { saveConfig({ stage }).catch(() => { }); }, 180); };
    })();

    const view = VP.h('view ov-root ov-page ov-set');
    view.innerHTML = `${VP.STAGE_DEFS}
      <div class="ov-gnav">
        <button class="ov-iconbtn" id="ovSetBack" type="button" aria-label="返回">${OV_IC('back')}</button>
        <span class="ov-gt">文游设置</span>
        <span class="ov-iconbtn" style="visibility:hidden"></span>
      </div>
      <div class="ov-gbody">
        <div class="ov-glab">画面</div>
        <div class="ov-gcard">
          <div class="ov-grow"><span class="ov-gl">显示立绘<i>关闭即纯文字模式，没图也能跑</i></span><button class="ov-gsw${stage.showSprite ? ' is-on' : ''}" id="swSprite" type="button" role="switch" aria-label="显示立绘"></button></div>
          <div class="ov-grow"><span class="ov-gl">角色状态气泡<i>在舞台下方显示一句角色当前状态</i></span><button class="ov-gsw${stage.statusBubble ? ' is-on' : ''}" id="swStatus" type="button" role="switch" aria-label="角色状态气泡"></button></div>
          <div class="ov-grow"><span class="ov-gl">对话样式</span><span class="ov-seg" id="segDlg">
            <button type="button" data-dlg="card" class="${stage.dlgStyle === 'card' ? 'is-on' : ''}">白卡</button>
            <button type="button" data-dlg="clear" class="${stage.dlgStyle === 'clear' ? 'is-on' : ''}">透明</button>
          </span></div>
          <div class="ov-grow"><span class="ov-gl">字号</span><span class="ov-stepper">
            <button id="fsMinus" type="button" aria-label="减小字号">−</button><em id="fsVal">${stage.fontSize}</em><button id="fsPlus" type="button" aria-label="增大字号">＋</button>
          </span></div>
          <div class="ov-grow"><span class="ov-gl">文字速度</span><span class="ov-slider">
            <em>慢</em><span class="ov-str" id="spdStr"><b></b><i></i><input type="range" id="spdRange" min="0" max="100" value="${Math.round(stage.textSpeed * 100)}" aria-label="文字速度"></span><em>快</em>
          </span></div>
        </div>
        <div class="ov-glab">剧情</div>
        <div class="ov-gcard">
          <div class="ov-grow"><span class="ov-gl">自动播放<i>每段对白停顿后自动继续一次</i></span><button class="ov-gsw${stage.autoPlay ? ' is-on' : ''}" id="swAuto" type="button" role="switch" aria-label="自动播放"></button></div>
          <button class="ov-grow" id="rowReplay" type="button"><span class="ov-gl">重新播放本章</span><span class="ov-chev">›</span></button>
          <button class="ov-grow" id="rowGuide" type="button"><span class="ov-gl">回到开场准备</span><span class="ov-chev">›</span></button>
          <button class="ov-grow" id="rowExit" type="button"><span class="ov-gl">回线上</span><span class="ov-chev">›</span></button>
        </div>
        <div class="ov-glab">素材</div>
        <div class="ov-gcard">
          <button class="ov-grow" id="rowRef" type="button">
            <span class="ov-gl">参考图<i id="ovRefCount">当前 ${ovRefCount(stage, roleId)} 张 · 服装与场景可沿用</i></span>
            <span class="ov-gv">更换 ›</span>
          </button>
        </div>
        <div class="ov-glab">更多</div>
        <div class="ov-gcard">
          <button class="ov-grow" id="rowChat" type="button"><span class="ov-gl">完整对话记录<i>礼物 · 编辑 / 删除 / 重新生成消息</i></span><span class="ov-chev">›</span></button>
          <button class="ov-grow" id="rowAdv" type="button"><span class="ov-gl">高级设置<i>对话 API · 自动生图 · 主动消息 · 记忆 · 重置</i></span><span class="ov-chev">›</span></button>
          ${isProspect ? `<button class="ov-grow" id="rowCard" type="button"><span class="ov-gl">互推名片<i>转正为线上好友后可线上聊天</i></span><span class="ov-chev">›</span></button>` : ''}
        </div>
        <p class="ov-gfoot"><b>●</b>改动即时保存并回到舞台；关掉「显示立绘」即纯文字模式，没图也能跑。</p>
      </div>`;

    view.querySelector('#ovSetBack').onclick = () => VP.back();

    const flip = (btn, key) => {
      btn.onclick = () => {
        stage[key] = !stage[key];
        btn.classList.toggle('is-on', stage[key]);
        saveSoon();
      };
    };
    flip(view.querySelector('#swSprite'), 'showSprite');
    flip(view.querySelector('#swStatus'), 'statusBubble');
    flip(view.querySelector('#swAuto'), 'autoPlay');

    view.querySelectorAll('[data-dlg]').forEach(b => {
      b.onclick = () => {
        stage.dlgStyle = b.dataset.dlg === 'clear' ? 'clear' : 'card';
        view.querySelectorAll('[data-dlg]').forEach(x => x.classList.toggle('is-on', x === b));
        saveSoon();
      };
    });
    const fsVal = view.querySelector('#fsVal');
    const setFs = (v) => {
      stage.fontSize = Math.max(14, Math.min(22, Math.round(v)));
      fsVal.textContent = String(stage.fontSize);
      saveSoon();
    };
    view.querySelector('#fsMinus').onclick = () => setFs(stage.fontSize - 1);
    view.querySelector('#fsPlus').onclick = () => setFs(stage.fontSize + 1);
    const spdRange = view.querySelector('#spdRange');
    const spdStr = view.querySelector('#spdStr');
    const paintSpd = () => {
      const pct = Math.round(stage.textSpeed * 100);
      const fill = spdStr.querySelector('b');
      const dot = spdStr.querySelector('i');
      if (fill) fill.style.width = pct + '%';
      if (dot) dot.style.left = pct + '%';
    };
    paintSpd();
    spdRange.oninput = () => {
      stage.textSpeed = Math.max(0, Math.min(1, Number(spdRange.value) / 100));
      paintSpd();
      saveSoon();
    };

    view.querySelector('#rowReplay').onclick = () => {
      saveConfig({ stage }).then(() => {
        VP.backTo('offlineStage', ovStageParams(p, { chatId: chat ? chat.id : p.chatId, roleId, roleName, replay: 1 }));
      }).catch(() => VP.toast('保存失败', true));
    };
    view.querySelector('#rowGuide').onclick = () => {
      saveConfig({ stage }).then(() => {
        VP.go('offlineGuide', ovStageParams(p, { chatId: chat ? chat.id : p.chatId, roleId, roleName, mode: 'settings' }));
      }).catch(() => VP.toast('保存失败', true));
    };
    view.querySelector('#rowExit').onclick = () => ovExitOnline({ roleId, from: p.from });
    view.querySelector('#rowRef').onclick = () => {
      ovOpenRefPicker(view, {
        role, roleId, stage, target: 'ref', chat,
        onDone: () => {
          const n = ovRefCount(stage, roleId);
          const el = view.querySelector('#ovRefCount');
          if (el) el.textContent = `当前 ${n} 张 · 服装与场景可沿用`;
          VP.toast('参考图已更新，立绘与线上生图同步生效');
        }
      });
    };
    view.querySelector('#rowChat').onclick = () => VP.go('offlineChat', {
      chatId: chat ? chat.id : p.chatId, roleId, roleName, from: 'stage'
    });
    view.querySelector('#rowAdv').onclick = () => VP.go('offlineSettings', {
      chatId: chat ? chat.id : p.chatId, roleId, roleName
    });
    const rowCard = view.querySelector('#rowCard');
    if (rowCard) rowCard.onclick = () => { if (chat) openCardExchange(role, chat); };

    VP.viewLife.cleanup(view, () => {
      saveConfig({ stage }).catch(() => { });
    });
    return view;
  }
  VP.registerView('offlineStageSettings', renderOfflineStageSettings);

  /* ================================================================
     视图：offlineGuide · 开场准备（3 步向导，可跳过）
     ================================================================ */
  async function renderOfflineGuide(params) {
    const p = params || {};
    let chat = await getChat(p.chatId);
    let role = p.roleId ? await getAnyRole(p.roleId) : null;
    if (!role && chat) role = await getAnyRole(chat.aiRoleId);
    if (!chat && role) chat = await createChat(role, { prospect: !!role.isProspect });
    if (!chat) {
      const view = VP.h('view ov-root ov-page');
      view.innerHTML = `${VP.STAGE_DEFS}<div class="ov-gx"><div class="ov-gnav2"><button class="ov-iconbtn" type="button" id="ovGdMissBack">${OV_IC('back')}</button><span></span></div><div class="ov-gmain"><p class="ov-gnote">邂逅会话不存在或已被删除。</p></div></div>`;
      view.querySelector('#ovGdMissBack').onclick = () => VP.go('offlineHome');
      return view;
    }
    role = role || { id: p.roleId || chat.aiRoleId, name: p.roleName || '角色' };
    const roleId = role.id || chat.aiRoleId || p.roleId || '';
    const roleName = role.name || p.roleName || '角色';
    if (chat.archived) await updateChat(chat.id, { archived: false });
    const cfg = await getConfig();
    const draft = normalizeStage(cfg.stage);
    let step = 1;
    let gBusy = false;
    let promptText = '';
    let msgs = [];
    try { msgs = await listMessages(chat.id); } catch (e) { msgs = []; }
    const lastAi = [...msgs].reverse().find(m => m.role === 'ai' && String(m.text || '').trim() && !m.imageUrl);
    const pvLine = lastAi ? String(lastAi.text).replace(/\s+/g, ' ').slice(0, 36) : '（开演后，角色的第一句话会出现在这里）';
    const stageParams = ovStageParams(p, { chatId: chat.id, roleId, roleName });
    const view = VP.h('view ov-root ov-page ov-guide');

    const finish = async (skipped) => {
      draft.setupDone = true;
      try { await saveConfig({ stage: draft }); } catch (e) { console.warn('[开场准备] 保存失败', e); }
      if (p.mode === 'settings') VP.backTo('offlineStage', stageParams);
      else VP.replaceTop('offlineStage', stageParams);
      if (skipped) VP.toast('已跳过，沿用当前配置直接开演');
    };

    const headOf = () => {
      if (step === 1) return { gey: '开场准备 · 1 / 3', h2: '有一张参考图，<br>就够开场了', p: '四套服装都会先沿用这一张；想单独换哪套，之后再说。' };
      if (step === 2) return { gey: '开场准备 · 2 / 3', h2: '挑一个开场的地方', p: '两套内置场景直接能用；想换自己的一直都可以改。' };
      return { gey: '开场准备 · 3 / 3', h2: '开场前，看一眼', p: '' };
    };
    const bodyOf = () => {
      const refImg = roleRefImage(roleId);
      if (step === 1) {
        return `
          <div class="ov-refcard">
            ${refImg
              ? `<span class="ov-refthumb"><img src="${esc(refImg)}" alt=""></span>`
              : `<span class="ov-refthumb"><svg class="ov-of-cf" viewBox="0 0 168 300" aria-hidden="true"><use href="#ovsp"/></svg></span>`}
            <div class="ov-refinfo">
              <div class="ov-rk">${refImg ? '角色参考图 · 已就绪' : '还没有参考图 · 也能开场'}</div>
              <div class="ov-rn">${esc(roleName)}</div>
              <div class="ov-rd">${refImg ? '常服立绘将直接使用这张图' : '不上传就用纯文字模式；上传一张，舞台立刻出现立绘'}</div>
            </div>
            <button class="ov-refchg" id="ovGRefChange" type="button">${refImg ? '更换' : '上传'}</button>
          </div>
          <div class="ov-slots">
            ${OUTFITS.map(o => {
              const own = ovOwnImage(draft, roleId, o.key);
              const img = own || refImg;
              const sub = own ? '已更换' : (refImg ? '沿用' : '未设置');
              return `<button type="button" class="ov-slot ov-og-${o.key}${draft.outfit === o.key ? ' is-sel' : ''}" data-slot="${o.key}">
                <div class="ov-spv">${img
                  ? `<img src="${esc(img)}" alt="">`
                  : `<svg class="ov-of-${o.key}" viewBox="0 0 168 300" aria-hidden="true"><use href="#ovsp"/></svg>`}</div>
                <div class="ov-snm">${o.name}<i>${sub}</i></div>
              </button>`;
            }).join('')}
          </div>
          <p class="ov-gnote">没单独设置的服装 = <b>同一张参考图</b>，不是空槽；也可以点任意一张去「更换参考图」。</p>`;
      }
      if (step === 2) {
        const customCard = draft.customScene
          ? `<button type="button" class="ov-scard${draft.scene === 'custom' ? ' is-sel' : ''}" data-gscene="custom">
              ${draft.scene === 'custom' ? `<span class="ov-chk">${OV_IC('check')}</span>` : ''}
              <div class="ov-spv"><img src="${esc(draft.customScene)}" alt=""></div>
              <div class="ov-snm">${esc(draft.customSceneName || '自定义')}</div>
            </button>`
          : `<button type="button" class="ov-scard ov-add" id="ovGAddCustom">${OV_IC('plus')}<span>自定义</span></button>`;
        return `
          <div class="ov-sgrid">
            ${SCENES.map(sc => `
              <button type="button" class="ov-scard${draft.scene === sc.key ? ' is-sel' : ''}" data-gscene="${sc.key}">
                ${draft.scene === sc.key ? `<span class="ov-chk">${OV_IC('check')}</span>` : ''}
                <div class="ov-spv">${sc.key === 'night'
                  ? `<svg viewBox="0 0 375 772" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#ovbg-night"/></svg>`
                  : `<svg viewBox="0 0 375 772" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><use href="#ovbg-book"/></svg>`}</div>
                <div class="ov-snm">${sc.name}</div>
              </button>`).join('')}
            ${customCard}
          </div>
          <div class="ov-urow">
            <button type="button" class="ov-obtn" id="ovGUpload">${OV_IC('up')}上传图片</button>
            <input class="ov-ainput" id="ovGPrompt" placeholder="让 AI 生成：如“凌晨的天台”" value="${esc(promptText)}">
            <button type="button" class="ov-ok-btn" id="ovGGen"${gBusy ? ' disabled' : ''}>${gBusy ? '生成中…' : '生成'}</button>
          </div>
          <p class="ov-gnote">不选也会用<b>默认的旧书店</b>；自定义与 AI 生成都是可选增强，不影响开场。</p>`;
      }
      const outfit = outfitOf(draft.outfit);
      const own = !!ovOwnImage(draft, roleId, draft.outfit);
      const pvSprite = draft.showSprite ? stageOutfitImage(draft, roleId, draft.outfit) : '';
      const sceneSub = draft.scene === 'book' ? '内置默认' : (draft.scene === 'night' ? '内置场景' : '自定义');
      return `
        <div class="ov-pv">
          <div class="ov-scene">${ovSceneInner(draft)}</div>
          <div class="ov-pv-top"></div>
          <span class="ov-pv-chip ov-hchip">${OV_IC('pin')}${esc(ovSceneShort(draft))}</span>
          ${pvSprite ? `<div class="ov-pv-sprite"><img src="${esc(pvSprite)}" alt=""></div>` : ''}
          <div class="ov-pv-dlg">
            <div class="ov-dname">${esc(roleName)}</div>
            <p class="ov-dtxt">${esc(pvLine)}</p>
          </div>
        </div>
        <div class="ov-summ">
          <div class="ov-srow"><span>服装</span><b>${outfit.name}<em>${own ? '独立参考图' : '沿用参考图'}</em></b></div>
          <div class="ov-srow"><span>场景</span><b>${esc(ovSceneLabel(draft))}<em>${sceneSub}</em></b></div>
        </div>
        <p class="ov-gnote">开场后随时在舞台右上角 <b>⚙</b> 里修改。</p>`;
    };
    const footOf = () => {
      if (step === 1) return `<button class="ov-gbtn" id="ovGNext" type="button">下一步</button>`;
      if (step === 2) return `<button class="ov-gbtn ov-ghost" id="ovGPrev" type="button">上一步</button><button class="ov-gbtn" id="ovGNext" type="button">下一步</button>`;
      return `<button class="ov-gbtn ov-ghost" id="ovGPrev" type="button">上一步</button><button class="ov-gbtn" id="ovGDone" type="button">完成 · 开演</button>`;
    };

    const paint = () => {
      const head = headOf();
      view.innerHTML = `${VP.STAGE_DEFS}
        <div class="ov-gx">
          <div class="ov-gnav2">
            ${step === 1
              ? `<button class="ov-iconbtn" id="ovGSkipIcon" type="button" aria-label="跳过" data-skip="1">${OV_IC('x')}</button>`
              : `<button class="ov-iconbtn" id="ovGPrevTop" type="button" aria-label="上一步">${OV_IC('back')}</button>`}
            ${step < 3 ? `<button class="ov-skip" id="ovGSkip" type="button">跳过</button>` : `<span></span>`}
          </div>
          <div class="ov-ghead">
            <div class="ov-gey">${head.gey}</div>
            <h2>${head.h2}</h2>
            ${head.p ? `<p>${head.p}</p>` : ''}
          </div>
          <div class="ov-prog">${[1, 2, 3].map(i => `<i${i <= step ? ' class="is-on"' : ''}></i>`).join('')}</div>
          <div class="ov-gmain">${bodyOf()}</div>
          <div class="ov-gfoot2">${footOf()}</div>
        </div>`;
      bind();
    };
    const uploadScene = () => {
      VP.pickImageFile((f, dataUrl) => {
        if (!dataUrl) return;
        ovShrinkPicked(dataUrl, 900, (out) => {
          draft.customScene = out;
          draft.customSceneName = '';
          draft.scene = 'custom';
          paint();
        });
      });
    };
    const genScene = async () => {
      if (gBusy) return;
      const desc = String(promptText || '').trim();
      if (!desc) { VP.toast('先写一句场景描述', true); return; }
      gBusy = true;
      paint();
      const r = await ovGenImage(chat, roleId, '线下邂逅场景背景：' + desc, { withRef: false });
      gBusy = false;
      if (!view.isConnected) return;
      if (r.ok) {
        draft.customScene = r.image;
        draft.customSceneName = desc.slice(0, 14);
        draft.scene = 'custom';
      } else VP.toast(r.error || '生成失败', true);
      paint();
    };
    const bind = () => {
      const skip = view.querySelector('#ovGSkip');
      if (skip) skip.onclick = () => finish(true);
      const skipIcon = view.querySelector('#ovGSkipIcon');
      if (skipIcon) skipIcon.onclick = () => finish(true);
      const prevTop = view.querySelector('#ovGPrevTop');
      if (prevTop) prevTop.onclick = () => { step = Math.max(1, step - 1); paint(); };
      const next = view.querySelector('#ovGNext');
      if (next) next.onclick = () => { step = Math.min(3, step + 1); paint(); };
      const prev = view.querySelector('#ovGPrev');
      if (prev) prev.onclick = () => { step = Math.max(1, step - 1); paint(); };
      const done = view.querySelector('#ovGDone');
      if (done) done.onclick = () => finish(false);

      const refChg = view.querySelector('#ovGRefChange');
      if (refChg) refChg.onclick = () => ovOpenRefPicker(view, {
        role, roleId, stage: draft, target: 'ref', chat, onDone: () => paint()
      });
      view.querySelectorAll('[data-slot]').forEach(b => {
        b.onclick = () => ovOpenRefPicker(view, {
          role, roleId, stage: draft, target: b.dataset.slot, chat, onDone: () => paint()
        });
      });
      view.querySelectorAll('[data-gscene]').forEach(b => {
        b.onclick = () => { draft.scene = b.dataset.gscene; paint(); };
      });
      const addC = view.querySelector('#ovGAddCustom');
      if (addC) addC.onclick = uploadScene;
      const up = view.querySelector('#ovGUpload');
      if (up) up.onclick = uploadScene;
      const inp = view.querySelector('#ovGPrompt');
      if (inp) inp.oninput = () => { promptText = inp.value; };
      const gb = view.querySelector('#ovGGen');
      if (gb) gb.onclick = genScene;
    };
    paint();
    return view;
  }
  VP.registerView('offlineGuide', renderOfflineGuide);


  /* ===== 对外最小接口（线上聊天触发转入线下邂逅 / 结束邂逅总结共用） =====
     只暴露既有函数，不改变任何线下邂逅内部行为。 */
  VP.offline = {
    listRoleChats,
    getChat,
    createChat,
    summarizeEncounter,
    enterChat: (chat, role, from) => enterChat(chat, role, from)
  };
})();
