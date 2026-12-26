/* ===== msgmenu.js · 消息气泡锚定式操作菜单（仿微信 Popover） =====
   本项目是零构建纯本地 H5（VP 全局命名空间），没有 Vue 的 Teleport / nextTick /
   props / emit。本文件是 Vue 版 MessageActionPopover.vue 的等价可替换实现：

     Teleport to="body"        → document.body.appendChild(mask + pop)（脱离 .screen 的 overflow:hidden）
     v-if="visible"            → open() 建节点 / close() 移除节点，全局单一实例
     props.anchor              → open({anchor:{top,bottom,left,width}}) 来自气泡 getBoundingClientRect
     props.actions / isDark    → open({actions, isDark})
     emit('select'/'close')    → onSelect(action) / onClose()
     watch(anchor) + layout()  → updateAnchor() 重新布局；layout() 是纯函数，便于断言
     nextTick 后读 offsetHeight → 原生 appendChild 后同步读 offsetWidth/offsetHeight（无需等一帧）

   视觉：透明遮罩（只接外部点击，绝不压暗）、无标题、无「取消」按钮、横向小胶囊、
   1px 分隔线、指向气泡的小三角、从三角位置 scale(.85)→1 的 130ms 弹出动画。
   关闭：点空白 / 滑动列表 / 滚轮 / 输入框聚焦弹键盘 / 旋转屏幕 / Esc / 路由跳转。

   消息正文状态（已编辑 / 已删除 / 引用关系）仍由 VP.msgModel 统一负责，本文件不改数据。 */
