/* ===== beauty.js（视图）· 美化 App =====
   页面结构（三个视图，全部在 VP._views 里注册）：
     beauty        入口页：两个可点的横框（主题美化 / 开屏）+ 恢复全部默认
     beautyTheme   主题美化：预设主题 · 个性化 · 自定义 CSS（点击即刻生效）
     beautySplash  开屏：开屏动画 / 开屏内容 / 开屏背景（线分割）+ 底部保存按钮
   开屏页是「草稿式」：所有控件只改内存里的 draft，只有点「保存设置」才写
   settings.beautyConfig.splash —— 也就是「只有按保存按钮才能保存设置」这条规则由页面结构保证，
   而不是靠每个控件自觉。离开时若有未保存改动会先确认。
   核心注入逻辑仍在 js/beauty.js（VP.beauty），这里只负责页面与交互。 */
(() => {

  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.4 4.4L19 7.4"/></svg>';
  const CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const ICON_THEME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.4c4.8 0 8.6 3.5 8.6 7.8 0 2.7-2 4-4 4h-1.7c-1 0-1.8.8-1.8 1.8 0 .5.2.9.4 1.3.2.3.3.7.3 1 0 .9-.8 1.4-1.8 1.4-4.8 0-8.6-3.5-8.6-8.6S7.2 3.4 12 3.4z"/><circle cx="9.2" cy="8.5" r=".95"/><circle cx="14.8" cy="8.5" r=".95"/><circle cx="8.3" cy="12.8" r=".95"/></svg>';
  const ICON_SPLASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M12 8.2v7.6M8.2 12h7.6"/></svg>';
  const ICON_APPBEAUTY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="7.2" height="7.2" rx="1.8"/><rect x="13.4" y="3.4" width="7.2" height="7.2" rx="1.8"/><rect x="3.4" y="13.4" width="7.2" height="7.2" rx="1.8"/><path d="M16.9 13.6v6.6M13.6 16.9h6.6"/></svg>';

  const fmtS = (ms) => (Math.round(Number(ms) || 0) / 1000).toFixed(1) + 's';

  /* ---------- 入口页：两个横框 ---------- */
  async function renderBeauty() {
    const s = await VP.store.getSettings();
    const cfg = s.beautyConfig;
    const cc = cfg.customCss;
    const sp = cfg.splash;
    const themeState = VP.beauty.presetName(cfg.preset) + (cc.enabled ? ' · 自定义 CSS 已启用' : '');
    const spState = sp.enabled
      ? '已开启 · 合计 ' + fmtS((sp.duration || 0) + (sp.hold || 0)) + ' · ' + VP.beauty.logoTypeName(sp.logoType)
      : '已关闭 · 启动直接进桌面';
    /* 应用美化状态：有多少个应用已经脱离全局主题（独立风格 / 自定义） */
    const indep = (VP.appbeauty && VP.appbeauty.countIndependent) ? VP.appbeauty.countIndependent() : 0;
    const appState = indep ? ('已独立 ' + indep + ' 个应用') : ('全部跟随主题 · ' + VP.appRegistry.KEYS.length + ' 个应用');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">美化</div></div>
      <div class="body">
        <div class="bm-entry" id="enTheme">
          <div class="ic">${ICON_THEME}</div>
          <div class="tx"><b>主题美化</b><span>预设主题 · 个性化 · 自定义 CSS</span><em>${VP.esc(themeState)}</em></div>
          <div class="chev">${CHEV_SVG}</div>
        </div>
        <div class="bm-entry" id="enSplash">
          <div class="ic">${ICON_SPLASH}</div>
          <div class="tx"><b>开屏</b><span>开屏动画 · 开屏内容 · 开屏背景</span><em>${VP.esc(spState)}</em></div>
          <div class="chev">${CHEV_SVG}</div>
        </div>
        <div class="bm-entry" id="enApps">
          <div class="ic">${ICON_APPBEAUTY}</div>
          <div class="tx"><b>应用美化</b><span>单个应用独立配色 · 默认风格 · 自定义 CSS</span><em>${VP.esc(appState)}</em></div>
          <div class="chev">${CHEV_SVG}</div>
        </div>

        <div class="bm-foot"><button class="btn" id="resetAll">恢复全部默认</button></div>
      </div>`;

    view.querySelector('#enTheme').onclick = () => VP.go('beautyTheme');
    view.querySelector('#enSplash').onclick = () => VP.go('beautySplash');
    view.querySelector('#enApps').onclick = () => VP.go('beautyApps');

    view.querySelector('#resetAll').onclick = () => {
      VP.confirmDanger('恢复全部默认', '将重置为「默认微信白」，清空自定义 CSS，把所有应用恢复为「跟随全局主题」，并把开屏动画恢复为默认（绵绵机图标 · 缩放淡入 · 入场 0.3 秒 + 停留 2.7 秒 · 标题「绵绵机」）。', async () => {
        await VP.beauty.resetAll();
        if (VP.appbeauty) await VP.appbeauty.resetAll();
        const st = document.getElementById('vp-beauty-preview-style');
        if (st) st.textContent = '';
        VP.toast('已恢复全部默认');
        VP.rerender();
      });
    };

    return view;
  }
  VP.registerView('beauty', renderBeauty);

  /* ---------- 主题美化：预设主题 / 个性化 / 自定义 CSS ---------- */
  async function renderBeautyTheme() {
    const s = await VP.store.getSettings();
    const cfg = s.beautyConfig;
    const cur = cfg.preset;
    const cc = cfg.customCss;
    /* 个性化分区的当前状态：壁纸类型、列数、皮肤数与启用中的那套 */
    const dc = s.desktopConfig || {};
    const skins = await VP.store.listSkins();
    const activeSkin = skins.find(x => x.isActive);
    const wallDesc = (dc.wallpaper && dc.wallpaper.type === 'image') ? '自定义图片' : '预设渐变';
    /* 时钟分区状态：总开关 + 当前形态 */
    const ck = s.clockConfig || {};
    const ckSize = (VP.clock && VP.clock.SIZE_NAMES[ck.widgetSize]) || '中号';
    const clockDesc = (ck.widgetEnable === false) ? '已隐藏' : ('已显示 · ' + ckSize);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">主题美化</div></div>
      <div class="body">
        <div class="bm-sec">预设主题<span class="bm-hint">点击即刻生效</span></div>
        <div class="bt-list" id="btList">
          ${VP.beauty.PRESETS.map(p => `
            <div class="bt-card ${cur === p.key ? 'is-on' : ''}" data-key="${p.key}">
              <div class="bt-strip">${p.sw.map(c => `<i style="background:${c}"></i>`).join('')}</div>
              <div class="bt-main"><b>${VP.esc(p.name)}</b><span>${VP.esc(p.desc)}</span></div>
              <div class="bt-mark">${CHECK_SVG}</div>
            </div>`).join('')}
        </div>

        <div class="bm-sec">个性化<span class="bm-hint">壁纸 · 图标 · 布局 · 时钟 · 皮肤</span></div>
        <div class="bm-group">
          <div class="bm-row is-link" id="bzWall"><div class="t">桌面壁纸</div><div class="v"><span>${VP.esc(wallDesc)}</span>${CHEV_SVG}</div></div>
          <div class="bm-row is-link" id="bzIcons"><div class="t">图标与名称</div><div class="v"><span>${(VP.personalizeUI ? VP.personalizeUI.APP_KEYS.length : 10)} 个应用</span>${CHEV_SVG}</div></div>
          <div class="bm-row is-link" id="bzLayout"><div class="t">桌面布局</div><div class="v"><span>${Number(dc.cols) || 4} 列</span>${CHEV_SVG}</div></div>
          <div class="bm-row is-link" id="bzClock"><div class="t">桌面时钟</div><div class="v"><span>${clockDesc}</span>${CHEV_SVG}</div></div>
          <div class="bm-row is-link" id="bzSkins"><div class="t">皮肤库</div><div class="v"><span>${skins.length ? skins.length + ' 套' + (activeSkin ? ' · ' + VP.esc(activeSkin.skinName) : ' · 未启用') : '未创建皮肤'}</span>${CHEV_SVG}</div></div>
        </div>

        <div class="bm-sec">自定义 CSS<span class="bm-hint" id="cssState">${cc.enabled ? '已启用' : '未启用'}</span></div>
        <div class="bm-code">
          <div class="code">
            <div class="bar"><span>custom.css</span><span style="margin-left:auto" id="cssInfo"></span></div>
            <textarea id="cssInp" spellcheck="false" placeholder="/* 在这里编写 CSS 代码 */&#10;.mline.me .bubble{&#10;  background:#dcefff;&#10;}"></textarea>
          </div>
        </div>
        <div class="bm-acts">
          <button class="btn" id="prevBtn">预览</button>
          <button class="btn primary" id="applyCss">启用自定义 CSS</button>
        </div>
        <div class="bm-prev">
          <div class="cap"><span>预览面板</span><span>仅此处生效，不改全局</span></div>
          <div class="demo">
            <div id="beautyPreview">
              <div class="pr-nav">‹ 林晚</div>
              <div class="chat-body pr-body">
                <div class="mline"><span class="pr-av"></span><div class="bubble">今天电台里放了首老歌</div></div>
                <div class="mline me"><span class="pr-av" style="background:#8fa3b8"></span><div class="bubble">哪首？</div></div>
              </div>
            </div>
          </div>
        </div>
        <div class="bm-clear"><button class="btn" id="clearCss">清除自定义 CSS</button></div>
      </div>`;

    const ta = view.querySelector('#cssInp');
    const info = view.querySelector('#cssInfo');
    const stateEl = view.querySelector('#cssState');
    ta.value = cc.code || '';

    /* ---------- 语法提示（复用 flow.validateCss，与个性化页同一套规则） ---------- */
    function checkSyntax() {
      const text = ta.value;
      if (!text.trim()) { info.textContent = ''; info.style.color = ''; return { ok: true, empty: true }; }
      const errors = VP.flow.validateCss(text);
      if (errors.length) {
        info.textContent = errors[0];
        info.style.color = '#b3261e';
        return { ok: false, msg: errors[0] };
      }
      info.textContent = '语法通过';
      info.style.color = '#0d8a49';
      return { ok: true };
    }
    ta.oninput = checkSyntax;
    checkSyntax();

    /* ---------- 预设主题 ---------- */
    view.querySelectorAll('.bt-card').forEach(el => {
      el.onclick = async () => {
        const key = el.dataset.key;
        if (key === cur && !cc.enabled) return;
        await VP.beauty.setPreset(key);
        VP.toast('已切换到「' + VP.beauty.presetName(key) + '」');
        VP.rerender();
      };
    });

    /* ---------- 个性化 ----------
       复用个性化设置页导出的同一批动作（VP.personalizeUI），
       美化页只是换个入口，逻辑只有一份，两处不会跑偏。 */
    const PUI = VP.personalizeUI;
    const bindPUI = (sel, run) => {
      const el = view.querySelector(sel);
      if (!el) return;
      el.onclick = () => {
        if (!PUI) { VP.toast('个性化模块未加载', true); return; }
        run(PUI);
      };
    };
    bindPUI('#bzWall', p => p.openWallpaper(dc));
    bindPUI('#bzIcons', p => p.openIcons(dc));
    bindPUI('#bzLayout', p => p.openLayout(dc));
    /* 时钟不走 personalizeUI（它有自己的设置页），直接进 clockStyle */
    const clockRow = view.querySelector('#bzClock');
    if (clockRow) clockRow.onclick = () => VP.go('clockStyle');
    bindPUI('#bzSkins', p => p.openSkins());

    /* ---------- 自定义 CSS ---------- */
    view.querySelector('#prevBtn').onclick = () => {
      /* 隔离预览：同一份 CSS 只把作用域改写到预览容器，正式界面完全不动 */
      let st = document.getElementById('vp-beauty-preview-style');
      if (!st) {
        st = document.createElement('style');
        st.id = 'vp-beauty-preview-style';
        document.head.appendChild(st);
      }
      st.textContent = ta.value.trim() ? VP.flow.prefixCss(ta.value, '#beautyPreview') : '';
      VP.toast(ta.value.trim() ? '已应用到预览面板（全局未改变）' : '没有可预览的 CSS');
    };

    view.querySelector('#applyCss').onclick = async () => {
      const chk = checkSyntax();
      if (!chk.ok) { VP.toast('语法未通过：' + chk.msg, true); return; }
      if (chk.empty) { VP.toast('先写一点 CSS 再启用', true); return; }
      await VP.beauty.setCustomCss(ta.value, true);
      stateEl.textContent = '已启用';
      VP.toast('自定义 CSS 已启用（优先级高于预设）');
    };

    view.querySelector('#clearCss').onclick = async () => {
      await VP.beauty.clearCustomCss();
      const st = document.getElementById('vp-beauty-preview-style');
      if (st) st.textContent = '';
      ta.value = '';
      info.textContent = '';
      stateEl.textContent = '未启用';
      VP.toast('已清除，界面回到当前预设主题');
      VP.rerender();
    };

    return view;
  }
  VP.registerView('beautyTheme', renderBeautyTheme);

  /* ---------- 开屏：草稿 + 保存 ----------
     三个分区（开屏动画 / 开屏内容 / 开屏背景）用 .bm-div 细线分割；
     任何控件都只改 draft，点底部「保存设置」才 VP.beauty.setSplash(draft) 落库，
     store 的 normalizeBeauty 负责白名单校验与数值限幅（时长 100~3000 / 停留 0~3000 / 图标 56~120）。 */
  async function renderBeautySplash() {
    const s = await VP.store.getSettings();
    let sp = { ...s.beautyConfig.splash };     // 草稿：只在内存里改
    let dirty = false;

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">开屏</div></div>
      <div class="body has-bar">
        <div class="bm-sec">开屏动画<span class="bm-hint" id="spState">${sp.enabled ? '已启用' : '已关闭'}</span></div>
        <div class="bm-group">
          <div class="bm-row"><div class="t">启用开屏动画</div><button class="switch ${sp.enabled ? 'on' : ''}" id="spSw" aria-label="启用开屏动画"></button></div>
          <div class="bm-row is-link" id="spTypeRow"><div class="t">入场动画</div><div class="v"><span id="spTypeName">${VP.esc(VP.beauty.splashTypeName(sp.type))}</span>${CHEV_SVG}</div></div>
          <div class="bm-slide">
            <div class="lab"><span>入场时长</span><b id="spDur">${fmtS(sp.duration)}</b></div>
            <input type="range" class="bm-range" id="spRange" min="${VP.beauty.SPLASH_MIN}" max="${VP.beauty.SPLASH_MAX}" step="100" value="${sp.duration}">
          </div>
          <div class="bm-slide">
            <div class="lab"><span>停留时长</span><b id="spHoldVal">${fmtS(sp.hold)}</b></div>
            <input type="range" class="bm-range" id="spHold" min="0" max="3000" step="100" value="${sp.hold}">
            <div class="bm-tip">开屏总时长 <b id="spTotal">${fmtS(sp.duration + sp.hold)}</b>（入场 + 停留，默认入场 0.3 秒）</div>
          </div>
        </div>

        <div class="bm-div"></div>
        <div class="bm-sec">开屏内容<span class="bm-hint">图标与标题</span></div>
        <div class="bm-group">
          <div class="bm-row"><div class="t">显示标题</div><button class="switch ${sp.showText ? 'on' : ''}" id="spTextSw" aria-label="显示标题"></button></div>
          <div class="bm-field ${sp.showText ? '' : 'sp-hide'}" id="spTitleWrap"><div class="t">标题</div><input type="text" id="spTitle" maxlength="12" value="${VP.esc(sp.title)}" placeholder="${VP.esc(VP.beauty.SPLASH_DEFAULT.title)}"></div>
          <div class="bm-row is-link" id="spLogoRow"><div class="t">图标</div><div class="v"><span id="spLogoName">${VP.esc(VP.beauty.logoTypeName(sp.logoType))}</span>${CHEV_SVG}</div></div>
          <div class="bm-field ${sp.logoType === 'emoji' ? '' : 'sp-hide'}" id="spEmojiWrap"><div class="t">表情</div><input type="text" id="spEmoji" maxlength="4" value="${VP.esc(sp.logoText)}" placeholder="🐱"></div>
          <div class="bm-upload ${sp.logoType === 'image' ? '' : 'sp-hide'}" id="spImgWrap">
            <div class="thumb" id="spLogoThumb">${sp.logoImage ? `<img src="${sp.logoImage}" alt="">` : '无图'}</div>
            <button class="btn" id="spLogoPick">选择图片</button>
            <button class="btn" id="spLogoClear">清除</button>
          </div>
          <div class="bm-slide">
            <div class="lab"><span>图标大小</span><b id="spSizeVal">${sp.logoSize}px</b></div>
            <input type="range" class="bm-range" id="spSize" min="56" max="120" step="2" value="${sp.logoSize}">
          </div>
        </div>

        <div class="bm-div"></div>
        <div class="bm-sec">开屏背景<span class="bm-hint">跟随主题或自定义</span></div>
        <div class="bm-group">
          <div class="bm-row is-link" id="spBgRow"><div class="t">背景类型</div><div class="v"><span id="spBgName">${VP.esc(VP.beauty.bgTypeName(sp.bgType))}</span>${CHEV_SVG}</div></div>
          <div class="bm-field ${sp.bgType === 'color' ? '' : 'sp-hide'}" id="spColorWrap"><div class="t">颜色</div><div class="bm-colorbar"><input type="color" id="spColor" value="${sp.bgColor}"><span id="spColorVal">${sp.bgColor}</span></div></div>
          <div class="bm-row is-link ${sp.bgType === 'gradient' ? '' : 'sp-hide'}" id="spGradRow"><div class="t">渐变色</div><div class="v"><span id="spGradName">${VP.esc(VP.beauty.gradientName(sp.bgGradient))}</span>${CHEV_SVG}</div></div>
          <div class="bm-upload ${sp.bgType === 'image' ? '' : 'sp-hide'}" id="spBgImgWrap">
            <div class="thumb" id="spBgThumb">${sp.bgImage ? `<img src="${sp.bgImage}" alt="">` : '无图'}</div>
            <button class="btn" id="spBgPick">选择图片</button>
            <button class="btn" id="spBgClear">清除</button>
          </div>
        </div>
        <div class="bm-tip" style="padding:0 16px 18px">改完上面的参数后，点右下角「保存设置」才会生效。</div>
      </div>
      <div class="bm-savebar">
        <button class="btn" id="spPreview">预览效果</button>
        <button class="btn primary" id="spSave" disabled>已保存</button>
      </div>`;

    const $ = (sel) => view.querySelector(sel);
    const saveBtn = $('#spSave');
    const totalEl = $('#spTotal');
    const spStateEl = $('#spState');

    function syncTotal() { totalEl.textContent = fmtS(sp.duration + sp.hold); }

    /* 只刷新受影响的 UI，不整页重绘：避免输入时丢光标、页面跳回顶部 */
    function syncSpUI() {
      $('#spTitleWrap').classList.toggle('sp-hide', !sp.showText);
      $('#spEmojiWrap').classList.toggle('sp-hide', sp.logoType !== 'emoji');
      $('#spImgWrap').classList.toggle('sp-hide', sp.logoType !== 'image');
      $('#spColorWrap').classList.toggle('sp-hide', sp.bgType !== 'color');
      $('#spGradRow').classList.toggle('sp-hide', sp.bgType !== 'gradient');
      $('#spBgImgWrap').classList.toggle('sp-hide', sp.bgType !== 'image');
      $('#spSw').classList.toggle('on', !!sp.enabled);
      $('#spTextSw').classList.toggle('on', !!sp.showText);
      spStateEl.textContent = sp.enabled ? '已启用' : '已关闭';
      $('#spTypeName').textContent = VP.beauty.splashTypeName(sp.type);
      $('#spLogoName').textContent = VP.beauty.logoTypeName(sp.logoType);
      $('#spBgName').textContent = VP.beauty.bgTypeName(sp.bgType);
      $('#spGradName').textContent = VP.beauty.gradientName(sp.bgGradient);
      $('#spLogoThumb').innerHTML = sp.logoImage ? `<img src="${sp.logoImage}" alt="">` : '无图';
      $('#spBgThumb').innerHTML = sp.bgImage ? `<img src="${sp.bgImage}" alt="">` : '无图';
      $('#spDur').textContent = fmtS(sp.duration);
      $('#spHoldVal').textContent = fmtS(sp.hold);
      $('#spSizeVal').textContent = sp.logoSize + 'px';
      $('#spColorVal').textContent = sp.bgColor;
      saveBtn.disabled = !dirty;
      saveBtn.textContent = dirty ? '保存设置' : '已保存';
      syncTotal();
    }

    /* 草稿写入口：只动内存，不落库 */
    function setDraft(patch) {
      Object.assign(sp, patch);
      dirty = true;
      syncSpUI();
    }
    syncSpUI();

    /* 图标可能是透明底贴纸：用 png 重绘，别走 VP.shrinkImage（它转 jpeg 会把透明变黑） */
    function shrinkKeepAlpha(dataUrl, maxW, cb) {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        try { cb(c.toDataURL('image/png')); } catch (e) { cb(dataUrl); }
      };
      img.onerror = () => cb(dataUrl);
      img.src = dataUrl;
    }

    function pickLogoImage() {
      VP.pickImageFiles((list) => {
        const one = list && list[0];
        if (!one) return;
        shrinkKeepAlpha(one.dataUrl, 240, (out) => {
          setDraft({ logoImage: out, logoType: 'image' });
          VP.toast('图标已选，记得保存');
        });
      }, { multiple: false });
    }

    function pickBgImage() {
      VP.pickImageFiles((list) => {
        const one = list && list[0];
        if (!one) return;
        VP.shrinkImage(one.dataUrl, 1080, (out) => {
          setDraft({ bgImage: out, bgType: 'image' });
          VP.toast('背景已选，记得保存');
        });
      }, { multiple: false });
    }

    /* ---------- 开屏动画 ---------- */
    $('#spSw').onclick = (e) => {
      /* 先由 classList.toggle 翻转视觉，再把「翻转后的状态」写进草稿；
         顺序反了会永远读到旧值（开关看起来能拨、实际没生效） */
      const on = e.currentTarget.classList.toggle('on');
      setDraft({ enabled: on });
    };
    $('#spTypeRow').onclick = () => {
      VP.pick({
        title: '入场动画',
        value: sp.type,
        options: VP.beauty.SPLASH_TYPES.map(t => ({ value: t.key, label: t.name })),
        onPick: (v) => setDraft({ type: v })
      });
    };

    const range = $('#spRange');
    range.oninput = () => { $('#spDur').textContent = fmtS(range.value); };
    range.onchange = () => setDraft({ duration: Number(range.value) });
    range.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    const holdRange = $('#spHold');
    holdRange.oninput = () => { $('#spHoldVal').textContent = fmtS(holdRange.value); };
    holdRange.onchange = () => setDraft({ hold: Number(holdRange.value) });
    holdRange.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    /* ---------- 开屏内容 ---------- */
    $('#spTextSw').onclick = (e) => {
      const on = e.currentTarget.classList.toggle('on');
      setDraft({ showText: on });
    };
    $('#spTitle').oninput = (e) => { sp.title = e.target.value; dirty = true; saveBtn.disabled = false; saveBtn.textContent = '保存设置'; };
    $('#spLogoRow').onclick = () => {
      VP.pick({
        title: '开屏图标',
        value: sp.logoType,
        options: VP.beauty.LOGO_TYPES.map(t => ({ value: t.key, label: t.name })),
        onPick: (v) => {
          setDraft({ logoType: v });
          /* 选了「自定义图片」但还没图 → 直接唤起选择器，少点一次 */
          if (v === 'image' && !sp.logoImage) pickLogoImage();
        }
      });
    };
    $('#spEmoji').oninput = (e) => { sp.logoText = e.target.value; dirty = true; saveBtn.disabled = false; saveBtn.textContent = '保存设置'; };
    $('#spLogoPick').onclick = pickLogoImage;
    $('#spLogoClear').onclick = () => {
      setDraft({ logoImage: '', logoType: 'app' });
      VP.toast('已改回绵绵机图标，记得保存');
    };

    const sizeRange = $('#spSize');
    sizeRange.oninput = () => { $('#spSizeVal').textContent = sizeRange.value + 'px'; };
    sizeRange.onchange = () => setDraft({ logoSize: Number(sizeRange.value) });
    sizeRange.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });

    /* ---------- 开屏背景 ---------- */
    $('#spBgRow').onclick = () => {
      VP.pick({
        title: '开屏背景',
        value: sp.bgType,
        options: VP.beauty.BG_TYPES.map(t => ({ value: t.key, label: t.name })),
        onPick: (v) => {
          setDraft({ bgType: v });
          if (v === 'image' && !sp.bgImage) pickBgImage();
        }
      });
    };
    $('#spColor').oninput = (e) => {
      sp.bgColor = e.target.value; dirty = true;
      $('#spColorVal').textContent = e.target.value;
      saveBtn.disabled = false; saveBtn.textContent = '保存设置';
    };
    $('#spGradRow').onclick = () => {
      VP.pick({
        title: '开屏渐变',
        value: sp.bgGradient,
        options: VP.beauty.SPLASH_GRADIENTS.map(g => ({ value: g.key, label: g.name })),
        onPick: (v) => setDraft({ bgGradient: v })
      });
    };
    $('#spBgPick').onclick = pickBgImage;
    $('#spBgClear').onclick = () => {
      setDraft({ bgImage: '', bgType: 'theme' });
      VP.toast('已清除背景图片，记得保存');
    };

    /* ---------- 预览 / 保存 ----------
       预览播的是「草稿」，所以调完参数不用保存也能先看效果；
       保存才写库，写回的是 store 校验限幅后的完整配置（可能被截断/夹到合法区间），
       因此保存后要把返回值和控件回填成落库的真实值。 */
    $('#spPreview').onclick = async () => {
      const ok = await VP.beauty.previewSplash(sp);
      VP.toast(ok ? '正在预览当前设置（未保存也可预览）' : '预览失败：屏幕容器未就绪', !ok);
    };

    saveBtn.onclick = async () => {
      if (!dirty) return;
      saveBtn.disabled = true;
      const saved = await VP.beauty.setSplash(sp);
      sp = { ...saved };
      dirty = false;
      /* 落库值可能与输入不同（去空格 / 截断 / 限幅），回填控件 */
      $('#spTitle').value = sp.title;
      $('#spEmoji').value = sp.logoText;
      $('#spRange').value = sp.duration;
      $('#spHold').value = sp.hold;
      $('#spSize').value = sp.logoSize;
      $('#spColor').value = sp.bgColor;
      syncSpUI();
      VP.toast('开屏设置已保存');
    };

    /* 有未保存改动时返回要先确认，避免静默丢弃 */
    view.querySelector('[data-back]').onclick = () => {
      if (!dirty) { VP.back(); return; }
      VP.confirm('有未保存的修改', '开屏设置还没保存，返回后这次修改会丢失。', () => VP.back());
    };

    return view;
  }
  VP.registerView('beautySplash', renderBeautySplash);
})();
