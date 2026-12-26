/* ===== views/groupchat.js · 群聊视图（建群 / 群会话 / @联想 / 面板 / 群管理） =====
   与单聊 views/chat.js 完全隔离：消息存 groupMessages，表情包多一层「本群」groupStickers，
   红包/转账/礼物复用通讯双钱包 VP.wallet（来源选择弹窗 + 余额前置校验），沙盒群跳过钱包。
   @ 联想：输入 @ 立即弹出全成员下拉，继续输入按名称模糊过滤；点选后自动补全 @成员名；
   发送时把被 @ 成员行 id 写入 mentions；气泡内被 @ 名字高亮；被 @ 角色优先回应。 */
(() => {

  const EMOJIS = ['😀','😄','😂','🤣','😊','😍','😘','😜','🤔','😎','😭','😅','🙄','😴','🥳','🤗','🙈','👍','👏','🙏','💪','🤝','❤️','💔','✨','🎉','🎂','🌹','🍺','☕','🌙','☀️','🔥','💯','🐂','🌸'];

  /* ==================== 建群弹窗：群名 + 可选头像 + 多选角色 ==================== */
  async function openCreate() {
    const roles = await VP.store.listRoles();
    if (!roles.length) { VP.toast('还没有 Char 角色，先新增角色', true); return; }
    let avatar = '';
    VP.alert({
      title: '创建群聊',
      html: `
        <div class="field" style="padding:2px 0 0"><label>群名称</label>
          <input class="inp" id="gcpName" placeholder="必填，例如：周末饭搭子"></div>
        <div class="field" style="padding:10px 0 0"><label>群头像（可选）</label>
          <div style="display:flex;align-items:center;gap:12px;margin-top:6px">
            <div id="gcpAvatar" class="avatar lg" style="background:#3f4a57">群</div>
            <button type="button" class="wbtn" id="gcpUpBtn" style="flex:none;padding:8px 14px">上传头像</button>
          </div></div>
        <div class="field" style="padding:10px 0 0"><label>选择成员（可多选）</label>
          <div id="gcpMembers" style="max-height:240px;overflow-y:auto;border:1px solid var(--line,#e3e6e9);border-radius:8px;padding:4px 8px;margin-top:6px">
            ${roles.map(r => `
              <label style="display:flex;align-items:center;gap:10px;padding:7px 2px;cursor:pointer;border-bottom:1px solid rgba(0,0,0,.04)">
                <input type="checkbox" value="${r.id}" style="width:17px;height:17px;flex:none">
                ${VP.avatarHtml(r, 'sm')}<span style="font-size:13.5px">${VP.esc(VP.store.displayName(r))}${r.sandbox ? '（沙盒）' : ''}</span>
              </label>`).join('')}
          </div></div>
        <p style="margin:10px 0 0;color:var(--ink-3,#8a929b);font-size:11.5px;line-height:1.6">创建后你自动成为群主。群聊与单聊互相隔离：角色只读本群消息；群内禁用恋爱绑定；发红包/转账/礼物使用通讯双钱包。</p>`,
      okText: '创建群聊',
      onOk: async () => {
        const dlg = document.getElementById('dialogGeneric');
        const nameEl = dlg && dlg.querySelector('#gcpName');
        const name = String(nameEl && nameEl.value || '').trim();
        if (!name) { VP.toast('请填写群名称', true); openCreate(); return; }
        const checked = [...document.querySelectorAll('#gcpMembers input:checked')].map(i => i.value);
        if (!checked.length) { VP.toast('至少选择 1 位 Char 成员', true); openCreate(); return; }
        try {
          /* 先等数据库写入完成并拿到真实 groupId，再跳转；写入未成功不跳 */
          const g = await VP.group.create(name, avatar, checked);
          if (!g || !g.groupId) { VP.toast('群创建失败，请重试', true); return; }
          VP.toast('群聊已创建');
          VP.go('groupChat', { groupId: g.groupId });
        } catch (e) { VP.toast(String((e && e.message) || e), true); }
      }
    });
    /* 头像上传：本地压缩到 200px 存 dataURL */
    const up = document.getElementById('gcpUpBtn');
    if (up) up.onclick = () => {
      VP.pickImageFile((file, dataUrl) => {
        if (!dataUrl) return;
        VP.shrinkImage(dataUrl, 200, (shrunk) => {
          avatar = shrunk;
          const box = document.getElementById('gcpAvatar');
          if (box) box.innerHTML = `<img src="${VP.esc(shrunk)}" alt="">`;
        });
      });
    };
  }

  /* ==================== 红包 / 转账 / 礼物（复用双钱包） ==================== */
  function parseAmount(s) {
    let t = String(s || '').trim().replace(/[¥￥\s]/g, '').replace(/,/g, '');
    const parts = t.split('.');
    if (parts.length > 2) t = parts[0] + '.' + parts.slice(1).join('');
    const cents = Math.round((Number(t) || 0) * 100);
    if (!isFinite(Number(t)) || cents < 1) return { ok: false, err: '金额最小 0.01' };
    if (cents > 99999 * 100) return { ok: false, err: '单笔最多 99999' };
    return { ok: true, value: cents / 100 };
  }
  function openMoneyForm(kind, ctx, amount, remark) {
    const isRp = kind === 'redpacket';
    VP.alert({
      title: isRp ? '发红包' : '转账',
      html: `<div class="msg-edit-tip">发到群聊「${VP.esc(ctx.g.groupName)}」，提交前选择资金来源</div>` +
        `<div class="rp-form"><span>金额</span><input id="gcAmt" class="msg-loc-input" type="text" inputmode="decimal" placeholder="0.01" value="${VP.esc(String(amount || ''))}"></div>` +
        `<div class="rp-form"><span>备注</span><input id="gcRmk" class="msg-loc-input" maxlength="20" placeholder="${isRp ? '恭喜发财' : '转账'}" value="${VP.esc(String(remark || ''))}"></div>`,
      okText: isRp ? '塞钱进红包' : '转账',
      onOk: async () => {
        const dlg = document.getElementById('dialogGeneric');
        const a = dlg && dlg.querySelector('#gcAmt');
        const r = dlg && dlg.querySelector('#gcRmk');
        const raw = String(a ? a.value : '');
        const rmk = String(r ? r.value : '').replace(/\s+/g, ' ').trim().slice(0, 20);
        const parsed = parseAmount(raw);
        if (!parsed.ok) { VP.toast(parsed.err, true); openMoneyForm(kind, ctx, raw, rmk); return; }
        await sendMoney(kind, ctx, parsed.value, rmk || (isRp ? '恭喜发财' : '转账'));
      }
    });
  }
  async function sendMoney(kind, ctx, amount, remark) {
    const type = kind === 'redpack' ? 'redpacket' : 'transfer';
    /* 沙盒群：不动双钱包、不写流水，只发卡片 */
    if (!ctx.g.sandbox && VP.wallet && VP.wallet.pickSource) {
      let source;
      try {
        source = await VP.wallet.pickSource({
          amount, type, charName: '', title: '支付' + (kind === 'redpack' ? '红包' : '转账')
        });
      } catch (e) { return; }                       // 用户取消
      try {
        await VP.wallet.spend({
          source, amount, type, charId: '',
          refId: VP.uuid(), note: String(remark || '')
        });
      } catch (e) { VP.toast(String((e && e.message) || e), true); return; }
    }
    await VP.group.addMessage(ctx.g.groupId, 'user', 'me', ctx.myName, kind === 'redpack' ? '[红包]' : '[转账]',
      { msgType: type, amount, remark, status: 'unreceived' });
    VP.group.respond(ctx.g.groupId, []);            // 群成员看到红包/转账后可自由回应
  }

  /* 礼物选择（内置清单，与单聊礼物小店同一份）；付费礼物同样走来源选择 */
  function openGiftPanel(ctx) {
    const root = document.getElementById('screenRoot') || document.body;
    if (document.getElementById('gcGiftMask')) return;
    const mask = document.createElement('div');
    mask.className = 'id-mask';
    mask.id = 'gcGiftMask';
    mask.innerHTML = `<div class="id-sheet gc-gift-sheet">
      <div class="id-hd"><button type="button" data-id="cancel">取消</button><strong>送礼物</strong><span style="width:48px"></span></div>
      <div class="id-scroll"><div class="gc-gift-grid">
        ${VP.group.GIFT_CATALOG.map(x => `
          <button type="button" class="gc-gift-item" data-key="${VP.esc(x.key)}">
            <span class="gc-gift-ico">${VP.esc(x.icon)}</span>
            <b>${VP.esc(x.name)}</b>
            <i>${x.price > 0 ? '¥' + x.price.toFixed(2) : '免费'}</i>
          </button>`).join('')}
      </div></div></div>`;
    root.appendChild(mask);
    const close = () => mask.remove();
    mask.addEventListener('click', (e) => {
      const item = e.target.closest('.gc-gift-item');
      if (item) {
        const hit = VP.group.GIFT_CATALOG.find(x => x.key === item.dataset.key);
        close();
        if (hit) sendGift(ctx, hit);
        return;
      }
      if (e.target === mask || (e.target.closest && e.target.closest('[data-id="cancel"]'))) close();
    });
  }
  async function sendGift(ctx, gift) {
    if (gift.price > 0 && !ctx.g.sandbox && VP.wallet && VP.wallet.pickSource) {
      let source;
      try {
        source = await VP.wallet.pickSource({ amount: gift.price, type: 'gift', charName: '', title: '购买礼物' });
      } catch (e) { return; }
      try {
        await VP.wallet.spend({ source, amount: gift.price, type: 'gift', charId: '', refId: VP.uuid(), note: '礼物：' + gift.name });
      } catch (e) { VP.toast(String((e && e.message) || e), true); return; }
    }
    await VP.group.addMessage(ctx.g.groupId, 'user', 'me', ctx.myName,
      `送出一份礼物：${gift.name}（¥${Number(gift.price).toFixed(2)}）`,
      { msgType: 'gift', gift: { name: gift.name, icon: gift.icon, price: gift.price, image: null } });
    VP.group.respond(ctx.g.groupId, []);
  }

  /* 群会话页失败分支：渲染错误提示 + 返回按钮，禁止纯白空白页。
     返回目标固定为群聊二级列表页（不是聊天首页），方便用户重新选群。 */
  function groupErrorView(msg) {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">群聊</div><span style="width:48px"></span></div>
      <div class="body"><div class="empty">${VP.esc(msg)}<br>
        <button type="button" class="gc-empty-btn" data-back style="margin-top:14px">返回群聊列表</button></div></div>`;
    view.querySelectorAll('[data-back]').forEach(b => {
      b.onclick = () => { if (VP.go) VP.go('groupList'); };
    });
    return view;
  }

  /* ==================== 群会话视图 ==================== */
  async function renderGroupChat(params) {
    const groupId = params && params.groupId;
    /* 路由参数校验：groupId 不能为空，且必须能在 groupChats 中查到真实记录，才继续加载群资料 */
    const g = groupId ? await VP.group.getGroup(groupId) : null;
    if (!g) return groupErrorView('群聊不存在或已被解散');
    VP.group.setViewing(groupId);
    VP.group.clearUnread(groupId);

    const mems = await VP.group.members(groupId);
    const myRole = await VP.group.myRole(groupId);
    const rolesMap = {};
    (await VP.store.listRoles()).forEach(r => { rolesMap[r.id] = r; });
    const meProfile = await VP.db.get('userProfile', 'me').catch(() => null);
    const myName = (meProfile && meProfile.nickname) ? String(meProfile.nickname) : '我';
    const myAvatar = (meProfile && meProfile.avatar) ? String(meProfile.avatar) : '';
    const ctx = { g, myName, mems };

    /* 对话背景：与单聊共用 VP.chatBg（本会话优先，其次全局默认） */
    const groupBg = VP.chatBg ? VP.chatBg.effective(groupId) : null;
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="back" data-back>←</button>
        <div class="title">${VP.esc(g.groupName)}（${mems.length}）</div>
        <button class="act more solo" id="gcMore" aria-label="会话设置">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.9"></circle><circle cx="12" cy="12" r="1.9"></circle><circle cx="19" cy="12" r="1.9"></circle>
          </svg>
        </button>
      </div>
      <div class="chat-bg-layer" id="chatBgLayer" style="${groupBg ? VP.chatBg.css(groupBg) : ''}"></div>
      <div class="body chat-body"><div class="msgs" id="gcMsgs"></div></div>
      <div class="gc-atmenu" id="gcAtMenu" hidden></div>
      <div class="gc-inputbar">
        <button class="wx-ico" id="gcEmojiBtn" title="表情" aria-label="表情">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke-width="1.5"></circle>
            <circle cx="8.8" cy="10" r="1.25" fill="currentColor" stroke="none"></circle>
            <circle cx="15.2" cy="10" r="1.25" fill="currentColor" stroke="none"></circle>
            <path d="M7.8 14.1a4.7 4.7 0 008.4 0" stroke-width="1.5" stroke-linecap="round"></path>
          </svg>
        </button>
        <input id="gcInp" class="gc-inp" type="text" placeholder="" autocomplete="off">
        <button class="wx-ico" id="gcPlusBtn" title="更多功能" aria-label="更多功能">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <circle cx="12" cy="12" r="9" stroke-width="1.5"></circle>
            <path d="M12 7.6v8.8M7.6 12h8.8" stroke-width="1.5" stroke-linecap="round"></path>
          </svg>
        </button>
        <button class="gc-send" id="gcSendBtn">发送</button>
      </div>
      <div class="gc-panel" id="gcEmojiPanel" hidden>
        <div class="gc-panel-tabs">
          <button class="gc-ptab on" data-ptab="emoji" type="button">Emoji</button>
          <button class="gc-ptab" data-ptab="sticker" type="button">表情包</button>
        </div>
        <div class="gc-emoji-grid" id="gcEmojiGrid"></div>
        <div class="gc-stk-wrap" id="gcStkWrap" style="display:none"></div>
      </div>
      <div class="gc-panel gc-more-panel" id="gcMorePanel" hidden>
        <div class="gc-tool-grid" id="gcToolGrid">
          <button class="wx-tool" data-tool="album" title="图片">
            <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="3.2" y="5" width="17.6" height="14" rx="2.6"></rect>
              <circle cx="8.7" cy="10" r="1.35" fill="currentColor" stroke="none"></circle>
              <path d="M4.4 16.9l4.1-4.1 3.1 3.1 2.4-2.4 5.4 5.4"></path>
            </svg></span>
            <span class="wx-tool-tx">图片</span>
          </button>
          <button class="wx-tool" data-tool="location" title="位置">
            <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 20.6s6.2-5.5 6.2-10A6.2 6.2 0 105.8 10.6c0 4.5 6.2 10 6.2 10z"></path>
              <circle cx="12" cy="10.4" r="2.3"></circle>
            </svg></span>
            <span class="wx-tool-tx">位置</span>
          </button>
          <button class="wx-tool" data-tool="redpacket" title="红包">
            <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M5 8.2h14v11.4a1.4 1.4 0 01-1.4 1.4H6.4A1.4 1.4 0 015 19.6V8.2z"></path>
              <path d="M5 8.2a7 7 0 0114 0"></path>
              <path d="M9.9 8.2L12 11l2.1-2.8"></path>
              <circle cx="12" cy="14.6" r="1.9"></circle>
            </svg></span>
            <span class="wx-tool-tx">红包</span>
          </button>
          <button class="wx-tool" data-tool="gift" title="礼物">
            <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4.2 9.4h15.6v10a1.4 1.4 0 01-1.4 1.4H5.6a1.4 1.4 0 01-1.4-1.4v-10z"></path>
              <rect x="3" y="6.2" width="18" height="3.2" rx="1"></rect>
              <path d="M12 6.2v14.6"></path>
              <path d="M12 6.2C10.4 2.9 6.6 3.9 7.4 6.6M12 6.2c1.6-3.3 5.4-2.3 4.6.4"></path>
            </svg></span>
            <span class="wx-tool-tx">礼物</span>
          </button>
          <button class="wx-tool" data-tool="transfer" title="转账">
            <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="8.6"></circle>
              <path d="M8.6 8.4l3.4 4.1 3.4-4.1M12 12.5v4.1M9.7 13.9h4.6M9.7 15.9h4.6"></path>
            </svg></span>
            <span class="wx-tool-tx">转账</span>
          </button>
        </div>
      </div>`;

    if (groupBg) view.classList.add('chat-bg-on');

    const msgsEl = view.querySelector('#gcMsgs');
    const inp = view.querySelector('#gcInp');
    const atMenu = view.querySelector('#gcAtMenu');
    const gcBar = view.querySelector('.gc-inputbar');
    /* 仿微信输入栏：无内容只显示加号，输入后加号位切换为发送（仅切状态类，不改发送逻辑） */
    const syncGcInputState = () => {
      if (gcBar) gcBar.classList.toggle('is-typing', String(inp.value || '').trim().length > 0);
    };
    syncGcInputState();

    /* ---- @ 联想：输入 @ 立即弹出全成员；继续输入按名称模糊过滤 ---- */
    function hideAtMenu() { atMenu.hidden = true; atMenu.innerHTML = ''; }
    function refreshAtMenu() {
      let pos = 0;
      try { pos = inp.selectionStart || 0; } catch (e) { pos = inp.value.length; }
      const before = inp.value.slice(0, pos);
      const atIdx = before.lastIndexOf('@');
      if (atIdx < 0) { hideAtMenu(); return; }
      const token = before.slice(atIdx + 1);
      if (/[\n\r，。！？!?,.]/.test(token) || token.length > 20) { hideAtMenu(); return; }
      const kw = token.trim().toLowerCase();
      const hits = ctx.mems.filter(m => !kw || String(m.memberName || '').toLowerCase().includes(kw));
      if (!hits.length) { hideAtMenu(); return; }
      atMenu.innerHTML = hits.map(m => `
        <button type="button" class="gc-atitem" data-mid="${VP.esc(m.id)}">
          ${memberAvatarHtml(m)}<span>${VP.esc(m.memberName)}<i>${m.memberType === 'user' ? '（我）' : (m.role === 'owner' ? '群主' : '')}</i></span>
        </button>`).join('');
      atMenu.hidden = false;
      atMenu.querySelectorAll('.gc-atitem').forEach(btn => {
        btn.onclick = () => {
          const m = ctx.mems.find(x => x.id === btn.dataset.mid);
          if (!m) { hideAtMenu(); return; }
          /* 点选补全：把 @xxx 草稿替换成 @成员名（后带空格） */
          const after = inp.value.slice(pos);
          inp.value = before.slice(0, atIdx) + '@' + m.memberName + ' ' + after;
          syncGcInputState();
          hideAtMenu();
          try { inp.focus(); } catch (e) { /* 忽略 */ }
        };
      });
    }
    inp.addEventListener('input', () => { refreshAtMenu(); syncGcInputState(); });
    inp.addEventListener('blur', () => setTimeout(hideAtMenu, 150));

    /* 发送文本：扫出正文里所有 @成员名 → mentions（成员行 id） */
    function extractMentions(text) {
      const ids = [];
      ctx.mems.forEach(m => {
        const nm = String(m.memberName || '');
        if (nm && text.includes('@' + nm)) ids.push(m.id);
      });
      return [...new Set(ids)];
    }
    async function sendText() {
      const text = String(inp.value || '').trim();
      if (!text) return;
      inp.value = '';
      syncGcInputState();
      hideAtMenu();
      const mentions = extractMentions(text);
      await VP.group.addMessage(g.groupId, 'user', 'me', myName, text, { mentions });
      /* 被 @ 的角色优先回应；未 @ 时全部角色各自回应（core 内编排） */
      VP.group.respond(g.groupId, mentions);
    }
    view.querySelector('#gcSendBtn').onclick = sendText;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !atMenu.hidden) return;   // 联想打开时不误发
      if (e.key === 'Enter') { e.preventDefault(); sendText(); }
    });

    /* ---- 消息渲染 ---- */
    function memberAvatarHtml(m) {
      if (m.memberType === 'user') {
        return myAvatar ? `<span class="avatar sm"><img src="${VP.esc(myAvatar)}" alt=""></span>`
          : `<span class="avatar sm" style="background:#0a84ff">${VP.esc((myName || '我').slice(0, 1))}</span>`;
      }
      const r = rolesMap[m.memberId];
      if (r) return VP.avatarHtml(r, 'sm');
      return `<span class="avatar sm" style="background:#5b6b7c">${VP.esc(String(m.memberName || 'C').slice(0, 1))}</span>`;
    }
    /* 被 @ 成员名高亮：转义后按成员名匹配包一层 <b.at-hl> */
    function mentionHtml(text) {
      let html = VP.esc(text).replace(/\n/g, '<br>');
      ctx.mems.forEach(m => {
        const nm = String(m.memberName || '');
        if (!nm) return;
        const re = new RegExp('@' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
        html = html.replace(re, '<b class="at-hl">@' + VP.esc(nm) + '</b>');
      });
      return html;
    }
    function bodyHtmlOf(m) {
      const st = m.status === 'received' ? 'received' : (m.status === 'expired' ? 'expired' : 'unreceived');
      if ((m.msgType === 'sticker' || m.msgType === 'image') && m.image) {
        return { cls: 'bubble img-bubble', html: `<div class="msg-img"><img src="${VP.esc(m.image)}" alt="表情包"></div>` };
      }
      if (m.msgType === 'redpacket') {
        const stText = st === 'received' ? '已领取' : '未领取';
        return { cls: 'bubble hp-bubble hp-' + st, html:
          `<div class="hp-card" data-money="1"><div class="hp-cover">` +
          `<span class="hp-coin"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="4" y="6.5" width="16" height="11.5" rx="1.8"></rect><path d="M4 6.5l8 6 8-6"></path></svg></span>` +
          `<div class="hp-tx"><b class="hp-remark">${VP.esc(String(m.remark || '恭喜发财'))}</b><span class="hp-word">红包</span></div></div>` +
          `<div class="hp-foot"><span class="hp-amount">¥${(Number(m.amount) || 0).toFixed(2)}</span><span class="hp-state">${m.senderType === 'user' ? '已发出' : stText}</span></div></div>` };
      }
      if (m.msgType === 'transfer') {
        const stText = st === 'received' ? '已收款' : '待收款';
        return { cls: 'bubble rp-bubble tf-bubble tf-' + st, html:
          `<div class="rp-card tf-card" data-money="1">` +
          `<span class="rp-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 8.4h16M4 12.6h16M6.6 16.8h10.8"></path></svg></span>` +
          `<div class="rp-main"><b class="rp-remark">${VP.esc(String(m.remark || '转账'))}</b>` +
          `<span class="rp-sub">¥${(Number(m.amount) || 0).toFixed(2)} · ${m.senderType === 'user' ? '已转出' : stText}</span></div>` +
          `<span class="rp-tag">${m.senderType === 'user' ? '已转出' : stText}</span></div>` };
      }
      if (m.msgType === 'gift' && m.gift) {
        const gp = Number(m.gift.price) > 0 ? Number(m.gift.price) : 0;
        return { cls: 'bubble gift-bubble', html:
          `<div class="gift-card" data-gift="1">` +
          (m.gift.image ? `<img src="${VP.esc(m.gift.image)}" alt="">` : `<span class="gift-emoji">${VP.esc(String(m.gift.icon || '🎁'))}</span>`) +
          `<div class="gift-main"><b>${VP.esc(String(m.gift.name || '礼物'))}</b><span>${gp > 0 ? '礼物 · ¥' + gp.toFixed(2) : '礼物'}</span></div></div>` };
      }
      return { cls: 'bubble', html: `<span class="msg-text">${mentionHtml(m.content || '')}</span>` };
    }
    function lineEl(m) {
      const isMe = m.senderType === 'user';
      const el = VP.h('mline' + (isMe ? ' me' : ''));
      el.dataset.mid = m.id;
      const body = bodyHtmlOf(m);
      const mem = ctx.mems.find(x => x.memberType === 'char' && x.memberId === m.senderId);
      const showName = !isMe && mem ? `<div class="who">${VP.esc(mem.memberName || m.senderName || '')}</div>` : '';
      el.innerHTML = `${memberAvatarHtml(isMe ? { memberType: 'user' } : (mem || { memberName: m.senderName }))}
        <div class="${body.cls}">${showName}${body.html}</div>`;
      /* 点群内 Chat 头像 → 通讯朋友圈（筛选该 Chat 动态） */
      if (mem && mem.memberId) {
        const av = el.querySelector('.avatar');
        if (av) av.onclick = (e) => { if (e) e.stopPropagation(); VP.go('moments', { roleId: mem.memberId }); };
      }
      /* 领取交互：角色发的红包/转账，点卡片收款入 chatWallet */
      const card = el.querySelector('[data-money]');
      if (card && !isMe && (m.msgType === 'redpacket' || m.msgType === 'transfer') && m.status !== 'received') {
        card.parentElement.onclick = async () => {
          const fresh = await VP.db.get(VP.group.GMS, m.id);
          if (!fresh || fresh.status === 'received') { VP.toast('已领取'); return; }
          VP.alert({
            title: m.msgType === 'redpacket' ? '领红包' : '确认收款',
            html: `<div style="text-align:center;padding:6px 0 2px"><b style="font-size:22px">¥${(Number(m.amount) || 0).toFixed(2)}</b>` +
              `<p style="margin:8px 0 0;color:var(--ink-3);font-size:12.5px">${VP.esc(String(m.remark || ''))}</p>` +
              `<p style="margin:6px 0 0;color:var(--ink-3);font-size:11.5px">来自 ${VP.esc(m.senderName || '')}，收入进 Chat 收益余额${g.sandbox ? '（沙盒群不入账）' : ''}</p></div>`,
            okText: m.msgType === 'redpacket' ? '拆开' : '收款',
            onOk: async () => { await VP.group.receiveMoney(fresh); }
          });
        };
      }
      return el;
    }
    async function repaint() {
      const rows = await VP.group.listMessages(g.groupId);
      msgsEl.innerHTML = '';
      rows.forEach(m => msgsEl.appendChild(lineEl(m)));
      msgsEl.scrollTop = msgsEl.scrollHeight;
      VP.group.clearUnread(g.groupId);
    }

    /* ---- 两套独立面板：表情（Emoji/表情包）/ 更多（红包/转账/礼物），互斥且点击空白关闭 ---- */
    const panel = view.querySelector('#gcEmojiPanel');
    const morePanel = view.querySelector('#gcMorePanel');
    const emojiGrid = view.querySelector('#gcEmojiGrid');
    const stkWrap = view.querySelector('#gcStkWrap');
    emojiGrid.innerHTML = EMOJIS.map(e => `<button type="button" class="gc-emoji" data-emo="${e}">${e}</button>`).join('');
    emojiGrid.querySelectorAll('.gc-emoji').forEach(b => {
      b.onclick = () => {
        const p = inp.selectionStart || inp.value.length;
        inp.value = inp.value.slice(0, p) + b.dataset.emo + inp.value.slice(p);
        syncGcInputState();
        try { inp.focus(); } catch (e) { /* 忽略 */ }
      };
    });
    async function paintStickers() {
      let us = [], gs = [], mine = [];
      try { us = await VP.stickers.listUserStickers(); } catch (e) { us = []; }
      try { gs = await VP.stickers.listGlobalStickers(); } catch (e) { gs = []; }
      try { mine = await VP.group.listStickers(g.groupId); } catch (e) { mine = []; }
      const sec = (title, list, groupOwned) => `
        <div class="gc-stk-sec">
          <div class="gc-stk-hd"><span>${title}</span>${groupOwned ? '<button type="button" class="gc-stk-add" id="gcStkAdd">+ 添加表情包</button>' : ''}</div>
          <div class="gc-stk-grid">${list.length ? list.map(s => `
            <button type="button" class="gc-stk" data-blob="${VP.esc(s.blob)}" data-sid="${VP.esc(s.id || '')}" title="${VP.esc(s.name || '')}">
              <img src="${VP.esc(s.blob)}" alt="${VP.esc(s.name || '')}">
            </button>`).join('') : '<span class="gc-stk-empty">暂无</span>'}</div>
        </div>`;
      stkWrap.innerHTML = sec('本群表情包', mine, true) + sec('用户表情包', us, false) + sec('全局 Chat 表情包', gs, false);
      const add = view.querySelector('#gcStkAdd');
      if (add) add.onclick = () => {
        VP.pickImageFiles(async (files) => {
          if (!files || !files.length) return;
          for (const f of files) {
            try {
              await new Promise((res, rej) => {
                VP.shrinkImage(f.dataUrl, 240, (shrunk) => {
                  VP.group.addSticker(g.groupId, shrunk, (f.file && f.file.name) || '未命名表情').then(res).catch(rej);
                });
              });
            } catch (e) { VP.toast('上传失败'); }
          }
          paintStickers();
        });
      };
      stkWrap.querySelectorAll('.gc-stk').forEach(b => {
        b.onclick = () => {
          VP.group.addMessage(g.groupId, 'user', 'me', myName, '[表情包]',
            { msgType: 'sticker', image: b.dataset.blob, stickerId: b.dataset.sid || '' });
          VP.group.respond(g.groupId, []);
          panel.hidden = true;
        };
      });
    }
    /* 互斥关闭：任一入口打开前先把两个面板都收起，避免叠加 */
    function closePanels() { panel.hidden = true; morePanel.hidden = true; }
    /* 笑脸图标 → 只唤起表情面板（Emoji + 表情包） */
    view.querySelector('#gcEmojiBtn').onclick = () => {
      const willOpen = panel.hidden;
      closePanels();
      if (willOpen) { panel.hidden = false; paintStickers(); }
    };
    /* 加号图标 → 只唤起更多功能浮层（图片 / 位置 / 红包 / 礼物 / 转账） */
    view.querySelector('#gcPlusBtn').onclick = () => {
      const willOpen = morePanel.hidden;
      closePanels();
      if (willOpen) morePanel.hidden = false;
    };
    /* 点击空白处（面板与两个触发按钮之外）自动关闭当前面板 */
    view.addEventListener('click', (e) => {
      if (panel.hidden && morePanel.hidden) return;
      if (e.target.closest('#gcEmojiPanel, #gcMorePanel, #gcEmojiBtn, #gcPlusBtn')) return;
      closePanels();
    });
    panel.querySelectorAll('.gc-ptab').forEach(t => {
      t.onclick = () => {
        panel.querySelectorAll('.gc-ptab').forEach(x => x.classList.toggle('on', x === t));
        const isEmoji = t.dataset.ptab === 'emoji';
        emojiGrid.style.display = isEmoji ? '' : 'none';
        stkWrap.style.display = isEmoji ? 'none' : '';
      };
    });
    /* 图片：系统选图 → 压缩 → 以 image 消息落库并上屏，正文只存「[图片]」 */
    function pickAndSendImage() {
      VP.pickImageFiles((list) => {
        if (!list.length) return;
        let i = 0;
        const nextOne = () => {
          if (i >= list.length || !view.isConnected) return;
          const item = list[i++];
          VP.shrinkImage(item.dataUrl, 900, async (shrunk) => {
            try {
              const imgRef = VP.media ? await VP.media.save(shrunk) : shrunk;
              await VP.group.addMessage(g.groupId, 'user', 'me', myName, '[图片]', { msgType: 'image', image: imgRef });
            } catch (e) { VP.toast('图片发送失败，请重试', true); }
            if (i < list.length) {
              if (VP.viewLife) VP.viewLife.timer(view, nextOne, 220); else setTimeout(nextOne, 220);
            }
          });
        };
        nextOne();
        if (list.length > 1) VP.toast(`正在发送 ${list.length} 张图片`);
      }, { multiple: true, maxCount: 9 });
    }
    /* 位置：位置名由用户自己填写，不调系统定位；正文作为普通文本发送并触发角色回应 */
    function askLocation() {
      VP.alert({
        title: '发送位置',
        html: `<div class="msg-edit-tip">位置名称由你自己填写，<b>不会调用系统定位</b>。</div>` +
          `<input id="gcLocName" class="msg-loc-input" maxlength="60" placeholder="例如：济南·泉城广场">`,
        okText: '发送',
        onOk: async () => {
          const dlg = document.getElementById('dialogGeneric');
          const el = dlg && dlg.querySelector('#gcLocName');
          const name = String(el ? el.value : '').replace(/\s+/g, ' ').trim();
          if (!name) { VP.toast('位置名称不能为空', true); return false; }
          await VP.group.addMessage(g.groupId, 'user', 'me', myName, `分享了位置：${name}`);
          VP.group.respond(g.groupId, []);
        }
      });
    }
    view.querySelector('#gcToolGrid').querySelectorAll('.wx-tool').forEach(b => {
      b.onclick = () => {
        morePanel.hidden = true;
        const t = b.dataset.tool;
        if (t === 'album') pickAndSendImage();
        else if (t === 'location') askLocation();
        else if (t === 'redpacket') openMoneyForm('redpacket', ctx);
        else if (t === 'transfer') openMoneyForm('transfer', ctx);
        else if (t === 'gift') openGiftPanel(ctx);
      };
    });

    /* ---- 群管理（owner：改群名 / 换头像 / 踢人 / 解散；admin：踢普通成员；member：只读） ---- */
    view.querySelector('#gcMore').onclick = () => {
      VP.go('chatSetting', { chatId: g.groupId, kind: 'group' });
    };

    /* 数据订阅：任何群消息写入（含 AI 回复）就重绘 */
    const unsub = VP.group.subscribe((gid) => {
      if (gid !== g.groupId) return;
      if (VP.currentView === 'groupChat' && view.isConnected) repaint();
      else VP.group.setViewing('');
    });

    view.querySelector('[data-back]').onclick = () => {
      unsub();
      VP.group.setViewing('');
      if (VP.go) VP.go('chats');
    };
    repaint();
    return view;
  }

  /* ==================== 群管理页 ==================== */
  async function openManage(g, mems, myRole) {
    const canKick = myRole === 'owner' || myRole === 'admin';
    const isOwner = myRole === 'owner';
    const roleTag = (r) => r === 'owner' ? '<i class="gc-tag gc-tag-owner">群主</i>' : (r === 'admin' ? '<i class="gc-tag gc-tag-admin">管理员</i>' : '');
    let avatar = g.avatar || '';
    VP.alert({
      title: '群管理（' + mems.length + '人）',
      html: `
        <div style="display:flex;align-items:center;gap:12px;padding:2px 0 8px">
          <div class="avatar lg" id="gcMngAvatar" style="background:#3f4a57">${avatar ? `<img src="${VP.esc(avatar)}" alt="">` : '群'}</div>
          <div><b style="font-size:15px">${VP.esc(g.groupName)}</b>
          <div style="margin-top:4px">${isOwner ? '<button type="button" class="wbtn" id="gcMngAvatarBtn" style="padding:6px 12px">换头像</button>' : ''}</div></div>
        </div>
        <div style="max-height:220px;overflow-y:auto;border-top:1px solid var(--line,#eee)">
          ${mems.map(m => `
            <div class="gc-mrow">
              ${m.memberType === 'user'
                ? '<span class="avatar sm" style="background:#0a84ff">我</span>'
                : '<span class="avatar sm" style="background:#5b6b7c">' + VP.esc(String(m.memberName || 'C').slice(0, 1)) + '</span>'}
              <span class="gc-mname">${VP.esc(m.memberName)}${roleTag(m.role)}${m.memberType === 'user' ? '<i class="gc-tag">我</i>' : ''}</span>
              ${canKick && m.memberId !== 'me' && (isOwner || m.role === 'member')
                ? `<button type="button" class="gc-kick" data-kick="${VP.esc(m.memberId)}">移出</button>` : ''}
            </div>`).join('')}
        </div>
        ${isOwner ? `<div style="display:flex;gap:10px;padding-top:10px">
          <button type="button" class="wbtn" id="gcMngRename" style="flex:1">改群名</button>
          <button type="button" class="wbtn" id="gcMngDissolve" style="flex:1;color:#d54941">解散群聊</button>
        </div>` : '<p style="margin:10px 0 0;color:var(--ink-3);font-size:11.5px">群主可改群名、换头像、解散群；管理员可移出普通成员。</p>'}`,
      okText: '完成',
      onOk: () => {}
    });
    const dlg = () => document.getElementById('dialogGeneric');
    const bind = () => {
      const d = dlg(); if (!d) return;
      const avBtn = d.querySelector('#gcMngAvatarBtn');
      if (avBtn) avBtn.onclick = () => VP.pickImageFile((f, dataUrl) => {
        if (!dataUrl) return;
        VP.shrinkImage(dataUrl, 200, (shrunk) => {
          VP.group.updateMeta(g.groupId, { avatar: shrunk });
          const box = d.querySelector('#gcMngAvatar');
          if (box) box.innerHTML = `<img src="${VP.esc(shrunk)}" alt="">`;
        });
      });
      d.querySelectorAll('[data-kick]').forEach(b => {
        b.onclick = async () => {
          const m = mems.find(x => x.memberId === b.dataset.kick);
          try {
            await VP.group.kick(g.groupId, b.dataset.kick);
            VP.toast('已移出 ' + (m ? m.memberName : ''));
            const mask = document.getElementById('maskGeneric');
            if (mask) mask.classList.remove('show');   // 静态弹窗节点只能藏不能删
            openManage(await VP.group.getGroup(g.groupId), await VP.group.members(g.groupId), await VP.group.myRole(g.groupId));
          } catch (e) { VP.toast(String((e && e.message) || e), true); }
        };
      });
      const rn = d.querySelector('#gcMngRename');
      if (rn) rn.onclick = () => {
        VP.alert({
          title: '修改群名称',
          html: `<div class="field"><label>群名称</label><input class="inp" id="gcRnInp" value="${VP.esc(g.groupName)}"></div>`,
          okText: '保存',
          onOk: async () => {
            const el = document.getElementById('gcRnInp');
            await VP.group.updateMeta(g.groupId, { groupName: el ? el.value : '' });
            VP.toast('群名称已更新');
          }
        });
      };
      const ds = d.querySelector('#gcMngDissolve');
      if (ds) ds.onclick = () => {
        VP.confirm('解散群聊', '解散后群消息与群表情包将一并清除，且不可恢复。确定解散「' + g.groupName + '」吗？', async () => {
          await VP.group.dissolve(g.groupId);
          VP.toast('群聊已解散');
          const mask = document.getElementById('maskGeneric');
          if (mask) mask.classList.remove('show');     // 静态弹窗节点只能藏不能删
          VP.go('chats');
        });
      };
    };
    setTimeout(bind, 0);
  }

  /* ==================== 群聊二级列表页（主列表「群聊」入口行的落地页） ==================== */
  /* 数据来源只取 groupChats ∩ groupMembers（memberType=user & memberId=me）：
     群头像、群名称、最后一条消息预览、未读红点；右上角保留创建群聊按钮。 */
  async function renderGroupList() {
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">群聊</div><button class="act" id="glAdd">＋</button></div>
      <div class="body"><div class="list" id="glList"></div></div>`;
    const listEl = view.querySelector('#glList');

    function paintGroups(groups) {
      const unread = VP.group.allUnread();
      listEl.innerHTML = groups.map(g => `
        <div class="row" data-gid="${VP.esc(g.groupId)}">
          ${g.avatar ? `<div class="avatar"><img src="${VP.esc(g.avatar)}" alt=""></div>` : '<div class="avatar" style="background:#3f4a57">群</div>'}
          <div class="grow"><div class="t">${VP.esc(g.groupName)}</div><div class="s">${VP.esc(g.lastMsg || '')}</div></div>
          <span class="time">${VP.fmtTime(g.lastMsgTime || g.createTime)}</span>
          ${unread[g.groupId] && !VP.sessionMuted('g:' + g.groupId) ? `<span class="grp-dot">${unread[g.groupId] > 99 ? '99+' : unread[g.groupId]}</span>` : ''}
        </div>`).join('');
      /* 点击群条目，携带 groupId 进入群会话页 */
      listEl.querySelectorAll('[data-gid]').forEach(r => {
        r.onclick = () => VP.go('groupChat', { groupId: r.dataset.gid });
      });
    }

    /* 空态：仅渲染「暂无群聊」提示文字，不渲染占位横线、占位条目；建群入口在右上角 ＋ */
    function paintEmpty() {
      listEl.innerHTML = VP.empty({ icon: '👥', title: '暂无群聊', sub: '点右上角 ＋ 创建群聊，至少需要 2 位 Char 成员', cta: '创建群聊', id: 'glEmptyNew' });
    }

    async function reload() {
      try {
        const all = (await VP.group.listGroups()) || [];
        const mems = (await VP.db.getAll(VP.group.GM)) || [];
        const joined = new Set(mems.filter(m => m && m.memberType === 'user' && m.memberId === 'me').map(m => m.groupId));
        const groups = all.filter(g => g && joined.has(g.groupId));
        if (!groups.length) paintEmpty(); else paintGroups(groups);
      } catch (e) {
        /* 失败分支：列表已有内容则保留（不闪空白），否则渲染错误提示，不出现纯白页面 */
        if (!listEl.querySelector('.row')) listEl.innerHTML = `<div class="empty">群聊加载失败，请返回重试</div>`;
      }
    }

    /* 首屏先挂加载态再后台拉取（与通讯首页同一套策略，两次 DB 读取期间不白屏） */
    listEl.innerHTML = `<div class="empty">正在加载…</div>`;
    reload();

    /* 群数据变动：新消息未读红点、建群/解散后本页即时刷新 */
    const unsub = VP.group.subscribe(() => {
      if (VP.currentView === 'groupList' && view.isConnected) reload();
    });
    if (VP.viewLife && VP.viewLife.cleanup) VP.viewLife.cleanup(view, unsub);

    /* 右上角 ＋：创建群聊（复用建群弹窗），成功后自动进入群会话页 */
    view.querySelector('#glAdd').onclick = () => openCreate();
    listEl.addEventListener('click', (e) => { if (e.target.closest('#glEmptyNew')) openCreate(); });

    return view;
  }
  VP.registerView('groupList', renderGroupList);

  VP.registerView('groupChat', renderGroupChat);
  /* 供其它页面（群列表 / 会话设置）复用的群弹窗；群管理权限逻辑完全沿用 openManage */
  VP.groupUI = { openCreate, openManage: (g, mems, role) => openManage(g, mems, role) };
})();
