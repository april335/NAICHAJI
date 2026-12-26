/* ===== lovechat.js · 恋爱对话页（预览模式 / 已绑定）+ 礼物选择页 =====
   - 同一路由按 bindStatus 切换：未绑定 = 预览模式（只有聊天，顶部邀请横幅）
   - 输入框左侧「＋」下拉：礼物 / 图片 / 位置 / 打卡（礼物与打卡需已绑定）
   - 礼物页：金币校验、扣减、写送礼日志与亲密度（VP.love.sendGift）
*/
(() => {

  function bubble(who, msg, me) {
    const el = VP.h('mline' + (me ? ' me' : ''));
    const body = msg.type === 'image'
      ? `<img src="${msg.content}" alt="">`
      : VP.esc(msg.content).replace(/\n/g, '<br>');
    el.innerHTML = `
      ${VP.avatarHtml(who, 'sm')}
      <div class="bubble">${body}</div>`;
    return el;
  }

  function sysLine(text) {
    const el = VP.h('love-sysline');
    el.textContent = text;
    return el;
  }

  async function renderLoveChat(params) {
    const roleId = params && params.roleId;
    if (!roleId) { VP.toast('缺少角色参数', true); return VP.h('view', 'div'); }

    let ctx = await VP.love.loadActivePair();
    if (!ctx.profile) { VP.toast('请先创建恋恋档案', true); VP.go('loveBind'); return VP.h('view', 'div'); }

    // 进入对话即把当前配对切到该角色
    if (ctx.activeAiRoleId !== roleId) {
      try {
        await VP.love.switchPair(roleId);
        ctx = await VP.love.loadActivePair();
      } catch (e) {
        // 还没有配对记录（例如从别处直接进来）：先建预览
        try {
          await VP.love.startPreview(roleId);
          ctx = await VP.love.loadActivePair();
        } catch (e2) {
          VP.toast(String((e2 && e2.message) || e2), true);
          return VP.h('view', 'div');
        }
      }
    }

    let role = ctx.role;
    if (!role) {
      role = await VP.store.getRole(roleId);
      if (!role) { VP.toast('角色不存在', true); return VP.h('view', 'div'); }
    }

    const theme = ctx.theme || VP.love.themeDefaults(ctx.profile.id);
    const alias = theme.chatAlias || role.name;
    const meInfo = { name: ctx.profile.nickname || '我', avatar: ctx.profile.avatar || '' };
    const aiInfo = { name: alias, avatar: theme.chatAvatar || role.avatar || '' };

    let bound = !!ctx.bound;
    let session = await VP.love.ensureSession(ctx.profile.id, roleId, bound ? 'normal' : 'preview');
    let busy = false;
    let inviting = false;
    let autoBusy = false;

    const view = VP.h('view love-app love-chat');
    VP.love.applyTheme(view, theme);

    view.innerHTML = `
      <div class="nav">
        <button class="back" id="lcBack">←</button>
        <div class="title">${VP.esc(alias)}</div>
      </div>
      <div class="op-results"><div class="op-result" data-feedback-for="loveChat" hidden></div></div>
      <div class="love-banner" id="lcBanner" ${bound ? 'hidden' : ''}>
        <div class="love-banner-tx" id="lcBannerTx">预览模式 · TA 还没有接受你的绑定邀请，先聊聊天吧</div>
        <button class="btn sm primary" id="lcInvite">发起恋爱绑定邀请</button>
      </div>
      <div class="love-chat-body" id="lcBody"></div>
      <div class="errbar" id="lcErr" style="display:none"><span id="lcErrTx"></span></div>
      <div class="love-pluswrap">
        <div class="love-plusmenu" id="lcMenu" hidden>
          <button class="love-plusitem" data-act="gift">🎁 礼物<span class="lp-tip">需绑定</span></button>
          <button class="love-plusitem" data-act="image">🖼 图片</button>
          <button class="love-plusitem" data-act="loc">📍 我的位置</button>
          <button class="love-plusitem" data-act="checkin">✅ 今日打卡<span class="lp-tip">需绑定</span></button>
        </div>
      </div>
      <div class="inputbar love-inputbar">
        <button class="love-plus" id="lcPlus" aria-label="更多">＋</button>
        <button class="love-emoji-btn" id="lcEmoji" aria-label="表情">🙂</button>
        <textarea id="lcInput" rows="1" placeholder="${bound ? '和 TA 说点什么…' : '预览模式：先聊两句'}" style="flex:1"></textarea>
        <button class="wx-ico wx-ai love-ai" id="lcNudge" type="button" title="让 Char 回复" aria-label="让 Char 回复">
          <svg class="wx-ai-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M20.3 11.3c0 3.5-3.5 6.3-7.9 6.3-.9 0-1.8-.12-2.6-.34L5.3 19.3l1-3.3a5.7 5.7 0 01-2.4-4.7c0-3.5 3.5-6.3 7.9-6.3.92 0 1.81.11 2.62.32"
                  stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path>
            <path d="M18.9 2.4l.62 1.67 1.68.62-1.68.62-.62 1.67-.62-1.67-1.68-.62 1.68-.62z"
                  fill="currentColor" stroke="none"></path>
          </svg>
          <span class="wx-ai-ring" aria-hidden="true"></span>
        </button>
        <button class="send" id="lcSend">发送</button>
      </div>
      <div class="love-emoji-panel" id="lcEmojiPanel">
        <div class="love-emoji-grid" id="lcEmojiGrid"></div>
      </div>`;

    const body = view.querySelector('#lcBody');
    const input = view.querySelector('#lcInput');
    const sendBtn = view.querySelector('#lcSend');
    const nudgeBtn = view.querySelector('#lcNudge');
    const menu = view.querySelector('#lcMenu');
    const banner = view.querySelector('#lcBanner');
    const bannerTx = view.querySelector('#lcBannerTx');
    const inviteBtn = view.querySelector('#lcInvite');
    const errbar = view.querySelector('#lcErr');
    const errTx = view.querySelector('#lcErrTx');
    /* 恋恋独立表情面板：数据、开关状态都只在本视图闭包里，
       不读写线上单聊/群聊的表情数据与状态，互不联动。 */
    const emojiBtn = view.querySelector('#lcEmoji');
    const emojiPanel = view.querySelector('#lcEmojiPanel');
    const emojiGrid = view.querySelector('#lcEmojiGrid');
    const LOVE_EMOJI = [
      '😀', '😄', '😁', '🤣', '😊', '🥰', '😍', '😘',
      '😜', '🤪', '😳', '🥺', '😢', '😭', '😤', '😡',
      '🥱', '😴', '🤔', '🙄', '😅', '😉', '🤗', '🤭',
      '😏', '😌', '😔', '😞', '😣', '😮', '😱', '🤯',
      '🎁', '🌸', '💗', '💔', '✨', '🌙', '☀️', '🍰',
      '☕', '👍', '👏', '🙏', '💪', '🫶', '🐱', '🌷'
    ];
    let emojiOpen = false;
    emojiGrid.innerHTML = LOVE_EMOJI
      .map(ch => `<button type="button" class="love-emoji-item">${ch}</button>`)
      .join('');

    function insertEmoji(ch) {
      const v = input.value;
      const start = input.selectionStart == null ? v.length : input.selectionStart;
      const end = input.selectionEnd == null ? v.length : input.selectionEnd;
      input.value = v.slice(0, start) + ch + v.slice(end);
      const pos = start + ch.length;
      try { input.setSelectionRange(pos, pos); } catch (e) { /* 忽略 */ }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }

    function setEmojiOpen(open) {
      emojiOpen = !!open;
      emojiPanel.classList.toggle('is-open', emojiOpen);
      emojiBtn.classList.toggle('is-on', emojiOpen);
      if (emojiOpen) {
        menu.hidden = true;
        /* 面板高度过渡结束后再贴到底部，避免收缩过程中停在中间 */
        setTimeout(() => { body.scrollTop = body.scrollHeight; }, 220);
      }
    }

    function showErr(msg) {
      errTx.textContent = msg || '发送失败';
      errbar.style.display = 'flex';
    }
    function hideErr() { errbar.style.display = 'none'; }

    async function draw() {
      const msgs = await VP.love.listMessages(session.id);
      body.innerHTML = '';
      if (!msgs.length) {
        body.innerHTML = `<div class="love-chat-empty">${bound
          ? '你们已经绑定，说点什么开始今天吧'
          : '这是预览对话：TA 还没有接受邀请，但你可以先聊'}</div>`;
        return;
      }
      let lastDay = '';
      msgs.forEach(m => {
        const day = VP.fmtDate(new Date(m.createdAt || Date.now()));
        if (day !== lastDay) {
          const d = VP.h('day');
          d.textContent = VP.fmtTime(m.createdAt);
          body.appendChild(d);
          lastDay = day;
        }
        if (m.type === 'system') body.appendChild(sysLine(m.content));
        else body.appendChild(bubble(m.senderType === 'user' ? meInfo : aiInfo, m, m.senderType === 'user'));
      });
      body.scrollTop = body.scrollHeight;
    }

    async function afterInviteAccepted() {
      bound = true;
      banner.hidden = true;
      session = await VP.love.ensureSession(ctx.profile.id, roleId, 'normal');
      await draw();
      input.placeholder = '和 TA 说点什么…';
    }

    /* Char 在对话里提出解绑：必须由用户确认才执行（unbindBy = 'ai' 会记进长期记忆） */
    function showUnbindRequest(reason) {
      const box = VP.h('love-unbindreq');
      box.innerHTML = `
        <div class="lu-tt">TA 提出了解除恋爱绑定</div>
        <div class="lu-sub">${VP.esc(reason || 'TA 不想再继续这段关系了')}</div>
        <div class="lu-btns">
          <button class="btn sm danger" id="luYes">同意解除</button>
          <button class="btn sm" id="luNo">再想想</button>
        </div>`;
      body.appendChild(box);
      body.scrollTop = body.scrollHeight;

      box.querySelector('#luNo').onclick = () => {
        box.remove();
        VP.feedback('loveChat', '解绑请求', '已婉拒 · 这段关系继续保留');
      };

      box.querySelector('#luYes').onclick = async () => {
        const yes = box.querySelector('#luYes');
        yes.disabled = true;
        VP.feedback('loveChat', '解绑', '正在解除…', 'busy');
        try {
          await VP.love.unbind('ai', reason || '', roleId);
          box.remove();
          bound = false;
          banner.hidden = false;
          bannerTx.textContent = '已解除绑定 · 现在是预览模式，你随时可以再邀请一次';
          session = await VP.love.ensureSession(ctx.profile.id, roleId, 'preview');
          await draw();
          await VP.love.addMessage(session, 'system', 'system',
            '你同意了 TA 的解绑请求：聊天与养成数据已清空，TA 的长期记忆保留');
          await draw();
          input.placeholder = '预览模式：先聊两句';
          VP.feedback('loveChat', '解绑', '成功 · 已解除绑定（TA 提出），记忆已保留');
        } catch (e) {
          yes.disabled = false;
          VP.feedback('loveChat', '解绑', '失败 · ' + String((e && e.message) || e), 'err');
        }
      };
    }

    /* ---------- 发送文字 ---------- */
    async function doSend() {
      const text = input.value.trim();
      if (!text || busy) return;
      busy = true;
      sendBtn.disabled = true;
      input.value = '';
      input.style.height = '36px';
      hideErr();

      const userEl = bubble(meInfo, { type: 'text', content: text }, true);
      body.appendChild(userEl);
      body.scrollTop = body.scrollHeight;

      const typing = VP.h('mline');
      typing.innerHTML = `${VP.avatarHtml(aiInfo, 'sm')}<div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
      body.appendChild(typing);
      body.scrollTop = body.scrollHeight;

      try {
        const res = await VP.love.sendChat(text);
        typing.remove();
        if (res.ok && res.aiMsg) {
          body.appendChild(bubble(aiInfo, res.aiMsg, false));
          body.scrollTop = body.scrollHeight;
          VP.feedback('loveChat', '对话', `成功 · TA 回复了（${VP.esc(alias)}）`);
          if (res.unbindRequest && bound) showUnbindRequest(res.unbindReason);
          // 是否自动更新状态由用户在「我的-功能设置」里定（开关 + 频率），
          // 这里只管在回复结束后问一次，具体由 refreshAiStatus 判断该不该更新
          if (bound && !autoBusy) {
            autoBusy = true;
            VP.love.refreshAiStatus({ triggerType: 'aiAuto' })
              .catch(() => { })
              .then(() => { autoBusy = false; });
          }
        } else {
          showErr(res.error || '发送失败');
          VP.feedback('loveChat', '对话', '失败 · ' + (res.error || '未知错误'), 'err');
        }
      } catch (e) {
        typing.remove();
        showErr(String((e && e.message) || e));
        VP.feedback('loveChat', '对话', '失败 · ' + String((e && e.message) || e), 'err');
      }
      busy = false;
      sendBtn.disabled = false;
    }

    /* ---------- 图片消息 + Char 回应 ---------- */
    async function sendImage(dataUrl) {
      try {
        await VP.love.addMessage(session, 'user', 'image', dataUrl);
        body.appendChild(bubble(meInfo, { type: 'image', content: dataUrl }, true));
        body.scrollTop = body.scrollHeight;
        await replyTo('[对方发来一张图片]');
      } catch (e) {
        VP.feedback('loveChat', '图片', '失败 · ' + String((e && e.message) || e), 'err');
      }
    }

    /* 让 Char 针对一条“隐含消息”回应：用于图片/位置这类非文本消息 */
    async function replyTo(hint) {
      const scheme = await VP.store.resolveScheme(roleId, 'chat');
      if (!scheme) { showErr('没有可用的对话 API，请先到「API 配置」添加并设为默认'); return; }
      const typing = VP.h('mline');
      typing.innerHTML = `${VP.avatarHtml(aiInfo, 'sm')}<div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
      body.appendChild(typing);
      body.scrollTop = body.scrollHeight;
      try {
        const context = await VP.love.buildAiContext({ scene: 'chat' });
        const history = await VP.love.listMessages(session.id, 10);
        const messages = [{ role: 'system', content: context }];
        history.forEach(m => {
          if (m.type === 'text' || m.type === 'gift') {
            messages.push({ role: m.senderType === 'user' ? 'user' : 'assistant', content: m.content });
          }
        });
        messages.push({ role: 'user', content: hint });
        const res = await VP.ai.callChat({ scheme, messages, aiRoleId: roleId, aiName: alias });
        typing.remove();
        if (res && res.ok && String(res.content || '').trim()) {
          const msg = await VP.love.addMessage(session, 'ai', 'text', String(res.content).trim());
          body.appendChild(bubble(aiInfo, msg, false));
          body.scrollTop = body.scrollHeight;
        } else {
          showErr((res && res.log && (res.log.errCategory || res.log.errText)) || 'Char 没有回复');
        }
      } catch (e) {
        typing.remove();
        showErr(String((e && e.message) || e));
      }
    }

    /* ---------- 位置 ---------- */
    function sendLocation() {
      if (!navigator.geolocation) { VP.toast('当前环境不支持定位', true); return; }
      VP.toast('正在获取位置…');
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude.toFixed(4);
          const lng = pos.coords.longitude.toFixed(4);
          const text = `📍 我的位置：${lat}, ${lng}`;
          try {
            await VP.love.addMessage(session, 'user', 'text', text);
            body.appendChild(bubble(meInfo, { type: 'text', content: text }, true));
            body.scrollTop = body.scrollHeight;
            await replyTo(text);
          } catch (e) { VP.toast(String((e && e.message) || e), true); }
        },
        (err) => {
          const map = { 1: '定位权限被拒绝', 2: '无法获取位置', 3: '定位超时' };
          VP.toast(map[err && err.code] || '获取位置失败', true);
        },
        { timeout: 8000, maximumAge: 60000 }
      );
    }

    /* ---------- 事件绑定 ---------- */
    view.querySelector('#lcBack').onclick = () => VP.go('love');

    async function doInvite() {
      if (inviting) return;
      if (bound) { VP.toast('已经是伴侣了'); return; }
      inviting = true;
      inviteBtn.disabled = true;
      inviteBtn.textContent = '正在等 TA 回应…';
      hideErr();
      VP.feedback('loveChat', '绑定邀请', '正在把邀请发给 TA…', 'busy');
      try {
        const r = await VP.love.inviteBind(roleId);
        if (r.bound) {
          await afterInviteAccepted();
          body.scrollTop = body.scrollHeight;
          VP.feedback('loveChat', '绑定邀请', '成功 · ' + (r.reply || 'TA 接受了你的邀请'));
        } else if (r.intent === 'pending' || r.pending) {
          /* 未明确回应：保持待确认，不绑也不记拒绝 */
          bannerTx.textContent = '预览模式 · TA 还没有明确答复，邀请保持待确认';
          VP.feedback('loveChat', '绑定邀请',
            '待确认 · ' + (r.reply ? '「' + r.reply + '」' : 'TA 没有正面回应') + '，过一会儿可以再问一次');
        } else {
          bannerTx.textContent = '预览模式 · TA 这次没有答应：' + (r.reason || '再想想');
          VP.feedback('loveChat', '绑定邀请',
            '被拒绝 · ' + (r.reply ? '「' + r.reply + '」' : '') + (r.reason ? ' 理由：' + r.reason : '') + '（稍等几分钟可以再邀请）', 'err');
        }
      } catch (e) {
        VP.feedback('loveChat', '绑定邀请', '未送达 · ' + String((e && e.message) || e), 'err');
        showErr(String((e && e.message) || e));
      }
      inviting = false;
      inviteBtn.disabled = false;
      inviteBtn.textContent = '发起恋爱绑定邀请';
    }
    inviteBtn.onclick = doInvite;

    const plusBtn = view.querySelector('#lcPlus');
    plusBtn.onclick = (e) => {
      e.stopPropagation();
      setEmojiOpen(false);
      menu.hidden = !menu.hidden;
    };
    // 点空白处收起下拉/表情面板（登记进视图生命周期：离开恋恋页时自动移除监听）
    const closeMenu = () => {
      if (!menu.hidden) menu.hidden = true;
      if (emojiOpen) setEmojiOpen(false);
    };
    if (VP.viewLife) VP.viewLife.on(view, view, 'click', closeMenu);
    else view.addEventListener('click', closeMenu);
    menu.onclick = (e) => e.stopPropagation();

    /* 表情按钮：独立开关，只控制本页悬浮面板 */
    emojiBtn.onclick = (e) => {
      e.stopPropagation();
      setEmojiOpen(!emojiOpen);
    };
    emojiPanel.onclick = (e) => e.stopPropagation();
    emojiGrid.onclick = (e) => {
      const item = e.target.closest('.love-emoji-item');
      if (item) insertEmoji(item.textContent);
    };

    menu.querySelectorAll('.love-plusitem').forEach(item => {
      item.onclick = async () => {
        const act = item.dataset.act;
        menu.hidden = true;
        if (act === 'gift') {
          if (!bound) { VP.toast('对方接受邀请后才能送礼物', true); return; }
          VP.go('loveGift', { roleId });
        } else if (act === 'image') {
          VP.pickImageFile((f, dataUrl) => {
            VP.shrinkImage(dataUrl, 720, (shrunk) => sendImage(shrunk));
          });
        } else if (act === 'loc') {
          sendLocation();
        } else if (act === 'checkin') {
          if (!bound) { VP.toast('对方接受邀请后才能打卡', true); return; }
          try {
            const r = await VP.love.doCheckIn();
            body.appendChild(sysLine(`你完成了今日打卡：连续 ${r.continuous} 天，金币 +${r.addedCoin}`));
            body.scrollTop = body.scrollHeight;
            VP.feedback('loveChat', '今日打卡', `成功 · 连续 ${r.continuous} 天，金币余额 ${r.balance}`);
          } catch (e) {
            VP.feedback('loveChat', '今日打卡', '失败 · ' + String((e && e.message) || e), 'err');
          }
        }
      };
    });

    /* ---------- 让TA回复：不新增用户消息，仅基于当前上下文手动唤起一次 AI 应答 ---------- */
    async function doNudge() {
      if (busy) { VP.toast('正在生成中，请稍候'); return; }
      hideErr();
      busy = true;
      nudgeBtn.disabled = true;
      sendBtn.disabled = true;
      const typing = VP.h('mline');
      typing.innerHTML = `${VP.avatarHtml(aiInfo, 'sm')}<div class="bubble"><div class="typing"><i></i><i></i><i></i></div></div>`;
      body.appendChild(typing);
      body.scrollTop = body.scrollHeight;
      try {
        const r = await VP.love.replyOnce();
        typing.remove();
        if (r && r.ok && r.aiMsg) {
          body.appendChild(bubble(aiInfo, r.aiMsg, false));
          body.scrollTop = body.scrollHeight;
          VP.feedback('loveChat', '让TA回复', '成功');
          if (r.unbindRequest && bound) showUnbindRequest(r.unbindReason);
        } else {
          showErr('Char 没有回复');
        }
      } catch (e) {
        typing.remove();
        showErr(String((e && e.message) || e));
      }
      busy = false;
      nudgeBtn.disabled = false;
      sendBtn.disabled = false;
    }

    sendBtn.onclick = doSend;
    nudgeBtn.onclick = doNudge;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); }
    });
    input.addEventListener('input', () => {
      input.style.height = '36px';
      input.style.height = Math.min(96, input.scrollHeight) + 'px';
    });

    await draw();
    return view;
  }

  /* ============================================================
     礼物选择页
     ============================================================ */
  async function renderLoveGift(params) {
    const roleId = params && params.roleId;
    const ctx = await VP.love.loadActivePair();
    const view = VP.h('view love-app');
    VP.love.applyTheme(view, ctx.theme);

    if (!ctx.bound) {
      view.innerHTML = `
        <div class="nav"><button class="back" id="giftBack">←</button><div class="title">送礼物</div></div>
        <div class="body">
          <div class="love-empty">
            <div class="love-empty-tt">还不能送礼物</div>
            <div class="love-empty-tx">对方接受恋爱绑定邀请后，才会解锁礼物与金币。</div>
          </div>
        </div>`;
      view.querySelector('#giftBack').onclick = () => VP.back();
      return view;
    }

    const balance = Number(ctx.coin && ctx.coin.balance) || 0;

    view.innerHTML = `
      <div class="nav"><button class="back" id="giftBack">←</button><div class="title">送礼物</div></div>
      <div class="body">
        <div class="op-results"><div class="op-result" data-feedback-for="loveGift" hidden></div></div>
        <div class="love-coin-hero" style="padding:16px">
          <div class="love-coin-num" style="font-size:22px">🪙 ${balance}</div>
          <div class="love-coin-sub">我的金币余额</div>
        </div>
        <div class="love-gift-grid">
          ${VP.love.GIFTS.map(g => `
            <button class="love-gift ${balance < g.price ? 'off' : ''}" data-gid="${g.id}" ${balance < g.price ? 'disabled' : ''}>
              <span class="love-gift-emoji">${g.emoji}</span>
              <span class="love-gift-name">${VP.esc(g.name)}</span>
              <span class="love-gift-price">🪙 ${g.price}</span>
              <span class="love-gift-int">亲密度 +${g.intimacy}</span>
            </button>`).join('')}
        </div>
        <div class="note">${balance <= 0
          ? '还没有金币：回首页完成每日打卡即可获得金币。'
          : '金币不足的礼物会置灰，去首页打卡或完成每日任务可以继续赚金币。'}</div>
      </div>`;

    view.querySelector('#giftBack').onclick = () => VP.back();

    view.querySelectorAll('.love-gift').forEach(btn => {
      btn.onclick = () => {
        const g = VP.love.GIFTS.find(x => x.id === btn.dataset.gid);
        if (!g) return;
        VP.confirm('送出礼物', `确认送出「${g.emoji} ${VP.esc(g.name)}」？将花费 <b>${g.price}</b> 金币，亲密度 +${g.intimacy}。`, async () => {
          VP.feedback('loveGift', '送礼物', '正在送出…', 'busy');
          try {
            const r = await VP.love.sendGift(g.id);
            // 礼物气泡已在 sendGift 里写库，这里再让 Char 针对礼物回一句剧情台词
            let reply = null;
            try { reply = await VP.love.giftReply(r.gift.name); } catch (e2) { reply = null; }
            VP.feedback('loveGift', '送礼物',
              `成功 · 已送出「${r.gift.name}」，剩余金币 ${r.balance}` + (reply ? '，TA 回应了' : ''));
            /* 离开恋恋对话页时由 viewLife 自动清掉这个延迟返回，
               不会在跳到通讯页之后还挂着回调抢主线程。 */
            if (VP.viewLife) VP.viewLife.timer(view, () => VP.back(), 600);
            else setTimeout(() => { VP.back(); }, 600);
          } catch (e) {
            VP.feedback('loveGift', '送礼物', '失败 · ' + String((e && e.message) || e), 'err');
          }
        });
      };
    });

    return view;
  }

  VP.registerView('loveChat', renderLoveChat);
  VP.registerView('loveGift', renderLoveGift);
})();
