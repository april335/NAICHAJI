/* ===== util.js · 通用工具（VP 命名空间） ===== */
window.VP = window.VP || {};

/* ---------- 视图元素工厂与注册表（必须最先定义：视图文件加载时即注册） ---------- */
VP.h = (cls, tag) => {
  const el = document.createElement(tag || 'div');
  el.className = cls;
  return el;
};
VP._views = {};
VP.registerView = (id, renderFn) => { VP._views[id] = renderFn; };

/* ---------- 全局返回箭头：所有导航返回按钮共用同一份加粗 SVG ----------
   只替换按钮内部的文字箭头，不动按钮本身、class、事件与跳转逻辑。 */
VP.BACK_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
VP.normalizeBackIcons = (root) => {
  const scope = (root && root.querySelectorAll) ? root : document;
  scope.querySelectorAll('button.back').forEach((btn) => {
    if (btn.querySelector('svg')) return;
    const t = btn.textContent.trim();
    if (t === '←' || t === '‹' || t === '<') btn.innerHTML = VP.BACK_SVG;
  });
};

/* 不依赖安全上下文：crypto.randomUUID 在非 HTTPS / WebView 下可能不存在或整个 crypto 都不可用 */
VP.uuid = () => {
  const g = (typeof window !== 'undefined') ? window : {};
  if (g.crypto && typeof g.crypto.randomUUID === 'function') return g.crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
    + Math.random().toString(36).slice(2, 6);
};

VP.now = () => Date.now();

VP.esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/* 统一空态：图标 + 主文案 + 说明 + 可选主按钮
   用法：VP.empty({ icon:'📷', title:'还没有照片', sub:'说明', cta:'去发一条', id:'xxx' })
   直接传字符串时保持旧行为：VP.empty('暂无内容') → <div class="empty">暂无内容</div> */
VP.empty = (o) => {
  if (o == null || typeof o === 'string') return `<div class="empty">${VP.esc(o)}</div>`;
  const icon = o.icon ? `<div class="e-ico" aria-hidden="true">${o.icon}</div>` : '';
  const title = o.title ? `<div class="e-title">${VP.esc(o.title)}</div>` : '';
  const sub = o.sub ? `<div class="e-sub">${VP.esc(o.sub)}</div>` : '';
  const cta = o.cta ? `<button type="button" class="e-cta"${o.id ? ` id="${VP.esc(o.id)}"` : ''}>${VP.esc(o.cta)}</button>` : '';
  return `<div class="empty">${icon}${title}${sub}${cta}</div>`;
};

