/* ===== clock.js · 桌面时钟小组件（配置 → DOM → 定时刷新） =====
   唯一真相是 settings.clockConfig（见 store.js · CLOCK_DEFAULT / normalizeClock）。
   本文件只做「配置 → CSS 变量 / 文本」的落地，不在这里发明默认值，
   因此设置页的配置项与桌面渲染永远是同一份 schema。
   只用 CSS 实现美化（颜色 / 字体栈 / 圆角 / 阴影 / 间距），不引入图片与外部字体。
   拖拽、网格排序、iconOrder 落库都在 views/desktop.js，与此处解耦。 */
VP.clock = (() => {
  const S = VP.store || {};
  const D = S.CLOCK_DEFAULT || {
    widgetEnable: true, widgetSize: 'medium', showSecond: false, fontFamily: 'system',
    fontWeight: 'normal', textAlign: 'center', timeGap: 8,
    customBg: false, bgColor: '', textColor: '', borderRadius: 12, shadowEnable: false
  };
  const KEY = 'clock';                       // 与 desktop.js 的 CLOCK_KEY 一致
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  /* 只使用本机字体栈，不加载任何外部字体文件 */
  const FONT_STACKS = {
    system: '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif',
    rounded: '"SF Pro Rounded","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif',
    serif: '"Songti SC","SimSun",Georgia,"Times New Roman",serif',
    mono: '"SF Mono",Menlo,Consolas,"Courier New",monospace'
  };
  const SIZE_NAMES = { small: '小号', medium: '中号', large: '大号', square: '正方形', wide: '横向长方形', tall: '竖向长方形' };
  const FONT_NAMES = { system: '系统默认', rounded: '圆润', serif: '衬线', mono: '等宽' };
  const WEIGHT_NAMES = { normal: 'normal', bold: 'bold' };
  const ALIGN_NAMES = { left: '左对齐', center: '居中', right: '右对齐' };

  let timer = null;

  const normalize = (cfg) => (S.normalizeClock ? S.normalizeClock(cfg, D) : { ...D, ...(cfg || {}) });
  const pad = (n) => String(n).padStart(2, '0');

  /* 时间 HH:mm，开启秒则 HH:mm:ss */
  function formatTime(cfg, date) {
    const n = date || new Date();
    return pad(n.getHours()) + ':' + pad(n.getMinutes()) + (cfg.showSecond ? ':' + pad(n.getSeconds()) : '');
  }
  /* 日期 YYYY-MM-DD + 星期 */
  function formatDate(date) {
    const n = date || new Date();
    return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate()) + ' 星期' + WEEK[n.getDay()];
  }

  /* 配置 → 内联 CSS 变量 / data 属性（不覆盖 className：拖拽要用 .app-src / .app-ghost） */
  function applyClockStyle(el, cfg) {
    const c = normalize(cfg);
    el.dataset.size = c.widgetSize;
    el.dataset.align = c.textAlign;
    el.dataset.weight = c.fontWeight;
    el.style.setProperty('--clk-font', FONT_STACKS[c.fontFamily] || FONT_STACKS.system);
    el.style.setProperty('--clk-gap', c.timeGap + 'px');
    el.style.setProperty('--clk-radius', c.borderRadius + 'px');
    /* 独立背景：开启后用自定义色，关闭则透明（= 跟随全局美化） */
    el.classList.toggle('has-bg', c.customBg);
    if (c.customBg) el.style.setProperty('--clk-bg', c.bgColor);
    else el.style.removeProperty('--clk-bg');
    /* 独立文字色：非空即开启，空 = 跟随全局主题变量 */
    el.classList.toggle('has-ink', !!c.textColor);
    if (c.textColor) el.style.setProperty('--clk-ink', c.textColor);
    else el.style.removeProperty('--clk-ink');
    el.classList.toggle('has-shadow', c.shadowEnable);
    return c;
  }

  /* 只刷文本（时间在上、日期在下），不重建节点 */
  function paint(el, cfg) {
    if (!el) return;
    const c = normalize(cfg);
    const t = el.querySelector('.t');
    const d = el.querySelector('.d');
    if (t) t.textContent = formatTime(c);
    if (d) d.textContent = formatDate();
  }

  async function getClockConfig() {
    if (!VP.store) return normalize(D);
    const s = await VP.store.getSettings();
    return normalize(s.clockConfig);
  }

  /* 桌面上的时钟节点：带 data-key="clock"，与图标同属一个网格 */
  function renderDesktopClockWidget(cfg) {
    const c = normalize(cfg);
    const el = document.createElement('div');
    el.className = 'clock';
    el.dataset.key = KEY;
    el.innerHTML = '<div class="t"></div><div class="d"></div>';
    applyClockStyle(el, c);
    paint(el, c);
    return el;
  }

  /* 重绘：给已有节点重新套配置并刷新文本。
     设置页的「实时预览」与保存后回写桌面都调它，保证预览和桌面是同一套渲染。
     root 传容器（预览框 / 桌面视图），不传则在文档里找。 */
  function renderClockView(cfg, root) {
    const host = root || document;
    let el = null;
    if (host && host.matches && host.matches('.clock[data-key="' + KEY + '"]')) el = host;
    else if (host && host.querySelector) el = host.querySelector('.clock[data-key="' + KEY + '"]');
    if (!el) return null;
    const c = applyClockStyle(el, cfg);
    paint(el, c);
    return el;
  }

  /* 定时刷新：开启秒数走 1s，否则沿用原来的 15s 一次。
     周期任务登记进视图生命周期，切走桌面自动清理。 */
  function startClockTimer(view, cfg) {
    stopClockTimer();
    const c = normalize(cfg);
    const tick = () => {
      const host = view && view.isConnected !== false ? view : document;
      const el = host && host.querySelector ? host.querySelector('.clock[data-key="' + KEY + '"]') : null;
      if (el) paint(el, c);
    };
    tick();
    const ms = c.showSecond ? 1000 : 15000;
    timer = VP.viewLife ? VP.viewLife.interval(view, tick, ms) : setInterval(tick, ms);
    return timer;
  }

  function stopClockTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return {
    SIZES: S.CLOCK_SIZES || ['small', 'medium', 'large', 'square', 'wide', 'tall'],
    FONTS: S.CLOCK_FONTS || ['system', 'rounded', 'serif', 'mono'],
    WEIGHTS: S.CLOCK_WEIGHTS || ['normal', 'bold'],
    ALIGNS: S.CLOCK_ALIGNS || ['left', 'center', 'right'],
    DEFAULT: D, FONT_STACKS, SIZE_NAMES, FONT_NAMES, WEIGHT_NAMES, ALIGN_NAMES,
    formatTime, formatDate, applyClockStyle,
    getClockConfig, renderClockView, renderDesktopClockWidget, startClockTimer, stopClockTimer
  };
})();
