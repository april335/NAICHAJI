/* ===== beautyapps.js（视图）· 应用美化列表 / 应用美化详情 =====
   两个视图：
     beautyApps  应用列表：全部 / 已独立 / 跟随主题 三段筛选 + 全部恢复
     beautyApp   单应用详情：实时预览 + 基底（跟随主题 / 应用风格）+ 内置风格横滑 + 重置
   交互与「主题美化」保持一致：点击即刻生效并落库（不做草稿），
   每次改动后调 VP.appbeauty.refresh(appId)，正停留在该应用时立刻看到效果。 */
(() => {

  const CHECK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.4 4.4L19 7.4"/></svg>';
  const CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  const BASE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.6"/><path d="M12 3.4c3.2 2.4 4.8 5.3 4.8 8.6s-1.6 6.2-4.8 8.6c-3.2-2.4-4.8-5.3-4.8-8.6S8.8 5.8 12 3.4z"/></svg>';

  /* 列表筛选状态：放在模块闭包里，进出详情页回来还能保持 */
  let filter = 'all';

  /* 抽象缩略图：只用变量画（导航条 + 两个气泡 + 卡片 + 输入栏），跨应用通用 */
  function previewHtml(name, vars, fx) {
    const v = (k, d) => vars[k] || d;
    const cardR = v('--r-card', '14px');
    const ctrlR = v('--r-ctrl', '8px');
    const font = vars['--app-font'] || (fx === 'pixel' ? '"Courier New",monospace'
      : (fx === 'paper' ? 'Georgia,"Songti SC",serif' : 'inherit'));
    const bw = fx === 'pixel' ? '2px' : (fx === 'sticker' ? '2px' : '1px');
    const ink = v('--ink', '#16181c');
    return `<div class="ab-pv" style="background:${v('--screen', '#f6f7f8')};border-color:${v('--line', '#eef0f3')};font-family:${font}">
      <div class="ab-pv-nav" style="background:${v('--nav-bg', '#f6f7f8')};color:${ink};border-color:${v('--line', '#eef0f3')}">
        <i></i><b>${VP.esc(name)}</b>
      </div>
      <div class="ab-pv-body" style="background:${v('--chat-bg', 'transparent')}">
        <div class="ab-pv-row"><span style="background:${v('--bubble-ai', '#fff')};color:${ink};border-radius:${ctrlR}">今天有空吗？</span></div>
        <div class="ab-pv-row me"><span style="background:${v('--bubble-me', '#95ec69')};color:${ink};border-radius:${ctrlR}">刚下班，要一起吃饭吗</span></div>
        <div class="ab-pv-card" style="background:${v('--card', '#fff')};border:${bw} solid ${v('--line', '#eef0f3')};border-radius:${cardR};color:${ink};box-shadow:${v('--card-shadow', 'none')}">
          <b>卡片标题</b><em style="color:${v('--ink-2', '#5b626b')}">说明文字 · 一行摘要</em>
        </div>
        <div class="ab-pv-inp" style="background:${v('--field', '#fff')};border:1px solid ${v('--line', '#eef0f3')};border-radius:${ctrlR}">
          <i style="background:${v('--green', '#07c160')}"></i>
        </div>
      </div>
    </div>`;
  }

  function iconHtml(appKey) {
    const a = VP.appRegistry.get(appKey);
    return `<span class="ab-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${a ? a.svg : ''}</svg></span>`;
  }

  /* ---------- 取色弹窗（P3） ---------- */
  const COLOR_PRESETS = [
    '#ffffff', '#f6f7f8', '#ededed', '#f9f7f1', '#fff6d6', '#c8c3a6',
    '#171c22', '#16181c', '#1a1a1a', '#2a2721', '#40484f', '#63717e',
    '#a6533b', '#d6607f', '#ff5a5f', '#ffd23f', '#9bbc0f', '#0f380f',
    '#07c160', '#2f6fdb', '#5b8dee', '#8b5cf6'
  ];
  function openColor(appId, tok, cfg) {
    const cur = (cfg.tokens || {})[tok.k] || '';
    const init = /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#ffffff';
    VP.alert({
      title: '颜色 · ' + tok.n,
      html: `
        <div class="ab-cps">${COLOR_PRESETS.map(c => `<button class="ab-cpn" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div>
        <div class="ab-cprow">
          <input type="color" id="cpNative" value="${init}" aria-label="取色">
          <input class="inp" id="cpHex" value="${VP.esc(cur)}" placeholder="留空 = 跟随主题">
        </div>
        <div class="ab-cphint">支持 #rgb / #rrggbb / #rrggbbaa，留空表示恢复默认。</div>`,
      okText: '应用',
      onMount(dlg) {
        const hex = dlg.querySelector('#cpHex');
        const nat = dlg.querySelector('#cpNative');
        dlg.querySelectorAll('.ab-cpn').forEach((b) => {
          b.onclick = () => { hex.value = b.dataset.c; nat.value = b.dataset.c; };
        });
        nat.oninput = () => { hex.value = nat.value; };
      },
      onOk: async () => {
        const el = document.getElementById('cpHex');
        const raw = String(el ? el.value : '').trim();
        if (raw && !/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(raw)) {
          VP.toast('颜色格式不正确，例如 #ff5a5f', true);
          return false;
        }
        await VP.appbeauty.set(appId, { custom: true, tokens: { [tok.k]: raw } });
        await VP.appbeauty.refresh(appId);
        VP.rerender();
      }
    });
  }

  /* ---------- 应用列表 ---------- */
  async function renderBeautyApps() {
    const map = await VP.store.listAppBeauty();
    const rows = VP.appRegistry.APPS.map((a) => {
      const cfg = map[a.k];
      const st = VP.appbeauty.stateOf(a.k, cfg);
      return { app: a, cfg, st };
    });
    const indepCount = rows.filter(r => r.st.kind !== 'theme').length;
    const shown = filter === 'indep' ? rows.filter(r => r.st.kind !== 'theme')
      : (filter === 'theme' ? rows.filter(r => r.st.kind === 'theme') : rows);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">应用美化</div></div>
      <div class="body">
        <div class="ab-filter">
          <button class="ab-fbtn ${filter === 'all' ? 'on' : ''}" data-f="all">全部 ${rows.length}</button>
          <button class="ab-fbtn ${filter === 'indep' ? 'on' : ''}" data-f="indep">已独立 ${indepCount}</button>
          <button class="ab-fbtn ${filter === 'theme' ? 'on' : ''}" data-f="theme">跟随主题 ${rows.length - indepCount}</button>
        </div>
        <div class="ab-note">只影响这个应用，桌面和其它应用不变。未改动的应用会完全跟随全局主题。</div>
        <div class="ab-list">
          ${shown.map(r => `
            <div class="ab-row" data-app="${r.app.k}">
              ${iconHtml(r.app.k)}
              <div class="ab-tx"><b>${VP.esc(r.app.n)}</b><span>${VP.esc(r.app.d || '')}</span></div>
              <span class="ab-chip ${r.st.kind === 'theme' ? 'is-theme' : (r.st.kind === 'skin' ? 'is-skin' : 'is-custom')}">${VP.esc(r.st.label)}</span>
              <span class="ab-chev">${CHEV_SVG}</span>
            </div>`).join('') || '<div class="empty">这里还没有应用</div>'}
        </div>
        ${indepCount ? '<div class="bm-foot"><button class="btn" id="resetAllApps">全部恢复跟随主题</button></div>' : ''}
      </div>`;

    view.querySelectorAll('.ab-fbtn').forEach((b) => {
      b.onclick = () => { filter = b.dataset.f; VP.rerender(); };
    });
    view.querySelectorAll('.ab-row').forEach((row) => {
      row.onclick = () => VP.go('beautyApp', { appId: row.dataset.app });
    });
    const ra = view.querySelector('#resetAllApps');
    if (ra) {
      ra.onclick = () => {
        VP.confirmDanger('全部恢复跟随主题', '将清除全部应用的美化设置（内置风格、颜色覆盖、应用自定义 CSS），所有应用回到跟随全局主题。', async () => {
          await VP.appbeauty.resetAll();
          VP.toast('已全部恢复跟随主题');
          VP.rerender();
        });
      };
    }
    return view;
  }
  VP.registerView('beautyApps', renderBeautyApps);

  /* ---------- 单应用详情 ---------- */
  async function renderBeautyApp(params) {
    const appId = (params && params.appId) || '';
    const app = VP.appRegistry.get(appId);
    if (!app) {
      const v = VP.h('view');
      v.innerHTML = '<div class="nav"><button class="back" data-back>←</button><div class="title">应用美化</div></div>'
        + '<div class="body"><div class="empty">应用不存在或已下线</div></div>';
      return v;
    }
    const cfg = await VP.store.getAppBeauty(appId);
    const st = VP.appbeauty.stateOf(appId, cfg);
    const skins = VP.appbeauty.skinsOf(appId);
    const pv = VP.appbeauty.previewVars(appId, cfg);
    const tokens = VP.appbeauty.TOKENS[appId] || [];
    const radKey = VP.appbeauty.radiusKeyOf(cfg.tokens);
    const fontKey = VP.appbeauty.fontKeyOf(cfg.tokens);
    const tokCount = Object.keys(cfg.tokens || {}).length;
    const cssText = cfg.css && cfg.css.enabled
      ? ('已启用 · ' + String(cfg.css.code || '').trim().length + ' 字符')
      : (String(cfg.css && cfg.css.code || '').trim() ? '已写好 · 未启用' : '未设置');

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(app.n)} · 美化</div></div>
      <div class="body">
        ${previewHtml(app.n, pv.vars, pv.fx)}

        <div class="bm-sec">基底<span class="bm-hint">当前：${VP.esc(st.label)}</span></div>
        <div class="ab-base ${cfg.base === 'theme' ? 'on' : ''}" data-base="theme">
          <div class="ab-base-ic">${BASE_SVG}</div>
          <div class="ab-base-tx"><b>跟随全局主题</b><span>随主题一起变，包括夜间；桌面与其它应用同步</span></div>
          <div class="ab-base-mark">${CHECK_SVG}</div>
        </div>
        <div class="ab-base ${cfg.base === 'app' ? 'on' : ''}" data-base="app">
          <div class="ab-base-ic">${BASE_SVG}</div>
          <div class="ab-base-tx"><b>应用默认风格</b><span>独立配色，不跟随全局主题；夜间是否变色由风格自带夜间配色决定</span></div>
          <div class="ab-base-mark">${CHECK_SVG}</div>
        </div>

        ${cfg.base === 'app' ? `
          <div class="bm-sec">内置风格<span class="bm-hint">${skins.length} 套 · 点击即刻生效</span></div>
          <div class="ab-skins">
            ${skins.map(sk => `
              <div class="ab-skin ${cfg.skin === sk.id ? 'on' : ''}" data-skin="${sk.id}">
                <div class="ab-skin-sw">${sk.sw.map(c => `<i style="background:${c}"></i>`).join('')}</div>
                <b>${VP.esc(sk.name)}</b>
                <span>${VP.esc(sk.desc)}</span>
                <div class="ab-skin-mark">${CHECK_SVG}</div>
              </div>`).join('')}
          </div>
        ` : ''}

        <div class="bm-sec">自定义<span class="bm-hint">颜色 · 圆角 · 字体 · CSS</span></div>
        <div class="bm-group">
          <div class="bm-row">
            <div class="t">启用自定义<span style="display:block;font-size:11px;color:var(--ink-3);margin-top:3px">关掉后下面的改动全部暂停生效，配置仍保留</span></div>
            <button class="switch ${cfg.custom ? 'on' : ''}" id="customSw" aria-label="启用自定义"></button>
          </div>
          ${cfg.custom ? `
            <div class="ab-colors">
              ${tokens.map((t) => {
                const cur = (cfg.tokens || {})[t.k] || '';
                return `<div class="ab-color" data-tok="${t.k}">
                  <i class="ab-sw" style="${cur ? 'background:' + VP.esc(cur) : ''}"></i>
                  <b>${VP.esc(t.n)}</b>
                  <em>${cur ? VP.esc(cur) : '跟随'}</em>
                </div>`;
              }).join('')}
            </div>
            <div class="ab-opt"><div class="t">圆角</div>
              <div class="ab-seg" id="radSeg">
                ${VP.appbeauty.RADIUS_PRESETS.map(p => `<button data-r="${p.key}" class="${radKey === p.key ? 'on' : ''}">${VP.esc(p.name)}</button>`).join('')}
              </div>
            </div>
            <div class="ab-opt"><div class="t">字体</div>
              <div class="ab-seg" id="fontSeg">
                ${VP.appbeauty.FONTS.map(f => `<button data-f="${f.key}" class="${fontKey === f.key ? 'on' : ''}">${VP.esc(f.name)}</button>`).join('')}
              </div>
            </div>
            <div class="bm-row is-link" id="appCss"><div class="t">自定义 CSS</div><div class="v"><span>${VP.esc(cssText)}</span>${CHEV_SVG}</div></div>
          ` : ''}
        </div>

        <div class="ab-note">${cfg.base === 'app'
          ? '独立风格不会跟随全局主题切换；开启夜间模式时，有夜间配色的风格会自动转深色。自定义项会叠在基底之上。'
          : '跟随主题时，这个应用的配色完全由「主题美化」里的预设决定；打开上方开关可以单独改它的颜色。'}</div>

        ${st.kind !== 'theme' ? '<div class="bm-foot"><button class="btn" id="resetApp">重置此应用</button></div>' : ''}
      </div>`;

    /* 启用 / 关闭自定义（关闭只停用，不清空已改内容） */
    view.querySelector('#customSw').onclick = async () => {
      await VP.appbeauty.set(appId, { custom: !cfg.custom });
      await VP.appbeauty.refresh(appId);
      VP.rerender();
    };

    /* 颜色行：点开取色弹窗 */
    view.querySelectorAll('.ab-color').forEach((row) => {
      row.onclick = () => {
        const tok = tokens.find(t => t.k === row.dataset.tok);
        if (tok) openColor(appId, tok, cfg);
      };
    });

    /* 圆角档位 */
    view.querySelectorAll('#radSeg button').forEach((b) => {
      b.onclick = async () => {
        const preset = VP.appbeauty.RADIUS_PRESETS.find(p => p.key === b.dataset.r);
        if (!preset) return;
        await VP.appbeauty.set(appId, { custom: true, tokens: { ...preset.map } });
        await VP.appbeauty.refresh(appId);
        VP.rerender();
      };
    });

    /* 字体 */
    view.querySelectorAll('#fontSeg button').forEach((b) => {
      b.onclick = async () => {
        const f = VP.appbeauty.FONTS.find(x => x.key === b.dataset.f);
        if (!f) return;
        await VP.appbeauty.set(appId, { custom: true, tokens: { '--app-font': f.value } });
        await VP.appbeauty.refresh(appId);
        VP.rerender();
      };
    });

    /* 应用自定义 CSS（P4） */
    const cssRow = view.querySelector('#appCss');
    if (cssRow) cssRow.onclick = () => VP.go('beautyAppCss', { appId });

    view.querySelectorAll('.ab-base').forEach((el) => {
      el.onclick = async () => {
        const base = el.dataset.base;
        if (base === cfg.base) return;
        if (base === 'theme') {
          await VP.appbeauty.set(appId, { base: 'theme', skin: '' });
        } else {
          const first = (skins[0] && skins[0].id) || '';
          await VP.appbeauty.set(appId, { base: 'app', skin: cfg.skin || first });
        }
        await VP.appbeauty.refresh(appId);
        VP.rerender();
      };
    });

    view.querySelectorAll('.ab-skin').forEach((el) => {
      el.onclick = async () => {
        await VP.appbeauty.set(appId, { base: 'app', skin: el.dataset.skin });
        await VP.appbeauty.refresh(appId);
        VP.rerender();
      };
    });

    const resetBtn = view.querySelector('#resetApp');
    if (resetBtn) {
      resetBtn.onclick = () => {
        VP.confirmDanger('重置此应用', `将清除「${app.n}」的全部美化（内置风格、颜色覆盖、自定义 CSS），恢复为跟随全局主题。`, async () => {
          await VP.appbeauty.reset(appId);
          await VP.appbeauty.refresh(appId);
          VP.toast('已恢复跟随主题');
          VP.rerender();
        });
      };
    }
    return view;
  }
  VP.registerView('beautyApp', renderBeautyApp);

  /* ---------- 应用自定义 CSS（P4） ----------
     与全局皮肤编辑器（cssSkins）完全分开：
       存储：appBeauty.css（跟随该应用记录一起重置）
       作用域：固定 [data-app="{appId}"]，由 VP.flow.prefixCss 改写选择器
       注入：<style id="vp-app-skin-{appId}">，与全局 #vp-user-skin 互不影响 */
  async function renderBeautyAppCss(params) {
    const appId = (params && params.appId) || '';
    const app = VP.appRegistry.get(appId);
    if (!app) {
      const v = VP.h('view');
      v.innerHTML = '<div class="nav"><button class="back" data-back>←</button><div class="title">自定义 CSS</div></div>'
        + '<div class="body"><div class="empty">应用不存在或已下线</div></div>';
      return v;
    }
    const cfg = await VP.store.getAppBeauty(appId);

    const view = VP.h('view');
    view.innerHTML = `
      <div class="nav"><button class="back" data-back>←</button><div class="title">${VP.esc(app.n)} · CSS</div><button class="act" id="saveCss">保存</button></div>
      <div class="body">
        <div class="card">
          <div class="kv"><div class="k">作用域</div><div class="v">自动加「#content [data-app="${appId}"]」前缀，只影响「${VP.esc(app.n)}」，桌面和其它应用不受影响；弹窗与提示不在作用域内（跟随全局主题）。</div></div>
          <div class="kv"><div class="k">启用</div><div class="v"><button class="switch ${cfg.css.enabled ? 'on' : ''}" id="cssSw" aria-label="启用自定义 CSS"></button></div></div>
        </div>
        <div class="code">
          <div class="bar"><span>${appId}.css</span><span style="margin-left:auto" id="cssInfo"></span></div>
          <textarea id="cssInp" spellcheck="false" placeholder="/* 只作用于这个应用；:root 会被改写成该应用的根节点 */&#10;.card{border-radius:4px}&#10;.bubble{background:#dcefff}"></textarea>
        </div>
        <div class="btns">
          <button class="btn primary" id="applyCss">校验并保存</button>
          <button class="btn" id="clearCss">清空</button>
        </div>
        <div class="note">保存后立即生效；语法不通过会被拦下并提示，不会写入。普通声明会自动补上 !important，保证能盖住主题的写死样式。清空只清除这段 CSS，不影响该应用内置风格与颜色设置。</div>
      </div>`;

    const ta = view.querySelector('#cssInp');
    const info = view.querySelector('#cssInfo');
    const sw = view.querySelector('#cssSw');
    ta.value = String((cfg.css && cfg.css.code) || '');

    let enabled = !!(cfg.css && cfg.css.enabled);
    function check() {
      const v = ta.value;
      if (!v.trim()) { info.textContent = ''; return true; }
      const errs = VP.flow.validateCss(v);
      if (errs.length) { info.textContent = errs[0]; info.style.color = '#b3261e'; return false; }
      info.textContent = '语法检测通过';
      info.style.color = '#0d8a49';
      return true;
    }
    check();
    ta.oninput = check;

    sw.onclick = async () => {
      if (!enabled && !check()) { VP.toast('先修正语法问题再启用', true); return; }
      enabled = !enabled;
      sw.classList.toggle('on', enabled);
      await VP.appbeauty.set(appId, { css: { enabled, code: ta.value } });
      await VP.appbeauty.refresh(appId);
      VP.toast(enabled ? '已启用该应用的自定义 CSS' : '已停用该应用的自定义 CSS');
    };

    view.querySelector('#saveCss').onclick = async () => {
      if (!check()) { VP.toast('校验未通过：' + info.textContent, true); return; }
      await VP.appbeauty.set(appId, { css: { enabled: true, code: ta.value } });
      enabled = true;
      sw.classList.add('on');
      await VP.appbeauty.refresh(appId);
      VP.toast(ta.value.trim() ? '已保存并启用' : '已保存（内容为空，不会生效）');
    };

    view.querySelector('#applyCss').onclick = () => view.querySelector('#saveCss').click();

    view.querySelector('#clearCss').onclick = () => {
      VP.confirmDanger('清空自定义 CSS', `将清除「${app.n}」的这段 CSS 并停用；内置风格与颜色设置不受影响。`, async () => {
        ta.value = '';
        enabled = false;
        sw.classList.remove('on');
        info.textContent = '';
        await VP.appbeauty.set(appId, { css: { enabled: false, code: '' } });
        await VP.appbeauty.refresh(appId);
        VP.toast('已清空');
      });
    };

    return view;
  }
  VP.registerView('beautyAppCss', renderBeautyAppCss);
})();