VP.fmtTime = (ts) => {
  const d = new Date(ts), n = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (VP.fmtDate(d) === VP.fmtDate(n)) return hm;
  const yest = new Date(n.getTime() - 864e5);
  if (VP.fmtDate(d) === VP.fmtDate(yest)) return '昨天';
  if (d.getFullYear() === n.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
VP.fmtDate = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
/* 朋友圈专用日期标签：今天 / 昨天 / X月X日（复用 fmtDate 判定，不改变会话列表的 HH:mm 规则） */
VP.fmtMomentDay = (ts) => {
  const d = new Date(ts), n = new Date();
  if (VP.fmtDate(d) === VP.fmtDate(n)) return '今天';
  const yest = new Date(n.getTime() - 864e5);
  if (VP.fmtDate(d) === VP.fmtDate(yest)) return '昨天';
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};
VP.fmtFull = (ts) => {
  const d = new Date(ts);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/* toast（轻量即时提示，全局单例）
   第三个参数 opts.top = true 时显示在首页顶部（删除角色后的「角色已删除」提示）。 */
VP.toast = (msg, isErr, opts) => {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.toggle('err', !!isErr);
  t.classList.toggle('top', !!(opts && opts.top));
  t.classList.add('show');
  clearTimeout(VP._toastTimer);
  VP._toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
};

/* ---------- 独立操作结果条 ----------
   与 toast 不同：按 key 分区，各操作只更新自己的容器，互不覆盖；
   结果常驻显示（不自动消失），并跨视图保留（切页后由 app.js 的 show() 重新渲染）。
   用法：HTML 里放 <div class="op-result" data-feedback-for="apiTest" hidden></div>
        JS  里 VP.feedback('apiTest', '测试连通', '成功 · …', 'ok' | 'err' | 'busy') */
VP._feedback = {};
VP.renderFeedback = (root) => {
  const scope = root || document.getElementById('content') || document;
  scope.querySelectorAll('[data-feedback-for]').forEach(box => {
    const key = box.dataset.feedbackFor;
    const f = VP._feedback[key];
    if (!f) {
      box.hidden = true;
      box.innerHTML = '';
      box.className = 'op-result';
      return;
    }
    box.hidden = false;
    box.className = 'op-result ' + (f.state === 'err' ? 'err' : f.state === 'busy' ? 'busy' : 'ok');
    box.innerHTML =
      '<div class="op-result-hd"><span class="op-result-tag">' + VP.esc(f.title) + '</span>' +
      '<button class="op-result-x" type="button" aria-label="关闭提示">×</button></div>' +
      '<div class="op-result-tx">' + VP.esc(f.text) + '</div>';
    const x = box.querySelector('.op-result-x');
    if (x) x.onclick = () => VP.clearFeedback(key);
  });
};
VP.feedback = (key, title, text, state) => {
  (VP._feedback = VP._feedback || {})[key] = {
    title: title || '操作结果',
    text: String(text == null ? '' : text),
    state: state || 'ok',
    at: VP.now()
  };
  VP.renderFeedback();
};
VP.clearFeedback = (key) => {
  if (VP._feedback) delete VP._feedback[key];
  VP.renderFeedback();
};

/* 通讯模块弹窗标记：仅在对话通讯相关页面打开的弹窗走微信式外观，不波及其它模块 */
function markWxDialog(dlg) {
  const wxViews = /^(chats|contacts|moments|mine|chat|groupChat|groupList|chatSetting|chatNotify|chatBackground|chatsettings|chatsettingsNotify|chatsettingsAi|stickerManage|wallet|walletLogs)$/;
  if (dlg) dlg.classList.toggle('wx-dialog', wxViews.test(VP.currentView || ''));
}

/* 通用弹窗：VP.alert({title, html, okText, danger, onOk, noCancel, onMount})
   onMount(dlg) 在内容挂载后调用，用来绑输入联动 / 禁用按钮；
   onOk 返回 false 时弹窗保持打开（校验不通过），其余返回值（含 Promise）一律照旧关闭。 */
VP.alert = (opt) => {
  const mask = document.getElementById('maskGeneric');
  const dlg = document.getElementById('dialogGeneric');
  dlg.innerHTML = `
    ${opt.title ? `<div class="h">${VP.esc(opt.title)}</div>` : ''}
    <div class="c">${opt.html || ''}</div>
    <div class="foot">
      ${opt.noCancel ? '' : '<button data-x="cancel">取消</button>'}
      <button class="primary" data-x="ok">${VP.esc(opt.okText || '确定')}</button>
    </div>`;
  markWxDialog(dlg);
  mask.classList.add('show');
  dlg.onclick = (e) => {
    const b = e.target.closest('[data-x]');
    if (!b || b.disabled) return;
    if (b.dataset.x === 'ok' && opt.onOk) {
      const r = opt.onOk();
      if (r === false) return;          // 校验未通过：不关闭
      mask.classList.remove('show');
      return;
    }
    mask.classList.remove('show');
  };
  mask.onclick = (e) => { if (e.target === mask) mask.classList.remove('show'); };
  if (typeof opt.onMount === 'function') { try { opt.onMount(dlg, mask); } catch (e) { console.warn('[VP] onMount', e); } }
};
VP.confirm = (title, html, onOk) => VP.alert({ title, html, okText: '确认', onOk });

/* 二次确认（危险操作） */
VP.confirmDanger = (title, html, onOk) =>
  VP.alert({ title, html, okText: '确认执行', onOk });

/* 下拉选择弹窗：VP.pick({title, options:[{value,label}], value, onPick}) */
VP.pick = (opt) => {
  const mask = document.getElementById('maskGeneric');
  const dlg = document.getElementById('dialogGeneric');
  const rows = opt.options.map(o => `
    <div class="sel" data-v="${VP.esc(o.value)}" style="cursor:pointer;${o.value === opt.value ? 'border-color:var(--ui-primary);color:var(--ui-primary);background:var(--ui-primary-soft);font-weight:600' : ''}">
      <span>${VP.esc(o.label)}</span><span>${o.value === opt.value ? '✓' : ''}</span>
    </div>`).join('');
  dlg.innerHTML = `
    <div class="h">${VP.esc(opt.title)}</div>
    <div class="c">${rows || '<div class="empty" style="padding:20px">暂无可选项</div>'}</div>
    <div class="foot"><button data-x="cancel">取消</button></div>`;
  markWxDialog(dlg);
  mask.classList.add('show');
  dlg.onclick = (e) => {
    const s = e.target.closest('[data-v]');
    if (s) { mask.classList.remove('show'); opt.onPick(s.dataset.v); return; }
    if (e.target.closest('[data-x]')) mask.classList.remove('show');
  };
  mask.onclick = (e) => { if (e.target === mask) mask.classList.remove('show'); };
};

/* 会话设置面板（单聊 / 群聊共用）
   VP.sessionSheet({ title, items:[{ id, icon, label, desc, danger, onClick }] }) */
VP.sessionSheet = (opt) => {
  opt = opt || {};
  const mask = document.getElementById('maskGeneric');
  const dlg = document.getElementById('dialogGeneric');
  if (!mask || !dlg) return;
  const items = opt.items || [];
  const rows = items.map(it => `
    <div class="sel" data-item="${VP.esc(it.id)}" style="cursor:pointer;${it.danger ? 'color:#e5484d;' : ''}">
      <span>${it.icon ? it.icon + ' ' : ''}${VP.esc(it.label)}</span>
      <span style="color:#c3c9cf;font-weight:400">${it.desc ? VP.esc(it.desc) : ''} ›</span>
    </div>`).join('');
  dlg.innerHTML = `
    <div class="h">${VP.esc(opt.title || '会话设置')}</div>
    <div class="c">${rows || '<div class="empty" style="padding:20px">暂无设置项</div>'}</div>
    <div class="foot"><button data-x="cancel">取消</button></div>`;
  markWxDialog(dlg);
  mask.classList.add('show');
  dlg.onclick = (e) => {
    const s = e.target.closest('[data-item]');
    if (s) {
      mask.classList.remove('show');
      const it = items.find(i => i.id === s.dataset.item);
      if (it && typeof it.onClick === 'function') it.onClick();
      return;
    }
    if (e.target.closest('[data-x]')) mask.classList.remove('show');
  };
  mask.onclick = (e) => { if (e.target === mask) mask.classList.remove('show'); };
};

/* 角色设定（全局）：全局人设 / 说话风格 / 回复规则，单聊与群聊共用同一份 */
VP.globalRoleDialog = async () => {
  let st = {};
  try { st = (await VP.store.getSettings()) || {}; } catch (e) { st = {}; }
  const g = st.globalRole || {};
  VP.alert({
    title: '角色设定（全局）',
    html: `
      <div class="msg-edit-tip">全局人设与记忆由所有会话共用，保存后单聊与群聊同时生效。</div>
      <textarea id="grPersona" class="gr-input" rows="3" placeholder="人设：身份、性格、背景">${VP.esc(g.persona || '')}</textarea>
      <textarea id="grStyle" class="gr-input" rows="2" placeholder="说话风格：语气、用词、口头禅">${VP.esc(g.style || '')}</textarea>
      <textarea id="grRules" class="gr-input" rows="2" placeholder="回复规则：长度、是否提问、禁忌">${VP.esc(g.rules || '')}</textarea>`,
    okText: '保存',
    onOk: async () => {
      const dlg = document.getElementById('dialogGeneric');
      const val = (sel) => {
        const el = dlg && dlg.querySelector(sel);
        return el ? String(el.value || '').trim() : '';
      };
      await VP.store.saveSettings({
        globalRole: { persona: val('#grPersona'), style: val('#grStyle'), rules: val('#grRules') }
      });
      VP.toast('角色设定已保存（全局生效）');
    }
  });
};

/* 会话免打扰：按会话 id 存本机（'s:'+会话id / 'g:'+群id） */
const MUTE_KEY = 'vp_session_mute';
VP.sessionMuted = (key) => {
  try {
    const m = JSON.parse(localStorage.getItem(MUTE_KEY) || '{}');
    return !!m[key];
  } catch (e) { return false; }
};
VP.setSessionMuted = (key, on) => {
  let m = {};
  try { m = JSON.parse(localStorage.getItem(MUTE_KEY) || '{}') || {}; } catch (e) { m = {}; }
  if (on) m[key] = 1; else delete m[key];
  try { localStorage.setItem(MUTE_KEY, JSON.stringify(m)); } catch (e) { /* 隐私模式忽略 */ }
};
/* 会话级设置：chat_setting_{chatId} */
VP.chatSetting = (chatId) => {
  try { return JSON.parse(localStorage.getItem('chat_setting_' + chatId) || '{}') || {}; } catch (e) { return {}; }
};
VP.saveChatSetting = (chatId, patch) => {
  const next = Object.assign({}, VP.chatSetting(chatId), patch || {});
  try { localStorage.setItem('chat_setting_' + chatId, JSON.stringify(next)); } catch (e) { /* 隐私模式忽略 */ }
  return next;
};
/* 群内是否允许 AI 主动发言：默认开，按群独立 */
VP.groupAutoSpeak = (chatId) => VP.chatSetting(chatId).autoSpeak !== false;

/* 生图参考图体积上限（base64 字符数，约 6MB）：
   超过则本次请求不携带参考图，避免超出大多数生图 API 的单请求体积上限 */
VP.REF_IMAGE_MAX = 6 * 1024 * 1024;
VP.refImageSizeText = (len) => (Number(len || 0) / 1048576).toFixed(1) + ' MB';
/* 删除会话：整条 chat_setting_{chatId} 一并清除
   （含 refImage / refEnabled / refWeight / autoImage，以及同级的 proactive、autoSpeak） */
VP.clearChatSetting = (chatId) => {
  try { localStorage.removeItem('chat_setting_' + chatId); } catch (e) { /* 隐私模式忽略 */ }
};

/* ===== AI 主动消息：全局配置（只写 global_config_proactive，绝不碰 chat_setting_*） ===== */
const PROACTIVE_GKEY = 'global_config_proactive';
const PROACTIVE_DEFAULT = { enabled: false, intervalMin: 60, dailyLimit: 5, quietStart: '22:00', quietEnd: '08:00' };
VP.getGlobalProactive = () => {
  try { return Object.assign({}, PROACTIVE_DEFAULT, JSON.parse(localStorage.getItem(PROACTIVE_GKEY) || '{}') || {}); }
  catch (e) { return Object.assign({}, PROACTIVE_DEFAULT); }
};
VP.saveGlobalProactive = (patch) => {
  const next = Object.assign({}, VP.getGlobalProactive(), patch || {});
  try { localStorage.setItem(PROACTIVE_GKEY, JSON.stringify(next)); } catch (e) { /* 忽略 */ }
  return next;
};
/* 会话级主动消息：只写 chat_setting_{chatId}.proactive */
VP.getChatProactiveRaw = (chatId) => {
  const p = VP.chatSetting(chatId).proactive;
  return (p && p.mode === 'custom') ? p : { mode: 'inherit' };
};
VP.saveChatProactive = (chatId, patch) => {
  const cur = VP.getChatProactiveRaw(chatId);
  const next = Object.assign({ mode: 'custom', enabled: true }, cur, patch || {});
  VP.saveChatSetting(chatId, { proactive: next });
  return next;
};
VP.resetChatProactive = (chatId) => {
  VP.saveChatSetting(chatId, { proactive: { mode: 'inherit' } });
};
/* 取值优先级：custom 读本会话；否则读全局。免打扰时段一律读全局 */
VP.effectiveProactive = (chatId) => {
  const g = VP.getGlobalProactive();
  const c = VP.getChatProactiveRaw(chatId);
  if (c.mode === 'custom') {
    return {
      enabled: c.enabled !== false,
      intervalMin: Number(c.intervalMin) || g.intervalMin,
      dailyLimit: Number(c.dailyLimit) || g.dailyLimit,
      quietStart: g.quietStart, quietEnd: g.quietEnd,
      mode: 'custom'
    };
  }
  return Object.assign({}, g, { mode: 'inherit' });
};
function proactiveQuiet(cfg, ts) {
  const toMin = (t) => { const p = String(t || '00:00').split(':'); return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0); };
  const a = toMin(cfg.quietStart), b = toMin(cfg.quietEnd);
  const d = new Date(ts); const cur = d.getHours() * 60 + d.getMinutes();
  return a === b ? false : (a < b ? (cur >= a && cur < b) : (cur >= a || cur < b));
}
/* 每日计数：daily_count_{chatId} = { date:'YYYY-MM-DD', count:N } */
VP.proactiveCount = (chatId) => {
  const key = 'daily_count_' + chatId;
  const today = new Date().toISOString().slice(0, 10);
  let o = null;
  try { o = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { o = null; }
  if (!o || o.date !== today) return { date: today, count: 0 };
  return { date: today, count: Number(o.count) || 0 };
};
VP.bumpProactiveCount = (chatId) => {
  const c = VP.proactiveCount(chatId);
  const next = { date: c.date, count: c.count + 1 };
  try { localStorage.setItem('daily_count_' + chatId, JSON.stringify(next)); } catch (e) { /* 忽略 */ }
  return next;
};
VP.clearProactiveCount = (chatId) => { try { localStorage.removeItem('daily_count_' + chatId); } catch (e) { /* 忽略 */ } };
/* 例外会话：只列出 mode='custom' 的会话（只读） */
VP.listProactiveExceptions = async () => {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k.indexOf('chat_setting_') !== 0) continue;
    const chatId = k.slice('chat_setting_'.length);
    let obj = null;
    try { obj = JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { continue; }
    const p = obj && obj.proactive;
    if (!p || p.mode !== 'custom') continue;
    let name = chatId, kind = 'single';
    try {
      const g = await VP.group.getGroup(chatId);
      if (g && g.groupId === chatId) { name = g.groupName || '群聊'; kind = 'group'; }
    } catch (e) { /* 非群即单聊 */ }
    if (kind === 'single') {
      try { const r = await VP.store.getRole(chatId); if (r) name = VP.store.displayName(r); } catch (e) { /* 保留 id */ }
    }
    const cfg = VP.effectiveProactive(chatId);
    out.push({ chatId, name, kind, intervalMin: cfg.intervalMin, dailyLimit: cfg.dailyLimit });
  }
  return out;
};
/* 定时触发：页面打开期间每分钟一次；每次最多补发一条，避免补多条 */
let proactiveTimer = null;
async function proactiveTick() {
  /* 对话通讯设置（comm_settings_v1）为 AI 主动消息总开关；
     显式关闭时本轮直接终止，不再执行 letAiSpeak / group.respond */
  try {
    const cs = JSON.parse(localStorage.getItem('comm_settings_v1') || '{}') || {};
    if (cs.aiEnabled === false) return;
  } catch (e) { /* 读取失败不阻断原有逻辑 */ }
  const now = Date.now();
  try {
    const roles = await VP.store.listRoles();
    for (const role of roles) {
      const cfg = VP.effectiveProactive(role.id);
      if (!cfg.enabled || proactiveQuiet(cfg, now)) continue;
      if (VP.proactiveCount(role.id).count >= cfg.dailyLimit) continue;
      const rows = (await VP.db.getAll('chatMessages')).filter(m => m && m.sessionId === role.id);
      const last = rows.reduce((t, m) => Math.max(t, Number(m.createTime || 0)), 0);
      if (last && now - last < cfg.intervalMin * 60000) continue;
      await VP.flow.letAiSpeak(role.id);
      VP.bumpProactiveCount(role.id);
      break;
    }
  } catch (e) { /* 单次失败不影响下一次 */ }
  try {
    const groups = await VP.group.listGroups();
    for (const gc of groups) {
      const gid = gc.groupId;
      const cfg = VP.effectiveProactive(gid);
      if (!cfg.enabled || proactiveQuiet(cfg, now)) continue;
      if (VP.proactiveCount(gid).count >= cfg.dailyLimit) continue;
      const rows = (await VP.db.getAll('groupMessages')).filter(m => m && m.groupId === gid);
      const last = rows.reduce((t, m) => Math.max(t, Number(m.createTime || 0)), 0);
      if (last && now - last < cfg.intervalMin * 60000) continue;
      await VP.group.respond(gid, [], { force: true });
      VP.bumpProactiveCount(gid);
      break;
    }
  } catch (e) { /* 忽略 */ }
}
VP.startProactive = () => {
  if (proactiveTimer) return;
  proactiveTimer = setInterval(() => { proactiveTick(); }, 60000);
};
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => { try { VP.startProactive(); } catch (e) { /* 忽略 */ } }, 5000);
});

