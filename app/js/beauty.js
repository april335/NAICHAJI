/* ===== beauty.js · 美化核心（预设主题 / 自定义 CSS / 开屏动画） =====
   数据唯一真相是 settings.beautyConfig（见 store.js · saveBeauty / normalizeBeauty）：
     { preset, customCss:{enabled,code},
       splash:{ v,enabled,type,duration,hold,showText,title,
                logoType,logoText,logoImage,logoSize,
                bgType,bgColor,bgGradient,bgImage } }
   预设主题只切 <html> 上的 data-theme / data-beautify，所有页面的颜色都读 CSS 变量，
   因此改一处即全局联动；自定义 CSS 走与个性化页同一套皮肤注入（cssSkins + flow.applySkinCss），
   避免两套 <style> 互相覆盖。
   开屏动画的所有可配置项都按 store.js 里的白名单与限幅校验，本文件只做「配置 → DOM」的落地，
   不再二次发明默认值，保证「配置项」与「接口调用」始终是同一份 schema。 */
VP.beauty = (() => {

  /* 色条三段：页面底色 / 分隔线 / 强调色，一眼能分辨是哪种风格 */
  const PRESETS = [
    { key: 'default', name: '暖墨白心', desc: '彩边白心 · 胶囊描边 · 暖墨灰', sw: ['#f4f6f9', '#e5e9ef', '#63717e'] },
    { key: 'editorial', name: '编辑杂志', desc: '纸感排版 · 衬线细线 · 零卡片', sw: ['#f9f7f1', '#e3ded2', '#a6533b'] },
    { key: 'pixel', name: '复古掌机', desc: '像素绿屏 · 硬边等宽 · 点阵单色', sw: ['#c8c3a6', '#9bbc0f', '#0f380f'] },
    { key: 'brutal', name: '撞色贴纸', desc: '粗黑描边 · 硬投影 · 亮黄撞色', sw: ['#fff6d6', '#ffe45e', '#ff5a5f'] },
    { key: 'night', name: '暗夜黑', desc: '深色护眼模式', sw: ['#1a2129', '#3a444f', '#07c160'] }
  ];

  /* 入场动画：key 白名单来自 store.SPLASH_TYPES（保存时会再校验一次），这里只补中文名 */
  const TYPE_NAMES = {
    fade: '淡入', zoom: '缩放淡入', up: '上滑进入',
    down: '下滑进入', blur: '模糊聚焦', spin: '旋转淡入'
  };
  const TYPE_KEYS = (VP.store && VP.store.SPLASH_TYPES) || Object.keys(TYPE_NAMES);
  const SPLASH_TYPES = TYPE_KEYS.map(k => ({ key: k, name: TYPE_NAMES[k] || k }));

  const LOGO_NAMES = { app: '绵绵机图标', icon: '线条图标', emoji: '表情符号', image: '自定义图片' };
  const BG_NAMES = { theme: '跟随主题', color: '纯色', gradient: '渐变', image: '图片' };
  /* 图标类型 / 背景类型的可选项同样来自 store 白名单 */
  const LOGO_TYPES = ((VP.store && VP.store.SPLASH_LOGO_TYPES) || Object.keys(LOGO_NAMES)).map(k => ({ key: k, name: LOGO_NAMES[k] || k }));
  const BG_TYPES = ((VP.store && VP.store.SPLASH_BG_TYPES) || Object.keys(BG_NAMES)).map(k => ({ key: k, name: BG_NAMES[k] || k }));

  /* 背景渐变预设：只在这个表里查，key 不合法就退回第一套 */
  const SPLASH_GRADIENTS = [
    { key: 'dusk', name: '暮色', c1: '#20233a', c2: '#6b4560' },
    { key: 'dawn', name: '晨曦', c1: '#fdf1e3', c2: '#f3cfb8' },
    { key: 'sea', name: '海盐', c1: '#e9f4f2', c2: '#c3dde1' },
    { key: 'night', name: '夜幕', c1: '#0f1218', c2: '#26303c' },
    { key: 'plum', name: '梅子', c1: '#f7e9ef', c2: '#e3bfd1' },
    { key: 'mint', name: '薄荷', c1: '#e8f6ea', c2: '#bfe3cf' }
  ];

  /* 内置线条图标（logoType=icon），以及绵绵机真正的应用图标（logoType=app，开屏默认） */
  const APP_ICON = 'icons/icon-512.png';
  const ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="5.6" y="2.6" width="12.8" height="18.8" rx="3"/>
      <path d="M9.2 6.4h5.6"/>
      <path d="M8.8 10.6h6.4M8.8 14h4.2"/>
      <path d="M10.6 18.2h2.8"/>
    </svg>`;

  const CUSTOM_SKIN_ID = 'beauty-custom';
  const SPLASH_MIN = 100, SPLASH_MAX = 3000;
  const SPLASH_DEFAULT = (VP.store && VP.store.BEAUTY_DEFAULT.splash)
    || { v: 3, enabled: true, type: 'zoom', duration: 300, hold: 2700, showText: true, title: '绵绵机', logoType: 'app', logoSize: 96, logoText: '🐱' };

  const preset = (key) => PRESETS.find(p => p.key === key) || PRESETS[0];
  const presetName = (key) => preset(key).name;
  const splashTypeName = (key) => (SPLASH_TYPES.find(t => t.key === key) || SPLASH_TYPES[0]).name;
  const gradientOf = (key) => SPLASH_GRADIENTS.find(g => g.key === key) || SPLASH_GRADIENTS[0];
  const gradientName = (key) => gradientOf(key).name;
  const logoTypeName = (key) => LOGO_NAMES[key] || LOGO_NAMES.icon;
  const bgTypeName = (key) => BG_NAMES[key] || BG_NAMES.theme;

  /* 预设落到 DOM：night 复用全局夜间模式（data-theme=dark）。
     其它预设不动深浅，只换配色 —— 这样「夜间模式 + 奶油纸」这种组合不会被预设覆盖掉；
     只有从暗夜黑切走时才需要把深浅切回浅色（否则会停在深色里）。 */
  function applyPreset(key) {
    const k = PRESETS.some(p => p.key === key) ? key : 'default';
    const wasNight = document.documentElement.getAttribute('data-beautify') === 'night';
    const curDark = document.documentElement.getAttribute('data-theme') === 'dark';
    if (k === 'night') {
      if (!curDark && VP.applyTheme) VP.applyTheme('dark');
    } else if (wasNight && curDark) {
      if (VP.applyTheme) VP.applyTheme('light');
    }
    document.documentElement.setAttribute('data-beautify', k);
    /* 预设换了底色 → 让 fixed 渐变层重绘一次（iOS Safari 不会自动跟上变量变化） */
    if (VP.themeLayerRepaint) VP.themeLayerRepaint();
    return k;
  }

  /* 自定义 CSS 与「个性化 → 自定义 CSS」共用 cssSkins 表，固定一条记录，
     启用时它是唯一激活的皮肤（覆盖预设变量），关闭时只取消它自己。 */
  async function syncCustomSkin(cfg) {
    const skins = await VP.store.listSkins();
    const rec = skins.find(s => s.id === CUSTOM_SKIN_ID) || null;
    const want = !!(cfg && cfg.customCss && cfg.customCss.enabled && String(cfg.customCss.code || '').trim());
    if (want) {
      const code = String(cfg.customCss.code);
      const saved = await VP.store.saveSkin({
        id: CUSTOM_SKIN_ID,
        skinName: '美化 · 自定义 CSS',
        cssCode: code,
        isActive: true,
        createdAt: rec ? (rec.createdAt || 0) : 0
      });
      await VP.store.activateSkin(saved.id);
      /* 每次都重写一遍 style：内容相同也只是覆盖同一个标签，成本可忽略，
         但能保证「先清除、再启用同一份代码」时样式确实回到页面上 */
      VP.flow.applySkinCss(code);
      return true;
    }
    if (rec && rec.isActive) {
      await VP.store.saveSkin({ ...rec, isActive: false });
      VP.flow.clearSkin();
    }
    return false;
  }

  async function boot() {
    const s = await VP.store.getSettings();
    const cfg = s.beautyConfig;
    /* 先恢复深浅（夜间模式是独立设置），再套预设：暗夜黑会强制深色，其余保持用户选的深浅 */
    if (VP.applyTheme) VP.applyTheme(s.theme === 'dark' ? 'dark' : 'light');
    applyPreset(cfg.preset);
    await syncCustomSkin(cfg);
    /* 皮肤注入统一在这里收口（app.js 不再重复调 bootSkin），保证自定义 CSS 最后写入、优先级最高 */
    await VP.flow.bootSkin();
    /* 应用级美化最后启动：先注内置风格表（data-appskin 变量），再按应用补自定义 CSS，
       排在全局皮肤之后，保证同权重时应用级样式生效。 */
    if (VP.appbeauty) await VP.appbeauty.boot();
    playSplash(cfg.splash);
    return cfg;
  }

  /* ================= 开屏动画 ================= */

  /* 相对亮度：0 黑 / 1 白。用于纯色与渐变背景自动切换文字深浅 */
  function luminance(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return 1;
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  /* 背景 → 内联样式 + 文字明暗 class（深底用浅字，浅底用深字） */
  function splashBg(sp) {
    if (sp.bgType === 'color') {
      return { style: 'background:' + sp.bgColor, cls: luminance(sp.bgColor) < 0.56 ? 'sp-dark' : 'sp-light' };
    }
    if (sp.bgType === 'gradient') {
      const g = gradientOf(sp.bgGradient);
      return {
        style: 'background:linear-gradient(158deg,' + g.c1 + ' 0%,' + g.c2 + ' 100%)',
        cls: luminance(g.c1) < 0.56 ? 'sp-dark' : 'sp-light'
      };
    }
    if (sp.bgType === 'image' && sp.bgImage) {
      /* 图片背景一律压一层暗色蒙版，保证白字始终可读 */
      return {
        style: 'background-image:url("' + sp.bgImage + '");background-size:cover;background-position:center;background-repeat:no-repeat',
        cls: 'sp-dark sp-photo'
      };
    }
    return { style: '', cls: '' };
  }

  function splashLogoHtml(sp) {
    if (sp.logoType === 'emoji') return `<div class="sp-logo sp-logo-txt">${VP.esc(sp.logoText || '🐱')}</div>`;
    if (sp.logoType === 'image' && sp.logoImage) {
      return `<div class="sp-logo sp-logo-img"><img src="${sp.logoImage}" alt=""></div>`;
    }
    if (sp.logoType === 'icon') return `<div class="sp-logo">${ICON_SVG}</div>`;
    /* app（默认）以及「选了自定义图片但还没选图」都回落到绵绵机应用图标 */
    return `<div class="sp-logo sp-logo-app"><img src="${APP_ICON}" alt="绵绵机"></div>`;
  }

  /* 播放开屏：读配置后立刻插入覆盖层盖住首屏，入场动画 + 停留结束后淡出移除。
     opts.force = true 用于「预览」：即使 enabled=false 也照播。
     返回 true / false 表示是否真的插入了图层。 */
  function playSplash(splash, opts) {
    opts = opts || {};
    if (typeof document === 'undefined') return false;
    if (!splash || (!splash.enabled && !opts.force)) return false;
    const host = document.getElementById('screenRoot') || document.body;
    if (!host) return false;
    /* 预览时可能已经有一层在播：直接换掉，避免叠两层 */
    const prev = document.getElementById('splashLayer');
    if (prev) prev.remove();

    const sp = { ...SPLASH_DEFAULT, ...(splash || {}) };
    const type = SPLASH_TYPES.some(t => t.key === sp.type) ? sp.type : 'zoom';
    const dur = Math.max(SPLASH_MIN, Math.min(SPLASH_MAX, Number(sp.duration) || SPLASH_DEFAULT.duration));
    const hold = Math.max(0, Math.min(3000, Number(sp.hold) || 0));
    const size = Math.max(56, Math.min(120, Number(sp.logoSize) || SPLASH_DEFAULT.logoSize));
    const bg = splashBg(sp);

    const el = document.createElement('div');
    el.id = 'splashLayer';
    if (bg.cls) el.className = bg.cls;
    if (bg.style) el.setAttribute('style', bg.style);
    el.style.setProperty('--sp-dur', dur + 'ms');
    el.style.setProperty('--sp-logo', size + 'px');
    el.innerHTML = (sp.bgType === 'image' && sp.bgImage ? '<div class="sp-scrim"></div>' : '') +
      `<div class="sp-inner sp-${type}">` +
      splashLogoHtml(sp) +
      (sp.showText ? `<div class="sp-name">${VP.esc(sp.title || SPLASH_DEFAULT.title)}</div>` : '') +
      `</div>`;
    host.appendChild(el);

    const total = dur + hold;
    let removed = false;
    const leave = () => {
      if (removed || !el.isConnected) return;
      removed = true;
      el.classList.add('sp-out');
      setTimeout(() => { try { el.remove(); } catch (e) { } }, 340);
    };
    setTimeout(leave, total + 120);
    /* 兜底：任何异常都不能把开屏层永久留在屏幕上 */
    setTimeout(leave, total + 2000);
    return true;
  }

  /* 预览：无视 enabled 直接播当前配置（改完参数就能立刻看效果，不必重启） */
  async function previewSplash(splash) {
    const sp = splash || (await VP.store.getSettings()).beautyConfig.splash;
    return playSplash(sp, { force: true });
  }

  /* 预设切换：选预设即关掉自定义 CSS 启用（规格：预设优先回到「干净的一套」） */
  async function setPreset(key) {
    const k = applyPreset(key);
    const cfg = await VP.store.saveBeauty({ preset: k, customCss: { enabled: false } });
    if (cfg.customCss && cfg.customCss.enabled === false) await syncCustomSkin(cfg);
    return cfg;
  }

  async function setCustomCss(code, enabled) {
    const text = String(code == null ? '' : code);
    const cfg = await VP.store.saveBeauty({ customCss: { code: text, enabled: !!enabled } });
    await syncCustomSkin(cfg);
    return cfg;
  }

  async function clearCustomCss() {
    const cfg = await VP.store.saveBeauty({ customCss: { code: '', enabled: false } });
    await syncCustomSkin(cfg);
    return cfg;
  }

  /* 开屏动画唯一的写入口：patch 里给什么就改什么，其余字段由 store 深合并保留，
     校验与限幅也在 normalizeBeauty 里统一做，返回值就是落库后的完整 splash。 */
  async function setSplash(patch) {
    const cfg = await VP.store.saveBeauty({ splash: patch || {} });
    return cfg.splash;
  }

  /* 恢复全部默认：预设回微信白、清空自定义 CSS、开屏动画回默认参数 */
  async function resetAll() {
    const cfg = await VP.store.saveBeauty({
      preset: 'default',
      customCss: { enabled: false, code: '' },
      splash: { ...VP.store.BEAUTY_DEFAULT.splash }
    });
    applyPreset('default');
    await syncCustomSkin(cfg);
    return cfg;
  }

  return {
    PRESETS, SPLASH_TYPES, SPLASH_GRADIENTS, SPLASH_DEFAULT, LOGO_TYPES, BG_TYPES,
    SPLASH_MIN, SPLASH_MAX, CUSTOM_SKIN_ID,
    preset, presetName, splashTypeName, gradientOf, gradientName, logoTypeName, bgTypeName,
    applyPreset, boot, playSplash, previewSplash, syncCustomSkin,
    setPreset, setCustomCss, clearCustomCss, setSplash, resetAll
  };
})();
