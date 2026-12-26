/* ===== chat.js · 聊天会话页（仿微信气泡 + 初遇开场白 + 群聊 + 报错提示条） ===== */
(() => {

  const ME = { name: '我', avatarColor: '#3f4a57' };
  const GROUP_ICON = { name: '群', avatarColor: '#3f4a57' };

  /* 钱款点击（红包 / 转账共用）：只处理「对方发的、还没收的」。
     自己发的不能自己收；已收款 / 已过期 / 已撤回只给一句提示。
     收款是纯本地行为：改库里的 status 后 emit，聊天页订阅到变更会重绘成灰态卡片。 */
  async function tapMoney(msg) {
    if (!msg) return;
    const isTf = msg.kind === 'transfer';
    const word = isTf ? '转账' : '红包';
    const MM = VP.msgModel;
    if (MM && MM.isDeleted(msg)) { VP.toast(MM.DELETED_TEXT); return; }
    if (msg.status === 'received') { VP.toast(word + '已收款'); return; }
    if (msg.status === 'expired') { VP.toast(word + '已过期'); return; }
    if (msg.senderType === 'user') { VP.toast('这是你发出的' + word + '，等对方来收'); return; }
    try {
      const done = await receiveMoney(msg.id);
      if (!done) { VP.toast(word + '已失效', true); return; }
      await creditOnReceive(msg);
      const row = await VP.db.get('chatMessages', msg.id);
      VP.toast('已收款 ¥' + Number((row && row.amount) || msg.amount || 0).toFixed(2));
    } catch (e) {
      VP.toast('收款失败：' + String((e && e.message) || e), true);
    }
  }

  /* 领取红包弹窗（仿微信）：点聊天里的红包卡片先弹这张红卡，
     显示发送者、备注与状态；对方发的且还没领时，点「拆开」才真正改库里的状态。
     自己发的红包也能点开，只作查看，按钮不可点。 */
  function openRedpackDetail(msg, who) {
    if (!msg || typeof document === 'undefined' || !document.body) return;
    const MM = VP.msgModel;
    if (MM && MM.isDeleted(msg)) { VP.toast(MM.DELETED_TEXT); return; }
    if (document.getElementById('rpOpenCard')) return;   // 防重复打开

    const from = msg.senderType === 'user' ? '我' : (who ? VP.store.displayName(who) : '对方');
    const mine = msg.senderType === 'user';
    let st = msg.status === 'received' ? 'received' : (msg.status === 'expired' ? 'expired' : 'unreceived');
    const amount = Number(msg.amount) > 0 ? Number(msg.amount) : 0;
    const remark = String(msg.remark || '恭喜发财');

    const mask = document.createElement('div');
    mask.className = 'rp-mask';
    mask.id = 'rpOpenMask';
    const card = document.createElement('div');
    card.className = 'rp-open';
    card.id = 'rpOpenCard';

    const stateOf = () => {
      if (st === 'expired') return { amt: '¥ ' + amount.toFixed(2), btn: '已过期', sub: mine ? '你发出的红包' : from + ' 发给你的红包' };
      if (mine) return {
        amt: st === 'received' ? '¥ ' + amount.toFixed(2) : '¥ --',
        btn: st === 'received' ? '对方已领取' : '等待对方领取',
        sub: '你发出的红包'
      };
      return {
        amt: st === 'received' ? '¥ ' + amount.toFixed(2) : '¥ --',
        btn: st === 'received' ? '已领取' : '拆开',
        sub: from + ' 发给你的红包'
      };
    };

    const paint = () => {
      const s = stateOf();
      card.querySelector('.rp-open-remark').textContent = remark;
      card.querySelector('.rp-open-sub').textContent = s.sub;
      card.querySelector('.rp-open-amt').textContent = s.amt;
      const btn = card.querySelector('.rp-open-btn');
      btn.textContent = s.btn;
      /* 只有「对方发的、还没领」才是可点的拆开 */
      btn.disabled = !(!mine && st === 'unreceived');
    };

    card.innerHTML =
      `<button type="button" class="rp-open-x" aria-label="关闭">×</button>` +
      `<span class="rp-open-coin" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
      `<rect x="4" y="6.5" width="16" height="11.5" rx="1.8"></rect><path d="M4 6.5l8 6 8-6"></path></svg></span>` +
      `<div class="rp-open-remark"></div>` +
      `<div class="rp-open-sub"></div>` +
      `<div class="rp-open-amt"></div>` +
      `<button type="button" class="rp-open-btn"></button>`;

    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
      try { if (card.parentNode) card.parentNode.removeChild(card); } catch (e) { }
    };
    const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };

    mask.addEventListener('click', close);
    card.querySelector('.rp-open-x').addEventListener('click', close);
    document.addEventListener('keydown', onKey, true);

    card.querySelector('.rp-open-btn').addEventListener('click', async () => {
      if (mine || st !== 'unreceived') { close(); return; }
      const btn = card.querySelector('.rp-open-btn');
      btn.disabled = true;
      btn.textContent = '拆开中';
      try {
        const done = await receiveMoney(msg.id);
        if (!done) { VP.toast('红包已失效', true); close(); return; }
        st = 'received';
        paint();
        await creditOnReceive(msg);
        card.querySelector('.rp-open-sub').textContent = '已存入零钱';
        VP.toast('已领取 ¥' + amount.toFixed(2));
      } catch (e) {
        VP.toast('领取失败：' + String((e && e.message) || e), true);
        close();
      }
    });

    document.body.appendChild(mask);
    document.body.appendChild(card);
    paint();
  }

  /* 把一条钱款消息改成已收款：写库 + emit，返回是否真的改成功 */
  async function receiveMoney(id) {
    const MM = VP.msgModel;
    const row = await VP.db.get('chatMessages', id);
    if (!row || (MM && MM.isDeleted(row))) return false;
    if (row.kind !== 'redpack' && row.kind !== 'transfer') return false;
    if (row.status === 'received') return false;
    row.status = 'received';
    row.receivedAt = VP.now();
    row.receivedBy = 'user';
    await VP.db.put('chatMessages', row);
    if (MM) MM.emit({ type: row.kind, id: row.id, msg: row });
    return true;
  }

  /* 用户领取角色发的红包/转账：领到后向 chatWallet 入账（walletSource='chatWallet'）。
     仅对 AI 发来的 redpack/transfer 生效；沙盒角色（role.sandbox）不入账。
     入账失败不影响收款本身，只静默。 */
  async function creditOnReceive(msg) {
    if (!msg || msg.senderType !== 'ai') return;
    if (msg.kind !== 'redpack' && msg.kind !== 'transfer') return;
    if (!VP.wallet || !VP.wallet.addIncome) return;
    try {
      await VP.wallet.addIncome({
        amount: Number(msg.amount) || 0,
        charId: msg.aiRoleId,
        type: msg.kind === 'redpack' ? 'redpacket' : 'transfer',
        refId: msg.id,
        note: String(msg.remark || '')
      });
    } catch (e) { /* 入账异常不阻塞收款 */ }
  }

  /* 图片消息点开看大图：只读 msg.image，不写库、不改消息状态。
     全屏半透明黑底，点任意位置关闭；Esc 也能关（桌面端）。 */
  function openImageViewer(src) {
    if (!src || typeof document === 'undefined' || !document.body) return;
    const mask = document.createElement('div');
    mask.className = 'img-viewer';
    const img = document.createElement('img');
    img.src = src;
    img.alt = '图片';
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

  /* 消息气泡：所有正文读取统一走 VP.msgModel，保证「编辑 / 删除 / 引用」
     三处状态一致。ctx = { index: Map<id,msg>, onAction, onJump, timer } */
  function bubbleLine(who, msg, showName, ctx) {
    ctx = ctx || {};
    const MM = VP.msgModel;
    const deleted = MM ? MM.isDeleted(msg) : false;
    const el = deleted ? VP.h('mline msg-deleted-line') : VP.h('mline' + (msg.senderType === 'user' ? ' me' : ''));
    if (el.dataset) el.dataset.mid = msg.id;

    /* 已撤回：统一占位文案，与历史读取、引用解析、会话预览完全一致，不显示原内容。
       占位旁边给一个蓝色「重新编辑」：只有用户主动点击时，才由 onRedo 通过
       VP.msgModel.recallText 把墓碑正文放回输入框，并顺手删掉这行提醒；
       在此之前，历史 / 引用 / 预览等被动读取路径依旧只得到占位，原内容不会外泄。 */
    if (deleted) {
      el.innerHTML = `<div class="chat-deleted"><span>${VP.esc(MM.DELETED_TEXT)}</span>` +
        (ctx.onRedo ? `<button type="button" class="msg-recall-redo" data-redo="1">${VP.esc(MM.REDO_TEXT || '重新编辑')}</button>` : '') +
        `</div>`;
      const redo = el.querySelector ? el.querySelector('.msg-recall-redo') : null;
      if (redo && ctx.onRedo) {
        redo.onclick = (e) => {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          ctx.onRedo(msg);
        };
      }
      return el;
    }
    if (msg.senderType === 'system') {
      const sys = VP.h('day');
      sys.className = 'chat-sysline';
      sys.textContent = MM ? MM.effectiveContent(msg) : msg.content;
      if (sys.dataset) sys.dataset.mid = msg.id;
      return sys;
    }

    const isMe = msg.senderType === 'user';
    let quoteHtml = '', editedHtml = '';
    if (MM) {
      /* 引用目标正文动态解析：目标已编辑 → 改后内容；已删除 / 不存在 → 统一占位。
         不回退读 replyTo.preview（旧版残留的正文摘要），避免引用块与历史读取不一致。 */
      if (msg.replyTo) {
        const q = MM.quoteOf(msg, ctx.index || []);
        const text = q.text;
        quoteHtml = `<div class="msg-quote" data-qid="${VP.esc(q.msgId || '')}">` +
          `<b>${VP.esc(q.name)}</b><span>${VP.esc(text)}</span>` +
          (q.edited ? `<i>${VP.esc(MM.EDIT_FLAG)}</i>` : '') + `</div>`;
      }
      if (MM.isEdited(msg)) editedHtml = `<span class="msg-edited">${VP.esc(MM.EDIT_FLAG)}</span>`;
    }
    /* 非文本消息（图片 / 位置）：气泡里放专用内容。
       正文仍由 msgModel 负责 —— content 只存「[图片]」「分享了位置：xxx」这类
       文本占位，供会话预览 / 历史读取 / 引用 / 复制使用，
       图片本体单独放进 msg.image，绝不把 base64 塞进 content（否则会进 Prompt）。 */
    let bodyHtml = '';
    let bubbleCls = 'bubble';
    if (msg.kind === 'voice' && msg.voice && VP.voice) {
      bubbleCls += ' vp-vbubble';
      bodyHtml = VP.voice.voiceBubbleHtml(msg, isMe);
    } else if (msg.kind === 'image' && msg.image) {
      bubbleCls += ' img-bubble';
      bodyHtml = `<div class="msg-img"><img src="${VP.esc(msg.image)}" alt="图片"></div>`;
    } else if (msg.kind === 'location') {
      bubbleCls += ' loc-bubble';
      const locName = String((msg.location && msg.location.name) || '');
      bodyHtml = `<div class="msg-loc">` +
        `<span class="msg-loc-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">` +
        `<path d="M12 20.6s6.2-5.5 6.2-10A6.2 6.2 0 105.8 10.6c0 4.5 6.2 10 6.2 10z"></path><circle cx="12" cy="10.4" r="2.3"></circle></svg></span>` +
        `<div class="msg-loc-tx"><b>${VP.esc(locName)}</b><span>位置</span></div></div>`;
    } else if (msg.kind === 'redpack') {
      /* 红包卡片：按真红包的形态做，红色信封 + 金色圆形封口，上备注下金额。
         未领取=红色可点，已领取=浅红褪色，已过期=灰态，都不再响应点击。 */
      const st = msg.status === 'received' ? 'received' : (msg.status === 'expired' ? 'expired' : 'unreceived');
      const amount = Number(msg.amount) > 0 ? Number(msg.amount) : 0;
      const remark = String(msg.remark || '恭喜发财');
      const stText = st === 'received' ? '已领取' : (st === 'expired' ? '已过期' : '未领取');
      bubbleCls += ' hp-bubble hp-' + st;
      bodyHtml = `<div class="hp-card" data-money="1">` +
        `<div class="hp-cover">` +
        `<span class="hp-coin" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
        `<rect x="4" y="6.5" width="16" height="11.5" rx="1.8"></rect><path d="M4 6.5l8 6 8-6"></path></svg></span>` +
        `<div class="hp-tx"><b class="hp-remark">${VP.esc(remark)}</b><span class="hp-word">红包</span></div>` +
        `</div>` +
        `<div class="hp-foot"><span class="hp-amount">¥${amount.toFixed(2)}</span><span class="hp-state">${stText}</span></div>` +
        `</div>`;
    } else if (msg.kind === 'gift') {
      /* 礼物卡片：左边是礼物图（生图模式下是生成的图，否则是内置图标），右边名字与价格。
         礼物是单向送出，没有领取状态，点卡片不做事（长按仍可引用 / 撤回）。 */
      const g = msg.gift || {};
      const gName = String(g.name || '礼物');
      const gPrice = Number(g.price) > 0 ? Number(g.price) : 0;
      const gPic = g.image
        ? `<img src="${VP.esc(g.image)}" alt="">`
        : `<span class="gift-emoji">${VP.esc(String(g.icon || '🎁'))}</span>`;
      const gSub = gPrice > 0 ? `礼物 · ¥${gPrice.toFixed(2)}` : '礼物';
      bubbleCls += ' gift-bubble';
      bodyHtml = `<div class="gift-card" data-gift="1">` + gPic +
        `<div class="gift-main"><b>${VP.esc(gName)}</b><span>${VP.esc(gSub)}</span></div></div>`;
    } else if (msg.kind === 'transfer') {
      /* 转账卡片：横向一条，橙色，与红包刻意区分 */
      const st = msg.status === 'received' ? 'received' : (msg.status === 'expired' ? 'expired' : 'unreceived');
      const amount = Number(msg.amount) > 0 ? Number(msg.amount) : 0;
      const remark = String(msg.remark || '转账');
      const stText = st === 'received' ? '已收款' : (st === 'expired' ? '已过期' : '待收款');
      bubbleCls += ' rp-bubble tf-bubble tf-' + st;
      bodyHtml = `<div class="rp-card tf-card" data-money="1">` +
        `<span class="rp-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
        `<path d="M4 8.4h16M4 12.6h16M6.6 16.8h10.8"></path></svg></span>` +
        `<div class="rp-main"><b class="rp-remark">${VP.esc(remark)}</b>` +
        `<span class="rp-sub">¥${amount.toFixed(2)} · ${stText}</span></div>` +
        `<span class="rp-tag">${stText}</span></div>`;
    } else if (msg.kind === 'offlineApply') {
      /* 线上剧情转入线下邂逅申请卡：主内容为 AI 生成的 applyText；
         pending 给同意 / 拒绝，处理后就地显示结果，不跳转。 */
      const st = msg.status === 'accepted' ? 'accepted' : (msg.status === 'rejected' ? 'rejected' : 'pending');
      const applyText = String(msg.applyText || '').trim() || '对方想和你见面';
      const scene = String(msg.sceneHint || '').trim();
      bubbleCls += ' ofa-bubble';
      bodyHtml = `<div class="ofa-card">` +
        `<div class="ofa-head"><b>线下邂逅邀请</b>${scene ? `<span>${VP.esc(scene)}</span>` : ''}</div>` +
        `<div class="ofa-text">${VP.esc(applyText)}</div>` +
        `<div class="ofa-note">同意后将转入线下邂逅场景</div>` +
        (st === 'pending'
          ? `<div class="ofa-btns">` +
            `<button type="button" class="ofa-btn" data-apply="reject">拒绝</button>` +
            `<button type="button" class="ofa-btn primary" data-apply="accept">同意</button></div>`
          : `<div class="ofa-state">${st === 'accepted' ? '已同意，正在进入线下邂逅' : '已拒绝'}</div>`) +
        `</div>`;
    } else {
      /* 翻译形式只作用于 AI 文本气泡：who 是这条消息的 Char 角色对象；
         用户消息传 null → languageOf(null) 归为「中文」→ 恒定只显示原文。
         正文仍由 VP.msgModel.effectiveContent 统一读取，编辑 / 撤回状态不受影响。 */
      const text = MM ? MM.effectiveContent(msg) : msg.content;
      bodyHtml = VP.langDisplay
        ? VP.langDisplay.bodyHtml(msg, isMe ? null : who, text)
        : `<span class="msg-text">${VP.esc(text).replace(/\n/g, '<br>')}</span>`;
    }

    el.innerHTML = `
      ${VP.emotion && !isMe && who && who.id ? VP.emotion.wrapAvatar(who.id, VP.avatarHtml(who, 'sm')) : VP.avatarHtml(isMe ? ME : (who || {}), 'sm')}
      <div class="${bubbleCls}">${quoteHtml}${!isMe && showName && who ? `<div class="who">${VP.esc(VP.store.displayName(who))}</div>` : ''}${msg.isOpening ? '<div class="who">初遇开场白</div>' : ''}${bodyHtml}${editedHtml}</div>`;

    /* 点 Chat 头像 → 通讯朋友圈（仅筛选该 Chat 动态）；本人头像不跳转 */
    if (!isMe && who && who.id) {
      const av = el.querySelector('.avatar');
      if (av) av.onclick = (e) => { if (e) e.stopPropagation(); VP.go('moments', { roleId: who.id }); };
    }

    /* 点按 / 长按 / 右键气泡 → 锚定式气泡菜单；点引用块 → 跳到被引用的原消息。
       长按 400ms 判定、移动超过 10px 取消，避免与列表滚动冲突；
       长按后浏览器补发的 click / contextmenu 要抑制，防止菜单被开两次。 */
    const bubble = el.querySelector('.bubble');
    if (bubble && ctx.onAction) {
      let press = null, startX = 0, startY = 0, suppressUntil = 0;
      const cancelPress = () => { if (press != null) { clearTimeout(press); press = null; } };
      const pointOf = (e) => {
        const t = (e && e.touches && e.touches[0]) ? e.touches[0]
          : ((e && e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0] : e);
        return { x: Number(t && t.clientX) || 0, y: Number(t && t.clientY) || 0 };
      };
      const open = (e, src) => {
        if (e && e.preventDefault) e.preventDefault();
        if (e && e.stopPropagation) e.stopPropagation();
        if (src !== 'longpress' && Date.now() < suppressUntil) return;
        ctx.onAction(msg, bubble, src);   // 传出气泡元素，菜单按它的 rect 贴附
      };
      bubble.onclick = (e) => {
        /* 线下邂逅申请卡：同意 / 拒绝按钮优先拦截，不进入通用气泡菜单 */
        const apBtn = (e && e.target && e.target.closest) ? e.target.closest('[data-apply]') : null;
        if (apBtn && ctx.onApply) {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          ctx.onApply(msg, apBtn.dataset.apply);
          return;
        }
        const q = e && e.target && e.target.closest ? e.target.closest('.msg-quote') : null;
        if (q) { if (ctx.onJump) ctx.onJump(q.dataset.qid); return; }
        /* 图片消息：点图片看大图，不弹长按菜单（长按仍然可以唤出菜单） */
        if (msg.kind === 'image' && msg.image) {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          openImageViewer(msg.image);
          return;
        }
        /* 红包：点卡片先弹出红卡（看备注 / 金额），再点「拆开」才收款 */
        if (msg.kind === 'redpack') {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          openRedpackDetail(msg, who);
          return;
        }
        /* 转账：点卡片直接收款（长按仍可唤出引用 / 撤回） */
        if (msg.kind === 'transfer') {
          if (e && e.preventDefault) e.preventDefault();
          if (e && e.stopPropagation) e.stopPropagation();
          tapMoney(msg);
          return;
        }
        open(e, 'click');
      };
      bubble.oncontextmenu = (e) => open(e, 'context');
      bubble.addEventListener('touchstart', (e) => {
        cancelPress();
        const p = pointOf(e); startX = p.x; startY = p.y;
        const fire = () => { press = null; suppressUntil = Date.now() + 700; open(null, 'longpress'); };
        press = ctx.timer ? ctx.timer(fire, 400) : setTimeout(fire, 400);
      }, { passive: true });
      bubble.addEventListener('touchmove', (e) => {
        const p = pointOf(e);
        if (Math.abs(p.x - startX) > 10 || Math.abs(p.y - startY) > 10) cancelPress();
      }, { passive: true });
      ['touchend', 'touchcancel'].forEach(t =>
        bubble.addEventListener(t, cancelPress, { passive: true }));
    }
    return el;
  }

  /* ===== 合并回复：按「合并等待时间」把连续发送的用户消息合并成一次请求 =====
     状态挂在模块级（不随聊天页销毁），所以等待期间离开聊天页，计时照样继续。
     - 每条用户消息都已单独落库并上屏，这里只决定「什么时候请求」；
     - 等待期间又发一条 → 重新计时；
     - 计时结束 → 这一批未回复的消息按顺序合并成一次请求（历史已在库里，不重复写）；
     - 请求进行中继续发送的消息进入下一轮等待（每批取出后即清空，互不干扰）；
     - 到点时聊天页还在 → 交给该页的串行队列（有打字指示、回包直接上屏）；
       已离开 → 只发请求并落库，不触碰 DOM，下次进入会话按库里的消息重建。 */
  const mergeSlots = new Map();          // aiRoleId -> { tid, items, sink, inflight }
  function mergeSlot(roleId) {
    let st = mergeSlots.get(roleId);
    if (!st) { st = { tid: null, items: [], sink: null, inflight: null }; mergeSlots.set(roleId, st); }
    return st;
  }
  /* 角色删除 / 会话清理：丢掉未发出的待合并消息与计时器 */
  function clearMerge(roleId) {
    const st = mergeSlots.get(roleId);
    if (!st) return;
    if (st.tid) clearTimeout(st.tid);
    st.tid = null;
    st.items.length = 0;
    st.sink = null;
  }

  async function flushMerge(roleId) {
    const st = mergeSlot(roleId);
    st.tid = null;
    const items = st.items.splice(0, st.items.length);
    if (!items.length) return;
    const last = items[items.length - 1];
    const text = items.map(x => String(x.text || '')).filter(Boolean).join('\n');

    if (st.sink) { st.sink(items, text, last); return; }

    /* 页面已离开：静默请求 + 落库（串行，避免与上一轮并发） */
    if (st.inflight) { try { await st.inflight; } catch (e) { /* 上一轮失败不影响本轮 */ } }
    st.inflight = (async () => {
      try {
        const res = await VP.flow.sendMessage(roleId, text, {
          userMsg: last.userMsg,
          session: last.session,
          role: last.role
        });
        if (res && res.ok && res.aiMsg) {
          /* 期间又回到会话页：通知它按库里的最新消息重绘 */
          if (VP.msgModel && VP.msgModel.emit) VP.msgModel.emit({ type: 'add', id: res.aiMsg.id, msg: res.aiMsg });
        }
        if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate();
        return res;
      } catch (e) {
        /* 失败保留消息：正文已在库里，下次发送时会带着它们一起请求 */
        if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate();
        return { ok: false, error: (e && e.message) || 'Char 回复失败' };
      } finally {
        st.inflight = null;
      }
    })();
    return st.inflight;
  }

  async function renderChat(params) {
    /* 单聊走 roleId，群聊走 sessionId */
    let group = null, role = null, rolesMap = null;
    /* 自己发出消息的名字与头像按当前 Chat 的身份绑定显示：
       头像统一取全局（身份不单独存头像），名字优先取绑定身份名，
       未绑定 / 群聊回退「我」。只改渲染用的 ME，不动任何消息存储结构。 */
    ME.name = '我';
    ME.avatar = '';
    if (VP.identity && typeof VP.identity.userAvatar === 'function') {
      try { ME.avatar = await VP.identity.userAvatar(); }
      catch (e) { /* 读档失败保留首字占位 */ }
    } else {
      try {
        const rows = await VP.db.getAll('userProfile');
        const list = Array.isArray(rows) ? rows : [];
        const p = list.find(x => x && String(x.id) === 'me') || list[0] || null;
        if (p && String(p.avatar || '').trim()) ME.avatar = String(p.avatar).trim();
      } catch (e) { /* 读档失败保留首字占位 */ }
    }
    if (!params.sessionId && params.roleId && VP.identity && VP.identity.currentBinding) {
      try {
        const cur = await VP.identity.currentBinding(params.roleId, VP.space ? VP.space.get() : 'main');
        const nm = cur && cur.mask ? String(cur.mask.name || '').trim() : '';
        if (nm) ME.name = nm;
      } catch (e) { /* 绑定读取失败按「我」显示，不阻断聊天 */ }
    }
    if (params.sessionId) {
      group = await VP.flow.getGroupSession(params.sessionId);
      if (!group) { VP.toast('群聊不存在', true); return VP.h('view', 'div'); }
      rolesMap = {};
      (await VP.store.listRoles()).forEach(r => { rolesMap[r.id] = r; });
    } else {
      role = await VP.store.getRole(params.roleId);
      if (!role) { VP.toast('角色不存在', true); return VP.h('view', 'div'); }
      /* 情绪模块：本地单表读取，不阻塞首屏（prime 失败也不影响消息渲染） */
      if (VP.emotion && VP.emotion.prime) VP.emotion.prime(role.id).catch(() => {});
    }

    const altTag = (!group && VP.space && VP.space.get() === 'alt') ? '<span style="font-size:11px;color:var(--ink-3)"> · 分身</span>' : '';
    const title = (group ? `${VP.esc(group.groupName)}（${group.memberIds.length}）` : VP.esc(VP.store.displayName(role))) + altTag;
    /* 对话背景：本会话优先，其次全局默认（数据结构与线下邂逅一致）。
       只读 chat_setting，不改消息、不改会话表；无配置时返回空串，页面表现与原来完全一致。 */
    const bgChatId = group ? group.id : (role ? role.id : '');
    const chatBg = (VP.chatBg && bgChatId) ? VP.chatBg.effective(bgChatId) : null;
    const chatBgCss = chatBg ? VP.chatBg.css(chatBg) : '';
    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav">
        <button class="back" data-back>←</button>
        <div class="title">${title}</div>
        ${group ? '' : `<button class="act vp-call-act" id="callVoiceBtn" title="语音通话" aria-label="语音通话">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6.6 3.8h3l1.3 3.4-1.8 1.6a11 11 0 006.1 6.1l1.6-1.8 3.4 1.3v3a1.8 1.8 0 01-2 1.8C9.8 19.1 4.9 14.2 4.8 5.8a1.8 1.8 0 011.8-2z"></path>
          </svg></button>
          <button class="act vp-call-act" id="callVideoBtn" title="视频通话" aria-label="视频通话">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="6.5" width="12.5" height="11" rx="2"></rect><path d="M15.5 10.4l5-3v9.2l-5-3z"></path>
          </svg></button>`}
        ${group ? '' : '<button class="act emo-tag" id="emoBtn" title="情绪" aria-label="情绪">情绪</button>'}
        <button class="act more" id="toProfile" title="${group ? '群成员' : '聊天资料'}" aria-label="${group ? '群成员' : '聊天资料'}">
          <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.9"></circle>
            <circle cx="12" cy="12" r="1.9"></circle>
            <circle cx="19" cy="12" r="1.9"></circle>
          </svg>
        </button>
      </div>
      <div class="chat-bg-layer" id="chatBgLayer" style="${chatBgCss}"></div>
      <div class="love-invite-banner" id="loveInvBanner" hidden></div>
      <div class="chat-invite-card" id="chatInviteCard" hidden></div>
      <div class="chat-body" id="chatBody"></div>
      <div class="errbar" id="errbar" style="display:none">
        <span id="errText"></span>
        <button id="errDetail">查看详情</button>
      </div>
      <div class="msg-quote-draft" id="quoteDraftBar" hidden></div>
      <div class="inputbar wxbar">
        <div class="wx-row">
          <button class="wx-ico vp-mic-btn" id="voiceMicBtn" type="button" title="按住说话" aria-label="按住说话">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="9" y="3.2" width="6" height="11" rx="3"></rect>
              <path d="M5.8 11.4a6.2 6.2 0 0012.4 0M12 17.6v3M9 20.6h6"></path>
            </svg>
          </button>
          <button class="wx-ico" id="emojiBtn" title="表情" aria-label="表情">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke-width="1.5"></circle>
              <circle cx="8.8" cy="10" r="1.25" fill="currentColor" stroke="none"></circle>
              <circle cx="15.2" cy="10" r="1.25" fill="currentColor" stroke="none"></circle>
              <path d="M7.8 14.1a4.7 4.7 0 008.4 0" stroke-width="1.5" stroke-linecap="round"></path>
            </svg>
          </button>
          <div class="wx-field">
            <textarea id="chatInput" rows="1" placeholder=""></textarea>
          </div>
          <button class="wx-ico wx-ai" id="aiSayBtn" type="button" title="让 Char 先说" aria-label="让 Char 先说">
            <svg class="wx-ai-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
              <path d="M20.3 11.3c0 3.5-3.5 6.3-7.9 6.3-.9 0-1.8-.12-2.6-.34L5.3 19.3l1-3.3a5.7 5.7 0 01-2.4-4.7c0-3.5 3.5-6.3 7.9-6.3.92 0 1.81.11 2.62.32"
                    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path>
              <path d="M18.9 2.4l.62 1.67 1.68.62-1.68.62-.62 1.67-.62-1.67-1.68-.62 1.68-.62z"
                    fill="currentColor" stroke="none"></path>
            </svg>
            <span class="wx-ai-ring" aria-hidden="true"></span>
          </button>
          <button class="wx-ico" id="plusBtn" title="更多功能" aria-label="更多功能">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke-width="1.5"></circle>
              <path d="M12 7.6v8.8M7.6 12h8.8" stroke-width="1.5" stroke-linecap="round"></path>
            </svg>
          </button>
          <button class="wx-send" id="sendBtn" hidden>发送</button>
        </div>
        <div class="wx-panel" id="wxPanel" aria-hidden="true">
          <div class="wx-panel-inner">
            <div class="emoji-tabs" id="emojiTabs">
              <button class="emoji-tab on" data-etab="emoji" type="button">Emoji</button>
              <button class="emoji-tab" data-etab="chat" type="button">表情包</button>
            </div>
            <div class="wx-panel-grid" id="wxEmojiGrid"></div>
            <div class="wx-panel-grid wx-sticker-grid" id="wxStickerGrid" style="display:none"></div>
            <div class="emoji-add-row" id="emojiAddRow" style="display:none">
              <button class="emoji-add-btn" id="emojiAddBtn" type="button">+ 添加表情包</button>
            </div>
            <div class="wx-panel-grid" id="wxToolGrid">
              <button class="wx-tool" data-tool="album" title="相册">
                <span class="wx-tool-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3.2" y="5" width="17.6" height="14" rx="2.6"></rect>
                  <circle cx="8.7" cy="10" r="1.35" fill="currentColor" stroke="none"></circle>
                  <path d="M4.4 16.9l4.1-4.1 3.1 3.1 2.4-2.4 5.4 5.4"></path>
                </svg></span>
                <span class="wx-tool-tx">相册</span>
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
          </div>
        </div>
      </div>
      <div class="vp-recbar" id="vpRecBar" hidden>
        <div class="vp-rec-top"><span class="vp-rec-dot"></span><span class="vp-rec-t" id="vpRecT">准备录音…</span><span class="vp-rec-timer" id="vpRecTimer">0:00</span></div>
        <div class="vp-rec-wave" id="vpRecWave"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="vp-rec-tips"><span>本地采样，不上传原始音频</span><b id="vpRecCancelTip">松手发送 · 上滑取消</b></div>
        <div class="vp-rec-cancel" id="vpRecCancel" hidden>↑ 上滑取消</div>
      </div>`;

    /* 有背景时给消息区/输入栏加层级：背景层在最底，气泡与输入栏都在它之上 */
    if (chatBg) view.classList.add('chat-bg-on');

    const body = view.querySelector('#chatBody');
    const input = view.querySelector('#chatInput');
    const sendBtn = view.querySelector('#sendBtn');
    const wxRow = view.querySelector('.wx-row');
    const emojiBtn = view.querySelector('#emojiBtn');
    const plusBtn = view.querySelector('#plusBtn');
    const aiSayBtn = view.querySelector('#aiSayBtn');
    const wxPanel = view.querySelector('#wxPanel');
    const emojiGrid = view.querySelector('#wxEmojiGrid');
    const toolGrid = view.querySelector('#wxToolGrid');
    const errbar = view.querySelector('#errbar');
    let errLogId = null;
    let sending = false;          // 本页是否有 Char 请求在途（仅状态标记，不再锁输入栏）
    let bubbleTimers = [];
    let typingEl = null;
    const aiQueue = [];           // 待生成回复的任务队列（用户气泡都已先上屏）
    let aiPumping = false;

    /* ===== 消息状态与引用关系 =====
       msgIndex 是本页消息索引：引用块始终按目标「当前」状态解析，
       目标被编辑 / 删除后由 onChange 订阅整页重绘，不会留下过期快照。 */
    const msgIndex = new Map();
    let quoteDraft = null;        // 下一条要发送的消息所引用的目标（ref 对象）

    /* ===== 语音消息 / 语音与视频通话入口 ===== */
    if (VP.voice && VP.voicePerm) {
      VP.voice.refreshToneVisible();
      body.addEventListener('click', (e) => {
        const pb = e.target && e.target.closest && e.target.closest('[data-vplay]');
        if (!pb) return;
        const m = msgIndex.get(pb.getAttribute('data-vplay'));
        if (m) VP.voice.playVoice(m, pb);
      });
      const micBtn = view.querySelector('#voiceMicBtn');
      const recBar = view.querySelector('#vpRecBar');
      const recT = view.querySelector('#vpRecT');
      const recTimer = view.querySelector('#vpRecTimer');
      const recCancel = view.querySelector('#vpRecCancel');
      const recCancelTip = view.querySelector('#vpRecCancelTip');
      if (group && micBtn) micBtn.hidden = true;

      /* 通话入口：仅单聊，先校验设备与权限，不阻断文字聊天 */
      const callEntry = (kind) => async () => {
        const chk = await VP.voicePerm.canCall(kind);
        if (!chk.ok) { VP.toast(chk.reason, true); return; }
        const start = await VP.voice.startCall(role.id, kind);
        if (!start.ok) { VP.toast(start.reason, true); return; }
        VP.go('call', { roleId: role.id, kind });
      };
      const cv = view.querySelector('#callVoiceBtn');
      const cvid = view.querySelector('#callVideoBtn');
      if (cv) cv.onclick = callEntry('voice');
      if (cvid) cvid.onclick = callEntry('video');

      const askVoiceText = () => new Promise((resolve) => {
        let done = false;
        const finish = (v) => { if (done) return; done = true; if (obs) obs.disconnect(); resolve(v); };
        const mask = document.getElementById('maskGeneric');
        let obs = null;
        if (mask && window.MutationObserver) {
          obs = new MutationObserver(() => { if (!mask.classList.contains('show')) finish(''); });
          obs.observe(mask, { attributes: true, attributeFilter: ['class'] });
        }
        VP.alert({
          title: '未识别到语音内容',
          html: '<div style="font-size:12px;color:var(--ink-2);line-height:1.6;margin-bottom:8px">语音已录好，可手补一句文字，按转写内容发送给 Char。</div><input id="vpVoiceText" class="inp" type="text" maxlength="200" placeholder="把刚才说的话写成文字">',
          okText: '发送',
          onOk: () => {
            const el = document.getElementById('vpVoiceText');
            const v = el ? String(el.value || '').trim() : '';
            if (!v) { VP.toast('请先补一句文字', true); return false; }
            finish(v);
          }
        });
      });

      const sendVoiceResult = async (rec) => {
        if (!rec) return;
        if (!rec.ok) { VP.toast(rec.reason || '录音失败', true); return; }
        const space = VP.space ? VP.space.get() : 'main';
        const baseOpts = {
          liveTranscript: rec.liveTranscript, durationSec: rec.durationSec,
          acoustic: rec.acoustic, space
        };
        let prep = await VP.voice.prepareVoice(role.id, rec.blob, baseOpts);
        if (!prep.ok && prep.needText) {
          const text = await askVoiceText();
          if (!text) return;
          prep = await VP.voice.prepareVoice(role.id, rec.blob, { ...baseOpts, overrideText: text });
        }
        if (!prep.ok) { VP.toast(prep.error || prep.reason || '语音发送失败', true); return; }
        appendUserBubble(prep.userMsg);
        enqueueAi({
          who: role,
          run: () => VP.voice.sendVoiceReply(role.id, String(prep.userMsg.content || ''), prep)
        });
      };

      let press = null;
      if (micBtn) {
        micBtn.onpointerdown = async (e) => {
          if (e.button != null && e.button !== 0) return;
          if (press) return;
          const chk = await VP.voicePerm.canRecord();
          if (!chk.ok) { VP.toast(chk.reason, true); return; }
          if (press) return;
          e.preventDefault();
          press = { startY: e.clientY, cancel: false, released: false, timer: null, t0: Date.now(), recPromise: null };
          recBar.hidden = false;
          recT.textContent = '准备录音…';
          recTimer.textContent = '0:00';
          recCancel.hidden = true;
          recCancelTip.textContent = '松手发送 · 上滑取消';
          press.timer = setInterval(() => {
            if (!press) return;
            const s = Math.floor((Date.now() - press.t0) / 1000);
            recTimer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
            if (s >= 2) recT.textContent = '正在录音…';
          }, 250);
          press.recPromise = VP.voice.record({
            maxSec: VP.voice.MAX_SEC,
            onStart: () => {
              if (!press) return;
              recT.textContent = '正在录音…';
              if (press.released) VP.voice.stopRecord();
            }
          });
        };
      }
      const endPress = async (cancelByMove) => {
        if (!press) return;
        const p = press;
        press = null;
        clearInterval(p.timer);
        recBar.hidden = true;
        recCancel.hidden = true;
        if (cancelByMove) {
          VP.voice.cancelRecord();
          p.recPromise.then(r => { if (r && r.ok) r.canceled = true; });
          VP.toast('已取消录音');
          return;
        }
        /* 若还没拿到录音设备就松手，onStart 会自行 stopRecord */
        p.released = true;
        VP.voice.stopRecord();
        const rec = await p.recPromise;
        await sendVoiceResult(rec);
      };
      document.addEventListener('pointermove', (e) => {
        if (!press) return;
        if (e.clientY < press.startY - 60) {
          if (!press.cancel) { press.cancel = true; recCancel.hidden = false; recCancelTip.textContent = '松开即取消'; }
        } else if (press.cancel) {
          press.cancel = false; recCancel.hidden = true; recCancelTip.textContent = '松手发送 · 上滑取消';
        }
      });
      document.addEventListener('pointerup', () => { if (press) endPress(!!press.cancel); });
      document.addEventListener('pointercancel', () => { if (press) endPress(true); });
      if (VP.viewLife && VP.viewLife.cleanup) {
        VP.viewLife.cleanup(view, () => { if (press) { clearInterval(press.timer); press = null; VP.voice.cancelRecord(); } });
      }
    }

    /* 单聊：把本页临时状态登记进 VP.roleState。
       删除角色时统一作废（草稿输入框、正在输入指示、连发气泡定时器、Char 队列），
       不留给下一个页面读取，也不会在已删除的会话上继续上屏。 */
    if (!group) {
      VP.roleState.register(role.id, () => {
        bubbleTimers.forEach(t => clearTimeout(t));
        bubbleTimers = [];
        aiQueue.length = 0;
        aiPumping = false;
        sending = false;
        clearMerge(role.id);   // 待合并的计时器与队列一并作废
        hideTyping();
        input.value = '';
        input.style.height = '36px';
        closePanel();          // 清场时把面板收回默认收起态
      });
    }

    /* 输入有内容 → 右侧出现绿色「发送」并收起加号（仿微信：加号位切换为发送），无内容恢复 */
    const updateSendState = () => {
      const has = input.value.trim().length > 0;
      sendBtn.hidden = !has;
      if (wxRow) wxRow.classList.toggle('is-typing', has);
    };
    updateSendState();

    /* 表情面板：点一下追加到输入框末尾 */
    const EMOJIS = ['😀','😄','😂','🤣','😊','😍','😘','😎','🤔','😭','😅','🙃',
      '😴','🥺','🙏','👍','👌','💪','🎉','❤️','💔','🌹','✨','🌙','☀️','🔥','🍵','🍺'];
    EMOJIS.forEach(e => {
      const b = VP.h('wx-emoji');
      b.textContent = e;
      b.onclick = () => {
        input.value += e;
        input.dispatchEvent(new Event('input'));
        input.focus();
      };
      emojiGrid.appendChild(b);
    });

    /* ===== 表情面板 · 表情包子页 =====
       标签栏（Emoji / 表情包）只在表情面板（panelMode==='emoji'）下可见；
       「表情包」合并展示 用户表情包 + 全局 Chat 表情包 + 当前会话单 Chat 表情包，点一下发送一张图片消息。
       角色调用顺序仍按 singleChat → 全局 → 用户池（命中后静默复制到单 Chat，source=stolen），不变。 */
    let emojiTab = 'emoji';   // 'emoji' | 'chat'
    const curChatId = (role && role.id) || null;
    const emojiTabsEl = view.querySelector('#emojiTabs');
    const stickerGrid = view.querySelector('#wxStickerGrid');
    const emojiAddRow = view.querySelector('#emojiAddRow');
    const emojiAddBtn = view.querySelector('#emojiAddBtn');

    async function renderStickerGrid() {
      if (!stickerGrid) return;
      let list = [];
      try {
        const u = await VP.stickers.listUserStickers();
        const g = await VP.stickers.listGlobalStickers();
        const s = curChatId ? await VP.stickers.listSingleStickers(curChatId) : [];
        /* 展示顺序：用户表情包 → 全局 Chat 表情包 → 当前会话单 Chat 表情包（三层合并展示，点一下发送该图片） */
        list = (u || []).concat(g || []).concat(s || []);
      } catch (e) { list = []; }
      stickerGrid.innerHTML = '';
      if (!list.length) {
        const empty = VP.h('wx-stk-empty');
        empty.textContent = '还没有表情包';
        stickerGrid.appendChild(empty);
        return;
      }
      list.forEach(s => {
        const cell = VP.h('wx-stk');
        const img = document.createElement('img');
        img.src = s.blob; img.alt = s.name || ''; img.loading = 'lazy';
        cell.appendChild(img);
        cell.title = s.name || '';
        cell.onclick = () => { closePanel(); sendImageMessage(s.blob); };
        stickerGrid.appendChild(cell);
      });
    }
    function syncEmojiTab() {
      if (emojiTabsEl) emojiTabsEl.querySelectorAll('.emoji-tab').forEach(t =>
        t.classList.toggle('on', t.dataset.etab === emojiTab));
      if (emojiGrid) emojiGrid.style.display = emojiTab === 'emoji' ? '' : 'none';
      if (stickerGrid) stickerGrid.style.display = emojiTab === 'chat' ? '' : 'none';
      if (emojiAddRow) emojiAddRow.style.display = emojiTab === 'chat' ? '' : 'none';
    }
    if (emojiTabsEl) emojiTabsEl.querySelectorAll('.emoji-tab').forEach(t => {
      t.onclick = () => {
        emojiTab = t.dataset.etab;
        syncEmojiTab();
        if (emojiTab === 'chat') renderStickerGrid();
      };
    });
    if (emojiAddBtn) emojiAddBtn.onclick = () => { closePanel(); VP.go('stickerManage'); };

    /* ===== 面板开关（仿微信）=====
       面板固定在输入栏「下方」，展开时把整行输入栏顶上去（滑动量 = 面板实际高度，
       表情面板约 214px、更多面板约 102px，都大于两个图标高），上方聊天区同步收缩。
       因为高度是从 scrollHeight 实测后做 px 过渡，切换方式/窗口宽度变化都能对齐；
       收起再走同一段过渡，不会瞬间消失。表情 / 更多互斥，同一按钮再点收起。 */
    let panelMode = '';
    const panelIsOpen = () => !!panelMode;
    const syncPanelUI = () => {
      const open = panelIsOpen();
      wxPanel.classList.toggle('is-open', open);
      wxPanel.dataset.mode = panelMode;
      wxPanel.setAttribute('aria-hidden', open ? 'false' : 'true');
      if (emojiBtn) {
        emojiBtn.classList.toggle('is-on', panelMode === 'emoji');
        emojiBtn.setAttribute('aria-expanded', panelMode === 'emoji' ? 'true' : 'false');
      }
      if (plusBtn) {
        plusBtn.classList.toggle('is-on', panelMode === 'tools');
        plusBtn.setAttribute('aria-expanded', panelMode === 'tools' ? 'true' : 'false');
      }
      const emojiVisible = panelMode === 'emoji';
      if (emojiTabsEl) emojiTabsEl.style.display = emojiVisible ? '' : 'none';
      if (emojiGrid) emojiGrid.style.display = (emojiVisible && emojiTab === 'emoji') ? '' : 'none';
      if (stickerGrid) stickerGrid.style.display = (emojiVisible && emojiTab === 'chat') ? '' : 'none';
      if (emojiAddRow) emojiAddRow.style.display = (emojiVisible && emojiTab === 'chat') ? '' : 'none';
      toolGrid.style.display = panelMode === 'tools' ? '' : 'none';
    };
    /* 展开：以当前实际高度为起点 → 量出目标内容高度 → 过渡过去。
       先量再回填，避免「表情 ↔ 更多」切换时高度瞬间跳满再归零的闪烁。 */
    const expandPanel = () => {
      const cur = wxPanel.offsetHeight || 0;
      wxPanel.style.maxHeight = 'none';
      const target = wxPanel.scrollHeight || 0;
      wxPanel.style.maxHeight = cur + 'px';
      void wxPanel.offsetHeight;
      wxPanel.style.maxHeight = target + 'px';
    };
    /* 收起：从当前可见高度过渡到 0（正在展开中途点收起也顺滑接上） */
    const collapsePanel = () => {
      wxPanel.style.maxHeight = (wxPanel.offsetHeight || 0) + 'px';
      void wxPanel.offsetHeight;
      wxPanel.style.maxHeight = '0px';
    };
    const openPanel = (mode) => {
      panelMode = mode;
      if (mode === 'emoji') emojiTab = 'emoji';   // 每次打开表情面板都回到 Emoji 标签
      syncPanelUI();
      expandPanel();
      /* 点开面板时收起软键盘，避免「键盘 + 面板」同时占位把输入栏顶两次 */
      try { if (input && input.blur) input.blur(); } catch (e) { }
    };
    const closePanel = () => {
      if (!panelIsOpen()) return;
      panelMode = '';
      syncPanelUI();
      collapsePanel();
    };
    /* 同一按钮再点收起；表情 ↔ 更多则按新内容重新量高度，仍走过渡 */
    const togglePanel = (mode) => {
      if (panelMode === mode) closePanel();
      else openPanel(mode);
    };
    syncPanelUI();                    // 初始：面板收起，两个按钮都未选中
    emojiBtn.onclick = () => togglePanel('emoji');
    plusBtn.onclick = () => togglePanel('tools');

    /* 面板高度变化后，若原本就贴着底部，保持贴底：
       否则展开会把最后一条消息挤出可视区，看起来像消息「被推走了」。 */
    wxPanel.addEventListener('transitionend', (e) => {
      if (e && e.propertyName && e.propertyName !== 'max-height') return;
      const gap = body.scrollHeight - body.scrollTop - (body.clientHeight || 0);
      if (gap < 80) body.scrollTop = body.scrollHeight;
    });

    const whoOf = (msg) => group ? rolesMap[msg.aiRoleId] : role;
    const showName = (msg) => !!group && msg.senderType !== 'user';

    /* ===== 线上剧情转入线下邂逅申请 =====
       同意：无进行中 → 直接新建并进入；有进行中 → 三选一。
       拒绝：只更新卡片状态，不跳转、不新建、不写总结。 */
    async function setApplyStatus(m, status) {
      const row = await VP.db.get('chatMessages', m.id);
      if (!row) return false;
      row.status = status;
      row.applyHandledAt = VP.now();
      await VP.db.put('chatMessages', row);
      m.status = status;
      return true;
    }

    /* 进行中 = 未被归档、且未标记结束的邂逅会话（同一角色下可能有多个） */
    async function ongoingOfflineChats() {
      if (!VP.offline || !VP.offline.listRoleChats) return [];
      const list = await VP.offline.listRoleChats(role.id);
      return (list || []).filter(c => c && c.archived !== true && c.eventEnded !== true);
    }

    async function rejectOfflineApply(m) {
      if (m.status !== 'pending') return;
      try {
        await setApplyStatus(m, 'rejected');
        await draw();
        VP.toast('已拒绝本次线下邂逅邀请');
      } catch (e) {
        VP.toast('操作失败：' + String((e && e.message) || e), true);
      }
    }

    /* 新建一场独立邂逅并进入；返回键回原线上聊天页（from:'online'）。
       调用前申请状态已置 accepted（新建路径在此统一补写）。 */
    async function startOfflineChat(applyMsg) {
      const chat = await VP.offline.createChat(role);
      if (applyMsg.status !== 'accepted') await setApplyStatus(applyMsg, 'accepted');
      VP.offline.enterChat(chat, role, 'online');
    }

    async function acceptOfflineApply(m) {
      if (m.status !== 'pending') return;
      if (!VP.offline || !VP.offline.createChat) { VP.toast('线下邂逅模块暂不可用', true); return; }
      try {
        const ongoing = await ongoingOfflineChats();
        if (!ongoing.length) { await startOfflineChat(m); return; }
        const current = ongoing[0];
        VP.pick({
          title: '当前已经有进行中的线下邂逅，你希望怎么处理？',
          options: [
            { value: 'end', label: '结束当前邂逅' },
            { value: 'enter', label: '进入当前邂逅' },
            { value: 'new', label: '新建邂逅对话' }
          ],
          onPick: async (v) => {
            try {
              if (v === 'end') {
                /* 旧会话：先结束并整段总结写入全局记忆，再新建进入（总结失败不阻塞） */
                await setApplyStatus(m, 'accepted');
                try { await VP.offline.summarizeEncounter(current.id); }
                catch (e) { console.warn('[线下邂逅] 结束总结失败', e); }
                await startOfflineChat(m);
                return;
              }
              if (v === 'enter') {
                /* 继续旧会话：不新建、不总结 */
                await setApplyStatus(m, 'accepted');
                VP.offline.enterChat(current, role, 'online');
                return;
              }
              if (v === 'new') {
                /* 旧会话保持进行中、不总结；新会话独立 */
                await startOfflineChat(m);
              }
            } catch (e) {
              VP.toast('操作失败：' + String((e && e.message) || e), true);
            }
          }
        });
      } catch (e) {
        VP.toast('操作失败：' + String((e && e.message) || e), true);
      }
    }

    function handleOfflineApply(m, action) {
      if (action === 'accept') acceptOfflineApply(m);
      else if (action === 'reject') rejectOfflineApply(m);
    }

    /* ===== User 对消息的引用 / 编辑 / 撤回 =====
       所有写操作都走 VP.msgModel 统一入口（写库 + 会话预览同步 + 变更通知），
       本页只负责交互与重绘，避免多处各自为政导致状态不同步。
       撤回后在占位旁给「重新编辑」，把正文放回输入框，不改消息行。 */
    const msgCtx = {
      index: msgIndex,
      onAction: (m, el) => openMsgMenu(m, el),
      onJump: (id) => jumpToMsg(id),
      onRedo: (m) => restoreRecalledToInput(m),
      onApply: (m, action) => handleOfflineApply(m, action),
      timer: (fn, ms) => VP.viewLife ? VP.viewLife.timer(view, fn, ms) : setTimeout(fn, ms)
    };

    /* 撤回后「重新编辑」：把撤回前的正文放回输入框，并把那条「该消息已撤回 / 重新编辑」
       提示从聊天里清掉（用户已经把内容取回来了，提示不该继续占位）。
       取正文只走 VP.msgModel.recallText（唯一允许读墓碑正文的入口）；
       清场走 takeBack 真正删掉这一行，引用它的消息仍解析为「该消息已撤回」。
       清场失败不影响已经放回输入框的正文。 */
    async function restoreRecalledToInput(m) {
      if (!VP.msgModel || !VP.msgModel.recallText) return;
      const text = VP.msgModel.recallText(m);
      if (!text) { VP.toast('这条消息没有可恢复的文字', true); return; }
      input.value = text;
      /* 复用输入框既有的 input 处理：高度自适应、发送按钮、草稿持久化一次同步 */
      try { input.dispatchEvent(new Event('input')); } catch (e) { updateSendState(); }
      try {
        input.focus();
        if (input.setSelectionRange) input.setSelectionRange(text.length, text.length);
      } catch (e) { /* 老 WebView 不支持选区时忽略 */ }
      if (!group && VP.roleState && VP.roleState.set) VP.roleState.set(role.id, 'chatDraft', text);
      closePanel();                            // 收起表情 / 更多面板，键盘直接落在输入框

      let removed = false;
      if (VP.msgModel.takeBack) {
        try { const r = await VP.msgModel.takeBack(m.id); removed = !!(r && r.removed); }
        catch (e) { /* 已被别处清掉 / 写库失败：输入框内容仍保留 */ }
      }
      VP.toast(removed ? '已放回输入框，撤回提示已删除' : '已放回输入框，可修改后重新发送');
    }

    function senderNameOf(m) {
      if (m.senderType === 'user') return ME.name || '我';
      if (group) { const g = rolesMap[m.aiRoleId]; return g ? VP.store.displayName(g) : '成员'; }
      return role ? VP.store.displayName(role) : '对方';
    }

    function jumpToMsg(id) {
      if (!id) return;
      const t = body.querySelector('[data-mid="' + id + '"]');
      if (!t) { VP.toast('引用的消息已不在当前记录中', true); return; }
      t.classList.add('msg-flash');
      if (t.scrollIntoView) { try { t.scrollIntoView({ block: 'center' }); } catch (e) { /* 忽略 */ } }
      const off = () => t.classList.remove('msg-flash');
      if (VP.viewLife) VP.viewLife.timer(view, off, 900); else setTimeout(off, 900);
    }

    /* 输入栏上方的引用草稿条：目标被编辑 / 删除时，文案同步变化 */
    function renderQuoteDraft() {
      const bar = view.querySelector('#quoteDraftBar');
      if (!bar || !VP.msgModel) return;
      if (!quoteDraft) { bar.hidden = true; bar.innerHTML = ''; return; }
      const q = VP.msgModel.quoteOf(quoteDraft, msgIndex);
      bar.hidden = false;
      bar.className = 'msg-quote-draft' + ((q.state === 'deleted' || q.state === 'missing') ? ' is-deleted' : '');
      bar.innerHTML = `<div class="mqd-body"><b>${VP.esc(q.name)}</b><span>${VP.esc(q.text)}</span></div>` +
        `<button class="mqd-x" type="button" aria-label="取消引用">×</button>`;
      const x = bar.querySelector('.mqd-x');
      if (x) x.onclick = () => { quoteDraft = null; renderQuoteDraft(); };
    }

    function setQuoteDraft(m) {
      quoteDraft = VP.msgModel.makeRef(m, senderNameOf(m));
      renderQuoteDraft();
      input.focus();
    }

    function openEdit(m) {
      const cur = VP.msgModel.effectiveContent(m);
      const orig = VP.msgModel.originalContent(m);
      VP.alert({
        title: '编辑消息',
        html: `<div class="msg-edit-tip">修改后，Chat 读取聊天记录会读取修改后的内容；引用这条消息的地方也会同步更新。</div>` +
          `<textarea id="msgEditInput" class="msg-edit-area" rows="4" maxlength="2000">${VP.esc(cur)}</textarea>` +
          (VP.msgModel.isEdited(m) ? `<div class="msg-edit-original">原文：${VP.esc(orig)}</div>` : ''),
        okText: '保存',
        onOk: async () => {
          const dlg = document.getElementById('dialogGeneric');
          const ta = dlg && dlg.querySelector('#msgEditInput');
          const v = ta ? ta.value : '';
          try {
            const out = await VP.msgModel.editMessage(m.id, v);
            VP.toast(out === m ? '内容没有变化' : '消息已编辑');
          } catch (e) { VP.toast(String((e && e.message) || e), true); }
        }
      });
    }

    function confirmDelete(m) {
      const REDO = VP.msgModel.REDO_TEXT || '重新编辑';
      VP.confirmDanger('撤回消息',
        `撤回后这条消息会统一显示为「${VP.msgModel.DELETED_TEXT}」：聊天记录、Chat 读取的历史、以及引用它的消息都会得到同样的结果。占位旁会留一个「${REDO}」，可以把原内容放回输入框重新发送。`,
        async () => {
          try { await VP.msgModel.deleteMessage(m.id); VP.toast('消息已撤回'); }
          catch (e) { VP.toast(String((e && e.message) || e), true); }
        });
    }

    function showOriginal(m) {
      VP.alert({
        title: '消息原文',
        html: `<div class="msg-edit-original">${VP.esc(VP.msgModel.originalContent(m))}</div>`,
        okText: '关闭', noCancel: true
      });
    }

    /* 复制当前有效正文：已编辑读改后内容、未编辑读原始内容（删除态不会进菜单）。
       navigator.clipboard 在非安全上下文不可用，退化到 execCommand。 */
    function copyMessage(m) {
      const text = VP.msgModel.effectiveContent(m);
      const legacy = () => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta);
          if (ta.select) ta.select();
          const ok = !!(document.execCommand && document.execCommand('copy'));
          if (ta.parentNode) ta.parentNode.removeChild(ta);
          VP.toast(ok ? '已复制' : '复制失败，请长按选择文字', !ok);
        } catch (e) { VP.toast('复制失败', true); }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { navigator.clipboard.writeText(text).then(() => VP.toast('已复制')).catch(legacy); return; }
        catch (e) { /* 退化到 execCommand */ }
      }
      legacy();
    }

    /* 单条存入记忆：直接把这条消息正文写进该角色长期记忆，不调用 AI 摘要、不改原始消息。
       仅单聊提供（群聊记忆归属多角色，不做单条入库）。 */
    async function saveToMemory(m) {
      const text = String(VP.msgModel.effectiveContent(m) || '').trim();
      if (!text) { VP.toast('这条消息没有可保存的文字', true); return; }
      if (!VP.store || !VP.store.addSummary) { VP.toast('记忆功能不可用', true); return; }
      try {
        await VP.store.addSummary(role.id, {
          text,
          /* 单条手动入库不带区间，避免影响按区间自动总结的游标 */
          fromMessageId: '',
          toMessageId: '',
          scene: '线上聊天',
          manualEdited: false
        });
        VP.toast('已存入长期记忆');
      } catch (e) {
        VP.toast('存入记忆失败', true);
      }
    }

    /* 锚定式气泡菜单：锚点来自被操作气泡的 getBoundingClientRect。
       User 消息：引用 / 复制 / 编辑 /（已编辑时）原文 / 撤回；
       Chat 消息：引用 / 复制 / 撤回（无「编辑」）。
       已撤回消息渲染成无气泡的占位行，不进入这里；占位旁的「重新编辑」另走 onRedo。 */
    function openMsgMenu(m, bubbleEl) {
      if (!VP.msgModel) return;
      if (VP.msgModel.isDeleted(m)) { VP.toast(VP.msgModel.DELETED_TEXT); return; }
      const onSelect = (a) => {
        const key = a && (a.key || a.value);
        if (key === 'quote') setQuoteDraft(m);
        else if (key === 'copy') copyMessage(m);
        else if (key === 'mem') saveToMemory(m);
        else if (key === 'edit') openEdit(m);
        else if (key === 'delete') confirmDelete(m);
        else if (key === 'original') showOriginal(m);
      };
      /* 旧缓存（msgmenu.js 尚未生效）兜底：保留原来的居中菜单，功能不丢 */
      if (!VP.msgMenu) {
        const options = [{ value: 'quote', label: '引用这条消息' }];
        if (!m.kind) {
          if (!group) options.push({ value: 'mem', label: '存入记忆' });
          options.push({ value: 'edit', label: '编辑这条消息' });
          if (VP.msgModel.isEdited(m)) options.push({ value: 'original', label: '查看原文' });
        }
        options.push({ value: 'delete', label: '撤回这条消息' });
        VP.pick({ title: '消息操作', options, onPick: (v) => onSelect({ key: v }) });
        return;
      }
      const r = (bubbleEl && bubbleEl.getBoundingClientRect) ? bubbleEl.getBoundingClientRect() : null;
      VP.msgMenu.open({
        anchor: r ? { top: r.top, bottom: r.bottom, left: r.left, width: r.width } : null,
        anchorEl: bubbleEl,
        /* 群聊不提供单条存入记忆 */
        actions: VP.msgMenu.actionsFor(m).filter(a => !group || a.key !== 'mem'),
        onSelect
      });
    }

    async function draw() {
      /* 消息状态变化导致整页重绘时，旧气泡已从 DOM 移除，锚定菜单必须收起 */
      if (VP.msgMenu && VP.msgMenu.isOpen && VP.msgMenu.isOpen()) VP.msgMenu.close();
      const session = group || await VP.flow.getSession(role.id, VP.space ? VP.space.get() : 'main');
      if (!group) await VP.flow.checkOpening(role.id, session); // 首次进入且开启初遇 → 自动发送开场白
      const msgs = await VP.flow.getMessages(session.id);
      msgIndex.clear();
      msgs.forEach(m => msgIndex.set(m.id, m));
      body.innerHTML = '';
      typingEl = null;   // 整页重绘后旧的打字指示引用已失效
      if (!msgs.length) {
        body.innerHTML = `<div class="day" style="margin:40px 0">${group ? '群聊已建立，由你先说第一句' : '会话为空，由你先说第一句'}</div>`;
      } else {
        body.appendChild(VP.h('day')).textContent = VP.fmtTime(msgs[msgs.length - 1].createdAt);
        msgs.forEach(m => body.appendChild(bubbleLine(whoOf(m), m, showName(m), msgCtx)));
      }
      body.scrollTop = body.scrollHeight;
    }

    function showErr(text, logId) {
      errLogId = logId;
      view.querySelector('#errText').innerHTML = `<b>调用失败</b> ${VP.esc(text)}`;
      errbar.style.display = 'flex';
    }

    /* ===== 两阶段渲染 =====
       阶段一：用户消息落库后立刻单独 append 上屏（不等 Char）；
       阶段二：Char 请求进串行队列，回包后只单独 append Char 气泡，不整页重绘。
       持久化结构不变：用户消息先入库，Char 回复返回后再追加入库。 */
    const isGone = () => {
      if (!group && VP.roleDelete.isDeleting(role.id)) return true;
      if (view._vpLife && view._vpLife.cancelled) return true;  // 本页已被切走
      const c = (VP.viewLife && VP.viewLife.current) ? VP.viewLife.current() : null;
      return !!(c && c.cancelled);
    };

    /* ===== 合并回复接线 =====
       本页还在就设 sink：到点后交给本页串行队列（打字指示、回包上屏照旧）；
       本页离开时清掉 sink，计时继续，到点走「只请求落库、不上屏」分支。
       定时器刻意不登记进 viewLife —— 等待期间离开聊天页也要继续计时。 */
    if (!group) {
      const st = mergeSlot(role.id);
      st.sink = (items, text, last) => {
        enqueueAi({
          who: role,
          run: () => {
            const p = (async () => {
              const res = await VP.flow.sendMessage(role.id, text, {
                userMsg: last.userMsg, session: last.session, role
              });
              if (isGone() || res.aborted) return;
              paintAiReply(res);
            })();
            /* 在途标记：页面中途离开时，「只落库」分支要等这一轮结束再发下一批 */
            st.inflight = p.catch(() => {});
            return p;
          }
        });
      };
      if (VP.viewLife && VP.viewLife.cleanup) {
        VP.viewLife.cleanup(view, () => { if (st.sink) st.sink = null; });
      }
    }

    /* 消息状态同步：编辑 / 撤回 / 建立引用后统一重绘，
       引用块按目标最新状态重新解析，草稿条与聊天页不会留过期快照。
       切页时由视图生命周期自动取消订阅。 */
    if (VP.msgModel && VP.msgModel.onChange) {
      const unsub = VP.msgModel.onChange(() => {
        if (isGone()) return;
        /* 先重绘：draw() 会用库里最新状态重建 msgIndex，
           引用块与草稿条都基于同一份新索引解析，避免出现「气泡已更新、草稿条还是旧快照」。 */
        draw().then(() => { if (!isGone()) renderQuoteDraft(); })
          .catch(e => console.warn('[VP] 消息状态变更后重绘失败', e));
      });
      if (VP.viewLife) VP.viewLife.cleanup(view, unsub);
    }
    /* 翻译形式在编辑页 / 回复设置页点选即刻落库并广播：
       本页若还在导航栈里就重读角色并整页重绘，不需要重新进入页面。 */
    if (VP.langDisplay && VP.langDisplay.onChange) {
      const unsubLd = VP.langDisplay.onChange(async () => {
        if (isGone()) return;
        const fresh = await VP.store.listRoles();
        rolesMap = {};
        fresh.forEach(r => { rolesMap[r.id] = r; });
        if (!group && rolesMap[role.id]) role = rolesMap[role.id];
        try { await draw(); } catch (e) { console.warn('[VP] 翻译形式变更后重绘失败', e); }
      });
      if (VP.viewLife) VP.viewLife.cleanup(view, unsubLd);
    }
    /* 视图被切走 / 角色被删除时，同样收起锚定菜单（不依赖是否走 show()） */
    if (VP.viewLife && VP.msgMenu) VP.viewLife.cleanup(view, () => VP.msgMenu.close());
    const scrollToEnd = () => { body.scrollTop = body.scrollHeight; };

    function appendUserBubble(msg) {
      msgIndex.set(msg.id, msg);
      body.appendChild(VP.h('day')).textContent = VP.fmtTime(msg.createdAt);
      body.appendChild(bubbleLine(null, msg, false, msgCtx));
      scrollToEnd();
    }
    function hideTyping() {
      if (typingEl && typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
      typingEl = null;
    }
    function showTyping(who) {
      if (typingEl && typingEl.parentNode) return;
      const t = VP.h('mline');
      t.innerHTML = `${VP.avatarHtml(who || (group ? GROUP_ICON : role), 'sm')}<div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
      body.appendChild(t);
      scrollToEnd();
      typingEl = t;
    }
    function appendAiBubble(msg, who, withName) {
      hideTyping();
      msgIndex.set(msg.id, msg);
      body.appendChild(bubbleLine(who || role, msg, !!withName, msgCtx));
      scrollToEnd();
    }

    /* Char 队列：用户可连续发送，每条用户气泡都已先上屏；Char 请求串行执行
       （保证读历史的顺序与原来一致），失败只单独报错、绝不回滚用户气泡。 */
    function enqueueAi(job) {
      aiQueue.push(job);
      if (aiPumping) return;
      aiPumping = true;
      (async () => {
        try {
          while (aiQueue.length) {
            const j = aiQueue.shift();
            if (isGone()) break;
            if (j.typing !== false) showTyping(j.who);
            sending = true;
            try {
              await j.run();
            } catch (e) {
              if (isGone()) break;
              hideTyping();
              if (j.onError) { try { j.onError(e); } catch (e2) { /* 忽略 */ } }
              else showErr((e && e.message) || 'Char 回复失败', null);
            }
          }
        } finally {
          hideTyping();
          sending = false;
          aiPumping = false;
          aiQueue.length = 0;
        }
      })();
    }

    async function doSend() {
      if (!group && VP.roleDelete.isDeleting(role.id)) return;
      const text = input.value.trim();
      if (!text) return;

      /* 输入栏立刻复位并全程保持可用：用户消息上屏后还能继续输入、继续发送、
         滚动看历史或点其它按钮，Char 生成不再锁住界面。 */
      input.value = '';
      input.style.height = '36px';
      updateSendState();
      errbar.style.display = 'none';

      /* ===== 阶段一：用户消息先落库，再立刻单独上屏（不等 Char） =====
         引用草稿随消息一次落库：User 可引用 Chat / User 的任意消息。
         落库成功才清空草稿，保存失败时引用意图不丢失。 */
      const replyRef = quoteDraft;
      let session, userMsg;
      try {
        if (group) {
          session = group;
          userMsg = await VP.flow.addMessage(session, 'user', text, false, undefined,
            replyRef ? { replyTo: replyRef } : null);
        } else {
          const prep = await VP.flow.prepareUserMessage(role.id, text,
            replyRef ? { replyTo: replyRef } : {});
          if (!prep.ok) return;
          session = prep.session;
          userMsg = prep.userMsg;
        }
      } catch (e) {
        showErr('消息保存失败：' + String((e && e.message) || e), null);
        return;
      }
      if (replyRef) { quoteDraft = null; renderQuoteDraft(); }
      appendUserBubble(userMsg);
      input.focus();

      /* ===== 阶段二：Char 请求异步排队，回包后只单独追加 Char 气泡 ===== */
      afterUserMessage(userMsg, session, text);
    }

    /* 阶段二抽出成函数：文字消息与位置消息共用同一套「Char 排队 → 只 append 新气泡」
       流程，图片消息不调用（见 sendImageMessage 的说明）。
       合并回复：每次发送时现读该角色配置（保存后立即生效），等待 > 0 才进合并队列；
       即时回复 / 等待 0 / 群聊 → 走原有「每条立即请求」流程。 */
    function afterUserMessage(userMsg, session, text) {
      /* 立即请求（原流程）：群聊走成员依次回应，单聊复用已落库的用户消息 */
      const runNow = () => enqueueAi({
        who: group ? GROUP_ICON : role,
        run: async () => {
          if (group) {
            /* 群聊：1~2 位成员依次回应（复用已落库的用户消息，不重复写） */
            const res = await VP.flow.sendGroupMessage(group.id, text, { userMsg, session });
            if (isGone()) return;
            let firstErr = null;
            res.results.forEach(r => {
              if (r.ok) appendAiBubble(r.msg, rolesMap[r.roleId], true);
              else if (!firstErr) firstErr = r;
            });
            if (firstErr) { hideTyping(); showErr(firstErr.error, firstErr.logId); }
            return;
          }

          /* 单聊：复用阶段一的用户消息，只做 Char 生成与 Char 消息落库 */
          const res = await VP.flow.sendMessage(role.id, text, { userMsg, session, role });
          /* 删除 / 切页导致请求中断：静默收尾，用户消息已落库且已上屏 */
          if (isGone() || res.aborted) return;
          paintAiReply(res);
        }
      });

      if (group || !VP.replyCfg) return runNow();
      /* 读一次该角色当前配置：即时回复 / 等待 0 → 立即请求；合并回复且等待 > 0 → 进队列 */
      Promise.resolve()
        .then(() => VP.replyCfg.effective(role.id))
        .then(rc => {
          const ms = rc ? VP.replyCfg.coalesceMs(rc) : 0;
          if (ms > 0) scheduleMerged(userMsg, session, text, ms);
          else runNow();
        })
        .catch(() => runNow());
    }

    /* ===== 合并回复：把这条用户消息压进待合并队列并（重新）计时 =====
       用户消息此时已经落库并上屏，这里只延迟「多久请求」：
       - 等待期间再发一条 → 清掉旧计时器重新计时；
       - 计时结束 → flushMerge 把这一批合并成一次请求。
       计时器不登记 viewLife：离开聊天页等待照样继续，到点由 flushMerge 处理。 */
    function scheduleMerged(userMsg, session, text, ms) {
      if (isGone()) return;
      const st = mergeSlot(role.id);
      st.items.push({ userMsg, session, text, role });
      if (st.tid) clearTimeout(st.tid);
      st.tid = setTimeout(() => { flushMerge(role.id); }, ms);
    }

    /* 把一次 Char 调用结果画到聊天里：成功就追加气泡（开了拆气泡设置时逐条延迟推送），
       失败只提示、不回滚已经上屏的用户消息。文字、位置、红包领取共用。 */
    function paintAiReply(res) {
      if (!res) return;
      if (res.ok && res.aiMsg) {
        if (res.fallbackNotice) VP.toast(res.fallbackNotice, true);
        if (res.aiMsgs && res.aiMsgs.length > 1) {
          /* 回复长度设置 · 拆成多条气泡：依次延迟 300~800ms 推送，像真人连发 */
          const showNext = (i) => {
            if (isGone() || i >= res.aiMsgs.length) return;
            appendAiBubble(res.aiMsgs[i], role, false);
            if (i + 1 < res.aiMsgs.length) {
              const gap = 300 + Math.floor(Math.random() * 500);
              /* 连发气泡定时器登记进视图生命周期：离开聊天页时自动清除 */
              const tid = VP.viewLife
                ? VP.viewLife.timer(view, () => showNext(i + 1), gap)
                : setTimeout(() => showNext(i + 1), gap);
              bubbleTimers.push(tid);
            }
          };
          showNext(0);
        } else {
          appendAiBubble(res.aiMsg, role, false);
        }
        return;
      }
      hideTyping();
      const msg = res.error || (res.log ? `${res.log.errCategory}（HTTP ${res.log.httpCode || 0}）` : 'Char 回复失败');
      showErr(msg, res.logId);
    }

    /* ===== 「＋」面板工具项：相册 / 位置 / 红包 / 礼物 / 转账 =====
       相册、位置已接真实功能：落库 + 立刻上屏，输入框内容完全不动；
       红包 / 礼物 / 转账仍是入口占位，只给轻提示。
       所有工具项点完都先 closePanel()，与微信点完回到聊天的行为一致。 */

    /* 相册：唤起系统图片选择器（原生 input[type=file][accept=image/*]），
       支持一次选多张 → 逐张压缩 → 按选择顺序一张一个气泡上屏并落库。
       图片本体存在 msg.image，content 只存「[图片]」占位。
       现有对话接口是纯文本（没有 image_url 多模态），把 base64 塞进历史
       会让 Char 读到一长串乱码，所以图片消息只发不收，不触发 Char 回复。
       想让 Char 也回一句，在 sendImageMessage 末尾调一次
       afterUserMessage(userMsg, session, '[图片]') 即可。 */
    function pickAndSendImage() {
      VP.pickImageFiles((list) => {
        if (!list.length) return;
        /* 一张一张发：压缩是异步的（画 canvas 要等 onload），
           串行能保证气泡顺序 = 用户勾选顺序，也不会一次性写 9 条并发事务。 */
        let i = 0;
        const nextOne = () => {
          if (i >= list.length || isGone()) return;
          const item = list[i++];
          VP.shrinkImage(item.dataUrl, 900, async (shrunk) => {
            await sendImageMessage(shrunk);
            if (i >= list.length) return;
            /* 连拍式间隔，像微信连发多张；定时器登记进视图生命周期，切页自动清 */
            const gap = 220;
            if (VP.viewLife) VP.viewLife.timer(view, nextOne, gap);
            else setTimeout(nextOne, gap);
          });
        };
        nextOne();
        if (list.length > 1) VP.toast(`正在发送 ${list.length} 张图片`);
      }, { multiple: true, maxCount: 9 });
    }

    async function sendImageMessage(dataUrl) {
      if (!group && VP.roleDelete.isDeleting(role.id)) return;
      errbar.style.display = 'none';
      /* 统一媒体管线：压缩 + 去重存 mediaAssets，消息里只留短引用 */
      let imgRef = dataUrl;
      if (imgRef && VP.media) { try { imgRef = await VP.media.save(imgRef); } catch (e) { /* 退回原值 */ } }
      let session, userMsg;
      const extra = { kind: 'image', image: imgRef };
      try {
        if (group) {
          session = group;
          userMsg = await VP.flow.addMessage(session, 'user', '[图片]', false, undefined, extra);
        } else {
          /* 复用两阶段的阶段一：先落库，再单独上屏，与文字消息同一条链路 */
          const prep = await VP.flow.prepareUserMessage(role.id, '[图片]', { meta: extra });
          if (!prep.ok) return;
          session = prep.session;
          userMsg = prep.userMsg;
        }
      } catch (e) {
        showErr('图片消息保存失败：' + String((e && e.message) || e), null);
        return;
      }
      appendUserBubble(userMsg);
      /* 写一条记忆占位，让 Char 之后读历史时知道用户发过图（内容本身无法解析） */
      if (!group && VP.store && VP.store.appendMemory) {
        try { await VP.store.appendMemory(role.id, '[用户发来一张图片]'); } catch (e) { /* 记忆失败不影响消息 */ }
      }
    }

    /* 位置：虚拟定位，不读系统 GPS、不申请定位权限，
       位置名称完全由用户自己填写，确认后发送位置消息并正常触发 Char 回复。 */
    function askLocation() {
      VP.alert({
        title: '发送位置',
        html: `<div class="msg-edit-tip">位置名称由你自己填写，<b>不会调用系统定位</b>；发送后对方的聊天记录里会读到这个位置名。</div>` +
          `<input id="locNameInput" class="msg-loc-input" maxlength="60" placeholder="例如：济南·泉城广场">`,
        okText: '发送',
        onOk: () => {
          const dlg = document.getElementById('dialogGeneric');
          const el = dlg && dlg.querySelector('#locNameInput');
          const name = String(el ? el.value : '').replace(/\s+/g, ' ').trim();
          if (!name) { VP.toast('位置名称不能为空', true); return; }
          sendLocationMessage(name);
        }
      });
    }

    async function sendLocationMessage(name) {
      if (!group && VP.roleDelete.isDeleting(role.id)) return;
      errbar.style.display = 'none';
      const text = `分享了位置：${name}`;
      let session, userMsg;
      const extra = { kind: 'location', location: { name } };
      try {
        if (group) {
          session = group;
          userMsg = await VP.flow.addMessage(session, 'user', text, false, undefined, extra);
        } else {
          const prep = await VP.flow.prepareUserMessage(role.id, text, { meta: extra });
          if (!prep.ok) return;
          session = prep.session;
          userMsg = prep.userMsg;
        }
      } catch (e) {
        showErr('位置消息保存失败：' + String((e && e.message) || e), null);
        return;
      }
      appendUserBubble(userMsg);
      /* 位置正文是普通文字，Char 能直接读懂，按正常消息排队回复 */
      afterUserMessage(userMsg, session, text);
    }

    /* ===== 红包 / 转账（同一套「钱款消息」） =====
       纯本地模拟：不涉及余额、不做资金扣减，状态只有「未收 / 已收」。
       用户发出 → 卡片立刻上屏 → Char 稍后收款（改库里的 status 并重绘成灰态）
       → 基于人设生成一句回应。
       Char 发出的：用户点卡片收款，只改状态，不追加 Char 回复（见模块级 tapMoney）。 */
    const MONEY_COOL_MS = 3000;
    let moneyCoolUntil = 0;

    const MONEY_CFG = {
      redpack: {
        title: '发红包', okText: '发红包', word: '红包', defaultRemark: '恭喜发财',
        tip: '本地模拟，不涉及真实金额。金额最多两位小数，备注最多 20 字，留空按「恭喜发财」。',
        text: (a, r) => `发了一个红包：${r}（¥${a}）`,
        sys: '（用户刚给你发了一个红包，你已经收下了。请按人设自然回应一句感谢或推辞后再收下的话，不要复述金额，不要长篇大论。）'
      },
      transfer: {
        title: '转账', okText: '转账', word: '转账', defaultRemark: '转账',
        tip: '本地模拟，不涉及真实金额与余额。金额最多两位小数，备注最多 20 字，留空按「转账」。',
        text: (a, r) => `转账 ¥${a}（${r}）`,
        sys: '（用户刚给你转了一笔钱，你已经收款。请按人设自然回应一句，不要复述金额，不要长篇大论。）'
      }
    };

    function askMoney(kind) {
      const cfg = MONEY_CFG[kind];
      if (!cfg) return;
      const left = moneyCoolUntil - Date.now();
      if (left > 0) {
        VP.toast(`刚发过${cfg.word}，${Math.max(1, Math.ceil(left / 1000))} 秒后再发`, true);
        return;
      }
      /* 红包走红底浮层（仿微信「塞钱进红包」），转账继续用通用表单弹窗 */
      if (kind === 'redpack') { openRedpackComposer(); return; }
      openMoneyForm(kind, '', '');
    }

    /* 发红包浮层：整块红底，大号金额在上、备注在下，底部「塞钱进红包」。
       校验失败就地提示、浮层不关，输入的金额与备注都保留。 */
    function openRedpackComposer() {
      if (typeof document === 'undefined' || !document.body) return;
      if (document.getElementById('rpSheet')) return;

      const mask = document.createElement('div');
      mask.className = 'rp-mask';
      mask.id = 'rpSheetMask';
      const sheet = document.createElement('div');
      sheet.className = 'rp-sheet';
      sheet.id = 'rpSheet';
      sheet.innerHTML =
        `<div class="rp-sheet-head">发红包</div>` +
        `<div class="rp-sheet-body">` +
        `<label class="rp-sheet-amt"><i>¥</i><input id="rpSheetAmount" type="text" inputmode="decimal" placeholder="0.00" maxlength="10"></label>` +
        `<input id="rpSheetRemark" class="rp-sheet-remark" type="text" maxlength="20" placeholder="恭喜发财">` +
        `</div>` +
        `<button type="button" class="rp-sheet-btn" id="rpSheetSend">塞钱进红包</button>` +
        `<button type="button" class="rp-sheet-cancel" id="rpSheetCancel">取消</button>`;

      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
        try { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); } catch (e) { }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };

      const amountEl = sheet.querySelector('#rpSheetAmount');
      const remarkEl = sheet.querySelector('#rpSheetRemark');
      mask.addEventListener('click', close);
      sheet.querySelector('#rpSheetCancel').addEventListener('click', close);
      document.addEventListener('keydown', onKey, true);

      sheet.querySelector('#rpSheetSend').addEventListener('click', () => {
        const parsed = parseMoneyAmount(amountEl.value);
        if (!parsed.ok) {
          VP.toast(parsed.err, true);
          try { amountEl.focus(); } catch (e) { }
          return;
        }
        const remark = String(remarkEl.value || '').replace(/\s+/g, ' ').trim().slice(0, 20);
        close();
        sendMoneyMessage('redpack', parsed.value, remark || '恭喜发财');
      });

      document.body.appendChild(mask);
      document.body.appendChild(sheet);
      try { amountEl.focus(); } catch (e) { }
    }

    /* 金额解析：容忍全角数字、中文句号 / 逗号当小数点、¥ 符号、千分位逗号、前后空格。
       统一换成半角后按「分」比较，避免 0.01 这类边界值被浮点误差判成不合格。 */
    function parseMoneyAmount(raw) {
      let s = String(raw == null ? '' : raw).trim();
      if (!s) return { ok: false, err: '请填写金额' };
      s = s.replace(/[\uFF10-\uFF19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/[。，．]/g, '.')
        .replace(/[^\d.,]/g, '')
        .replace(/,/g, '');
      const parts = s.split('.');
      if (parts.length > 2) s = parts[0] + '.' + parts.slice(1).join('');
      if (!/\d/.test(s)) return { ok: false, err: '金额只能是数字' };
      const num = Number(s);
      if (!isFinite(num)) return { ok: false, err: '金额只能是数字' };
      const cents = Math.round(num * 100);
      if (cents < 1) return { ok: false, err: '金额最小 0.01' };
      if (cents > 99999 * 100) return { ok: false, err: '单笔最多 99999' };
      return { ok: true, value: cents / 100 };
    }

    function openMoneyForm(kind, amount, remark) {
      const cfg = MONEY_CFG[kind];
      if (!cfg) return;
      VP.alert({
        title: cfg.title,
        html: `<div class="msg-edit-tip">${cfg.tip}</div>` +
          `<div class="rp-form"><span>金额</span><input id="rpAmount" class="msg-loc-input" type="text" inputmode="decimal" placeholder="0.01" value="${VP.esc(String(amount || ''))}"></div>` +
          `<div class="rp-form"><span>备注</span><input id="rpRemark" class="msg-loc-input" maxlength="20" placeholder="${cfg.defaultRemark}" value="${VP.esc(String(remark || ''))}"></div>`,
        okText: cfg.okText,
        onOk: () => {
          const dlg = document.getElementById('dialogGeneric');
          const a = dlg && dlg.querySelector('#rpAmount');
          const r = dlg && dlg.querySelector('#rpRemark');
          const rawAmount = String(a ? a.value : '');
          const remarkText = String(r ? r.value : '').replace(/\s+/g, ' ').trim().slice(0, 20);
          const parsed = parseMoneyAmount(rawAmount);
          if (!parsed.ok) {
            VP.toast(parsed.err, true);
            openMoneyForm(kind, rawAmount, remarkText);   // 校验失败：把刚填的内容带回表单
            return;
          }
          sendMoneyMessage(kind, parsed.value, remarkText || cfg.defaultRemark);
        }
      });
    }

    async function sendMoneyMessage(kind, amount, remark) {
      const cfg = MONEY_CFG[kind];
      if (!cfg) return;
      if (!group && VP.roleDelete.isDeleting(role.id)) return;
      errbar.style.display = 'none';
      const amt = Number(amount) > 0 ? Number(amount) : 0;
      /* 沙盒角色：钱款卡片照常发送，但不选择来源、不扣正式钱包、不写流水 */
      const inSandbox = !group && role && role.sandbox;
      const payer = group ? null : role;              // 群聊没有单一收款角色，对方留空
      /* 发红包/转账：提交前弹资金来源选择，校验余额 ≥ 金额；扣款失败则连气泡都不落 */
      if (amt > 0 && !inSandbox && VP.wallet && VP.wallet.pickSource) {
        let source;
        try {
          source = await VP.wallet.pickSource({
            amount: amt, type: kind === 'redpack' ? 'redpacket' : 'transfer',
            charName: payer ? payer.name : '', title: '支付' + cfg.word
          });
        } catch (e) { return; }                 // 用户取消
        try {
          await VP.wallet.spend({
            source,
            amount: amt,
            type: kind === 'redpack' ? 'redpacket' : 'transfer',
            charId: payer ? payer.id : '',
            refId: VP.uuid(),
            note: String(remark || cfg.defaultRemark)
          });
        } catch (e) {
          VP.toast(String((e && e.message) || e), true);
          return;
        }
      }
      const text = cfg.text(amount.toFixed(2), remark);
      let session, userMsg;
      const extra = { kind, amount, remark, status: 'unreceived' };
      try {
        if (group) {
          session = group;
          userMsg = await VP.flow.addMessage(session, 'user', text, false, undefined, extra);
        } else {
          const prep = await VP.flow.prepareUserMessage(role.id, text, { meta: extra });
          if (!prep.ok) return;
          session = prep.session;
          userMsg = prep.userMsg;
        }
      } catch (e) {
        showErr(cfg.word + '消息保存失败：' + String((e && e.message) || e), null);
        return;
      }
      appendUserBubble(userMsg);
      moneyCoolUntil = Date.now() + MONEY_COOL_MS;
      if (group) return;                 // 群聊：成员不自动收款

      /* Char 收款：先停半秒多再改状态，让卡片在聊天里露个面，然后是收到钱的回应 */
      enqueueAi({
        who: role,
        run: async () => {
          await new Promise(r => setTimeout(r, 700 + Math.floor(Math.random() * 900)));
          if (isGone()) return;
          await markMoneyReceived(userMsg.id, 'ai');
          const res = await VP.flow.sendMessage(role.id, text, {
            userMsg, session, role,
            /* 这一次回复带临时指令，flow 会把本轮的回复长度设置豁免（避免和结构化输出打架） */
            extraSystem: cfg.sys
          });
          if (isGone() || res.aborted) return;
          paintAiReply(res);
        },
        onError: (e) => VP.toast('收款后回复失败：' + String((e && e.message) || e), true)
      });
    }

    /* 改一条钱款消息的收款状态：写库 + emit，聊天页订阅到变更后整页重绘成灰态 */
    async function markMoneyReceived(id, who) {
      try {
        const row = await VP.db.get('chatMessages', id);
        if (!row || (row.kind !== 'redpack' && row.kind !== 'transfer') || row.status === 'received') return;
        row.status = 'received';
        row.receivedAt = VP.now();
        row.receivedBy = who || 'ai';
        await VP.db.put('chatMessages', row);
        if (VP.msgModel) VP.msgModel.emit({ type: row.kind, id: row.id, msg: row });
      } catch (e) { /* 状态写失败不影响后续回复 */ }
    }

    function askRedpack() { askMoney('redpack'); }
    function askTransfer() { askMoney('transfer'); }

    /* ===== 礼物 =====
       礼物小店浮层：默认只用内置图标，不自动调用生图 API。
       列表只在用户点「刷新」时才换一批；右上角「刷新」左边是「设置」，
       设置里可开「用生图 API 生成礼物图片」，默认关闭，开了也只是刷新时才真调接口。 */
    const GIFT_POOL = [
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
    const GIFT_SHOW = 8;        // 内置图标模式一次展示 8 个
    const GIFT_SHOW_IMG = 4;    // 生图模式一次展示 4 个（每张都真调接口，控制数量）
    let giftBatch = null;       // { items:[], withImage:bool } 会话内缓存，只有刷新才换
    let giftCustom = [];        // 用户自定义礼物，存在全局设置里
    let giftSelKey = '';

    function pickGifts(n) {
      const pool = GIFT_POOL.slice();
      const out = [];
      while (out.length < n && pool.length) {
        out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      }
      return out;
    }

    function defaultGiftBatch() {
      return { items: GIFT_POOL.slice(0, GIFT_SHOW).map(g => ({ ...g })), withImage: false };
    }

    function giftAllItems() {
      return giftBatch.items.concat(giftCustom);
    }

    function giftPriceTx(g) {
      const p = Number(g.price) > 0 ? Number(g.price) : 0;
      return p > 0 ? `¥${p.toFixed(2)}` : '未标价';
    }

    function giftTileHtml(g, isCustom) {
      const pic = g.image
        ? `<img class="gift-thumb" src="${VP.esc(g.image)}" alt="">`
        : `<span class="gift-thumb gift-thumb-emoji">${VP.esc(String(g.icon || '🎁'))}</span>`;
      const cls = 'gift-item' + (giftSelKey === g.key ? ' is-sel' : '') +
        (g.generating ? ' is-loading' : '') + (isCustom ? ' is-custom' : '');
      const del = isCustom ? `<span class="gift-del" data-del="${VP.esc(g.key)}" title="删除">×</span>` : '';
      return `<button type="button" class="${cls}" data-key="${VP.esc(g.key)}">` + del + pic +
        `<b class="gift-name">${VP.esc(String(g.name || '礼物'))}</b>` +
        `<span class="gift-price">${giftPriceTx(g)}</span></button>`;
    }

    function giftGridHtml() {
      return giftBatch.items.map(g => giftTileHtml(g, false)).join('') +
        giftCustom.map(g => giftTileHtml(g, true)).join('') +
        `<button type="button" class="gift-item gift-add" data-key="__add">` +
        `<span class="gift-thumb gift-thumb-add">＋</span>` +
        `<b class="gift-name">自定义</b><span class="gift-price">自己设定</span></button>`;
    }

    async function saveCustomGifts() {
      try {
        await VP.store.saveSettings({ customGifts: giftCustom.map(g => ({ ...g })) });
      } catch (e) {
        VP.toast('自定义礼物保存失败：' + String((e && e.message) || e), true);
      }
    }

    async function openGiftPanel() {
      if (typeof document === 'undefined' || !document.body) return;
      if (document.getElementById('giftSheet')) return;
      if (!giftBatch) giftBatch = defaultGiftBatch();   // 首次打开用固定的一批，不自动刷新
      giftSelKey = '';
      try {
        const st = await VP.store.getSettings();
        giftCustom = Array.isArray(st.customGifts) ? st.customGifts.map(g => ({ ...g })) : [];
      } catch (e) { giftCustom = []; }

      const mask = document.createElement('div');
      mask.className = 'gift-mask';
      mask.id = 'giftMask';
      const sheet = document.createElement('div');
      sheet.className = 'gift-sheet';
      sheet.id = 'giftSheet';
      sheet.innerHTML =
        `<div class="gift-head">` +
        `<span class="gift-title">礼物</span>` +
        `<div class="gift-tools">` +
        `<button type="button" class="gift-tool" id="giftRefresh">刷新</button>` +
        `<button type="button" class="gift-tool" id="giftSetting">设置</button>` +
        `</div></div>` +
        `<div class="gift-grid" id="giftGrid"></div>` +
        `<div class="gift-foot"><button type="button" class="gift-send" id="giftSend" disabled>选一份礼物</button></div>`;

      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
        try { if (sheet.parentNode) sheet.parentNode.removeChild(sheet); } catch (e) { }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };

      const grid = sheet.querySelector('#giftGrid');
      const sendBtn = sheet.querySelector('#giftSend');
      const paint = () => {
        grid.innerHTML = giftGridHtml();
        const sel = giftAllItems().find(g => g.key === giftSelKey);
        sendBtn.disabled = !sel;
        const priceTx = sel && Number(sel.price) > 0 ? ` ¥${Number(sel.price).toFixed(2)}` : '';
        sendBtn.textContent = sel ? `送出 · ${sel.name}${priceTx}` : '选一份礼物';
      };

      mask.addEventListener('click', close);
      document.addEventListener('keydown', onKey, true);
      grid.addEventListener('click', (e) => {
        /* 自定义礼物角上的删除键优先处理，避免顺带选中 */
        const del = e.target && e.target.closest ? e.target.closest('.gift-del') : null;
        if (del) {
          e.preventDefault();
          e.stopPropagation();
          const key = del.dataset ? del.dataset.del : '';
          const g = giftCustom.find(x => x.key === key);
          if (!g) return;
          /* 浮层层级高于通用对话框，提示会在浮层下面，所以这里用自绘确认层 */
          openGiftConfirm('删除自定义礼物',
            `删除「${String(g.name || '礼物')}」？删除后这份礼物不再出现在列表里。`,
            async () => {
              giftCustom = giftCustom.filter(x => x.key !== key);
              if (giftSelKey === key) giftSelKey = '';
              await saveCustomGifts();
              paint();
              VP.toast('已删除');
            });
          return;
        }
        const item = e.target && e.target.closest ? e.target.closest('.gift-item') : null;
        if (!item) return;
        const key = item.dataset ? item.dataset.key : '';
        if (key === '__add') {            // 打开自定义礼物表单，面板留在下面
          openGiftCustomForm(paint);
          return;
        }
        giftSelKey = (key === giftSelKey) ? '' : key;   // 再点一次取消选中
        paint();
      });
      sendBtn.addEventListener('click', () => {
        const sel = giftAllItems().find(g => g.key === giftSelKey);
        if (!sel) return;
        close();
        sendGiftMessage(sel);
      });
      sheet.querySelector('#giftSetting').addEventListener('click', openGiftSettings);
      sheet.querySelector('#giftRefresh').addEventListener('click', async () => {
        const btn = sheet.querySelector('#giftRefresh');
        if (btn.disabled) return;
        const settings = await VP.store.getSettings();
        const on = !!settings.giftGenImage;
        giftSelKey = '';
        giftBatch = { items: pickGifts(on ? GIFT_SHOW_IMG : GIFT_SHOW).map(g => ({ ...g })), withImage: on };
        paint();
        if (!on) return;                    // 没开生图：纯本地随机，不调任何接口
        btn.disabled = true;
        btn.textContent = '生成中';
        await genGiftImages(paint);
        if (btn.parentNode) { btn.disabled = false; btn.textContent = '刷新'; }
      });

      document.body.appendChild(mask);
      document.body.appendChild(sheet);
      paint();
    }

    /* 生图模式：逐个补图，失败或中途异常都保留内置图标，不影响送出 */
    async function genGiftImages(paint) {
      const rid = role && role.id;
      let scheme = null;
      try { scheme = rid ? await VP.store.resolveScheme(rid, 'image') : null; } catch (e) { scheme = null; }
      const batch = giftBatch;
      if (!scheme) {
        VP.toast('没有可用的生图 API 方案，已回落到内置图标', true);
        /* 回落后补满普通模式的 8 个，避免只剩生图模式的 4 个 */
        giftBatch = { items: pickGifts(GIFT_SHOW).map(g => ({ ...g })), withImage: false };
        paint();
        return;
      }
      batch.items.forEach(g => { g.generating = true; });
      paint();
      for (const g of batch.items) {
        if (giftBatch !== batch) return;   // 期间又刷新过，丢弃这一轮
        let res = null;
        try {
          res = await VP.ai.callImage({
            scheme,
            prompt: `礼物插画：${g.name}，简洁扁平风，纯白背景，居中构图，正方形`,
            aiRoleId: rid,
            aiName: (role && role.name) || ''
          });
        } catch (e) { res = null; }
        g.generating = false;
        if (res && res.ok && res.imageBase64) g.image = res.imageBase64;
        paint();
      }
    }

    /* 浮层之上的轻确认框：礼物小店、自定义表单的层级都高于通用对话框，删除确认只能自己画 */
    function openGiftConfirm(title, message, onOk) {
      if (typeof document === 'undefined' || !document.body) return;
      if (document.getElementById('giftConfirmCard')) return;
      const mask = document.createElement('div');
      mask.className = 'gift-confirm-mask';
      mask.id = 'giftConfirmMask';
      const card = document.createElement('div');
      card.className = 'gift-confirm';
      card.id = 'giftConfirmCard';
      card.innerHTML =
        `<div class="gift-confirm-head">${VP.esc(String(title || '提示'))}</div>` +
        `<div class="gift-confirm-tx">${VP.esc(String(message || ''))}</div>` +
        `<div class="gift-confirm-foot">` +
        `<button type="button" class="gift-confirm-cancel" id="giftConfirmCancel">取消</button>` +
        `<button type="button" class="gift-confirm-ok" id="giftConfirmOk">删除</button>` +
        `</div>`;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
        try { if (card.parentNode) card.parentNode.removeChild(card); } catch (e) { }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
      mask.addEventListener('click', close);
      card.querySelector('#giftConfirmCancel').addEventListener('click', close);
      card.querySelector('#giftConfirmOk').addEventListener('click', async () => {
        close();
        if (typeof onOk === 'function') await onOk();
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(mask);
      document.body.appendChild(card);
    }

    /* 自定义礼物表单：名称必填、价格可留空、图标用表情或上传图片（压缩到 240 存本地） */
    function openGiftCustomForm(after) {
      if (typeof document === 'undefined' || !document.body) return;
      if (document.getElementById('giftFormCard')) return;
      let pickedImage = null;

      const mask = document.createElement('div');
      mask.className = 'gift-form-mask';
      mask.id = 'giftFormMask';
      const card = document.createElement('div');
      card.className = 'gift-form';
      card.id = 'giftFormCard';
      card.innerHTML =
        `<div class="gift-form-head">自定义礼物</div>` +
        `<div class="gift-form-body">` +
        `<div class="gift-form-preview" id="giftFormPreview"><span>🎁</span></div>` +
        `<label class="gift-form-row"><span>名称</span><input type="text" id="giftFormName" maxlength="10" placeholder="比如 亲手做的蛋糕"></label>` +
        `<label class="gift-form-row"><span>价格</span><input type="text" inputmode="decimal" id="giftFormPrice" placeholder="留空则不标价"></label>` +
        `<label class="gift-form-row"><span>图标</span><input type="text" id="giftFormIcon" maxlength="4" placeholder="填一个表情，比如 🍰"></label>` +
        `<button type="button" class="gift-form-pick" id="giftFormPick">上传图片当图标</button>` +
        `</div>` +
        `<div class="gift-form-foot">` +
        `<button type="button" class="gift-form-cancel" id="giftFormCancel">取消</button>` +
        `<button type="button" class="gift-form-ok" id="giftFormSave">保存</button>` +
        `</div>`;

      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
        try { if (card.parentNode) card.parentNode.removeChild(card); } catch (e) { }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };

      const prev = card.querySelector('#giftFormPreview');
      const nameIn = card.querySelector('#giftFormName');
      const priceIn = card.querySelector('#giftFormPrice');
      const iconIn = card.querySelector('#giftFormIcon');

      /* 预览跟着表情输入走；上传了图片就优先显示图片 */
      const refreshPrev = () => {
        if (pickedImage) { prev.innerHTML = `<img src="${VP.esc(pickedImage)}" alt="">`; return; }
        const ic = String(iconIn.value || '').trim() || '🎁';
        prev.innerHTML = `<span>${VP.esc(ic)}</span>`;
      };
      iconIn.addEventListener('input', refreshPrev);

      card.querySelector('#giftFormPick').addEventListener('click', () => {
        VP.pickImageFile((f, dataUrl) => {
          VP.shrinkImage(dataUrl, 240, (shrunk) => {
            pickedImage = shrunk;
            refreshPrev();
            VP.toast('已选好图片');
          });
        });
      });

      /* 价格：允许留空，全角数字与中文句号都能吃下 */
      const parseGiftPrice = (raw) => {
        const s0 = String(raw || '').trim();
        if (!s0) return 0;
        let s = s0.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
          .replace(/[。，,．]/g, '.')
          .replace(/[¥￥\s]/g, '')
          .replace(/,/g, '');
        s = s.replace(/[^\d.]/g, '');
        s = s.replace(/\.{2,}/g, '.');
        if (!s || s === '.') return NaN;
        const n = Number(s);
        if (!isFinite(n) || n < 0) return NaN;
        return Math.round(n * 100) / 100;
      };

      const save = async () => {
        const name = String(nameIn.value || '').trim();
        if (!name) { VP.toast('请先填礼物名称', true); return; }
        const price = parseGiftPrice(priceIn.value);
        if (isNaN(price)) { VP.toast('价格只能是数字', true); return; }
        if (price > 99999) { VP.toast('单个礼物价格最多 ¥99999', true); return; }
        const icon = String(iconIn.value || '').trim() || '🎁';
        giftCustom.push({
          key: 'c:' + VP.uuid(),
          name: name.slice(0, 10),
          price,
          icon,
          image: pickedImage || null,
          custom: true
        });
        await saveCustomGifts();
        close();
        if (typeof after === 'function') after();
        VP.toast('已加入自定义礼物');
      };

      mask.addEventListener('click', close);
      card.querySelector('#giftFormCancel').addEventListener('click', close);
      card.querySelector('#giftFormSave').addEventListener('click', save);
      document.addEventListener('keydown', onKey, true);

      document.body.appendChild(mask);
      document.body.appendChild(card);
      refreshPrev();
      try { nameIn.focus(); } catch (e) { }
    }

    function openGiftSettings() {
      if (typeof document === 'undefined' || !document.body) return;
      if (document.getElementById('giftSetCard')) return;
      const mask = document.createElement('div');
      mask.className = 'gift-mask';
      mask.id = 'giftSetMask';
      const card = document.createElement('div');
      card.className = 'gift-set';
      card.id = 'giftSetCard';
      card.innerHTML =
        `<div class="gift-set-head">礼物设置</div>` +
        `<label class="gift-set-row">` +
        `<span class="gift-set-tx"><b>用生图 API 生成礼物图片</b><i>关闭时只用内置图标，不消耗生图额度；开启后也只在你点「刷新」时调用</i></span>` +
        `<input type="checkbox" class="gift-switch" id="giftGenSwitch">` +
        `</label>` +
        `<button type="button" class="gift-set-close" id="giftSetClose">完成</button>`;

      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKey, true);
        try { if (mask.parentNode) mask.parentNode.removeChild(mask); } catch (e) { }
        try { if (card.parentNode) card.parentNode.removeChild(card); } catch (e) { }
      };
      const onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };

      mask.addEventListener('click', close);
      card.querySelector('#giftSetClose').addEventListener('click', close);
      document.addEventListener('keydown', onKey, true);
      const sw = card.querySelector('#giftGenSwitch');
      VP.store.getSettings().then(s => { sw.checked = !!s.giftGenImage; }).catch(() => { });
      sw.addEventListener('change', async () => {
        try {
          await VP.store.saveSettings({ giftGenImage: !!sw.checked });
          VP.toast(sw.checked ? '已开启：刷新礼物时调用生图 API' : '已关闭：礼物只用内置图标');
        } catch (e) {
          VP.toast('设置保存失败：' + String((e && e.message) || e), true);
        }
      });

      document.body.appendChild(mask);
      document.body.appendChild(card);
    }

    async function sendGiftMessage(gift) {
      if (!group && VP.roleDelete.isDeleting(role.id)) return;
      errbar.style.display = 'none';
      const price = Number(gift.price) > 0 ? Number(gift.price) : 0;
      /* 沙盒角色：礼物照常发送，但不选择来源、不扣正式钱包、不写流水 */
      const inSandbox = !group && role && role.sandbox;
      const payer = group ? null : role;
      /* 付费礼物：提交前弹资金来源选择，校验余额 ≥ 价格；扣款失败则连气泡都不落 */
      if (price > 0 && !inSandbox && VP.wallet && VP.wallet.pickSource) {
        let source;
        try {
          source = await VP.wallet.pickSource({
            amount: price, type: 'gift',
            charName: payer ? payer.name : '', title: '购买礼物'
          });
        } catch (e) { return; }
        try {
          await VP.wallet.spend({
            source,
            amount: price,
            type: 'gift',
            charId: payer ? payer.id : '',
            refId: VP.uuid(),
            note: '礼物：' + String(gift.name || '礼物')
          });
        } catch (e) {
          VP.toast(String((e && e.message) || e), true);
          return;
        }
      }
      const text = price > 0 ? `送出一份礼物：${gift.name}（¥${price.toFixed(2)}）` : `送出一份礼物：${gift.name}`;
      const extra = {
        kind: 'gift',
        gift: { name: String(gift.name || '礼物'), icon: String(gift.icon || '🎁'), price, image: gift.image || null }
      };
      let session, userMsg;
      try {
        if (group) {
          session = group;
          userMsg = await VP.flow.addMessage(session, 'user', text, false, undefined, extra);
        } else {
          const prep = await VP.flow.prepareUserMessage(role.id, text, { meta: extra });
          if (!prep.ok) return;
          session = prep.session;
          userMsg = prep.userMsg;
        }
      } catch (e) {
        showErr('礼物消息保存失败：' + String((e && e.message) || e), null);
        return;
      }
      appendUserBubble(userMsg);
      /* 礼物正文是能读懂的普通文字，按正常消息排队让 Char 回应（尊重回复长度设置） */
      if (!group) afterUserMessage(userMsg, session, text);
    }

    toolGrid.querySelectorAll('.wx-tool').forEach(btn => {
      btn.onclick = () => {
        const tool = btn.dataset ? btn.dataset.tool : '';
        closePanel();            // 与微信点击面板项后回到聊天一致
        if (tool === 'album') { pickAndSendImage(); return; }
        if (tool === 'location') { askLocation(); return; }
        if (tool === 'redpacket') { askRedpack(); return; }
        if (tool === 'transfer') { askTransfer(); return; }
        if (tool === 'gift') { openGiftPanel(); return; }
        const tx = btn.querySelector('.wx-tool-tx');
        const name = String((tx && tx.textContent) || '该功能').trim();
        VP.toast(name + '功能暂未开放');
      };
    });

    /* ===== 让 Char 先说 =====
       输入框右侧、发送按钮旁：点了只让角色主动说一句，不读也不清空输入框内容
       （用户正在打的草稿原样保留）。请求在途时按钮置灰转圈、禁止重复点击；
       成功按普通 Char 消息插入（长按菜单、引用、撤回、历史读取全部沿用现有链路，
       不需要任何专用样式）；失败只轻提示并立刻恢复可用。独立 5 秒冷却防连点。 */
    const AI_SAY_COOL_MS = 5000;
    const aiSayKey = 'vp.letAiSay.' + (group ? group.id : role.id);
    let aiSayBusy = false;
    let aiSayCoolUntil = 0;
    try {
      const lastAt = Number(localStorage.getItem(aiSayKey) || 0);
      /* 冷却跨页面保留（只有 5 秒）；系统时间被往回调过时不让它无限延长 */
      if (lastAt > 0) aiSayCoolUntil = Math.min(lastAt + AI_SAY_COOL_MS, Date.now() + AI_SAY_COOL_MS);
    } catch (e) { /* 隐私模式下读不到 localStorage：退化为仅本页冷却 */ }
    if (group && aiSayBtn) aiSayBtn.hidden = true;   // 主动开口是单聊语义，群聊不提供

    function syncAiSay() {
      if (!aiSayBtn) return;
      const left = aiSayCoolUntil - Date.now();
      const cooling = !aiSayBusy && left > 0;
      aiSayBtn.classList.toggle('is-loading', aiSayBusy);
      aiSayBtn.classList.toggle('is-cool', cooling);
      aiSayBtn.disabled = aiSayBusy;
      aiSayBtn.setAttribute('aria-busy', aiSayBusy ? 'true' : 'false');
      aiSayBtn.title = aiSayBusy ? 'Char 正在组织语言…'
        : (cooling ? `刚说过话，${Math.max(1, Math.ceil(left / 1000))} 秒后可再说` : '让 Char 先说');
    }
    syncAiSay();

    function startAiSayCool() {
      aiSayCoolUntil = Date.now() + AI_SAY_COOL_MS;
      try { localStorage.setItem(aiSayKey, String(Date.now())); } catch (e) { /* 忽略 */ }
      syncAiSay();
      /* 冷却结束把按钮恢复常态（定时器挂视图生命周期，切页自动清掉） */
      const wake = () => syncAiSay();
      const wait = Math.max(0, aiSayCoolUntil - Date.now()) + 40;
      if (VP.viewLife) VP.viewLife.timer(view, wake, wait); else setTimeout(wake, wait);
    }

    function askAiToSpeak() {
      if (!aiSayBtn || group) return;
      if (aiSayBusy || VP.roleDelete.isDeleting(role.id)) return;
      const left = aiSayCoolUntil - Date.now();
      if (left > 0) {
        VP.toast(`刚说过话，${Math.max(1, Math.ceil(left / 1000))} 秒后再试`, true);
        return;
      }
      aiSayBusy = true;
      syncAiSay();
      enqueueAi({
        who: role,
        run: async () => {
          try {
            const res = await VP.flow.letAiSpeak(role.id, {});
            /* 删除角色 / 切页导致中断：静默收尾，不提示、不写消息 */
            if (isGone() || res.aborted) return;
            if (res.ok && res.aiMsg) {
              if (res.fallbackNotice) VP.toast(res.fallbackNotice, true);
              const list = (res.aiMsgs && res.aiMsgs.length) ? res.aiMsgs : [res.aiMsg];
              list.forEach(m => appendAiBubble(m, role, false));
              startAiSayCool();
            } else {
              hideTyping();
              VP.toast(res.error || 'Char 没能开口，再点一次试试', true);
            }
          } finally {
            aiSayBusy = false;
            syncAiSay();
          }
        },
        onError: (e) => VP.toast('Char 没能开口：' + String((e && e.message) || e), true)
      });
    }
    if (aiSayBtn) aiSayBtn.onclick = askAiToSpeak;

    sendBtn.onclick = doSend;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
    });
    input.addEventListener('input', () => {
      input.style.height = '36px';
      input.style.height = Math.min(96, input.scrollHeight) + 'px';
      updateSendState();
      if (!group) VP.roleState.set(role.id, 'chatDraft', input.value);
    });

    /* ← 返回：默认回「聊天」列表。
       若本页由线下邂逅「推名片 → 前往线上聊天」进入（from=offlineEncounter），
       优先退回原邂逅会话：栈里本页下面就是那场邂逅，VP.back() 会按原参数重新打开，
       进行中 / 已结束都按库中状态展示（不自动恢复进行中、不触发结束总结）。 */
    view.querySelector('[data-back]').onclick = async () => {
      if (!group && params.from === 'offlineEncounter' && params.encounterId) {
        let enc = null;
        try {
          enc = (VP.offline && VP.offline.getChat)
            ? await VP.offline.getChat(params.encounterId) : null;
        } catch (e) { enc = null; }
        if (enc) { VP.back(); return; }   // 原邂逅仍在（或已结束但记录保留）
      }
      VP.toChats();                      // encounterId 缺失 / 记录已删除：正常回列表
    };
    /* 情绪面板入口：单聊才有，群聊按约束不提供 */
    const emoBtn = view.querySelector('#emoBtn');
    if (emoBtn) emoBtn.onclick = () => { if (role && VP.emotion) VP.emotion.openPanel(role.id); };

    view.querySelector('#toProfile').onclick = () => {
      const sid = group ? group.id : (role ? role.id : '');
      VP.go('chatSetting', { chatId: sid, kind: group ? 'group' : 'single' });
    };
    view.querySelector('#errDetail').onclick = () => {
      if (errLogId) VP.go('logDetail', { logId: errLogId });
      else VP.go('logs');
    };

    /* ===== 首屏优先：渲染函数到此立即返回，不再 await 任何 Char / 网络请求 =====
       旧实现在这里 await draw() + await VP.love.inviteBind()（内含一次 Char 对话），
       而 app.js 的 show() 是「await renderFn 之后才 appendChild」，
       于是整个页面 DOM 要等 Char 回包（默认 60s 超时）才挂载 —— 这正是
       「1 个角色也从恋恋跳转白屏约 30 秒」的根因，与数据量、列表长度无关。
       现在：首屏框架 + 输入栏 + 邀请横幅同步可见，消息读取与邀请请求
       由 VP.viewLife.defer 排到挂载后的下一个宏任务后台执行。 */
    const hasInvite = !group && !!params.loveInvite && !!VP.love;
    if (hasInvite) {
      /* 名片邀请卡片：同步写在首屏里，不含任何 Char / 网络调用。
         跳转抵达通讯页就立即弹出，后续 Char 应答只更新下方结果条。 */
      const card = view.querySelector('#chatInviteCard');
      card.hidden = false;
      card.innerHTML = `
        <div class="cic-top">
          ${VP.avatarHtml(role, 'sm')}
          <div class="cic-who"><b>${VP.esc(VP.store.displayName(role))}</b><span>恋恋 · 恋爱绑定邀请名片</span></div>
          <span class="cic-tag">已发出</span>
        </div>
        <div class="cic-tx">我在恋恋里向你发出了恋爱绑定邀请，你愿意和我在一起吗？</div>
        <div class="cic-foot" id="cicFoot">邀请已送达，等 TA 自己决定…</div>`;
      const banner = view.querySelector('#loveInvBanner');
      banner.hidden = false;
      banner.className = 'love-invite-banner busy';
      banner.textContent = '邀请已发出，等 TA 回应…';
    }
    /* 名片与输入栏都不绑定 Char 生成流程：首屏即可见、即可继续操作 */
    body.innerHTML = `<div class="day" style="margin:40px 0">正在加载消息…</div>`;

    /* 挂载后任务：消息读取 → 邀请文案落库并上屏 → Char 请求排队 → Char 气泡单独追加。 */
    const afterMount = async (ctx) => {
      if (ctx.cancelled) return;
      if (VP.perf) VP.perf.time('chat.draw');
      await draw();
      if (VP.perf) VP.perf.timeEnd('chat.draw', 'chat.draw.done');
      if (ctx.cancelled || !hasInvite) return;

      const banner = view.querySelector('#loveInvBanner');
      const card = view.querySelector('#chatInviteCard');
      const cardFoot = card.querySelector('#cicFoot');

      /* ===== 阶段一：邀请文案先落库（不发起 Char），气泡立即单独上屏 ===== */
      let prep = null;
      try {
        if (VP.love.prepareInvite) prep = await VP.love.prepareInvite(role.id);
      } catch (e) {
        banner.className = 'love-invite-banner err';
        banner.textContent = String((e && e.message) || e);
        if (cardFoot) cardFoot.textContent = '邀请没有送达，可以回恋恋再发起一次';
        return;
      }
      if (ctx.cancelled) return;
      if (prep && !prep.already && prep.userMsg) appendUserBubble(prep.userMsg);

      /* ===== 阶段二：Char 请求异步排队，回包后只单独追加 Char 气泡 ===== */
      enqueueAi({
        who: role,
        typing: !(prep && prep.already),
        run: async () => {
          let r;
          if (prep) r = await VP.love.inviteBind(role.id, { prepared: prep });
          else {
            /* 旧版 love.js 缓存兜底：没有阶段一接口时走一次性邀请并补一次重绘 */
            r = await VP.love.inviteBind(role.id);
            if (!ctx.cancelled) await draw();
          }
          if (ctx.cancelled) return;
          if (r.aiMsg) appendAiBubble(r.aiMsg, role, false);  // 单独追加，不整页重绘

          if (r && r.intent === 'accept') {
            if (!r.already && prep && prep.session) {
              const sysMsg = await VP.flow.addMessage(prep.session, 'system', `已与「${VP.store.displayName(role)}」建立恋爱绑定`);
              msgIndex.set(sysMsg.id, sysMsg);
              body.appendChild(bubbleLine(null, sysMsg, false, msgCtx));
              scrollToEnd();
            }
            banner.className = 'love-invite-banner ok';
            banner.textContent = r.already
              ? '你们已经是伴侣了，正在回到恋恋…'
              : `绑定成功：TA 接受了。正在回到恋恋…`;
            if (cardFoot) cardFoot.textContent = 'TA 接受了邀请';
            const backToLove = () => {
              if (ctx.cancelled) return;
              if (VP.toLove) VP.toLove(); else VP.go('love');
            };
            if (VP.viewLife) VP.viewLife.timer(view, backToLove, 1200);
            else setTimeout(backToLove, 1200);
            return;
          }
          if (r && r.intent === 'pending') {
            /* 未明确回应：不绑定也不当拒绝，邀请留待确认 */
            banner.className = 'love-invite-banner';
            banner.textContent = 'TA 还没有明确答复，邀请保持待确认';
            if (cardFoot) cardFoot.textContent = 'TA 还没有明确答复，可以回恋恋再问一次';
            return;
          }
          const why = r && r.reason ? '：' + r.reason : '';
          banner.className = 'love-invite-banner err';
          banner.textContent = (r && r.bound)
            ? `TA 这次没有答应${why}。你们仍保持原来的绑定状态。`
            : `TA 这次没有答应${why}。稍等几分钟可以再邀请一次。`;
          if (cardFoot) cardFoot.textContent = 'TA 这次没有答应，稍后可以再邀请一次';
        },
        onError: (e) => {
          /* Char 失败：邀请消息与名片卡片都已上屏，只单独提示 Char 回复失败 */
          banner.className = 'love-invite-banner err';
          banner.textContent = String((e && e.message) || e);
          if (cardFoot) cardFoot.textContent = '没有收到 TA 的答复，可以回恋恋再发起一次';
          showErr(String((e && e.message) || e), null);
        }
      });
    };

    if (VP.viewLife) VP.viewLife.defer(view, afterMount, 'chat.afterMount');
    else afterMount({ cancelled: false }).catch(e => console.error('聊天页后台任务失败', e));
    return view;
  }
  VP.registerView('chat', renderChat);
})();