/* 消息通知设置弹窗（单聊 / 群聊共用），只改本机会话免打扰标记 */
VP.notifySettings = (key, onDone) => {
  const muted = VP.sessionMuted(key);
  VP.alert({
    title: '消息通知设置',
    html: '<div class="msg-edit-tip">开启免打扰后，该会话不再显示未读红点；消息仍会正常收取。</div>',
    okText: muted ? '关闭免打扰' : '开启免打扰',
    onOk: () => {
      VP.setSessionMuted(key, !muted);
      VP.toast(muted ? '已关闭免打扰' : '已开启免打扰');
      if (typeof onDone === 'function') onDone();
    }
  });
};

/* 文件下载 */
VP.download = (filename, text, mime) => {
  const blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
};

/* 通用：挂到 DOM 后再点击，避免 WebView/部分浏览器下 change 不触发；用完清理 */
VP._mountAndClick = (inp) => {
  inp.style.position = 'fixed';
  inp.style.left = '-9999px';
  inp.style.top = '0';
  inp.style.opacity = '0';
  inp.style.width = '1px';
  inp.style.height = '1px';
  document.body.appendChild(inp);
  // 兜底清理：用户取消选择时不会触发 change，定时移除避免 DOM 堆积
  const cleanup = () => { if (inp.parentNode) inp.parentNode.removeChild(inp); };
  inp._cleanup = cleanup;
  setTimeout(cleanup, 1000 * 60 * 5);
  try { inp.click(); } catch (e) { cleanup(); }
};

