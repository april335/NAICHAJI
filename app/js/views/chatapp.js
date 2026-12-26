/* ===== chatapp.js · 对话通讯 APP：会话列表 / 通讯录 / 朋友圈 + 互相介绍 ===== */
(() => {

  /* 朋友圈图标：圆形轮廓 + 内部三段等长弧线构成的光圈（纯内联 SVG，无图片/外部依赖）。
     三段弧各 100°、留 20° 缺口，半径 5.6 与外圈 r=9 同心；stroke-width 与其余三个图标一致为 1.6。 */
  const MOMENTS_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12.97 6.49A5.6 5.6 0 0 1 17.26 13.92"/><path d="M16.29 15.6A5.6 5.6 0 0 1 7.71 15.6"/><path d="M6.74 13.92A5.6 5.6 0 0 1 11.03 6.49"/></svg>`;
  const MINE_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3.4"/><path d="M5 19c0-3.3 3.1-5.2 7-5.2s7 1.9 7 5.2"/></svg>`;
  /* 朋友圈右上角相机图标（微信是相机图标而不是「发布」文字；功能仍走原 #pubBtn 点击） */
  const CAMERA_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 8.2h2.5l1.3-2.1h8l1.3 2.1h2.5a1.4 1.4 0 0 1 1.4 1.4v8.2a1.4 1.4 0 0 1-1.4 1.4H4.2a1.4 1.4 0 0 1-1.4-1.4V9.6a1.4 1.4 0 0 1 1.4-1.4z"/><circle cx="12" cy="13.3" r="3.2"/></svg>`;

  const TABBAR = (on) => `
    <div class="tabbar">
      <button class="tab ${on === 'chats' ? 'on' : ''}" data-tab="chats"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 5h16v11H8l-4 4V5z" stroke-linejoin="round"/></svg>微信</button>
      <button class="tab ${on === 'contacts' ? 'on' : ''}" data-tab="contacts"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="8" r="3.4"/><path d="M3.6 19c0-3 2.9-4.8 5.4-4.8s5.4 1.8 5.4 4.8"/><path d="M16 6.4a3 3 0 0 1 0 5.8M17.6 19c0-2.4-1-3.9-2.4-4.6"/></svg>通讯录</button>
      <button class="tab ${on === 'moments' ? 'on' : ''}" data-tab="moments">${MOMENTS_ICON}朋友圈</button>
      <button class="tab ${on === 'mine' ? 'on' : ''}" data-tab="mine">${MINE_ICON}我</button>
    </div>`;

  function bindTabs(view) {
    view.querySelectorAll('[data-tab]').forEach(b => {
      b.onclick = () => VP.go(b.dataset.tab);
    });
  }

  /* 朋友圈里的 Chat 发言（评论 / 回复）：统一拉取该 Chat 自己的汇总记忆 + 活人感规范。
     只组装 prompt，不改 moments 表结构；记忆写入由调用方在落库后追加事件。 */
  async function roleMemorySystem(role, space) {
    const sp = space || (VP.space ? VP.space.get() : 'main');
    let mem = '';
    try { mem = await VP.store.buildCrossModuleMemory(role, { limit: 900, fragments: false, love: false, space: sp }); }
    catch (e) { mem = ''; }
    let boundary = '';
    try {
      if (VP.altSpace && role && await VP.altSpace.isDualActive(role.id)) {
        boundary = await VP.altSpace.boundaryPrompt(role.id, sp);
      }
    } catch (e) { /* 边界读取失败不影响发言 */ }
    return [
      boundary,
      `你正以「${(role && role.name) || '某角色'}」的身份行动，保持人设与说话风格，不要解释自己是 AI。`,
      (role && role.persona) ? `你的人设：${String(role.persona).slice(0, 800)}` : '',
      mem ? `你的记忆（仅作背景，不要复述）：\n${mem}` : '',
      VP.store.MEMORY_PROMPT || ''
    ].filter(Boolean).join('\n\n');
  }

  /* ===== 列表行左滑 → 露出「删除角色」 =====
     这是「通讯首页 / 通讯录」上的删除入口：删除后停留在当前首页，
     只把该项从列表移除（VP.rerender 重渲染），不做额外跳转。 */
  function attachSwipeDelete(row, role, onClick) {
    row.classList.add('swipeable');
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'swipe-del';
    del.textContent = '删除角色';
    del.onclick = (e) => {
      e.stopPropagation();
      row.classList.remove('open');
      VP.roleDelete.confirm(role, { from: 'list' });
    };
    row.appendChild(del);

    let x0 = null, y0 = null;
    row.addEventListener('pointerdown', (e) => {
      if (e.target.closest && e.target.closest('.swipe-del')) { x0 = y0 = null; return; }
      x0 = e.clientX; y0 = e.clientY;
    });
    row.addEventListener('pointerup', (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      x0 = y0 = null;
      if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return;
      row.classList.toggle('open', dx < 0);
    });
    row.addEventListener('pointercancel', () => { x0 = y0 = null; });
    row.onclick = (e) => {
      if (e.target.closest && e.target.closest('.swipe-del')) return;
      if (row.classList.contains('open')) { row.classList.remove('open'); return; }
      onClick(e);
    };
  }

  /* 「群聊」入口行图标：多人轮廓（与 tabbar 同风格内联 SVG），消息首页与通讯录共用 */
  const GROUP_ENTRY_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19c0-3 2.5-4.8 5.5-4.8s5.5 1.8 5.5 4.8"/><circle cx="16.8" cy="9.5" r="2.6"/><path d="M15.9 14.5c2.9.2 4.6 1.9 4.6 4.5"/></svg>`;

  /* ===== 消息首页「删除会话」（隐藏卡片，不删数据） =====
     存储位置：localStorage['vp_homeHiddenSessions'] → { 'g:<groupId>': 隐藏时刻, 's:<sessionId>': 隐藏时刻 }。
     只记录隐藏时刻：对应会话/群的最新消息时间晚于隐藏时刻时，卡片自动回到消息首页；
     群本身、群成员、历史消息、群内记忆一律不动（隐藏 ≠ 退群 ≠ 清空聊天记录）。 */
  const HOME_HIDE_KEY = 'vp_homeHiddenSessions';
  function readHomeHidden() {
    try { return JSON.parse(localStorage.getItem(HOME_HIDE_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function hideHomeCard(kind, id) {
    const m = readHomeHidden();
    m[kind + ':' + id] = Date.now();
    try { localStorage.setItem(HOME_HIDE_KEY, JSON.stringify(m)); } catch (e) { /* 写失败仅本次隐藏不生效 */ }
  }
  function homeCardVisible(kind, id, time) {
    const at = readHomeHidden()[kind + ':' + id];
    return !at || (time || 0) > at;
  }

  /* 长按会话条目 → 底部操作菜单；桌面端右键等效触发 */
  function bindRowLongPress(row, buildItems) {
    row.style.webkitUserSelect = 'none';
    row.style.userSelect = 'none';
    let timer = null;
    const fire = () => { timer = null; openRowMenu(buildItems()); };
    const start = () => { if (timer) clearTimeout(timer); timer = setTimeout(fire, 480); };
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    row.addEventListener('touchstart', start, { passive: true });
    row.addEventListener('touchmove', cancel);
    row.addEventListener('touchend', cancel);
    row.addEventListener('touchcancel', cancel);
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); openRowMenu(buildItems()); });
  }
  /* 右上角「＋」/功能菜单：仿微信深色小浮层（贴在触发按钮下方右对齐）。
     只替换展示层，菜单项仍直接调用原有入口，不改任何数据与流程。 */
  function openWxDropdown(anchor, items) {
    if (!anchor || !Array.isArray(items) || !items.length) return;
    const oldMask = document.querySelector('.wx-dd-mask');
    if (oldMask) oldMask.remove();
    const oldPop = document.querySelector('.wx-dd');
    if (oldPop) oldPop.remove();
    const mask = VP.h('div', 'div');
    mask.className = 'wx-dd-mask';
    const pop = VP.h('div', 'div');
    pop.className = 'wx-dd';
    pop.innerHTML = items.map((it, i) => `<button type="button" data-i="${i}">${VP.esc(it.label)}</button>`).join('');
    document.body.appendChild(mask);
    document.body.appendChild(pop);
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth || 150;
    let left = r.right - w + 4;
    left = Math.max(8, Math.min(left, (window.innerWidth || 375) - w - 8));
    pop.style.top = Math.round(r.bottom + 4) + 'px';
    pop.style.left = Math.round(left) + 'px';
    const close = () => { mask.remove(); pop.remove(); };
    mask.onclick = close;
    pop.querySelectorAll('button').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        const it = items[Number(b.dataset.i)];
        close();
        if (it && typeof it.onClick === 'function') it.onClick();
      };
    });
  }

  function openRowMenu(items) {
    const openedAt = Date.now();
    const mask = VP.h('div');
    mask.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.35);display:flex;align-items:flex-end;';
    const sheet = VP.h('div');
    sheet.style.cssText = 'flex:1;background:var(--card,#fff);border-radius:8px 8px 0 0;padding:8px 0 calc(8px + env(safe-area-inset-bottom));';
    sheet.innerHTML = items.map((it, i) =>
      `<div data-mi="${i}" style="padding:13px 18px;font-size:15px;text-align:center;${it.danger ? 'color:#fa5151;font-weight:600;' : ''}">${it.label}</div>`
    ).join('')
      + `<div data-mi="-1" style="padding:13px 18px;font-size:15px;text-align:center;color:var(--ink-3);border-top:1px solid var(--line,#e5e5e5);margin-top:6px;">取消</div>`;
    mask.appendChild(sheet);
    mask.onclick = (e) => {
      /* 长按抬手产生的合成 click 不作为菜单操作（350ms 保护窗） */
      if (Date.now() - openedAt < 350) return;
      const t = e.target.closest('[data-mi]');
      mask.remove();
      const idx = t ? Number(t.dataset.mi) : -1;
      if (idx >= 0 && items[idx] && items[idx].onClick) items[idx].onClick();
    };
    document.body.appendChild(mask);
  }

  /* ============ 会话列表（首屏缓存优先 + 后台静默增量刷新） ============
     生命周期说明：旧实现是 async，串行 await listSessions() → listRoles() 后才返回 view，
     而 VP.app.show() 会先清空 content 再 await 渲染函数，两次全表读取期间就是白屏。
     现在本函数是同步的：读本地快照立即上屏，DB 读取放后台、不阻塞挂载。 */
  function renderChats() {
    const curSpace = VP.space ? VP.space.get() : 'main';
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back aria-label="返回">${VP.BACK_SVG}</button><div class="title">微信${curSpace === 'alt' ? ' · 分身' : ''}</div><button class="act" id="addBtn" aria-label="添加"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5.5v13M5.5 12h13"/></svg></button></div>
      <div class="body">
        <div class="list" id="chatList"></div>
      </div>
      ${TABBAR('chats')}`;

    /* 聊天首页不再有任何群聊跳转入口行（群聊唯一入口固定在通讯录页）：
       本页只渲染会话条目 —— 群会话卡片 + 单聊会话卡片按消息时间倒序混排。 */
    const list = view.querySelector('#chatList');

    let lastSnap = null;
    let groupsCache = null;   /* 当前用户已加入的群（异步加载），与单聊混排 */
    let unreadCache = {};     /* 群未读（VP.group.allUnread，localStorage 同步读） */

    function paint(snap) {
      if (snap) lastSnap = snap;
      if (!lastSnap) return;   /* 首屏快照未到：保留加载占位 */
      const roles = lastSnap.roles || [];
      /* 单聊：旧版 isGroup 会话不进首页；「删除会话」只按隐藏时刻过滤，不清聊天记录 */
      const sessions = (lastSnap.sessions || []).filter(s => !s.isGroup
        && (!VP.space || VP.space.ofRow(s) === curSpace)
        && homeCardVisible('s', s.id, s.lastMessageTime));
      /* 群聊属于主号空间；通讯分身只显示独立单聊会话 */
      const groups = curSpace === 'alt' ? []
        : (groupsCache || []).filter(g => homeCardVisible('g', g.groupId, g.lastMsgTime || g.createTime));
      /* 混排：单聊 + 群会话按最新消息时间倒序，最新在最上 */
      const items = [
        ...sessions.map(s => ({ kind: 'single', time: s.lastMessageTime || 0, s })),
        ...groups.map(g => ({ kind: 'group', time: g.lastMsgTime || g.createTime || 0, g }))
      ].sort((a, b) => b.time - a.time);
      list.innerHTML = '';
      if (!items.length) {
        /* 空态沿用现有文案风格 */
        if (!roles.length) list.innerHTML = VP.empty({ icon: '👤', title: '还没有对话', sub: '先创建一个 Char 角色，就能开始聊天了', cta: '新增 Char 角色', id: 'chatEmptyAdd' });
        else list.innerHTML = VP.empty({ icon: '💬', title: '还没有聊天',
          sub: curSpace === 'alt' ? '点右上角 ＋ 新增 Char 角色，再通过「好友申请」建会话' : '点右上角 ＋ 新增 Char 角色或发起群聊',
          cta: '和 Char 打个招呼', id: 'chatEmptyNew' });
      } else {
        items.forEach(it => {
          if (it.kind === 'group') {
            const g = it.g;
            const row = VP.h('row');
            row.innerHTML = `
              ${g.avatar ? `<div class="avatar"><img src="${VP.esc(g.avatar)}" alt=""></div>` : '<div class="avatar" style="background:#3f4a57">群</div>'}
              <div class="grow"><div class="t">${VP.esc(g.groupName)}</div><div class="s">${VP.esc(g.lastMsg || '')}</div></div>
              <span class="time">${VP.fmtTime(g.lastMsgTime || g.createTime)}</span>
              ${unreadCache[g.groupId] && !VP.sessionMuted('g:' + g.groupId) ? `<span class="grp-dot">${unreadCache[g.groupId] > 99 ? '99+' : unreadCache[g.groupId]}</span>` : ''}`;
            row.onclick = () => VP.go('groupChat', { groupId: g.groupId });
            /* 群会话长按菜单：删除会话 = 仅从消息首页移除卡片，群/成员/历史消息/群内记忆保留 */
            bindRowLongPress(row, () => [{
              label: '删除会话', danger: true,
              onClick() {
                hideHomeCard('g', g.groupId);
                VP.clearChatSetting(g.groupId);
                VP.toast('已从消息首页移除，群来新消息后会自动恢复');
                paint();
              }
            }]);
            list.appendChild(row);
          } else {
            const s = it.s;
            const role = roles.find(r => r.id === s.aiRoleId);
            if (!role) return;
            const row = VP.h('row');
            row.dataset.sid = s.id;
            row.innerHTML = `
              ${VP.avatarHtml(role)}
              <div class="grow"><div class="t">${VP.esc(VP.store.displayName(role))}</div><div class="s">${VP.esc(s.lastMessagePreview || '')}</div></div>
              <span class="time">${VP.fmtTime(s.lastMessageTime)}</span>`;
            attachSwipeDelete(row, role, () => VP.go('chat', { roleId: role.id }));
            /* 点 Chat 头像 → 通讯朋友圈（仅筛选该 Chat 动态）；点整行仍进聊天 */
            const avEl = row.querySelector('.avatar');
            if (avEl) avEl.onclick = (e) => { e.stopPropagation(); VP.go('moments', { roleId: role.id }); };
            /* 单聊长按与群规则对齐：仅隐藏首页卡片，不删角色、不清聊天记录 */
            bindRowLongPress(row, () => [{
              label: '删除会话', danger: true,
              onClick() {
                hideHomeCard('s', s.id);
                /* chat_setting 的 key 是角色 id（会话设置页、flow、callImage 都用它），
                   不是 session.id，这里必须用 aiRoleId，否则清不到真实配置 */
                VP.clearChatSetting(s.aiRoleId || s.id);
                VP.toast('已从消息首页移除，来新消息后会自动恢复');
                paint();
              }
            }]);
            list.appendChild(row);
          }
        });
      }
    }

    /* 群会话卡片数据：groupChats ∩ groupMembers（当前用户加入的群），失败保留旧数据不闪空 */
    async function refreshGroupCards() {
      if (!VP.group || curSpace === 'alt') { groupsCache = []; paint(); return; }
      try {
        const all = (await VP.group.listGroups()) || [];
        const mems = (await VP.db.getAll(VP.group.GM)) || [];
        const joined = new Set(mems.filter(m => m && m.memberType === 'user' && m.memberId === 'me').map(m => m.groupId));
        groupsCache = all.filter(g => g && joined.has(g.groupId));
        unreadCache = VP.group.allUnread() || {};
      } catch (e) { /* 读取失败：保留 groupsCache 旧值 */ }
      paint();
    }

    /* 群消息/群变动（新消息、建群、解散）→ 重拉群会话卡片（新消息自动回到首页） */
    const unsubGrp = VP.group ? VP.group.subscribe(() => {
      if (VP.currentView === 'chats' && view.isConnected) refreshGroupCards();
    }) : null;
    if (view._vpUnsubs && unsubGrp) view._vpUnsubs.push(unsubGrp);

    /* 首屏：同步读缓存，页面框架 + 列表一次挂载；无缓存时给轻量占位，不白屏 */
    const cached = VP.chatsData ? VP.chatsData.snapshot() : null;
    if (cached) paint(cached);
    else list.innerHTML = `<div class="empty">正在加载…</div>`;

    /* 群会话卡片：异步拉取后与单聊混排（创建/加入群聊后自动出现在消息首页） */
    refreshGroupCards();

    /* 后台静默刷新：复用恋恋点击时预加载的在途请求（load 自带去重）；
       diff 有增删/顺序/角色变化才重建列表，仅消息预览变化就只更新对应行。 */
    if (VP.chatsData) {
      /* 不判断 isConnected：刷新可能早于 show() 把 view 挂到 DOM，
         更新这个 view 依然有效；旧页面订阅由 show() 的 resetSubscribers 清理。 */
      VP.chatsData.subscribe((fresh, d) => {
        if (!d || !d.changed) return;
        if (d.rebuild || !d.updated.length) { paint(fresh); return; }
        let missed = false;
        d.updated.forEach(s => {
          const row = list.querySelector('[data-sid="' + s.id + '"]');
          if (!row) { missed = true; return; }
          const sub = row.querySelector('.s');
          if (sub) sub.textContent = s.lastMessagePreview || '';
          const tm = row.querySelector('.time');
          if (tm) tm.textContent = VP.fmtTime(s.lastMessageTime);
        });
        if (missed) paint(fresh);
      });
      VP.chatsData.load().catch(() => { /* 刷新失败保留缓存首屏，不报错、不白屏 */ });
    }

    /* 右上角 ＋：仿微信右上角下拉菜单（发起群聊 / 添加朋友），点击仍走原入口 */
    view.querySelector('#addBtn').onclick = () => {
      openWxDropdown(view.querySelector('#addBtn'), [
        { label: '好友申请', onClick: () => VP.go('friendRequests') },
        ...(curSpace === 'alt' ? [] : [{ label: '发起群聊', onClick: () => VP.groupUI.openCreate() }]),
        { label: '添加朋友（新增 Char）', onClick: () => VP.go('roleEdit', { mode: 'new' }) }
      ]);
    };
    /* 空态主按钮：直接进入新增 Char 角色 */
    list.addEventListener('click', (e) => {
      if (e.target.closest('#chatEmptyAdd') || e.target.closest('#chatEmptyNew')) VP.go('roleEdit', { mode: 'new' });
    });
    /* 聊天列表的 ← 直接回桌面主界面（通用返回会退到其它 tab / 上级表单） */
    view.querySelector('[data-back]').onclick = () => VP.home();
    bindTabs(view);
    return view;
  }
  VP.registerView('chats', renderChats);

  /* ============ 新建群聊弹窗 ============ */
  async function openCreateGroup() {
    const roles = await VP.store.listRoles();
    if (roles.length < 2) { VP.toast('至少需要 2 个 Char 角色才能建群，先新增角色', true); return; }
    VP.alert({
      title: '新建群聊',
      html: `
        <div class="field" style="padding:2px 0 0"><label>群名称（选填）</label>
          <input class="inp" id="grpName" placeholder="默认用成员名字组合"></div>
        <div class="field" style="padding:10px 0 0"><label>选择成员（至少 2 位，可多选）</label>
          <div id="grpMembers" style="max-height:250px;overflow-y:auto;border:1px solid #e3e6e9;border-radius:8px;padding:4px 8px;margin-top:6px">
            ${roles.map(r => `
              <label style="display:flex;align-items:center;gap:10px;padding:7px 2px;cursor:pointer;border-bottom:1px solid #f0f2f3">
                <input type="checkbox" value="${r.id}" style="width:17px;height:17px;flex:none">
                ${VP.avatarHtml(r, 'sm')}<span style="font-size:13.5px">${VP.esc(VP.store.displayName(r))}</span>
              </label>`).join('')}
          </div></div>
        <p style="margin:10px 0 0;color:#8a929b;font-size:11.5px;line-height:1.6">建群后你在群里发消息，群内 Char 会以各自人设口吻回应，成员之间也能看到彼此的发言。每人每次只回一条，像真人群聊。</p>`,
      okText: '创建群聊',
      onOk: async () => {
        const nameEl = document.getElementById('grpName');
        const checked = [...document.querySelectorAll('#grpMembers input:checked')].map(i => i.value);
        if (checked.length < 2) { VP.toast('至少选择 2 位 Char 成员', true); return; }
        try {
          const s = await VP.flow.createGroupSession(nameEl ? nameEl.value.trim() : '', checked);
          VP.toast('群聊已创建');
          VP.go('chat', { sessionId: s.id });
        } catch (e) { VP.toast(e.message, true); }
      }
    });
  }

  /* ============ 通讯录 ============ */
  async function renderContacts() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><div class="title">通讯录</div></div>
      <div class="body" id="contactsBody" style="position:relative">
        <div class="search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9aa1a9" stroke-width="1.8"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>
          <input id="searchInp" placeholder="搜索联系人">
        </div>
        <div class="list" id="grpEntryBox"></div>
        <div class="group-gap"></div>
        <div class="list" id="friendReqBox"></div>
        <div class="group-gap"></div>
        <div class="sec-head">好友</div>
        <div class="list" id="contactList"></div>
        <div class="group-gap"></div>
        <div class="note">新增角色请到「聊天」右上角 ＋ ；互相介绍请在 Char 资料页点「介绍给其他 Char」推名片。列表只显示头像与名称。</div>
      </div>
      <div class="idxbar" id="idxbar"></div>
      ${TABBAR('contacts')}`;

    const roles = await VP.store.listRoles();
    const rels = (await VP.store.listRelations()).filter(r => r.relationStatus === 'active');
    /* 好友来源标签：按生效关系行读取 friendOrigin，缺字段/未知值不进入映射（老好友不渲染标签） */
    const srcByRole = {};
    rels.forEach(x => {
      const label = VP.friendSrc.label(x.friendOrigin);
      if (!label) return;
      [x.aiRoleAId, x.aiRoleBId].forEach(id => {
        if (id && !srcByRole[id]) srcByRole[id] = label;
      });
    });

    /* ===== 群聊分组框：框内只放一条入口行，点击进群聊二级列表页 =====
       无群时入口行保留；不在本框渲染占位横线、空群条目（群列表统一在二级页 groupList 展示）。 */
    const grpBox = view.querySelector('#grpEntryBox');
    grpBox.innerHTML = `
      <div class="sec-head">群聊</div>
      <div class="row grp-entry" id="grpEntry">
        <div class="avatar grp-entry-ico">${GROUP_ENTRY_ICON}</div>
        <div class="grow"><div class="t">群聊</div></div>
        <span class="grp-entry-arrow">›</span>
      </div>`;
    grpBox.querySelector('#grpEntry').onclick = () => VP.go('groupList');
    /* 好友申请入口：双向申请统一在这里处理，角标显示当前空间待处理条数 */
    const reqBox = view.querySelector('#friendReqBox');
    reqBox.innerHTML = `<div class="row" id="friendReqEntry">
      <div class="avatar grp-entry-ico">＋</div>
      <div class="grow"><div class="t">好友申请</div></div>
      <span class="chip green" id="friendReqBadge" hidden></span>
      <span class="grp-entry-arrow">›</span>
    </div>`;
    reqBox.querySelector('#friendReqEntry').onclick = () => VP.go('friendRequests');
    if (VP.viewLife && VP.viewLife.defer) {
      VP.viewLife.defer(view, async () => {
        if (!view.isConnected || !VP.altSpace) return;
        const list = await VP.altSpace.listRequests(VP.space ? VP.space.get() : 'main');
        const n = (list || []).filter(r => r.status === 'pending').length;
        const b = view.querySelector('#friendReqBadge');
        if (b && n) { b.textContent = n + ' 条待处理'; b.hidden = false; }
      }, 'contacts.reqBadge');
    }

    function draw(keyword) {
      const kw = (keyword || '').trim().toLowerCase();
      /* 通讯录的显示名与备注一致：备注优先、留空回退姓名（仅界面文本，不改数据） */
      const dn = (r) => (VP.store.displayName ? VP.store.displayName(r) : r.name);
      const filtered = roles.filter(r => !kw || dn(r).toLowerCase().includes(kw) || String(r.name || '').toLowerCase().includes(kw));
      const groups = {};
      filtered.forEach(r => {
        const ini = VP.pinyinInitial(dn(r).slice(0, 1));
        (groups[ini] = groups[ini] || []).push(r);
      });
      const keys = Object.keys(groups).sort();
      const listEl = view.querySelector('#contactList');
      listEl.innerHTML = '';
      keys.forEach(k => {
        const head = VP.h('sec-head', 'div');
        head.textContent = k;
        head.id = 'grp-' + k;
        listEl.appendChild(head);
        groups[k].sort((a, b) => dn(a).localeCompare(dn(b), 'zh')).forEach(r => {
          const friends = rels.filter(x => x.aiRoleAId === r.id || x.aiRoleBId === r.id).length;
          const src = srcByRole[r.id] || '';
          const row = VP.h('row');
          row.innerHTML = `${VP.avatarHtml(r, 'sm')}
            <div class="grow"><div class="t friend-name-line"><span class="friend-name">${VP.esc(dn(r))}</span>${src ? '<span class="friend-src-tag">' + VP.esc(src) + '</span>' : ''}</div></div>
            ${friends ? '<span class="chip green">已介绍 ' + friends + '</span>' : ''}`;
          /* 点击好友条目直接进入对应单聊会话；点头像单独进入该 Chat 的朋友圈筛选流 */
          attachSwipeDelete(row, r, () => VP.go('chat', { roleId: r.id }));
          const avEl = row.querySelector('.avatar');
          if (avEl) avEl.onclick = (e) => { e.stopPropagation(); VP.go('moments', { roleId: r.id }); };
          listEl.appendChild(row);
        });
      });
      if (!roles.length) listEl.innerHTML = VP.empty({ icon: '👤', title: '还没有对话', sub: '先创建一个 Char 角色，就能开始聊天了', cta: '新增 Char 角色', id: 'ctEmptyAdd' });
      else if (!filtered.length) listEl.innerHTML = `<div class="empty">没有找到「${VP.esc(kw)}」</div>`;
      // 索引栏
      const bar = view.querySelector('#idxbar');
      bar.innerHTML = keys.map(k => `<span data-g="${k}">${k}</span>`).join('');
      bar.querySelectorAll('span').forEach(s => {
        s.onclick = () => {
          const target = view.querySelector('#grp-' + s.dataset.g);
          if (target) target.scrollIntoView({ block: 'start', behavior: 'smooth' });
        };
      });
    }
    view.querySelector('#contactList').addEventListener('click', (e) => {
      if (e.target.closest('#ctEmptyAdd')) VP.go('roleEdit', { mode: 'new' });
    });
    draw('');
    view.querySelector('#searchInp').oninput = (e) => draw(e.target.value);
    bindTabs(view);
    return view;
  }
  VP.registerView('contacts', renderContacts);

  /* ============ 本人（User）发朋友圈 ============ */
  function openUserCompose() {
    let pickedImg = null;
    const mask = document.getElementById('maskGeneric');
    const dlg = document.getElementById('dialogGeneric');
    dlg.innerHTML = `
      <div class="h">发朋友圈（我）</div>
      <div class="c">
        <div class="field" style="padding:8px 0">
          <textarea class="inp" id="userMomentText" placeholder="这一刻的想法…" style="min-height:104px;resize:vertical"></textarea>
        </div>
        <div class="field" style="padding:4px 0 0;display:flex;align-items:center;gap:10px">
          <button class="btn sm" id="userMomentImg" type="button">🖼 选图片（可选）</button>
          <span id="userMomentImgName" style="font-size:12px;color:var(--ink-3);max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></span>
        </div>
      </div>
      <div class="foot">
        <button data-x="cancel">取消</button>
        <button class="primary" data-x="ok">发布</button>
      </div>`;
    mask.classList.add('show');
    dlg.onclick = (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      if (b.dataset.x === 'cancel') { mask.classList.remove('show'); return; }
      if (b.dataset.x === 'ok') {
        const txt = (document.getElementById('userMomentText').value || '').trim();
        if (!txt && !pickedImg) { VP.toast('写点什么或选张图吧', true); return; }
        mask.classList.remove('show');
        (async () => {
          try {
            const finalImg = pickedImg ? await new Promise(res => VP.shrinkImage(pickedImg, 720, res)) : null;
            const imgRef = (finalImg && VP.media) ? await VP.media.save(finalImg) : finalImg;
            const moment = {
              id: VP.uuid(), aiRoleId: 'me', content: txt,
              space: VP.space ? VP.space.get() : 'main',
              imageBase64: imgRef, sceneText: '',
              publishStatus: 'published', triggerType: 'manual',
              createdAt: VP.now(), publishedAt: VP.now(), comments: []
            };
            await VP.db.put('moments', moment);
            VP.toast('已发布');
            VP.rerender();
          } catch (err) { VP.toast(err.message || '发布失败', true); }
        })();
      }
    };
    mask.onclick = (e) => { if (e.target === mask) mask.classList.remove('show'); };
    const imgBtn = document.getElementById('userMomentImg');
    if (imgBtn) imgBtn.onclick = (ev) => {
      ev.stopPropagation();
      VP.pickImageFile((f, dataUrl) => {
        pickedImg = dataUrl;
        const nameEl = document.getElementById('userMomentImgName');
        if (nameEl) nameEl.textContent = (f && f.name) ? f.name : '已选图片';
      });
    };
  }

  /* ============ 朋友圈 ============ */
  async function renderMoments(params) {
    const view = VP.h('view');
    const focusRoleId = String((params && params.roleId) || '').trim();

    /* ===== Chat 信息中转页：复用 moments 路由承载，不新增视图 / 路由 =====
       顶部头像 + 名字 + 备注；两个入口严格写「Chat资料」「朋友圈」；底部固定「发消息」。 */
    if (params && params.card && focusRoleId) {
      const cRole = await VP.store.getRole(focusRoleId);
      const cName = cRole ? (VP.store.realName(cRole) || cRole.name || '未命名角色') : '已删除角色';
      const cRemark = cRole ? String(cRole.remark || '').trim() : '';
      view.innerHTML = `
        <div class="nav"><button class="back" data-back aria-label="返回">${VP.BACK_SVG}</button><div class="title">聊天信息</div></div>
        <div class="body rc-body">
          <div class="rc-hero">
            ${cRole ? VP.avatarHtml(cRole, 'lg') : `<div class="avatar lg" style="background:#5b6b7c">?</div>`}
            <div class="rc-id"><div class="rc-name">${VP.esc(cName)}</div><div class="rc-remark">${cRemark ? '备注 · ' + VP.esc(cRemark) : '未设置备注'}</div></div>
          </div>
          <div class="rc-links">
            <button class="rc-link" type="button" id="rcProfile"${cRole ? '' : ' disabled'}><span>Chat资料</span><span class="rc-arrow">›</span></button>
            <button class="rc-link" type="button" id="rcMoments"${cRole ? '' : ' disabled'}><span>朋友圈</span><span class="rc-arrow">›</span></button>
          </div>
        </div>
        <div class="rc-foot"><button class="btn primary block" type="button" id="rcChat"${cRole ? '' : ' disabled'}>发消息</button></div>`;
      if (cRole) {
        view.querySelector('#rcProfile').onclick = () => VP.go('profile', { roleId: focusRoleId });
        view.querySelector('#rcMoments').onclick = () => VP.go('moments', { roleId: focusRoleId });
        view.querySelector('#rcChat').onclick = () => VP.go('chat', { roleId: focusRoleId });
      }
      return view;
    }

    const curSpace = VP.space ? VP.space.get() : 'main';
    const settings = await VP.store.getSettings();
    const cover = settings.momentsCover || '';
    /* 朋友圈顶部与「我」的帖子都读 userProfile 的 id=me 这一行，跟「我的」页面同一份 */
    const meRows = await safeAll('userProfile');
    const me = meRows.find(x => x && String(x.id) === 'me') || meRows[0] || null;
    const meName = String((me && me.nickname) || '').trim() || '我';
    const meAvatar = String((me && me.avatar) || '').trim();
    const meAvHtml = meAvatar
      ? `<div class="avatar me-avatar"><img src="${VP.esc(meAvatar)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%"></div>`
      : `<div class="avatar me-avatar" style="background:#5b6b7c">${VP.esc(meName.slice(0, 1))}</div>`;
    /* 单 Chat 筛选模式：顶部换成该 Chat 头像 + AI 个性签名；不展示 User 自己的封面与发布入口 */
    const headHtml = focusRoleId
      ? `<div class="mf-head" id="mfHead"><div class="mf-av" id="mfAv"></div><div class="mf-sig" id="mfSig">个性签名生成中…</div></div>`
      : `<div class="cover ${cover ? 'has-img' : ''}" id="momentCover" style="${cover ? `background-image:url('${cover}')` : ''}">
           <button class="cover-edit" id="changeCover">更换封面</button>
           <div class="me"><div class="nm">${VP.esc(meName)}</div>${meAvHtml}</div>
         </div>`;
    view.innerHTML = `
      <div class="nav">${focusRoleId ? `<button class="back" data-back aria-label="返回">${VP.BACK_SVG}</button>` : ''}<div class="title">朋友圈${!focusRoleId && curSpace === 'alt' ? ' · 分身' : ''}</div>${focusRoleId ? '' : `<button class="act wx-cam" id="pubBtn" aria-label="发布" title="发布">${CAMERA_ICON}</button>`}</div>
      <div class="body">
        <div class="moments-col">
          ${headHtml}
          <div class="relnote" id="relNote"${focusRoleId ? ' style="display:none"' : ''}></div>
          <div id="momentList"></div>
        </div>
      </div>
      ${TABBAR('moments')}`;

    const [roles, rels, moments, cfgRows] = await Promise.all([
      VP.store.listRoles(), VP.store.listRelations(), VP.flow.listMoments(),
      VP.db.getAll('altAccountConfig').catch(() => [])
    ]);
    /* 已认出且当前空间知情的角色：朋友圈两号评论合并展示 */
    const knownMap = {};
    (cfgRows || []).forEach(c => {
      if (c && VP.altSpace && VP.altSpace.knownInSpace(c, curSpace)) knownMap[c.aiRoleId] = true;
    });

    /* 单 Chat 模式：头像点亮中转页；AI 签名异步生成（挂载后执行，不阻塞首屏） */
    const focusRole = focusRoleId ? roles.find(r => r.id === focusRoleId) : null;
    if (focusRoleId) {
      const av = view.querySelector('#mfAv');
      if (av) {
        if (focusRole) {
          av.innerHTML = VP.avatarHtml(focusRole, 'lg');
          const img = av.querySelector('.avatar');
          if (img) img.onclick = () => VP.go('moments', { roleId: focusRoleId, card: true });
        } else {
          av.innerHTML = `<div class="avatar lg" style="background:#5b6b7c">?</div>`;
        }
      }
      VP.viewLife.defer(view, async () => {
        const sigEl = view.querySelector('#mfSig');
        if (!sigEl) return;
        try {
          const text = await VP.flow.ensureMomentSignature(focusRoleId);
          if (sigEl.isConnected) sigEl.textContent = text;
        } catch (e) {
          if (sigEl.isConnected) sigEl.textContent = '这个人很低调，还没留下签名';
        }
      }, 'momentSignature');
    }

    const active = rels.filter(r => r.relationStatus === 'active');
    const name = id => {
      const r = roles.find(x => x.id === id);
      return r ? VP.store.displayName(r) : '已删除角色';
    };
    view.querySelector('#relNote').innerHTML = active.length
      ? '当前可见关系：' + active.map(r => `${VP.esc(name(r.aiRoleAId))} ↔ ${VP.esc(name(r.aiRoleBId))}`).join('；') + '。已互相介绍的 Char 可互看朋友圈。'
      : '暂无互相介绍的 Char。未建立好友关系的 Char 之间互相看不到对方朋友圈。';

    /* 两种模式共用同一列表：全部动态流 / 仅该 Chat 发布的动态。
       通讯分身：Char 动态两边可见，用户自己的动态按空间隔离。 */
    const feed = (focusRoleId ? moments.filter(m => m.aiRoleId === focusRoleId) : moments)
      .filter(m => !focusRoleId && m.aiRoleId === 'me'
        ? (!VP.space || VP.space.ofRow(m) === curSpace) : true);
    const list = view.querySelector('#momentList');
    list.addEventListener('click', (e) => {
      if (!e.target.closest('#mEmptyPub')) return;
      const p = view.querySelector('#pubBtn');
      if (p) p.onclick();
    });
    if (!feed.length) {
      list.innerHTML = focusRoleId
        ? '<div class="empty">TA 还没有发布动态</div>'
        : VP.empty({ icon: '🌤️', title: '朋友圈还是空的', sub: '点击右上角相机或下方按钮，生成第一条动态', cta: '发布第一条动态', id: 'mEmptyPub' });
    }

    function renderOne(m) {
      const isMe = m.aiRoleId === 'me';
      const role = isMe
        ? { name: meName, avatar: meAvatar, avatarColor: '#07c160' }
        : roles.find(r => r.id === m.aiRoleId);
      const media = m.imageBase64
        ? `<img class="img" src="${m.imageBase64}" alt="">`
        : `<div class="ph">${VP.esc(m.sceneText || '（未配置生图 API，场景文字占位）')}</div>`;
      const trigger = { manual: '手动', globalTimer: '定时', autoSwitch: '自动' }[m.triggerType] || m.triggerType;
      const merged = !!knownMap[m.aiRoleId];
      const allComments = (m.comments || []);
      const comments = allComments.filter(c => merged || !c.space || VP.space.ofRow(c) === curSpace);
      const hiddenComments = allComments.length - comments.length;
      const el = VP.h('moment');
      el.dataset.mid = m.id;
      el.innerHTML = `
        ${VP.avatarHtml(role || {}, 'sm')}
        <div style="flex:1;min-width:0">
          <div class="who">${VP.esc(role ? VP.store.displayName(role) : '已删除角色')}</div>
          <div class="txt">${VP.esc(m.content).replace(/\n/g, '<br>')}</div>
          ${media}
          <div class="meta">
            <span class="mt-date">${VP.fmtMomentDay(m.publishedAt || m.createdAt)}</span>
            <span class="chip">${trigger}</span>
            <button class="cmt-toggle" data-mid="${m.id}">评论 ${comments.length ? '(' + comments.length + ')' : ''}${hiddenComments ? ' · 另 ' + hiddenComments + ' 条已隐藏' : ''}</button>
          </div>
          ${isMe ? `<div class="moment-acts">
            <button class="m-act" type="button" data-act="random">随机Char评论</button>
            <button class="m-act" type="button" data-act="pick">指定Char评论</button>
            <button class="m-act danger" type="button" data-act="del">删除</button>
          </div>` : ''}
          <div class="comments" id="cmts-${m.id}" style="display:none"></div>
        </div>`;
      // 朋友圈内的 Chat 头像 / 昵称 → Chat 信息中转页（本人发布的不跳转）
      const goCard = () => { if (!isMe && role) VP.go('moments', { roleId: role.id, card: true }); };
      el.querySelector('.avatar').onclick = goCard;
      el.querySelector('.who').onclick = goCard;
      // 评论区
      const cmtsBox = el.querySelector('.comments');
      function drawComments() {
        const cs = (m.comments || []);
        if (!cs.length) { cmtsBox.innerHTML = '<div class="cmt-empty">还没有评论，来抢沙发～</div>'; }
        else {
          cmtsBox.innerHTML = cs.map(c => {
            const isMeC = c.authorType === 'me';
            /* 仅当这条动态由 Chat 发布、且评论是我本人发出时，才显示「回复我」按钮 */
            const canReply = !isMe && isMeC;
            const otherSpaceC = isMeC && merged && c.space && VP.space.ofRow(c) !== curSpace;
            const nameHtml = isMeC
              ? `<span class="cmt-name">${otherSpaceC ? '另一个号' : '我'}</span>${otherSpaceC ? '<span class="chip amber">掉马</span>' : ''}`
              : `<span class="cmt-name">${VP.esc(c.authorName || '某角色')}</span>`;
            const replyBtn = canReply ? `<button class="cmt-reply" data-cid="${c.id}">回复我</button>` : '';
            return `
            <div class="cmt">
              ${nameHtml}
              <span class="cmt-colon">：</span>
              <span class="cmt-text">${VP.esc(c.text).replace(/\n/g, '<br>')}</span>${replyBtn}
            </div>`;
          }).join('');
          if (hiddenComments) cmtsBox.innerHTML += `<div class="cmt-empty">另 ${hiddenComments} 条评论已按号隐藏</div>`;
        }
      }
      /* 事件委托：点击「回复我」，优先由动态发布者 Chat 回复本条我的评论；发布者缺失时随机取一个 Chat 兜底 */
      cmtsBox.addEventListener('click', async (e) => {
        const btn = e.target.closest('.cmt-reply');
        if (!btn) return;
        const c = (m.comments || []).find(x => x.id === btn.dataset.cid);
        if (!c) return;
        let target = !isMe ? roles.find(r => r.id === m.aiRoleId) : null;
        if (!target && roles.length) target = roles[Math.floor(Math.random() * roles.length)];
        if (!target) { VP.toast('暂无可用 Char', true); return; }
        VP.toast('正在生成回复…');
        try {
          const scheme = await VP.store.resolveScheme(target.id, 'chat');
          if (!scheme) { VP.toast(`「${VP.store.displayName(target)}」未配置对话 API`, true); return; }
          const res = await VP.ai.callChat({
            scheme,
            messages: [
              { role: 'system', content: await roleMemorySystem(target, curSpace) },
              { role: 'user', content: `你正以「${target.name}」的身份回复好友「${meName}」在你朋友圈下的评论。你的动态：${(m.content || '').slice(0, 80)}；对方评论：${c.text}。写一句简短自然的中文回复（不超过 30 字），直接输出内容，不要引号、不要解释。` }
            ],
            aiRoleId: target.id, aiName: VP.store.realName(target)
          });
          if (!res.ok || !res.content) { VP.toast('回复生成失败：' + ((res.log && res.log.errCategory) || '未知错误'), true); return; }
          const finalText = res.content.trim().split('\n')[0].replace(/^["'「]|["'」]$/g, '');
          if (!finalText) { VP.toast('回复内容为空', true); return; }
          m.comments = m.comments || [];
          m.comments.push({
            id: VP.uuid(),
            authorType: 'role',
            authorId: target.id,
            authorName: VP.store.realName(target),
            text: finalText,
            space: curSpace,
            parentCommentId: c.id,
            createdAt: VP.now()
          });
          await VP.db.put('moments', m);
          drawComments();
          el.querySelector('.cmt-toggle').textContent = `评论 (${m.comments.length})`;
          VP.toast('已回复');
          /* 跨模块记忆：这条回复写进该 Chat 自己的长期记忆 */
          try {
            await VP.store.recordMemoryEvent(target.id, 'moment',
              `我回复了用户在我朋友圈下的评论：${String(c.text || '').slice(0, 40)}｜我：${finalText}`);
          } catch (e) { /* 记忆写入失败不影响评论 */ }
        } catch (err) { VP.toast('回复生成失败：' + err.message, true); }
      });
      drawComments();
      el.querySelector('.cmt-toggle').onclick = () => {
        cmtsBox.style.display = cmtsBox.style.display === 'none' ? 'block' : 'none';
        if (cmtsBox.style.display === 'block') {
          if (!cmtsBox.querySelector('.cmt-compose')) {
            const friendOpts = rels.filter(r => r.relationStatus === 'active' &&
                (r.aiRoleAId === m.aiRoleId || r.aiRoleBId === m.aiRoleId))
              .map(r => roles.find(x => x.id === (r.aiRoleAId === m.aiRoleId ? r.aiRoleBId : r.aiRoleAId)))
              .filter(Boolean);
            const selOpts = [{ value: 'me', label: '我' }, ...friendOpts.map(f => ({ value: f.id, label: VP.store.displayName(f) }))];
            const box = document.createElement('div');
            box.className = 'cmt-compose';
            box.innerHTML = `
              <select class="inp" style="flex:none;width:auto;max-width:42%">${selOpts.map(o => `<option value="${o.value}">${VP.esc(o.label)}</option>`).join('')}</select>
              <input class="inp" placeholder="写评论…（选 Char 留空可自动生成）" style="flex:1;min-width:0">
              <button class="btn primary sm" style="flex:none">发送</button>`;
            const input = box.querySelector('input');
            box.querySelector('button').onclick = async () => {
              const authorSel = box.querySelector('select').value;
              const text = input.value.trim();
              const isMe = authorSel === 'me';
              const author = isMe ? null : roles.find(r => r.id === authorSel);
              let finalText = text;
              if (!isMe && author && !finalText) {
                VP.toast('正在生成评论…');
                try {
                  const scheme = await VP.store.resolveScheme(author.id, 'chat');
                  if (!scheme) { VP.toast('该角色未配置对话 API，请手动输入评论', true); return; }
                  const res = await VP.ai.callChat({
                    scheme,
                    messages: [
                      { role: 'system', content: await roleMemorySystem(author, curSpace) },
                      { role: 'user', content: `你正以「${author.name}」的身份，针对好友「${role ? role.name : ''}」刚发的朋友圈写一句简短自然的中文评论（不超过 30 字），直接输出评论内容，不要引号、不要解释。` }
                    ],
                    aiRoleId: author.id, aiName: VP.store.realName(author)
                  });
                  if (res.ok && res.content) finalText = res.content.trim().split('\n')[0].replace(/^["'「]|["'」]$/g, '');
                  else { VP.toast('评论生成失败：' + (res.log && res.log.errCategory || '未知错误'), true); return; }
                } catch (e) { VP.toast('评论生成失败：' + e.message, true); return; }
              }
              if (!finalText) { VP.toast('评论内容不能为空', true); return; }
              m.comments = m.comments || [];
              m.comments.push({
                id: VP.uuid(),
                authorType: isMe ? 'me' : 'role',
                authorId: isMe ? null : author.id,
                authorName: isMe ? '我' : (author ? VP.store.realName(author) : ''),
                text: finalText,
                space: curSpace,
                createdAt: VP.now()
              });
              await VP.db.put('moments', m);
              drawComments();
              el.querySelector('.cmt-toggle').textContent = `评论 (${m.comments.length})`;
              input.value = '';
              VP.toast('评论已发布');
              /* 跨模块记忆：Char 评论别人的朋友圈也记一条交集事件 */
              if (!isMe && author) {
                try {
                  await VP.store.recordMemoryEvent(author.id, 'moment',
                    `我评论了${role ? '「' + role.name + '」' : '好友'}的朋友圈：${finalText}`);
                } catch (e) { /* 记忆写入失败不影响评论 */ }
              }
            };
            cmtsBox.appendChild(box);
          }
          cmtsBox.querySelector('input').focus();
        }
      };
      /* ===== 本人动态专属操作：随机 Char 评论 / 指定 Char 评论 / 删除动态 =====
         只在 m.aiRoleId === 'me' 的卡片上挂载，不进入 Chat 发布动态的评论与「回复我」流程。 */
      async function genRoleComment(target) {
        if (!target) { VP.toast('暂无可用 Char', true); return; }
        VP.toast('正在生成评论…');
        try {
          const scheme = await VP.store.resolveScheme(target.id, 'chat');
          if (!scheme) { VP.toast(`「${VP.store.displayName(target)}」未配置对话 API`, true); return; }
          const res = await VP.ai.callChat({
            scheme,
            messages: [
              { role: 'system', content: await roleMemorySystem(target, curSpace) },
              { role: 'user', content: `你正以「${target.name}」的身份，在好友「${meName}」刚发的朋友圈动态下留一句自然口语化的中文短评（不超过 30 字），符合你的人物设定与说话风格。动态内容：${(m.content || '').slice(0, 80)}。直接输出评论内容，不要引号、不要解释。` }
            ],
            aiRoleId: target.id, aiName: VP.store.realName(target)
          });
          if (!res.ok || !res.content) { VP.toast('评论生成失败：' + ((res.log && res.log.errCategory) || '未知错误'), true); return; }
          const text = res.content.trim().split('\n')[0].replace(/^["'「]|["'」]$/g, '');
          /* 空评论不写库，避免评论区出现空白条目 */
          if (!text) { VP.toast('评论内容为空', true); return; }
          m.comments = m.comments || [];
          m.comments.push({
            id: VP.uuid(),
            authorType: 'role',
            authorId: target.id,
            authorName: VP.store.realName(target),
            text,
            space: curSpace,
            createdAt: VP.now()
          });
          await VP.db.put('moments', m);
          cmtsBox.style.display = 'block';
          drawComments();
          el.querySelector('.cmt-toggle').textContent = `评论 (${m.comments.length})`;
          VP.toast('评论已发布');
          /* 跨模块记忆：Char 在用户动态下的评论也记一条 */
          try {
            await VP.store.recordMemoryEvent(target.id, 'moment',
              `我在用户的朋友圈动态下评论：${text}`);
          } catch (e) { /* 记忆写入失败不影响评论 */ }
        } catch (err) { VP.toast('评论生成失败：' + err.message, true); }
      }
      const actBox = el.querySelector('.moment-acts');
      if (actBox) {
        actBox.addEventListener('click', (e) => {
          const btn = e.target.closest('.m-act');
          if (!btn) return;
          const act = btn.dataset.act;
          if (act === 'random') {
            if (!roles.length) { VP.toast('暂无可用 Char', true); return; }
            genRoleComment(roles[Math.floor(Math.random() * roles.length)]);
          } else if (act === 'pick') {
            if (!roles.length) { VP.toast('暂无可用 Char', true); return; }
            VP.pick({
              title: '选择评论的 Char',
              options: roles.map(r => ({ value: r.id, label: VP.store.displayName(r) })),
              onPick: (id) => genRoleComment(roles.find(r => r.id === id))
            });
          } else if (act === 'del') {
            VP.confirmDanger('删除这条朋友圈', '删除后不可恢复，确定要删除这条动态吗？', async () => {
              try {
                /* 只删 moments 这一条记录，不动 aiRoles 里的 Char 角色本身 */
                await VP.db.del('moments', m.id);
                el.remove();
                if (!list.querySelector('.moment')) {
                  list.innerHTML = VP.empty({ icon: '🌤️', title: '朋友圈还是空的', sub: '点击右上角相机或下方按钮，生成第一条动态', cta: '发布第一条动态', id: 'mEmptyPub' });
                }
                VP.toast('已删除');
              } catch (err) { VP.toast('删除失败：' + err.message, true); }
            });
          }
        });
      }
      return el;
    }

    feed.forEach(m => list.appendChild(renderOne(m)));

    const coverEl = view.querySelector('#momentCover');
    if (coverEl) coverEl.onclick = () => {
      VP.pickImageFile((f, dataUrl) => {
        VP.shrinkImage(dataUrl, 720, async (shrunk) => {
          await VP.store.saveSettings({ momentsCover: shrunk });
          VP.toast('封面已更新');
          VP.rerender();
        });
      });
    };

    const pubBtn = view.querySelector('#pubBtn');
    if (pubBtn) pubBtn.onclick = async () => {
      const auto = roles.filter(r => r.momentAutoPublish);
      const pool = auto.length ? auto : roles;
      const options = [{ value: 'me', label: '我（本人）' }].concat(pool.map(r => ({ value: r.id, label: VP.store.displayName(r) })));
      VP.pick({
        title: '选择发布者',
        options,
        onPick: async (roleId) => {
          if (roleId === 'me') { openUserCompose(); return; }
          VP.toast('正在生成动态…');
          try {
            await VP.flow.generateMoment(roleId, 'manual');
            VP.toast('动态已发布');
            VP.rerender();
          } catch (e) { VP.toast(e.message, true); }
        }
      });
    };
    bindTabs(view);
    return view;
  }
  VP.registerView('moments', renderMoments);

  /* ==================== 我的（第四个 tab，只做展示，不写任何数据） ====================
     首屏同步挂载占位 → 读数放到 viewLife.defer（appendChild 之后）再回填文本，
     因此渲染函数里没有 await，不会让整页 DOM 等 DB 回包。
     所有读取都经 safeAll / safeGet 兜底：表不存在、字段缺失、IDB 异常一律回默认值。 */
  const MINE_ICONS = {
    identity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.1"/><path d="M5.6 16.4c.7-1.5 1.9-2.3 3.4-2.3s2.7.8 3.4 2.3"/><path d="M15 9.5h4M15 13h4"/></svg>`,
    stickers: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M8.4 14.2c.9 1.4 2.1 2.1 3.6 2.1s2.7-.7 3.6-2.1"/><circle cx="9" cy="9.6" r=".9" fill="currentColor" stroke="none"/><circle cx="15" cy="9.6" r=".9" fill="currentColor" stroke="none"/></svg>`,
    wallet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 9.5h18M16 14h2"/></svg>`,
    settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 3.6v2M12 18.4v2M3.6 12h2M18.4 12h2M6.1 6.1l1.4 1.4M16.5 16.5l1.4 1.4M17.9 6.1l-1.4 1.4M7.5 16.5l-1.4 1.4"/></svg>`
  };
  const MINE_ROWS = [
    { key: 'identity', label: '身份' },
    { key: 'stickers', label: '表情包' },
    { key: 'wallet', label: '钱包' },
    { key: 'settings', label: '设置' }
  ];
  /* 项目目前没有独立「表情库」表；兜底用 views/chat.js 表情面板内置 EMOJIS 的长度。
     将来新增表情库表后，loadMineData 会优先读表长度，此常量自动退居兜底。 */
  const BUILTIN_EMOJI_COUNT = 28;
  const MINE_FALLBACK = {
    avatar: '', nickname: '未命名', coins: 0,
    maskCount: 0, identity: '未设置', stickerCount: BUILTIN_EMOJI_COUNT,
    chatWallet: 0, selfWallet: 0
  };

  async function safeAll(table) {
    try {
      const rows = await VP.db.getAll(table);
      return Array.isArray(rows) ? rows : [];
    } catch (e) { return []; }   /* 表不存在 / IDB 事务异常都不冒泡 */
  }
  async function safeGet(table, id) {
    try { return await VP.db.get(table, id); } catch (e) { return null; }
  }

  async function loadMineData() {
    const out = { ...MINE_FALLBACK };
    /* userProfile：优先独立表里 id=me 的这一行（「我的」页可编辑、朋友圈同步）；
       兼容旧的任意首行、appSettings.userProfile 对象与恋恋激活档案 */
    let p = (await safeAll('userProfile')).find(x => x && String(x.id) === 'me') || null;
    if (!p) p = (await safeAll('userProfile'))[0] || null;
    if (!p) {
      const s = await safeGet('appSettings', 'globalSetting');
      if (s && s.userProfile && typeof s.userProfile === 'object') p = s.userProfile;
    }
    if (!p && VP.love && VP.love.getActiveProfile) {
      try { p = await VP.love.getActiveProfile(); } catch (e) { /* 忽略 */ }
    }
    if (p) {
      out.avatar = String(p.avatar || '').trim();
      out.nickname = String(p.nickname || '').trim() || MINE_FALLBACK.nickname;
      const c = Number(p.coins);
      out.coins = isFinite(c) && c >= 0 ? c : 0;
    }
    /* 身份数量 = masks 表长度；默认身份名取 isDefault 或第一条 */
    const masks = await safeAll('masks');
    out.maskCount = masks.length;
    const def = masks.find(m => m && m.isDefault) || masks[0];
    out.identity = def
      ? (String(def.name || def.nickname || def.title || '').trim() || MINE_FALLBACK.identity)
      : MINE_FALLBACK.identity;
    /* 表情数量 = 用户全局表情库长度；无则用内置表情面板数量兜底 */
    const usRows = await safeAll('userStickers');
    out.stickerCount = usRows.length || BUILTIN_EMOJI_COUNT;
    /* 双钱包余额（与恋恋金币无关）；模块未加载时回退 0 */
    if (VP.wallet && VP.wallet.getBalances) {
      try {
        const b = await VP.wallet.getBalances();
        out.chatWallet = Number(b.chatWallet) || 0;
        out.selfWallet = Number(b.selfWallet) || 0;
      } catch (e) { out.chatWallet = 0; out.selfWallet = 0; }
    } else { out.chatWallet = 0; out.selfWallet = 0; }
    return out;
  }

  function renderMine() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><div class="title">我的</div></div>
      <div class="body">
        <div class="mine-card">
          <div class="mine-avatar" id="mineAvatar">我</div>
          <div class="mine-nick" id="mineNick">${MINE_FALLBACK.nickname}</div>
          <div class="mine-sub" id="mineSub">0 个身份</div>
        </div>
        <div class="vcard">
          ${MINE_ROWS.map(r => `
            <div class="vrow mine-row" data-mine="${r.key}">
              <span class="mine-ico">${MINE_ICONS[r.key]}</span>
              <span class="mine-label">${r.label}</span>
              ${r.key === 'settings' ? '' : `<span class="mine-value is-empty" id="mineVal-${r.key}">—</span>`}
              <span class="mine-arrow">›</span>
            </div>`).join('')}
        </div>
        <div class="note">身份可新建与编辑；其余功能正在开发中，点击可查看提示。</div>
      </div>
      ${TABBAR('mine')}`;

    /* 身份行进入身份列表；表情包进入表情包管理页；其余行暂时只弹提示 */
    view.querySelectorAll('[data-mine]').forEach(row => {
      row.onclick = () => {
        if (row.dataset.mine === 'identity') VP.go('maskList');
        else if (row.dataset.mine === 'stickers') VP.go('stickerManage');
        else if (row.dataset.mine === 'wallet') VP.go('wallet');
        else if (row.dataset.mine === 'settings') VP.go('chatsettings');
        else VP.toast('功能开发中');
      };
    });
    bindTabs(view);

    const paint = (d) => {
      const av = view.querySelector('#mineAvatar');
      if (av) av.innerHTML = d.avatar
        ? `<img src="${VP.esc(d.avatar)}" alt="">`
        : VP.esc(d.nickname.slice(0, 1) || '我');
      const nick = view.querySelector('#mineNick');
      if (nick) nick.textContent = d.nickname;
      const sub = view.querySelector('#mineSub');
      if (sub) sub.textContent = `${d.maskCount} 个身份`;
      const setVal = (key, text, empty) => {
        const el = view.querySelector('#mineVal-' + key);
        if (!el) return;
        el.textContent = text;
        el.classList.toggle('is-empty', !!empty);
      };
      setVal('identity', d.identity, d.identity === MINE_FALLBACK.identity);
      setVal('stickers', `${d.stickerCount} 个`, false);
      setVal('wallet', `收益 ¥${Number(d.chatWallet || 0).toFixed(2)} · 自有 ¥${Number(d.selfWallet || 0).toFixed(2)}`, false);
    };
    const load = () => {
      loadMineData().then(d => {
        paint(d);
        /* 头像与昵称可点击编辑：写入 userProfile 的 id=me 这一行，朋友圈与聊天内同步 */
        const go = () => openMineEdit(d);
        const av = view.querySelector('#mineAvatar');
        const nick = view.querySelector('#mineNick');
        if (av) { av.onclick = go; av.style.cursor = 'pointer'; }
        if (nick) { nick.onclick = go; nick.style.cursor = 'pointer'; }
      }).catch(() => { /* 保持首屏占位 */ });
    };
    if (VP.viewLife && VP.viewLife.defer) VP.viewLife.defer(view, load, 'mine:data');
    else load();
    return view;
  }

  /* ==================== 我的资料编辑（头像 + 昵称） ====================
     头像走 VP.pickImageFile + VP.shrinkImage 压到长边 200px；
     昵称为空时不允许保存；保存写 userProfile 的 id=me 一行，重渲染当前页。 */
  function openMineEdit(cur) {
    const root = document.getElementById('screenRoot') || document.body;
    if (!root || document.getElementById('mineEditMask')) return;
    let avatar = String((cur && cur.avatar) || '');
    const layer = document.createElement('div');
    layer.className = 'id-mask';
    layer.id = 'mineEditMask';
    layer.innerHTML = `
      <div class="id-sheet">
        <div class="id-hd">
          <button type="button" data-id="cancel">取消</button>
          <strong>我的资料</strong>
          <button type="button" class="primary" data-id="save">保存</button>
        </div>
        <div class="id-scroll">
          <div class="id-part-hd">头像</div>
          <div style="display:flex;justify-content:center;padding:6px 0 16px">
            <div id="mineEdAvatar" style="width:88px;height:88px;border-radius:50%;overflow:hidden;
              background:#dbe3ec;display:flex;align-items:center;justify-content:center;
              cursor:pointer;font-size:22px;color:#4a5563"></div>
          </div>
          <div class="id-field">
            <label for="mineEdNick">昵称</label>
            <input id="mineEdNick" class="id-inp" maxlength="20" placeholder="必填" autocomplete="off">
          </div>
          <div class="id-note">头像与昵称同时用于「我的」页面、朋友圈与聊天里你自己的头像。</div>
        </div>
      </div>`;
    root.appendChild(layer);

    const avEl = layer.querySelector('#mineEdAvatar');
    const nickEl = layer.querySelector('#mineEdNick');
    const paintAv = () => {
      const nick = String(nickEl.value || '').trim();
      avEl.innerHTML = avatar
        ? `<img src="${VP.esc(avatar)}" alt="" style="width:100%;height:100%;object-fit:cover">`
        : VP.esc(nick.slice(0, 1) || '我');
    };
    nickEl.value = String((cur && cur.nickname) || '').trim();
    paintAv();

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      if (layer.parentNode) layer.remove();
    };
    const onKey = (e) => {
      if (!e || e.key !== 'Escape' && e.keyCode !== 27) return;
      close();
    };
    document.addEventListener('keydown', onKey, true);

    avEl.onclick = () => {
      VP.pickImageFile((f, dataUrl) => {
        VP.shrinkImage(dataUrl, 200, (d) => { avatar = d; paintAv(); });
      });
    };
    nickEl.oninput = paintAv;

    const save = async () => {
      const nickname = String(nickEl.value || '').trim();
      if (!nickname) { VP.toast('请输入昵称', true); return; }
      try {
        await VP.db.put('userProfile', {
          id: 'me', avatar, nickname, updateTime: VP.now()
        });
        close();
        VP.toast('已保存');
        if (VP.rerender) VP.rerender();
        else VP.go('mine');
      } catch (e) { VP.toast('保存失败', true); }
    };

    layer.addEventListener('click', (e) => {
      const act = e.target.closest('[data-id]');
      if (act && layer.contains(act)) {
        if (act.dataset.id === 'cancel') close();
        else if (act.dataset.id === 'save') save();
        return;
      }
      if (e.target === layer) close();
    });
  }
  /* ==================== 表情包管理（三层：用户 / 全局Chat / 单Chat） ====================
     ① 用户表情包 userStickers：上传 / 删除 / 重命名（角色偷取的来源池，仅用户主动发送）。
     ② 全局 Chat 表情包 globalChatStickers：所有角色共享，用户可添加 / 删除 / 重命名。
     ③ 单 Chat 表情包 singleChatStickers：按角色分组折叠，用户可给指定角色添加 / 删除 / 重命名；
        角色偷来的表情落在此处对应角色分组，标注「偷取」。 */
  function renderStickerManage() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="nav-back" id="stkBack">‹</button>
        <div class="title">表情包管理</div>
      </div>
      <div class="body stk-manage">
        <div class="stk-sec">
          <div class="stk-sec-hd"><span>用户表情包（你主动发送，角色可偷取）</span><button class="stk-upload" id="stkUploadUser">上传</button></div>
          <div class="stk-list" id="stkUserList"><div class="stk-loading">加载中…</div></div>
        </div>
        <div class="stk-sec">
          <div class="stk-sec-hd"><span>全局 Chat 表情包（所有角色可用）</span><button class="stk-upload" id="stkUploadGlobal">上传</button></div>
          <div class="stk-list" id="stkGlobalList"><div class="stk-loading">加载中…</div></div>
        </div>
        <div class="stk-sec">
          <div class="stk-sec-hd"><span>单 Chat 表情包（按角色隔离）</span></div>
          <div class="stk-roles" id="stkRoles"></div>
          <div class="stk-addrole">
            <select id="stkRoleSel" class="stk-role-select"></select>
            <button class="stk-upload" id="stkUploadSingle">给该角色添加</button>
          </div>
        </div>
      </div>`;

    const userList = view.querySelector('#stkUserList');
    const globalList = view.querySelector('#stkGlobalList');
    const rolesBox = view.querySelector('#stkRoles');
    const roleSel = view.querySelector('#stkRoleSel');
    const back = view.querySelector('#stkBack');

    back.onclick = () => { if (VP.back) VP.back(); else VP.go('mine'); };

    /* 统一的表情单元：缩略图 + 删除 + 来源标记 + 点击重命名（window.prompt，非应用内弹窗） */
    function cell(blob, name, source, onDel, onRename) {
      const item = VP.h('stk-item');
      const thumb = document.createElement('img');
      thumb.className = 'stk-thumb';
      thumb.src = blob; thumb.alt = name || '';
      item.appendChild(thumb);
      const del = VP.h('stk-del');
      del.textContent = '×'; del.title = '删除';
      del.onclick = (e) => { e.stopPropagation(); onDel(); };
      item.appendChild(del);
      if (source === 'stolen') {
        const tag = VP.h('stk-used');
        tag.textContent = '偷取';
        item.appendChild(tag);
      } else if (source === 'userAdd') {
        const tag = VP.h('stk-tag-user');
        tag.textContent = '我的';
        item.appendChild(tag);
      }
      item.onclick = () => {
        VP.alert({
          title: '重命名表情',
          html: `<input id="stkRenameInput" class="inp" type="text" maxlength="16" value="${VP.esc(name || '')}" placeholder="表情名称">`,
          okText: '保存',
          onMount: (dlg) => {
            const i = dlg.querySelector('#stkRenameInput');
            if (i) setTimeout(() => { try { i.focus(); i.select(); } catch (e) { /* 忽略 */ } }, 60);
          },
          onOk: () => {
            const el = document.getElementById('stkRenameInput');
            const n = String((el && el.value) || '').trim();
            if (!n) { VP.toast('名称不能为空', true); return false; }
            onRename(n);
          }
        });
      };
      return item;
    }

    async function paintUser() {
      let list = [];
      try { list = await VP.stickers.listUserStickers(); } catch (e) { list = []; }
      userList.innerHTML = '';
      if (!list.length) { userList.innerHTML = '<div class="stk-empty">还没有表情包，点右上角「上传」添加</div>'; return; }
      list.forEach(s => userList.appendChild(cell(s.blob, s.name, 'userAdd',
        async () => { try { await VP.stickers.deleteUserSticker(s.id); paintUser(); } catch (e) { VP.toast('删除失败'); } },
        async (n) => { try { await VP.stickers.renameUserSticker(s.id, n); paintUser(); } catch (e) { VP.toast('重命名失败'); } }
      )));
    }
    async function paintGlobal() {
      let list = [];
      try { list = await VP.stickers.listGlobalStickers(); } catch (e) { list = []; }
      globalList.innerHTML = '';
      if (!list.length) { globalList.innerHTML = '<div class="stk-empty">还没有全局 Chat 表情包，点右上角「上传」添加</div>'; return; }
      list.forEach(s => globalList.appendChild(cell(s.blob, s.name, s.source || 'userAdd',
        async () => { try { await VP.stickers.deleteGlobalSticker(s.id); paintGlobal(); } catch (e) { VP.toast('删除失败'); } },
        async (n) => { try { await VP.stickers.renameGlobalSticker(s.id, n); paintGlobal(); } catch (e) { VP.toast('重命名失败'); } }
      )));
    }
    async function paintRoles() {
      let all = [];
      try { all = await VP.stickers.allSingleStickers(); } catch (e) { all = []; }
      rolesBox.innerHTML = '';
      if (!all.length) { rolesBox.innerHTML = '<div class="stk-empty">还没有角色专属表情包（角色偷取或你手动添加后显示）</div>'; return; }
      const groups = {};
      all.forEach(r => { (groups[r.chatId] = groups[r.chatId] || []).push(r); });
      for (const cid of Object.keys(groups)) {
        let name = '未知角色';
        try { const role = await VP.store.getRole(cid); if (role && role.name) name = role.name; } catch (e) {}
        const sec = VP.h('stk-role');
        const hd = VP.h('stk-role-hd');
        hd.textContent = name + '（' + groups[cid].length + '）';
        sec.appendChild(hd);
        const grid = VP.h('stk-role-grid');
        groups[cid].forEach(r => grid.appendChild(cell(r.blob, r.name, r.source,
          async () => { try { await VP.stickers.deleteSingleSticker(r.id); paintRoles(); } catch (e) { VP.toast('删除失败'); } },
          async (n) => { try { await VP.stickers.renameSingleSticker(r.id, n); paintRoles(); } catch (e) { VP.toast('重命名失败'); } }
        )));
        sec.appendChild(grid);
        rolesBox.appendChild(sec);
      }
    }
    async function fillRoleSel() {
      let roles = [];
      try { roles = (await VP.store.listRoles()) || []; } catch (e) { roles = []; }
      roleSel.innerHTML = '';
      roles.forEach(r => {
        const o = document.createElement('option');
        o.value = r.id; o.textContent = r.name || '未命名';
        roleSel.appendChild(o);
      });
    }

    /* 上传并写入：fn(blob, name) 返回 Promise（写库） */
    function uploadTo(fn) {
      VP.pickImageFiles(async (files) => {
        if (!files || !files.length) return;
        for (const f of files) {
          try {
            await new Promise((res, rej) => {
              VP.shrinkImage(f.dataUrl, 480, (shrunk) => {
                Promise.resolve(fn(shrunk, f.name || '未命名')).then(res).catch(rej);
              });
            });
          } catch (e) { VP.toast('上传失败'); }
        }
        afterUpload();
      }, { multiple: true, maxCount: 30 });
    }
    function afterUpload() { Promise.all([paintUser(), paintGlobal(), paintRoles()]).catch(() => {}); }

    view.querySelector('#stkUploadUser').onclick = () => uploadTo((b, n) => VP.stickers.addUserSticker(b, n));
    view.querySelector('#stkUploadGlobal').onclick = () => uploadTo((b, n) => VP.stickers.addGlobalSticker(b, n));
    view.querySelector('#stkUploadSingle').onclick = () => {
      const cid = roleSel.value;
      if (!cid) { VP.toast('请先选择角色'); return; }
      uploadTo((b, n) => VP.stickers.addSingleSticker(cid, b, n));
    };

    const load = () => { Promise.all([paintUser(), paintGlobal(), paintRoles(), fillRoleSel()]).catch(() => {}); };
    if (VP.viewLife && VP.viewLife.defer) VP.viewLife.defer(view, load, 'stk:data');
    else load();
    return view;
  }

  /* ==================== 钱包（双资金池：Chat 收益余额 + 自有余额） ====================
     两套独立资金池，互不互通、与恋恋金币无关；沙盒会话不计入。
     流水按 walletSource 区分，可分别查看也可合并查看；单条流水携来源标记。 */
  function fmtMoney(n) { return '¥' + (Number(n) || 0).toFixed(2); }
  function fmtTime(ts) {
    const d = new Date(Number(ts) || VP.now());
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function srcClass(src) { return src === 'chatWallet' ? 'wtag-chat' : 'wtag-self'; }
  function srcLabel(src) { return src === 'chatWallet' ? 'Chat 收益' : '自有资金'; }
  /* 流水方向三分支：收入（绿 +）/ 支出（-）/ 调整（中性，无正负号） */
  function dirClass(dir) { return dir === '收入' ? 'is-in' : (dir === '调整' ? 'is-adj' : 'is-out'); }
  function dirSign(dir) { return dir === '收入' ? '+' : (dir === '调整' ? '' : '-'); }
  function dirLabel(dir) { return dir === '收入' ? '收入' : (dir === '调整' ? '调整' : '支出'); }

  function renderWallet() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="nav-back" id="walBack">‹</button>
        <div class="title">钱包</div>
      </div>
      <div class="body wallet-body">
        <div class="wsec">
          <div class="wsec-hd">
            <div class="wsec-title">Chat 收益余额 <span class="wtag wtag-chat">Chat 收益</span></div>
            <button type="button" class="wsec-toggle" data-toggle="chatWallet">收起</button>
          </div>
          <div class="wsec-body" data-body="chatWallet">
            <div class="wbal" id="walBalChat">¥0.00</div>
            <div class="wsec-tip">来自角色发给你的红包、转账收入</div>
            <div class="wsec-acts">
              <button type="button" class="wbtn" data-act="logs" data-src="chatWallet">查看流水</button>
            </div>
          </div>
        </div>
        <div class="wsec">
          <div class="wsec-hd">
            <div class="wsec-title">自有余额 <span class="wtag wtag-self">自有资金</span></div>
            <button type="button" class="wsec-toggle" data-toggle="selfWallet">收起</button>
          </div>
          <div class="wsec-body" data-body="selfWallet">
            <div class="wbal" id="walBalSelf">¥0.00</div>
            <div class="wsec-tip">手动设置的自有资金，仅这一池可调整</div>
            <div class="wsec-acts">
              <button type="button" class="wbtn" data-act="logs" data-src="selfWallet">查看流水</button>
              <button type="button" class="wbtn wbtn-primary" data-act="set" data-src="selfWallet">设置余额</button>
            </div>
          </div>
        </div>
        <div class="note">两套资金池独立互不互通，与恋恋金币无关；沙盒会话不计入。</div>
      </div>`;

    const paint = async () => {
      if (!VP.wallet) return;
      try {
        const b = await VP.wallet.getBalances();
        const c = view.querySelector('#walBalChat'); if (c) c.textContent = fmtMoney(b.chatWallet);
        const s = view.querySelector('#walBalSelf'); if (s) s.textContent = fmtMoney(b.selfWallet);
      } catch (e) { /* 忽略 */ }
    };

    view.querySelector('#walBack').onclick = () => { if (VP.go) VP.go('mine'); };

    view.querySelectorAll('.wsec-toggle').forEach(btn => {
      btn.onclick = () => {
        const src = btn.dataset.toggle;
        const sec = view.querySelector(`.wsec-body[data-body="${src}"]`).closest('.wsec');
        const hidden = sec.classList.toggle('is-collapsed');
        btn.textContent = hidden ? '展开' : '收起';
      };
    });

    view.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = () => {
        const act = btn.dataset.act, src = btn.dataset.src;
        if (act === 'logs') { walletLogFilter = src; VP.go('walletLogs'); }
        else if (act === 'set') openSetSelfBalance(paint);
      };
    });

    if (VP.viewLife && VP.viewLife.defer) VP.viewLife.defer(view, paint, 'wallet:data');
    else paint();
    return view;
  }
  VP.registerView('wallet', renderWallet);

  /* 流水页：合并总览 + 分池查看三态循环（全部 → Chat 收益 → 自有资金），右上角切换 */
  let walletLogFilter = undefined;
  function renderWalletLogs() {
    const filter = walletLogFilter;
    const title = filter === 'chatWallet' ? 'Chat 收益流水'
      : (filter === 'selfWallet' ? '自有资金流水' : '全部流水');
    /* 右上角按钮文案 = 点击后进入的下一个状态 */
    const nextFilter = filter === undefined ? 'chatWallet' : (filter === 'chatWallet' ? 'selfWallet' : undefined);
    const nextLabel = filter === undefined ? '分池' : (filter === 'chatWallet' ? '自有资金' : '看全部');
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="nav-back" id="wlBack">‹</button>
        <div class="title">${VP.esc(title)}</div>
        <button class="nav-right" id="wlMerge">${nextLabel}</button>
      </div>
      <div class="body wallet-logs" id="wlBody"><div class="wlog-loading">加载中…</div></div>`;

    const body = view.querySelector('#wlBody');
    const paint = async () => {
      if (!VP.wallet) { body.innerHTML = '<div class="wlog-empty">钱包模块未加载</div>'; return; }
      let rows = [];
      try { rows = await VP.wallet.listLogs(filter); } catch (e) { rows = []; }
      if (!rows.length) { body.innerHTML = '<div class="wlog-empty">暂无流水记录</div>'; return; }
      body.innerHTML = rows.map(r => {
        const inOut = dirClass(r.direction);
        const sign = dirSign(r.direction);
        const typeLabel = (VP.wallet.TYPE_LABEL && VP.wallet.TYPE_LABEL[r.type]) || r.type || '其他';
        const meta = [r.charName ? String(r.charName) : '', r.refId ? ('单号 ' + r.refId) : ''].filter(Boolean).join(' · ') || '—';
        return `<div class="wlog" data-id="${VP.esc(r.id)}">
          <div class="wlog-top">
            <span class="wlog-type">${VP.esc(typeLabel)}</span>
            <span class="wlog-amt ${inOut}">${sign}${fmtMoney(r.amount)}</span>
          </div>
          <div class="wlog-sub">
            <span class="wtag ${srcClass(r.walletSource)}">${VP.esc(srcLabel(r.walletSource))}</span>
            <span class="wlog-time">${VP.esc(fmtTime(r.time))}</span>
          </div>
          <div class="wlog-meta">${VP.esc(meta)} · 余额 ${fmtMoney(r.balanceAfter)}</div>
          ${r.note ? `<div class="wlog-note">备注：${VP.esc(r.note)}</div>` : ''}
        </div>`;
      }).join('');
      body.querySelectorAll('.wlog').forEach(el => { el.onclick = () => openLogDetail(el.dataset.id); });
    };

    view.querySelector('#wlBack').onclick = () => { if (VP.go) VP.go('wallet'); };
    view.querySelector('#wlMerge').onclick = () => {
      walletLogFilter = nextFilter;
      VP.go('walletLogs');
    };

    if (VP.viewLife && VP.viewLife.defer) VP.viewLife.defer(view, paint, 'walletlogs:data');
    else paint();
    return view;
  }
  VP.registerView('walletLogs', renderWalletLogs);

  /* 流水详情：金额、类型、方向、对象、时间、所属资金池、关联单据、变动后该池余额、备注 */
  async function openLogDetail(id) {
    if (!id || typeof document === 'undefined' || !document.body) return;
    let log = null;
    try { log = await VP.wallet.getLog(id); } catch (e) { log = null; }
    if (!log) { VP.toast('流水记录不存在'); return; }
    const typeLabel = (VP.wallet.TYPE_LABEL && VP.wallet.TYPE_LABEL[log.type]) || log.type || '其他';
    const root = document.getElementById('screenRoot') || document.body;
    const layer = document.createElement('div');
    layer.className = 'id-mask';
    layer.id = 'walLogMask';
    layer.innerHTML = `
      <div class="id-sheet wal-log-sheet">
        <div class="id-hd">
          <button type="button" data-id="cancel">关闭</button>
          <strong>流水详情</strong>
          <span style="width:48px"></span>
        </div>
        <div class="id-scroll">
          <div class="wal-dl">
            <div class="wal-dr"><span>类型</span><b>${VP.esc(typeLabel)}</b></div>
            <div class="wal-dr"><span>方向</span><b>${VP.esc(dirLabel(log.direction))}</b></div>
            <div class="wal-dr"><span>金额</span><b class="${dirClass(log.direction)}">${dirSign(log.direction)}${fmtMoney(log.amount)}</b></div>
            <div class="wal-dr"><span>所属资金池</span><b>${VP.esc(srcLabel(log.walletSource))}</b></div>
            <div class="wal-dr"><span>变动后余额</span><b>${fmtMoney(log.balanceAfter)}</b></div>
            <div class="wal-dr"><span>对象</span><b>${VP.esc(log.charName ? String(log.charName) : '—')}</b></div>
            <div class="wal-dr"><span>关联单据</span><b>${VP.esc(log.refId ? String(log.refId) : '—')}</b></div>
            <div class="wal-dr"><span>时间</span><b>${VP.esc(fmtTime(log.time))}</b></div>
            ${log.note ? `<div class="wal-dr"><span>备注</span><b>${VP.esc(String(log.note))}</b></div>` : ''}
          </div>
        </div>
      </div>`;
    root.appendChild(layer);
    const close = () => { document.removeEventListener('keydown', onKey, true); if (layer.parentNode) layer.remove(); };
    const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', (e) => { if (e.target === layer) close(); });
    layer.querySelector('[data-id="cancel"]').onclick = close;
  }

  /* 设置自有余额：输入目标余额，生成调整流水（walletSource=selfWallet） */
  function openSetSelfBalance(onChanged) {
    const root = document.getElementById('screenRoot') || document.body;
    if (!root || document.getElementById('walSetMask')) return;
    let cur = 0;
    if (VP.wallet && VP.wallet.getBalances) {
      VP.wallet.getBalances().then(b => { cur = Number(b.selfWallet) || 0; if (el) el.value = cur.toFixed(2); }).catch(() => {});
    }
    const layer = document.createElement('div');
    layer.className = 'id-mask';
    layer.id = 'walSetMask';
    layer.innerHTML = `
      <div class="id-sheet">
        <div class="id-hd">
          <button type="button" data-id="cancel">取消</button>
          <strong>设置自有余额</strong>
          <button type="button" class="primary" data-id="save">保存</button>
        </div>
        <div class="id-scroll">
          <div class="id-field">
            <label for="walSetInput">余额</label>
            <input id="walSetInput" class="id-inp" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off">
          </div>
          <div class="id-note">设置后只调整「自有余额」这一池，与 Chat 收益余额互不互通；负数不被允许。</div>
        </div>
      </div>`;
    root.appendChild(layer);
    const el = layer.querySelector('#walSetInput');

    const close = () => { document.removeEventListener('keydown', onKey, true); if (layer.parentNode) layer.remove(); };
    const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', (e) => {
      const act = e.target.closest('[data-id]');
      if (act && layer.contains(act)) {
        if (act.dataset.id === 'cancel') close();
        else if (act.dataset.id === 'save') doSave();
        return;
      }
      if (e.target === layer) close();
    });
    const doSave = async () => {
      let s = String(el.value || '').trim().replace(/[¥￥\s]/g, '').replace(/,/g, '');
      const parts = s.split('.');
      if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
      const n = Number(s);
      if (!isFinite(n) || n < 0) { VP.toast('请输入不小于 0 的金额', true); return; }
      const val = Math.round(n * 100) / 100;
      try {
        await VP.wallet.setSelfBalance(val, '设置余额');
        close();
        VP.toast('已更新自有余额');
        if (onChanged) onChanged();
      } catch (e) { VP.toast('保存失败：' + String((e && e.message) || e), true); }
    };
    try { el.focus(); } catch (e) { }
  }

  VP.registerView('mine', renderMine);
  VP.registerView('stickerManage', renderStickerManage);


  /* ============ 好友申请（双向：c → u / u → c，沿用通讯录现有样式） ============ */
  async function renderFriendRequests() {
    const curSpace = VP.space ? VP.space.get() : 'main';
    const [roles, reqs] = await Promise.all([
      VP.store.listRoles(),
      VP.altSpace ? VP.altSpace.listRequests(curSpace) : Promise.resolve([])
    ]);
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back aria-label="返回">${VP.BACK_SVG}</button>
        <div class="title">好友申请${curSpace === 'alt' ? ' · 分身' : ''}</div></div>
      <div class="body" id="frBody">
        <div class="vgroup-hd">选择发起方向</div>
        <div class="vcard" style="display:flex;gap:8px;padding:10px 12px">
          <button class="btn sm primary" type="button" id="frDirC" style="flex:1">TA 加我（c → u）</button>
          <button class="btn sm" type="button" id="frDirU" style="flex:1">我加 TA（u → c）</button>
        </div>
        <div class="vgroup-hd" id="frFormHd">填写收到的申请</div>
        <div class="vcard">
          <div class="vrow"><div class="vr-k">对象</div><div class="vr-v vrow-ctl">
            <select class="inp" id="frRole" style="width:100%">${roles.map(r => `<option value="${VP.esc(r.id)}">${VP.esc(VP.store.displayName(r))}</option>`).join('')}</select>
          </div></div>
          <div style="padding:2px 12px 8px">
            <div style="font-size:12px;color:var(--ink-3);margin-bottom:5px">验证消息</div>
            <input class="inp" id="frMsg" maxlength="200" style="width:100%" placeholder="写一句验证消息，留空则按方向代拟">
          </div>
          <div style="display:flex;gap:8px;padding:8px 12px 12px;justify-content:flex-end">
            <button class="btn sm" type="button" id="frGen">代拟一句</button>
            <button class="btn primary sm" type="button" id="frSend">生成申请</button>
          </div>
        </div>
        <div class="vgroup-hd">收到的好友申请</div>
        <div class="vcard" id="frIn"></div>
        <div class="vgroup-hd">发出的好友申请</div>
        <div class="vcard" id="frOut"></div>
        <div class="note">主号与通讯分身各自申请一次，方向可不同；接受 / 通过后才建立该空间的会话与绑定，未掉马时另一号只以「另一个人」进入它的记忆。</div>
      </div>
      ${TABBAR('contacts')}`;

    const reqList = Array.isArray(reqs) ? reqs : [];
    const roleOf = (id) => roles.find(r => r.id === id);
    const rowHtml = (r, incoming) => {
      const role = roleOf(r.roleId);
      const st = { accepted: '已通过', ignored: '已忽略', rejected: '已拒绝', pending: '待处理' }[r.status] || r.status;
      const acts = r.status === 'pending'
        ? (incoming
          ? `<button class="btn primary sm" data-act="accept" data-id="${VP.esc(r.id)}">接受并建会话</button>
             <button class="btn sm" data-act="ignore" data-id="${VP.esc(r.id)}">忽略</button>`
          : `<button class="btn primary sm" data-act="rolePass" data-id="${VP.esc(r.id)}">按人设决定通过</button>
             <button class="btn sm" data-act="accept" data-id="${VP.esc(r.id)}">直接通过</button>`)
        : `<span class="chip">${VP.esc(st)}</span>`;
      return `<div class="vrow id-bind-row">
        ${VP.avatarHtml(role || { name: '?' }, 'sm')}
        <div class="id-bind-tx" style="flex:1;min-width:0">
          <div class="id-bind-name">${VP.esc(role ? VP.store.displayName(role) : '已删除角色')}
            <span class="chip ${incoming ? 'green' : ''}">${incoming ? 'TA 加我' : '我加 TA'}</span></div>
          <div class="id-bind-meet">${VP.esc(r.message || '（未填写验证消息）')}</div>
          ${r.replyText ? `<div class="id-bind-rel">TA 的通过回复：${VP.esc(r.replyText)}</div>` : ''}
          <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">${acts}</div>
        </div>
      </div>`;
    };
    const inRows = reqList.filter(r => r.direction === 'c2u');
    const outRows = reqList.filter(r => r.direction === 'u2c');
    view.querySelector('#frIn').innerHTML = inRows.length
      ? inRows.map(r => rowHtml(r, true)).join('')
      : '<div class="vrow"><div class="vr-k"><span class="v-empty">还没有收到的好友申请</span></div></div>';
    view.querySelector('#frOut').innerHTML = outRows.length
      ? outRows.map(r => rowHtml(r, false)).join('')
      : '<div class="vrow"><div class="vr-k"><span class="v-empty">还没有发出的好友申请</span></div></div>';

    let dir = 'c2u';
    const btnC = view.querySelector('#frDirC'), btnU = view.querySelector('#frDirU');
    const formHd = view.querySelector('#frFormHd');
    const msgInp = view.querySelector('#frMsg');
    const paintDir = () => {
      btnC.classList.toggle('primary', dir === 'c2u');
      btnU.classList.toggle('primary', dir === 'u2c');
      formHd.textContent = dir === 'c2u' ? '生成一条「TA 加我」的申请' : '生成一条「我加 TA」的申请';
      msgInp.placeholder = dir === 'c2u'
        ? 'TA 的验证消息（留空自动代拟）'
        : '你的验证消息（留空自动代拟）';
    };
    btnC.onclick = () => { dir = 'c2u'; paintDir(); };
    btnU.onclick = () => { dir = 'u2c'; paintDir(); };
    paintDir();

    view.querySelector('#frGen').onclick = async () => {
      const role = roleOf(view.querySelector('#frRole').value);
      const nm = role ? VP.store.displayName(role) : '你';
      const mine = (VP.altSpace && await VP.altSpace.nameInSpace(curSpace)) || '我';
      msgInp.value = dir === 'c2u'
        ? `「我好像在别处见过${mine}，加个好友吧。」`
        : `「你好${nm}，想认识一下，加个好友聊聊？」`;
    };
    view.querySelector('#frSend').onclick = async () => {
      const roleId = view.querySelector('#frRole').value;
      if (!roleId) { VP.toast('请先新增一个 Char 角色', true); return; }
      try {
        await VP.altSpace.createRequest({
          roleId, space: curSpace, direction: dir, message: msgInp.value.trim()
        });
        VP.toast('好友申请已生成');
        VP.rerender();
      } catch (e) { VP.toast(e.message || '生成失败', true); }
    };
    view.querySelector('#frBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.dataset.id, act = btn.dataset.act;
      const req = await VP.altSpace.getRequest(id);
      if (!req) return;
      try {
        if (act === 'ignore') {
          await VP.altSpace.ignoreRequest(id);
          VP.toast('已忽略');
          VP.rerender();
        } else if (act === 'accept') {
          await VP.altSpace.acceptRequest(id);
          VP.toast('已通过好友申请');
          VP.go('chat', { roleId: req.roleId });
        } else if (act === 'rolePass') {
          btn.disabled = true;
          VP.toast('正在生成通过回复…');
          const res = await VP.altSpace.acceptWithRoleReply(id);
          if (!res.ok) {
            btn.disabled = false;
            VP.toast(res.error || '回复生成失败，可点「直接通过」', true);
            return;
          }
          VP.toast('TA 已通过好友申请');
          VP.rerender();
        }
      } catch (err) { VP.toast(err.message || '操作失败', true); }
    });
    bindTabs(view);
    return view;
  }
  VP.registerView('friendRequests', renderFriendRequests);
})();
