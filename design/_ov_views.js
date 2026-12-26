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
              ? `<button class="ov-iconbtn" id="ovGSkip" type="button" aria-label="跳过">${OV_IC('x')}</button>`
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