/* 选择文件 → 读取文本 */
VP.pickTextFile = (accept, cb) => {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept || '.json,.txt';
  inp.onchange = () => {
    const f = inp.files && inp.files[0];
    if (!f) { if (inp._cleanup) inp._cleanup(); return; }
    const r = new FileReader();
    r.onload = () => { cb(f, r.result); if (inp._cleanup) inp._cleanup(); };
    r.onerror = () => { VP.toast('文件读取失败', true); if (inp._cleanup) inp._cleanup(); };
    r.readAsText(f, 'utf-8');
  };
  VP._mountAndClick(inp);
};

/* 选择多个文件 → 逐个读取文本（世界书库批量导入）。
   回调统一拿到 [{ file, name, text, error }]，单个文件读失败不影响其他文件。
   只做本地读取，不解析、不上传，解析交给调用方。 */
VP.pickTextFiles = (accept, cb, opts) => {
  opts = opts || {};
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = accept || '.json,.txt,.md';
  inp.multiple = true;
  inp.onchange = () => {
    const files = Array.from(inp.files || []);
    const cleanup = () => { if (inp._cleanup) inp._cleanup(); };
    if (!files.length) { cleanup(); return; }
    const limit = Number(opts.maxCount) > 0 ? Number(opts.maxCount) : 50;
    const list = files.slice(0, limit);
    const out = new Array(list.length);
    let left = list.length;
    const done = () => { if (--left === 0) { cleanup(); cb(out.filter(Boolean)); } };
    list.forEach((f, i) => {
      const r = new FileReader();
      r.onload = () => { out[i] = { file: f, name: f.name || ('文件' + (i + 1)), text: r.result }; done(); };
      r.onerror = () => { out[i] = { file: f, name: f.name || ('文件' + (i + 1)), text: '', error: '文件读取失败' }; done(); };
      try { r.readAsText(f, 'utf-8'); } catch (e) { out[i] = { file: f, name: f.name || ('文件' + (i + 1)), text: '', error: '文件读取失败' }; done(); }
    });
    if (files.length > limit) VP.toast(`一次最多导入 ${limit} 个文件，多余 ${files.length - limit} 个已跳过`, true);
  };
  VP._mountAndClick(inp);
};