(() => {
  'use strict';

  const GAP = 10;     // 菜单与气泡的间距
  const EDGE = 8;     // 距屏幕边缘最小距离
  const ARROW = 6;    // 三角半宽
  const FALLBACK_W = 200;
  const FALLBACK_H = 40;

  let state = null;   // 全局唯一打开的菜单

  /* ---------------- 纯函数：定位算法（与 Vue 版 layout() 同语义） ----------------
     anchor : {top,bottom,left,width}，来自气泡 rect
     size   : {w,h}，pop 挂到 DOM 后读出的 offsetWidth / offsetHeight
     vp     : {vw,vh,left,right}，桌面预览时 left/right 夹到手机屏范围
     返回   : {top,left,arrowLeft,placeBelow,transformOrigin} */
  function layout(anchor, size, vp) {
    anchor = anchor || {}; size = size || {}; vp = vp || {};
    const w = Number(size.w) > 0 ? Number(size.w) : FALLBACK_W;
    const h = Number(size.h) > 0 ? Number(size.h) : FALLBACK_H;
    const vw = Number(vp.vw) > 0 ? Number(vp.vw) : 375;
    const vh = Number(vp.vh) > 0 ? Number(vp.vh) : 812;
    const top0 = Number(anchor.top) || 0;
    const bottom0 = Number(anchor.bottom) || top0;
    const left0 = Number(anchor.left) || 0;
    const width0 = Number(anchor.width) || 0;

    /* 优先放气泡上方；上方空间不足（菜单高 + 间距）才翻到下方 */
    const placeBelow = (top0 - EDGE) < (h + GAP);
    let top = placeBelow ? (bottom0 + GAP) : (top0 - h - GAP);
    /* 极端情况（气泡贴底 / 状态栏贴顶）兜底夹在视口内，避免被裁掉 */
    top = Math.max(EDGE, Math.min(top, vh - h - EDGE));

    /* 水平以气泡中心对齐，再夹在屏幕内；桌面预览额外夹到手机外壳内 */
    const center = left0 + width0 / 2;
    const lo = Math.max(EDGE, (vp.left == null ? 0 : Number(vp.left)) + EDGE);
    const hi = Math.min(vw - w - EDGE,
      (vp.right == null ? vw : Number(vp.right)) - w - EDGE);
    /* 手机屏比菜单还窄时退化成整屏夹取，避免把菜单推出可视区 */
    const left = hi >= lo
      ? Math.max(lo, Math.min(center - w / 2, hi))
      : Math.max(EDGE, Math.min(center - w / 2, vw - w - EDGE));

    /* 三角对准气泡中心，但不超出菜单两端（14px ~ w-26px） */
    const arrowLeft = Math.max(14, Math.min(center - left - ARROW, w - 26));

    return {
      top: Math.round(top),
      left: Math.round(left),
      arrowLeft: Math.round(arrowLeft),
      placeBelow,
      /* 从三角位置展开，而不是整块中心 */
      transformOrigin: Math.round(arrowLeft + ARROW) + 'px ' + (placeBelow ? '0%' : '100%')
    };
  }

  function viewport() {
    const vw = window.innerWidth || 375;
    const vh = window.innerHeight || 812;
    let left = 0, right = vw;
    try {
      const screen = document.getElementById('screenRoot');
      if (screen && screen.getBoundingClientRect) {
        const r = screen.getBoundingClientRect();
        /* 只在「桌面手机外壳」比视口窄时才夹取，真机全屏不额外限制 */
        if (r.width > 40 && r.width < vw - 4) {
          left = Math.max(0, r.left);
          right = Math.min(vw, r.right);
        }
      }
    } catch (e) { /* 测试桩 / 老 WebView 退化为整屏 */ }
    return { vw, vh, left, right };
  }

  function darkNow() {
    try { return document.documentElement.getAttribute('data-theme') === 'dark'; }
    catch (e) { return false; }
  }

  /* 菜单动作表：Char 消息不出现「编辑」，只留引用 / 复制 / 撤回；
     User 消息多一个「编辑」；已编辑的消息额外可「查看原文」（原有交互保留）。
     「删除」对外统一称「撤回」，与撤回后的占位文案、重新编辑入口保持一致。
     图片消息：正文只有「[图片]」占位，复制没有意义、编辑会把图变成文字，
     所以只留引用 / 撤回；位置消息同理不给「编辑」（要改就直接重发一条）；
     红包 / 转账消息的正文只是「发了一个红包：xxx」「转账 ¥xx」，复制 / 编辑都没有意义，
     同样只留引用 / 撤回。 */
  function actionsFor(msg) {
    const kind = msg && msg.kind;
    const isImage = kind === 'image';
    const noCopy = isImage || kind === 'redpack' || kind === 'transfer' || kind === 'gift';
    const out = [{ key: 'quote', label: '引用' }];
    if (!noCopy) out.push({ key: 'copy', label: '复制' });
    /* 单条存入长期记忆：仅纯文本消息；直接入库、不摘要（图片 / 红包 / 转账 / 礼物无正文） */
    if (!msg.kind) out.push({ key: 'mem', label: '存入记忆' });
    if (msg && msg.senderType === 'user' && !kind) out.push({ key: 'edit', label: '编辑' });
    if (msg && VP.msgModel && VP.msgModel.isEdited(msg) && !kind) out.push({ key: 'original', label: '原文' });
    out.push({ key: 'delete', label: '撤回', danger: true });
    return out;
  }

  function measure(pop) {
    return { w: pop.offsetWidth || FALLBACK_W, h: pop.offsetHeight || FALLBACK_H };
  }

  function applyLayout() {
    if (!state) return null;
    const pop = state.pop;
    const p = layout(state.anchor, measure(pop), viewport());
    state.pos = p;
    pop.style.top = p.top + 'px';
    pop.style.left = p.left + 'px';
    pop.style.transformOrigin = p.transformOrigin;
    pop.classList.toggle('is-below', p.placeBelow);
    pop.classList.toggle('is-above', !p.placeBelow);
    const arrow = pop.querySelector('.ma-arrow');
    if (arrow) arrow.style.left = p.arrowLeft + 'px';
    return p;
  }

  /* 等价于 watch(() => props.anchor)：锚点变化时重新贴住气泡 */
  function updateAnchor(anchor, anchorEl) {
    if (!state) return null;
    if (anchorEl) {
      if (state.anchorEl && state.anchorEl.classList) state.anchorEl.classList.remove('ma-anchor-active');
      state.anchorEl = anchorEl;
      if (anchorEl.classList) anchorEl.classList.add('ma-anchor-active');
    }
    if (anchor) state.anchor = anchor;
    return applyLayout();
  }

  function close(silent) {
    if (!state) return false;
    const s = state;
    state = null;                       // 先置空，避免 close 回调里再触发一次
    const off = (t, type, fn, opts) => { try { (t || window).removeEventListener(type, fn, opts); } catch (e) { } };
    off(window, 'scroll', s.onScroll, true);
    off(window, 'resize', s.onResize);
    off(document, 'focusin', s.onFocus, true);
    off(document, 'keydown', s.onKey, true);
    off(s.mask, 'click', s.onMaskClick);
    off(s.mask, 'touchstart', s.onMaskTouch);
    off(s.mask, 'wheel', s.onWheel);
    off(s.mask, 'contextmenu', s.onCtx);
    try { if (s.mask.parentNode) s.mask.parentNode.removeChild(s.mask); } catch (e) { }
    try { if (s.pop.parentNode) s.pop.parentNode.removeChild(s.pop); } catch (e) { }
    if (s.anchorEl && s.anchorEl.classList) {
      try { s.anchorEl.classList.remove('ma-anchor-active'); } catch (e) { }
    }
    /* 菜单出现时气泡只轻微变亮，关闭时立即还原，不留位移 / 高亮框 */
    if (!silent && typeof s.onClose === 'function') {
      try { s.onClose(); } catch (e) { }
    }
    return true;
  }

  function open(cfg) {
    cfg = cfg || {};
    close(true);                        // 全局单例：换气泡时先收起旧的
    if (typeof document === 'undefined' || !document.body) return null;

    const mask = document.createElement('div');
    mask.className = 'ma-mask';         // 背景全透明，只负责接收外部点击
    const pop = document.createElement('div');
    pop.className = 'ma-pop' + ((cfg.isDark != null ? cfg.isDark : darkNow()) ? ' is-dark' : '');
    const row = document.createElement('div');
    row.className = 'ma-row';
    const actions = Array.isArray(cfg.actions) ? cfg.actions : [];

    const s = {
      mask, pop, row, actions,
      anchor: cfg.anchor || null,
      anchorEl: cfg.anchorEl || null,
      onSelect: cfg.onSelect,
      onClose: cfg.onClose,
      pos: null,
      onScroll: null, onResize: null, onFocus: null, onKey: null,
      onMaskClick: null, onMaskTouch: null, onWheel: null, onCtx: null
    };

    const select = (a) => {
      close();                          // 先移除遮罩，后续弹窗（编辑/删除确认）不会被挡住
      if (typeof s.onSelect === 'function') { try { s.onSelect(a); } catch (e) { } }
    };
    actions.forEach(a => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ma-item' + (a.danger ? ' danger' : '');
      b.textContent = a.label;
      if (b.dataset) b.dataset.key = a.key;
      b.onclick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); select(a); };
      row.appendChild(b);
    });
    const arrow = document.createElement('span');
    arrow.className = 'ma-arrow';
    pop.appendChild(row);
    pop.appendChild(arrow);

    /* 「Teleport to body」：脱离 .screen 的 overflow:hidden，fixed 坐标与气泡 rect 同源 */
    document.body.appendChild(mask);
    document.body.appendChild(pop);
    state = s;

    s.onMaskClick = (e) => { if (!e || e.target === mask) close(); };
    s.onMaskTouch = (e) => { if (!e || e.target === mask) close(); }; // 等价 @touchstart.self
    s.onWheel = () => close();                                        // 等价 @wheel.passive
    s.onCtx = (e) => { if (e && e.preventDefault) e.preventDefault(); close(); };
    s.onScroll = () => close();                                       // 滑动列表（含内层滚动容器）
    s.onResize = () => close();                                       // 旋转屏幕
    s.onFocus = (e) => {                                              // 输入框聚焦弹键盘
      const t = e && e.target;
      if (t && pop.contains && pop.contains(t)) return;               // 点菜单项自身的聚焦不算
      close();
    };
    s.onKey = (e) => { if (e && (e.key === 'Escape' || e.keyCode === 27)) close(); };
    mask.addEventListener('click', s.onMaskClick);
    mask.addEventListener('touchstart', s.onMaskTouch, { passive: true });
    mask.addEventListener('wheel', s.onWheel, { passive: true });
    mask.addEventListener('contextmenu', s.onCtx);
    window.addEventListener('scroll', s.onScroll, true);
    window.addEventListener('resize', s.onResize);
    document.addEventListener('focusin', s.onFocus, true);
    document.addEventListener('keydown', s.onKey, true);

    /* 原生 DOM 挂载后可同步读取真实尺寸（Vue 版需 nextTick，这里不会得到 0）。
       极端环境（挂在隐藏容器里）尺寸为 0 时，下一帧用兜底尺寸再排一次。 */
    applyLayout();
    if (!state || !state.pos) return state;
    const m = measure(pop);
    if (m.w === FALLBACK_W && m.h === FALLBACK_H && typeof requestAnimationFrame === 'function') {
      try { requestAnimationFrame(() => { if (state === s) applyLayout(); }); } catch (e) { }
    }

    if (s.anchorEl && s.anchorEl.classList) {
      try { s.anchorEl.classList.add('ma-anchor-active'); } catch (e) { }
    }
    return state;
  }

  VP.msgMenu = {
    open, close, updateAnchor, layout, actionsFor,
    isOpen: () => !!state,
    current: () => state ? {
      anchor: state.anchor, pos: state.pos, dark: state.pop.classList.contains('is-dark'),
      actions: state.actions.map(a => a.key),
      hasTitle: !!state.pop.querySelector('.ma-title'),
      hasCancel: state.actions.some(a => a.key === 'cancel')
    } : null,
    /* 测试 / 排障用：常量与内部状态 */
    consts: { GAP, EDGE, ARROW, FALLBACK_W, FALLBACK_H }
  };
})();