/* 选择图片 → 读取 dataURL。
   opts.multiple  允许多选（相册一次发多张）
   opts.maxCount  多选时最多收几张（默认 9，与微信一致）
   opts.maxMB     单张体积上限（默认 3MB，压缩后落库，不塞原图）
   回调统一拿到 [{ file, dataUrl }]，单选时数组长度 1。
   超限的文件跳过并轻提示，不会整批失败 —— 用户选 9 张只坏 1 张时其余照发。 */
VP.pickImageFiles = (cb, opts) => {
  opts = opts || {};
  const multiple = !!opts.multiple;
  const maxCount = Number(opts.maxCount) > 0 ? Number(opts.maxCount) : 9;
  const maxMB = Number(opts.maxMB) > 0 ? Number(opts.maxMB) : 3;
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  if (multiple) inp.multiple = true;
  inp.onchange = () => {
    const all = Array.prototype.slice.call(inp.files || []);
    if (inp._cleanup) inp._cleanup();
    if (!all.length) return;
    let files = multiple ? all.slice(0, maxCount) : [all[0]];
    if (multiple && all.length > maxCount) {
      VP.toast(`一次最多发 ${maxCount} 张，已选前 ${maxCount} 张`, true);
    }
    const tooBig = files.filter(f => f.size > maxMB * 1024 * 1024);
    if (tooBig.length) {
      VP.toast(`已跳过 ${tooBig.length} 张超过 ${maxMB}MB 的图片`, true);
      files = files.filter(f => f.size <= maxMB * 1024 * 1024);
    }
    if (!files.length) return;
    /* 逐张读成 dataURL，全部读完后一次性回调，顺序与用户选择的顺序一致 */
    const out = new Array(files.length);
    let left = files.length, failed = 0;
    files.forEach((f, i) => {
      const r = new FileReader();
      r.onload = () => {
        out[i] = { file: f, dataUrl: r.result };
        if (--left === 0) finish();
      };
      r.onerror = () => {
        failed++;
        if (--left === 0) finish();
      };
      r.readAsDataURL(f);
    });
    const finish = () => {
      if (failed) VP.toast(`${failed} 张图片读取失败`, true);
      cb(out.filter(Boolean));
    };
  };
  VP._mountAndClick(inp);
};

/* 单选版本（头像、封面、礼物图等仍走这里，行为与以前完全一致） */
VP.pickImageFile = (cb, opts) => {
  VP.pickImageFiles((list) => { if (list[0]) cb(list[0].file, list[0].dataUrl); },
    Object.assign({ multiple: false }, opts || {}));
};

/* 压缩图片 dataURL 到指定宽度，控制 IndexedDB 体积 */
VP.shrinkImage = (dataUrl, maxW, cb) => {
  const img = new Image();
  img.onload = () => {
    const scale = Math.min(1, maxW / img.width);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    try { cb(c.toDataURL('image/jpeg', 0.82)); }
    catch (e) { cb(dataUrl); }
  };
  img.onerror = () => cb(dataUrl);
  img.src = dataUrl;
};

/* 汉字首字母（拼音索引：利用 ICU zh 拼音排序与各字母首音节边界字比较） */
VP.pinyinInitial = (() => {
  const BOUND = ['吖', '八', '擦', '搭', '屙', '发', '噶', '哈', '击', '咔', '垃', '妈', '拿', '哦', '趴', '七', '然', '撒', '塌', '挖', '昔', '押', '匝'];
  const LETTERS = 'ABCDEFGHJKLMNOPQRSTWXYZ'.split('');
  return (ch) => {
    if (!ch) return '#';
    const code = ch.codePointAt(0);
    if (code < 128) return /[a-z]/i.test(ch) ? ch.toUpperCase() : '#';
    for (let i = BOUND.length - 1; i >= 0; i--) {
      if (ch.localeCompare(BOUND[i], 'zh-Hans-CN') >= 0) return LETTERS[i];
    }
    return '#';
  };
})();

/* 头像 HTML */
VP.avatarHtml = (role, cls) => {
  cls = cls || '';
  const color = (role && role.avatarColor) || '#7d8f9e';
  const initial = role ? VP.esc(String(role.name || '?').slice(0, 1)) : '?';
  if (role && role.avatar) {
    return `<div class="avatar ${cls}"><img src="${role.avatar}" alt=""></div>`;
  }
  return `<div class="avatar ${cls}" style="background:${color}">${initial}</div>`;
};

/* 好友来源标签映射：aiFriendRelations.friendOrigin → 展示文案（只读展示，不可编辑）。
   新增来源类型只需在 LABELS 里加一行，通讯录 / 资料页渲染逻辑无需改动；
   无该字段或其他未知值一律返回空串，保持老好友界面干净。 */
VP.friendSrc = {
  LABELS: { offlineMeet: '线下初识' },
  label(origin) {
    const k = String(origin || '');
    return Object.prototype.hasOwnProperty.call(this.LABELS, k) ? this.LABELS[k] : '';
  }
};

/* token 粗略估算：中文约 1 字/token，英文约 4 字符/token */
VP.estimateTokens = (text) => {
  if (!text) return 0;
  const cjk = (text.match(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/g) || []).length;
  const rest = text.length - cjk;
  return Math.ceil(cjk + rest / 4);
};

/* 动态加载外部脚本（本地文件用，禁止指向 CDN） */
VP.loadScript = (url, timeout) => new Promise((resolve, reject) => {
  if (VP._loadedScripts && VP._loadedScripts[url]) return resolve();
  const s = document.createElement('script');
  s.src = url;
  const timer = setTimeout(() => { s.remove(); reject(new Error('脚本加载超时')); }, timeout || 15000);
  s.onload = () => { clearTimeout(timer); (VP._loadedScripts = VP._loadedScripts || {})[url] = 1; resolve(); };
  s.onerror = () => { clearTimeout(timer); s.remove(); reject(new Error('脚本加载失败')); };
  document.head.appendChild(s);
});

/* ---------- 全屏加载层（读取 / 解析文件时用，挡住重复点击） ----------
   VP.busy('正在解析 docx…') 显示；VP.busyEnd() 关闭。同屏只有一个，可反复覆盖文案。 */
VP.busy = (text) => {
  const host = document.getElementById('screenRoot') || document.body;
  let el = document.getElementById('vpBusy');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vpBusy';
    el.className = 'vp-busy';
    el.innerHTML = '<div class="vp-busy-box"><span class="vp-busy-spin"></span><span class="vp-busy-tx"></span></div>';
    host.appendChild(el);
  }
  const tx = el.querySelector('.vp-busy-tx');
  if (tx) tx.textContent = text || '处理中…';
  el.classList.add('show');
};
VP.busyEnd = () => {
  const el = document.getElementById('vpBusy');
  if (el) el.classList.remove('show');
};

/* ============ docx 本地解析（mammoth，lib/mammoth.browser.min.js） ============
   库随项目打包，不走 CDN，断网 / APK 内都能解析。任何失败都转成带 code 的错误，
   由 UI 用固定中文文案提示（见 docxErrorText），不把原始异常抛给用户。 */
const MAMMOTH_URL = 'lib/mammoth.browser.min.js';
VP.DOCX_WARN_BYTES = 2 * 1024 * 1024;      // 超过 2MB 提示「可能耗时较长」

function docxErr(code, raw) {
  const msg = code === 'NO_LIB' ? 'docx 解析库未加载'
    : code === 'READ_FAIL' ? '文件读取失败'
      : 'docx 解析失败';
  const e = new Error(msg);
  e.code = code;
  if (raw) e.raw = raw;
  return e;
}

/* 需要展示给用户的中文提示；返回 null 表示不是 docx 链路的错误，交给调用方处理 */
VP.docxErrorText = (err) => {
  const code = err && err.code;
  if (code === 'NO_LIB') return 'docx 解析库未加载（lib/mammoth.browser.min.js 缺失），暂时无法读取 docx；可改用 txt / md 导入';
  if (code === 'READ_FAIL') return '文件读取失败，请重试或换个文件';
  if (code === 'PARSE_FAIL') return 'docx 解析失败，可另存为 txt 或 md 后再导入';
  return null;
};

/* 库是否已就绪（用于「先判断库是否已加载」） */
VP.docxLibReady = () => !!(window.mammoth && typeof window.mammoth.extractRawText === 'function');

/* 按需加载本地库，成功后复用；失败统一抛 NO_LIB */
VP.loadMammoth = () => {
  if (VP.docxLibReady()) return Promise.resolve(window.mammoth);
  if (VP._mammothP) return VP._mammothP;
  VP._mammothP = VP.loadScript(MAMMOTH_URL, 20000)
    .then(() => {
      if (!VP.docxLibReady()) throw docxErr('NO_LIB');
      return window.mammoth;
    })
    .catch((e) => { VP._mammothP = null; throw docxErr('NO_LIB', e); });
  return VP._mammothP;
};

/* 读取 docx → 纯文本。失败抛 NO_LIB / READ_FAIL / PARSE_FAIL */
VP.extractDocxText = async (file) => {
  if (!file) throw docxErr('READ_FAIL');
  const mammoth = await VP.loadMammoth();
  let buf;
  try { buf = await file.arrayBuffer(); } catch (e) { throw docxErr('READ_FAIL', e); }
  try {
    const res = await mammoth.extractRawText({ arrayBuffer: buf });
    return String((res && res.value) || '');
  } catch (e) {
    throw docxErr('PARSE_FAIL', e);
  }
};

/* 文件大小提示文案：>2MB 时额外说明可能耗时较长 */
VP.docxSizeHint = (file) => {
  const size = Number((file && file.size) || 0);
  const mb = (size / 1048576).toFixed(1);
  return size > VP.DOCX_WARN_BYTES
    ? `（${mb} MB，文件较大，解析可能需要较长时间）`
    : (size ? `（${Math.max(1, Math.round(size / 1024))} KB）` : '');
};
