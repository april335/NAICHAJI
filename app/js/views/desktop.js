/* ===== desktop.js · 桌面 + 锁屏 ===== */
(() => {

  /* 简笔画风图标：无彩色底，白底细线条
     清单已抽到 js/appregistry.js（唯一来源），桌面 / 个性化 / 应用美化共用一份。 */
  const APPS = VP.appRegistry.APPS;
  const APP_MAP = VP.appRegistry.MAP;
  const APP_KEYS = VP.appRegistry.KEYS;

  let clockTimer = null;
  let clockCfg = null;            // 本次渲染用的 clockConfig（settings.clockConfig 的归一结果）

  /* 时钟小组件在 iconOrder 里的 key：它不是 App，但和图标共用同一套排序 / 拖拽链路，
     因此「挪动时钟」= 把它在 iconOrder 里的位置挪一下，刷新后自然保留。 */
  const CLOCK_KEY = 'clock';

  /* 顺序归一化：以 iconOrder 为准 → 剔除无效/重复 key → 缺失的按 APPS 原顺序追加到末尾。
     「新增 App」因此自动出现在最后；「删除 App」后其 key 在下次渲染时被剔除，空位自动补齐。
     时钟只允许出现一次：老数据没有 clock 时插到最前面（= 原来的默认位置，视觉不变）。 */
  function normalizeOrder(order) {
    const out = [];
    let hasClock = false;
    (Array.isArray(order) ? order : []).forEach((k) => {
      const id = String(k == null ? '' : k);
      if (id === CLOCK_KEY) {
        if (!hasClock) { out.push(CLOCK_KEY); hasClock = true; }
        return;
      }
      if (APP_MAP[id] && out.indexOf(id) < 0) out.push(id);
    });
    APP_KEYS.forEach((k) => { if (out.indexOf(k) < 0) out.push(k); });
    if (!hasClock) out.unshift(CLOCK_KEY);
    return out;
  }

  /* ================= 图标拖拽排序 =================
     交互：长按 420ms 进入拖拽 → 图标上浮成 ghost 跟随手指，原位留下虚线占位框 →
     划过其它图标时按「插入式移位」重排（其余图标 FLIP 平滑后移）→ 松手落库。
     不可投放区：时钟/标题区（grid 上方）；拖出网格且超过容错范围 → 松手取消、回弹。
     null 说明：这里不做分页，网格行数随图标数量自动增加（.pages 纵向滚动），不设上限。 */
  const DRAG = {
    active: false, view: null, grid: null, bar: null, cols: 4,
    key: '', srcEl: null, ghost: null,
    originIndex: 0, overIndex: 0, invalid: false, moved: false,
    startX: 0, startY: 0, grabX: 0, grabY: 0,
    lastX: 0, lastY: 0, scroller: null, raf: null,
    originOrder: null,
    pendingEl: null, longPressTimer: null, pointerId: null
  };
  const LONG_PRESS_MS = 420;      // 长按进入拖拽
  const MOVE_TOLERANCE = 8;       // 未进入拖拽前允许的手指抖动
  const EDGE_X = 8;               // 网格左右容错（px）：拖到屏幕左右边缘即可判取消
  const EDGE_BOTTOM = 90;         // 允许拖到最后一格下方，作为「末尾落点」
  let lastDragEndAt = 0;          // 拖拽结束后的短暂点击抑制

  const q = (sel, root) => (root || document).querySelector(sel);
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const vibrate = (ms) => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { } };

  /* 指针 → 插入槽位（现有 children 的下标，语义是「插到这一项之前」）。
     图标与时钟宽高比不同，不能按固定行列算落点：
       · 整行组件（时钟，宽≈整行）：只按纵向决定「插到哪一行之前」，横向不参与；
         指针在某行中线以上 → 插到该行第一个元素之前，以下 → 顺延到下一行之前。
       · 普通图标：找最近元素，中线过渡带外按上下、带内按左右中线判断。
       · 若最近元素本身是整行组件（把图标拖到时钟那一行），同样只按纵向判断前后，
         否则按左右中线会把图标插到时钟所在行的列中间。
     返回数组下标，再经 slotToIndex 换算成拖拽项最终下标，移位始终是「插入 + 后续顺延」。 */
  function slotFromPoint(grid, x, y) {
    const el = DRAG.srcEl;
    const kids = [...grid.children];
    const items = [];
    kids.forEach((c, i) => {
      if (c === el) return;
      const r = c.getBoundingClientRect();
      /* 隐藏的时钟（display:none）不占位、rect 为 0，跳过它参与落点计算 */
      if (r.width || r.height) items.push({ i: i, r: r });
    });
    if (!items.length) return 0;

    const rowWidth = grid.clientWidth || 1;
    const isWide = (r) => r.width >= rowWidth * 0.9;   // 占满整行的组件（时钟 / 单列布局）

    /* 1) 被拖的是整行组件：逐行比较中线，落在第 N 行中线之上就插到该行行首 */
    if (isWide(el.getBoundingClientRect())) {
      const sorted = items.slice().sort((a, b) => (a.r.top - b.r.top) || (a.r.left - b.r.left));
      for (let k = 0; k < sorted.length; k++) {
        const o = sorted[k];
        if (y < (o.r.top + o.r.bottom) / 2) return o.i;
      }
      return kids.length;
    }

    /* 1.5) 普通图标拖到所有项下方（整片空白）→ 统一排到末尾，
       不再按「水平最近列的最后一行」猜落点。 */
    const maxBottom = Math.max.apply(null, items.map(o => o.r.bottom));
    if (y >= maxBottom) return kids.length;

    /* 2) 找离指针最近的元素（矩形外沿距离，纵向加权：先按行、再按列） */
    let near = null, best = Infinity;
    items.forEach((o) => {
      const r = o.r;
      const dx = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
      const dy = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
      const d = dy * dy * 2 + dx * dx;
      if (d < best) { best = d; near = o; }
    });
    if (!near) return 0;

    /* 3) 最近元素是整行组件：只按纵向判断插到它前还是后 */
    if (isWide(near.r)) {
      return y < (near.r.top + near.r.bottom) / 2 ? near.i : near.i + 1;
    }

    /* 4) 普通图标：中线过渡带外按上下，带内按左右 */
    const r = near.r;
    const midX = (r.left + r.right) / 2;
    const midY = (r.top + r.bottom) / 2;
    const band = r.height * 0.28;
    let after;
    if (y < midY - band) after = false;
    else if (y > midY + band) after = true;
    else after = x > midX;
    return after ? near.i + 1 : near.i;
  }

  /* 指针 → 拖拽项最终下标（统一入口：几何只用来算槽位，最终移位一律按数组索引） */
  function dragIndexAt(x, y) {
    const grid = DRAG.grid, el = DRAG.srcEl;
    if (!grid || !el) return 0;
    return slotToIndex(slotFromPoint(grid, x, y));
  }

  /* 是否落在不可投放区：只判「左右拖出网格」与「向下拖太远」。
     向上拖到桌面顶部必须合法（等于放到第一行）—— 否则时钟和首个图标永远拖不回最前面：
     手指往上抬一点就出了网格上沿，会被判成取消。 */
  function isInvalidDrop(x, y) {
    if (!DRAG.grid) return true;
    const gr = DRAG.grid.getBoundingClientRect();
    if (x < gr.left - EDGE_X || x > gr.right + EDGE_X) return true;
    /* 纵向：内容不满一屏时网格底离屏幕还很远，把「网格下方」的下限放到滚动区底部，
       这样往屏幕最下面（底部提示条那一带）拖，也算「放到末尾」，不会误判成取消。 */
    const scroller = DRAG.grid.parentElement;
    const floor = Math.max(gr.bottom, scroller ? scroller.getBoundingClientRect().bottom : 0);
    if (y > floor + EDGE_BOTTOM) return true;
    if (y < -24) return true;
    return false;
  }

  /* 指针落点算出来的是「插到第 N 项之前」的槽位；拖拽项自己会让出原位，
     所以槽位在它后面时要整体前移一格，才是它最终所在的下标。 */
  function slotToIndex(slot) {
    if (!DRAG.grid || !DRAG.srcEl) return 0;
    const kids = [...DRAG.grid.children];
    const p = kids.indexOf(DRAG.srcEl);
    const s = clamp(Number(slot) || 0, 0, kids.length);
    return s > p ? s - 1 : s;
  }

  function setInvalid(flag) {
    if (DRAG.invalid === flag) return;
    DRAG.invalid = flag;
    if (DRAG.ghost) DRAG.ghost.classList.toggle('is-invalid', flag);
    if (DRAG.srcEl) DRAG.srcEl.classList.toggle('is-bad', flag);
  }

  function moveGhost(x, y) {
    const g = DRAG.ghost;
    if (!g) return;
    /* 时钟是整行组件：只做纵向换行，横向锁定在原位，不跟随手指左右滑动 */
    if (!g.classList.contains('is-clock')) g.style.left = (x - DRAG.grabX) + 'px';
    g.style.top = (y - DRAG.grabY) + 'px';
  }

  /* 边拖边滚：指针贴近滚动区上/下边缘时自动滚动 .pages，
     滚动后按新视口坐标重算落点，内容超一屏也能把图标拖到底部行。 */
  function autoScrollLoop() {
    if (!DRAG.active) { DRAG.raf = null; return; }
    const sc = DRAG.scroller;
    if (sc && sc.scrollHeight > sc.clientHeight) {
      const r = sc.getBoundingClientRect();
      const y = DRAG.lastY;
      const EDGE = 56;
      let dy = 0;
      if (y < r.top + EDGE) dy = -(EDGE - (y - r.top)) * 0.32;
      else if (y > r.bottom - EDGE) dy = (EDGE - (r.bottom - y)) * 0.32;
      if (dy) {
        sc.scrollTop += dy;
        if (!DRAG.invalid && DRAG.grid && DRAG.srcEl) {
          const idx = dragIndexAt(DRAG.lastX, DRAG.lastY);
          if (idx !== DRAG.overIndex) handleIconDragMove(idx);
        }
      }
    }
    DRAG.raf = requestAnimationFrame(autoScrollLoop);
  }

  function stopAutoScroll() {
    if (DRAG.raf) { cancelAnimationFrame(DRAG.raf); DRAG.raf = null; }
  }

  function ensureDragBar() {
    if (DRAG.bar || !DRAG.view) return;
    const home = q('.home', DRAG.view);
    if (!home) return;
    const bar = document.createElement('div');
    bar.className = 'drag-bar';
    bar.innerHTML = `<span>拖动图标或时钟调整位置</span><button type="button" data-reset>恢复默认</button>`;
    bar.querySelector('[data-reset]').onclick = (e) => {
      e.stopPropagation();
      resetIconOrder();
    };
    home.appendChild(bar);
    DRAG.bar = bar;
  }

  function hideDragBar() {
    if (DRAG.bar) { DRAG.bar.remove(); DRAG.bar = null; }
  }

  /* 清理拖拽视觉与状态（不改顺序、不落库） */
  function endDragVisuals() {
    clearTimeout(DRAG.longPressTimer);
    DRAG.longPressTimer = null;
    if (DRAG.ghost) { DRAG.ghost.remove(); DRAG.ghost = null; }
    if (DRAG.srcEl) {
      DRAG.srcEl.classList.remove('app-src', 'is-bad');
      DRAG.srcEl.style.transition = '';
      DRAG.srcEl.style.transform = '';
    }
    if (DRAG.grid) {
      DRAG.grid.classList.remove('is-dragging');
      if (DRAG.grid.parentElement) DRAG.grid.parentElement.classList.remove('is-dragging');
      [...DRAG.grid.children].forEach((el) => { el.style.transition = ''; el.style.transform = ''; });
    }
    hideDragBar();
    document.body.classList.remove('vp-icon-dragging');
    stopAutoScroll();
    DRAG.active = false;
    DRAG.invalid = false;
    DRAG.moved = false;
    DRAG.pendingEl = null;
    DRAG.srcEl = null;
    DRAG.key = '';
    DRAG.scroller = null;
    DRAG.originOrder = null;
    lastDragEndAt = Date.now();
  }

  /* 空壳函数 1：绑定长按 / 指针事件（每次渲染后调用） */
  function initIconDrag(view, cols) {
    const grid = q('#deskGrid', view);
    if (!grid) return false;
    DRAG.view = view;
    DRAG.grid = grid;
    DRAG.cols = Number(cols) || 4;

    /* 图标与时钟都参与拖拽排序 */
    [...grid.children].forEach((b) => {
      b.addEventListener('pointerdown', onIconPointerDown);
      b.addEventListener('contextmenu', (e) => { if (DRAG.active) e.preventDefault(); });
    });
    /* 指针事件挂 document：手指移出图标甚至移出网格也能继续跟手 */
    if (VP.viewLife) {
      VP.viewLife.on(view, document, 'pointermove', onDocPointerMove, { passive: false });
      VP.viewLife.on(view, document, 'pointerup', onDocPointerUp);
      VP.viewLife.on(view, document, 'pointercancel', onDocPointerCancel);
      /* 触摸端必须拦掉本次手势的滚动，否则手指一动浏览器就把手势判给滚动
         并发出 pointercancel，拖拽会当场被取消（进入拖拽后再改 touch-action 已经来不及，
         因为 touch-action 在手势开始时就已经锁定）。 */
      VP.viewLife.on(view, document, 'touchmove', onDocTouchMove, { passive: false });
      /* 兜底：窗口失焦 / 切后台时若仍在拖拽（鼠标拖出窗口、切换应用），
         立即取消并回弹，避免浮起副本卡住不消失。 */
      VP.viewLife.on(view, window, 'blur', onDocBlur);
      VP.viewLife.on(view, document, 'visibilitychange', onDocBlur);
    }
    return true;
  }

  function onDocBlur() {
    if (document.hidden || !document.hasFocus || document.hasFocus() === false) {
      if (DRAG.active) cancelIconDrag();
      DRAG.pendingEl = null;
      clearTimeout(DRAG.longPressTimer);
      DRAG.longPressTimer = null;
    }
  }

  /* 只在「已经进入拖拽」时阻止滚动；长按还没触发时放行，保证平时能上下滑桌面 */
  function onDocTouchMove(e) {
    if (!DRAG.active) return;
    if (e.cancelable) e.preventDefault();
  }

  function onIconPointerDown(e) {
    if (DRAG.active) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = e.currentTarget;
    /* 指针捕获：鼠标按住后拖出窗口，后续 pointermove/up 仍派发给本元素，
       避免松手事件丢失导致浮起副本卡住（blur 兜底见 initIconDrag）。 */
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* 旧浏览器不支持则忽略 */ }
    DRAG.pendingEl = el;
    DRAG.pointerId = e.pointerId;
    DRAG.startX = e.clientX;
    DRAG.startY = e.clientY;
    clearTimeout(DRAG.longPressTimer);
    DRAG.longPressTimer = setTimeout(() => {
      DRAG.longPressTimer = null;
      if (DRAG.pendingEl === el) handleIconLongPress(el.dataset.key);
    }, LONG_PRESS_MS);
  }

  function onDocPointerMove(e) {
    if (DRAG.active) {
      e.preventDefault();                       // 拖拽中阻止页面滚动
      if (DRAG.pointerId != null && e.pointerId !== DRAG.pointerId && e.pointerType !== 'mouse') return;
      if (Math.abs(e.clientX - DRAG.startX) > 3 || Math.abs(e.clientY - DRAG.startY) > 3) DRAG.moved = true;
      DRAG.lastX = e.clientX; DRAG.lastY = e.clientY;
      moveGhost(e.clientX, e.clientY);
      const bad = isInvalidDrop(e.clientX, e.clientY);
      setInvalid(bad);
      if (!bad) {
        const idx = dragIndexAt(e.clientX, e.clientY);
        if (idx !== DRAG.overIndex) handleIconDragMove(idx);
      }
      if (!DRAG.raf) DRAG.raf = requestAnimationFrame(autoScrollLoop);
      return;
    }
    /* 还没进入拖拽：手指滑动超过阈值 → 用户是在滚动桌面，取消长按 */
    if (!DRAG.pendingEl) return;
    if (Math.abs(e.clientX - DRAG.startX) > MOVE_TOLERANCE || Math.abs(e.clientY - DRAG.startY) > MOVE_TOLERANCE) {
      clearTimeout(DRAG.longPressTimer);
      DRAG.longPressTimer = null;
      DRAG.pendingEl = null;
    }
  }

  function onDocPointerUp(e) {
    clearTimeout(DRAG.longPressTimer);
    DRAG.longPressTimer = null;
    if (!DRAG.active) { DRAG.pendingEl = null; return; }
    DRAG.pendingEl = null;
    /* 只是长按进入拖拽、并没有真正拖动：回原位、不写库，改为弹快捷菜单（P5）。
       顺序与配置不变；400ms 的点击抑制同样生效，不会顺带把 App 打开。 */
    if (!DRAG.moved && DRAG.overIndex === DRAG.originIndex) {
      const key = DRAG.key;
      cancelIconDrag();
      /* 延后一帧再开菜单：避免同一次手势后续的 click 落到刚出现的遮罩上把菜单点掉 */
      setTimeout(() => openIconMenu(key), 60);
      return;
    }
    if (isInvalidDrop(e.clientX, e.clientY)) {
      cancelIconDrag();
      VP.toast('没放到图标网格里，已取消', true);
      return;
    }
    /* 落点以拖拽过程中最后一次排定的位置为准：松手瞬间不再重算，
       避免手指偏移几个像素把已经看到的顺序改掉 */
    const idx = DRAG.overIndex;
    handleIconDrop(idx);
  }

  function onDocPointerCancel() {
    clearTimeout(DRAG.longPressTimer);
    DRAG.longPressTimer = null;
    DRAG.pendingEl = null;
    if (DRAG.active) cancelIconDrag();
  }

  /* 空壳函数 2：长按进入拖拽模式（图标与时钟通用） */
  function handleIconLongPress(iconId) {
    if (DRAG.active || !DRAG.grid) return false;
    const el = DRAG.grid.querySelector('[data-key="' + String(iconId).replace(/"/g, '\\"') + '"]');
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const isClock = el.dataset.key === CLOCK_KEY;

    DRAG.active = true;
    DRAG.key = iconId;
    DRAG.srcEl = el;
    DRAG.originIndex = [...DRAG.grid.children].indexOf(el);
    DRAG.overIndex = DRAG.originIndex;
    DRAG.grabX = DRAG.startX - rect.left;
    DRAG.grabY = DRAG.startY - rect.top;
    /* 起点若在图标外（外部直接调用）就抓中心 */
    if (DRAG.grabX < 0 || DRAG.grabX > rect.width) DRAG.grabX = rect.width / 2;
    if (DRAG.grabY < 0 || DRAG.grabY > rect.height) DRAG.grabY = rect.height / 2;

    const ghost = el.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.classList.add('app-ghost');
    if (isClock) ghost.classList.add('is-clock');
    ghost.style.left = rect.left + 'px';
    ghost.style.top = rect.top + 'px';
    ghost.style.width = rect.width + 'px';
    ghost.style.height = rect.height + 'px';
    /* 浮起副本挂到 .home 内（而不是 body）：
       1) 主题的 .home .app .ic / .home .clock 规则能继续命中，副本不丢主题样式；
       2) 仍能继承视图节点上的 --icon-size，图标尺寸不再回退默认 50px。
       position:fixed 相对视口，.home 无 transform/filter，定位不受影响。 */
    const home = q('.home', DRAG.view);
    (home || document.body).appendChild(ghost);
    DRAG.ghost = ghost;
    /* 记录本次拖拽开始前的完整顺序（含隐藏时钟），用于「拖回原位静默不写库」 */
    DRAG.originOrder = [...DRAG.grid.children].map((x) => x.dataset.key).filter(Boolean);
    DRAG.scroller = DRAG.grid.parentElement;

    el.classList.add('app-src');          // 原位变成虚线占位框
    DRAG.grid.classList.add('is-dragging');
    if (DRAG.grid.parentElement) DRAG.grid.parentElement.classList.add('is-dragging');
    document.body.classList.add('vp-icon-dragging');
    ensureDragBar();
    setInvalid(false);
    vibrate(12);
    return true;
  }

  /* 空壳函数 3：把图标（或时钟）移到目标位置（插入式移位，其余依次后挪）
     targetIndex = 拖拽项「最终所在的下标」（0 .. count-1）；其余项依次让位，不是两两交换。 */
  function handleIconDragMove(targetIndex) {
    if (!DRAG.active || !DRAG.grid || !DRAG.srcEl) return false;
    const grid = DRAG.grid;
    const el = DRAG.srcEl;
    const kids = [...grid.children];
    const others = kids.filter((x) => x !== el);
    const idx = clamp(Number(targetIndex) || 0, 0, kids.length - 1);
    const ref = others[idx] || null;            // 目标位置后面的那一项；没有就是放到最后

    /* FLIP：先量旧位置，重排后再让其它图标从旧位置滑到新位置 */
    const first = new Map();
    others.forEach((x) => first.set(x, x.getBoundingClientRect()));
    if (ref) { if (el.nextElementSibling !== ref) grid.insertBefore(el, ref); }
    else if (grid.lastElementChild !== el) grid.appendChild(el);

    DRAG.overIndex = idx;
    others.forEach((x) => {
      const a = first.get(x);
      const b = x.getBoundingClientRect();
      const dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) return;
      x.style.transition = 'none';
      x.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      requestAnimationFrame(() => {
        x.style.transition = 'transform .18s cubic-bezier(.22,1,.32,1)';
        x.style.transform = '';
      });
    });
    return true;
  }

  /* 空壳函数 4：松手落位并写入 iconOrder */
  function handleIconDrop(newIndex) {
    if (!DRAG.active || !DRAG.grid) return null;
    const order = [...DRAG.grid.children].map((x) => x.dataset.key).filter(Boolean);
    const key = DRAG.key;
    const index = clamp(Number(newIndex) || 0, 0, order.length - 1);
    const unchanged = DRAG.originOrder && order.join('|') === DRAG.originOrder.join('|');
    endDragVisuals();
    /* 拖回原位（顺序没变）：静默返回，不写库、不弹「已保存」 */
    if (unchanged) return { key: key, index: index, order: order, unchanged: true };
    persistOrder(order)
      .then(() => VP.toast('桌面顺序已保存'))
      .catch(() => VP.toast('顺序保存失败，请重试', true));
    return { key: key, index: index, order: order };
  }

  /* 取消本次拖拽：图标回到原位，不写库 */
  function cancelIconDrag() {
    if (!DRAG.active || !DRAG.grid) return false;
    const grid = DRAG.grid;
    const el = DRAG.srcEl;
    const kids = [...grid.children].filter((x) => x !== el);
    const ref = kids[DRAG.originIndex] || null;
    endDragVisuals();
    if (el && el.parentNode === grid) {
      if (ref) grid.insertBefore(el, ref);
      else grid.appendChild(el);
    }
    return true;
  }

  /* ---------- 长按未移动就松手：图标快捷菜单（P5） ----------
     与拖拽共用同一条长按链路：进入拖拽后没有真正移动就松手，
     不写库、不弹「已保存」，改成开一个快捷菜单。
     菜单里的「打开」走与点击图标完全相同的跳转，不新增打开逻辑。 */
  function openIconMenu(key) {
    const isClock = key === CLOCK_KEY;
    if (isClock) {
      VP.pick({
        title: '桌面时钟',
        options: [
          { value: 'open', label: '时钟设置' },
          { value: 'beauty', label: '主题美化（全局外观）' }
        ],
        onPick: (v) => {
          if (v === 'open') VP.go('clockStyle');
          else if (v === 'beauty') VP.go('beautyTheme');
        }
      });
      return;
    }
    const app = APP_MAP[key];
    if (!app) return;
    VP.pick({
      title: app.n,
      options: [
        { value: 'open', label: '打开' },
        { value: 'beauty', label: '应用美化' },
        { value: 'rename', label: '编辑名称' }
      ],
      onPick: (v) => {
        if (v === 'open') VP.go(key);
        else if (v === 'beauty') VP.go('beautyApp', { appId: key });
        else if (v === 'rename') openRename(key);
      }
    });
  }

  /* 单个应用的名称 / emoji 编辑（与个性化页同一份数据结构 desktopConfig.icons） */
  async function openRename(key) {
    const app = APP_MAP[key];
    if (!app) return;
    const s = await VP.store.getSettings();
    const cfg = s.desktopConfig || {};
    const cur = (cfg.icons || {})[key] || {};
    VP.alert({
      title: '编辑名称 · ' + app.n,
      html: `<input class="inp" id="dskLabel" value="${VP.esc(cur.label || app.n)}" placeholder="${VP.esc(app.n)}">
        <input class="inp" id="dskEmoji" value="${VP.esc(cur.emoji || '')}" placeholder="emoji 图标（可留空）" style="margin-top:8px">
        <p style="margin:8px 0 0;font-size:11.5px;color:var(--ink-3)">名称留空恢复默认；emoji 填一个表情可替换图标（如 🌳 💬）。</p>`,
      okText: '保存',
      onOk: async () => {
        const labelEl = document.getElementById('dskLabel');
        const emojiEl = document.getElementById('dskEmoji');
        const label = (labelEl ? labelEl.value : '').trim();
        const emoji = (emojiEl ? emojiEl.value : '').trim().slice(0, 2);
        cfg.icons = { ...(cfg.icons || {}), [key]: { label: label || app.n, emoji } };
        await VP.store.saveSettings({ desktopConfig: cfg });
        VP.toast('名称已更新');
        VP.rerender();
      }
    });
  }

  async function persistOrder(order) {
    const s = await VP.store.getSettings();
    const next = { ...s.desktopConfig, iconOrder: normalizeOrder(order) };
    await VP.store.saveSettings({ desktopConfig: next });
    return next.iconOrder;
  }

  /* 空壳函数 5：恢复默认排序 */
  async function resetIconOrder() {
    if (DRAG.active) cancelIconDrag();
    const s = await VP.store.getSettings();
    const next = { ...s.desktopConfig, iconOrder: (VP.store.DEFAULT_ICON_ORDER || APP_KEYS).slice() };
    await VP.store.saveSettings({ desktopConfig: next });
    hideDragBar();
    VP.toast('已恢复默认排序');
    VP.rerender();
    return next.iconOrder;
  }

  /* 供设置页 / 测试调用 */
  VP.desktopDrag = {
    initIconDrag, handleIconLongPress, handleIconDragMove, handleIconDrop, resetIconOrder,
    cancelIconDrag, openIconMenu, openRename, normalizeOrder, APP_KEYS,
    state: DRAG
  };

  /* 时钟渲染全部交给 VP.clock（js/clock.js）：这里只负责挂节点与启动定时刷新，
     时钟自身的外观 / 格式 / 配色都在 clockConfig 里，改配置不动这两段。 */
  function renderClock(view) {
    if (!clockCfg || clockCfg.widgetEnable === false) { VP.clock.stopClockTimer(); return; }
    clockTimer = VP.clock.startClockTimer(view, clockCfg);
  }

  function makeClock() {
    return VP.clock.renderDesktopClockWidget(clockCfg);
  }

  function makeApp(a) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'app';
    b.dataset.key = a.k;
    b.innerHTML = `<span class="ic">
        ${a.emoji ? `<span class="emoji">${VP.esc(a.emoji)}</span>` : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">${a.svg}</svg>`}
      </span><span class="nm">${VP.esc(a.label)}</span>`;
    b.onclick = () => {
      /* 长按拖拽结束后的那一下不算点击，避免误开 App */
      if (Date.now() - lastDragEndAt < 400) return;
      if (a.k === 'chats' || a.k === 'chatsAlt') {
        if (VP.space) VP.space.set(a.k === 'chatsAlt' ? 'alt' : 'main');
        VP.go('chats');
      } else VP.go(a.k);
    };
    return b;
  }

  async function render() {
    const settings = await VP.store.getSettings();
    const cfg = settings.desktopConfig || {};
    const cols = Number(cfg.cols) || 4;
    clockCfg = settings.clockConfig || (VP.store.CLOCK_DEFAULT || null);

    /* 顺序以 iconOrder 为准：老数据缺字段 / 新增 App / 删除 App 残留在这里一次性补齐并落库 */
    const order = normalizeOrder(cfg.iconOrder);
    if (order.join('|') !== (Array.isArray(cfg.iconOrder) ? cfg.iconOrder : []).join('|')) {
      cfg.iconOrder = order;
      VP.store.saveSettings({ desktopConfig: cfg }).catch(() => { });
    }

    const view = VP.h('view');
    view.innerHTML = `
      <div class="home" id="homeWall">
        <div class="pages"></div>
        <div class="dock"><div class="bar"></div></div>
      </div>`;

    // 壁纸：默认 / 老默认值 → 跟随美化主题（CSS 变量绘制）；自定义渐变或图片才写 inline
    const LEGACY_DARK = 'radial-gradient(120% 80% at 20% 0%,#1f2a38 0%,#10151c 55%,#0c1016 100%)';
    const DEFAULT_WALL = (VP.store && VP.store.DEFAULT_DESKTOP_WALL) || '';
    const wallCfg = cfg.wallpaper || {};
    const wall = view.querySelector('#homeWall');
    if (wallCfg.type === 'image' && wallCfg.value) {
      wall.dataset.wall = 'custom';
      wall.style.background = `url(${wallCfg.value}) center/cover no-repeat`;
    } else if (wallCfg.type === 'gradient' && wallCfg.value
      && wallCfg.value !== LEGACY_DARK && wallCfg.value !== DEFAULT_WALL) {
      wall.dataset.wall = 'custom';
      wall.style.background = wallCfg.value;
    } else {
      /* 跟随主题：不写 inline background，让 .home 读 --desk-bg（切预设/夜间即时生效） */
      wall.dataset.wall = 'theme';
      wall.style.background = '';
    }
    /* 状态栏与壁纸融合：状态栏在 .home 之外，默认透明会露出 --screen 纯色，
       与壁纸（渐变 / 图片）在 y=44 处产生色缝。把壁纸同源背景同步到全局状态栏，
       离开桌面时由 app.js 清除，避免残留到其它页面。 */
    const darkWall = document.documentElement.getAttribute('data-theme') === 'dark'
      || document.documentElement.getAttribute('data-beautify') === 'night';
    const sb = document.getElementById('statusbar');
    if (sb) {
      /* 夜间/暗夜下自定义浅色壁纸会被蒙层压暗，状态栏改用深色 --desk-bg，
         避免「浅色状态栏 + 浅色时间文字」不可读。 */
      if (wall.dataset.wall === 'custom' && !darkWall) {
        sb.style.background = wall.style.background;
        sb.style.backgroundSize = 'cover';
        sb.style.backgroundPosition = 'top center';
      } else {
        sb.style.background = 'var(--desk-bg)';
        sb.style.backgroundSize = 'cover';
        sb.style.backgroundPosition = 'top center';
      }
    }

    // 图标尺寸自适应：全屏取视口宽；外壳模式取 .screen 实际内容宽（大屏/缩小窗口时壳会放宽到 520px，
    // 不能再写死 391，否则图标占比偏低、桌面松散）。约单元格的 62%。
    const isFull = document.body.classList.contains('vp-full')
      || window.matchMedia('(max-width:520px)').matches;
    let screenW = isFull ? window.innerWidth : 391;
    if (!isFull) {
      const screenEl = document.querySelector('.screen');
      if (screenEl && screenEl.clientWidth) screenW = screenEl.clientWidth;
    }
    const cellW = (screenW - 44 - (cols - 1) * 6) / cols;
    const iconSize = Math.max(42, Math.min(60, Math.round(cellW * 0.62)));
    view.style.setProperty('--icon-size', iconSize + 'px');

    /* 单页网格：行数随图标数量自动增加，超过一屏时纵向滚动，不设上限也不溢出 */
    const pagesEl = view.querySelector('.pages');
    pagesEl.style.cssText = 'flex:1;overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch;overscroll-behavior:contain';
    const grid = document.createElement('div');
    grid.className = 'grid';
    grid.id = 'deskGrid';
    grid.style.gridTemplateColumns = `repeat(${cols},1fr)`;
    /* 时钟与图标同属一个网格、按 iconOrder 顺序渲染：时钟占满整行（1 / -1），
       因此它既能在最上面，也能被拖到任意两行之间、乃至最下面。 */
    order.forEach((k) => {
      if (k === CLOCK_KEY) {
        /* 时钟总开关关闭时仍保留节点但 display:none（不占位）：
           这样 DOM 顺序始终包含 clock，拖拽其它图标落库时不会把隐藏的时钟重置到最前。 */
        const clk = makeClock();
        if (clockCfg && clockCfg.widgetEnable === false) clk.style.display = 'none';
        grid.appendChild(clk);
        return;
      }
      const custom = (cfg.icons || {})[k] || {};
      const base = APP_MAP[k];
      grid.appendChild(makeApp({ ...base, label: custom.label || base.n, emoji: custom.emoji || '' }));
    });
    pagesEl.appendChild(grid);

    renderClock(view);
    initIconDrag(view, cols);
    return view;
  }
  VP.registerView('desktop', render);

  /* ===== 锁屏（可选 · 跟随主题/夜间模式，不再写死浅色） ===== */
  function renderLock() {
    const view = VP.h('view');
    view.className = 'view lock';
    view.style.background = 'var(--theme-base)';
    view.innerHTML = `
      <div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:var(--ink);gap:18px">
        <div style="text-align:center">
          <div style="font-size:64px;font-weight:200;letter-spacing:-.02em;color:var(--desk-ink,var(--ink))" id="lockTime"></div>
          <div style="font-size:13px;color:var(--ink-2);margin-top:6px" id="lockDate"></div>
        </div>
        <button style="margin-top:60px;border:1px solid var(--line);background:var(--card);color:var(--ink-2);border-radius:30px;padding:10px 30px;font-size:14px;font-family:inherit;cursor:pointer;box-shadow:var(--ui-shadow-sm)" id="unlockBtn">轻触解锁</button>
        <p style="font-size:11px;color:var(--ink-3)">纯本地解锁逻辑，无任何验证</p>
      </div>`;
    const tick = () => {
      const n = new Date();
      const p = (x) => String(x).padStart(2, '0');
      view.querySelector('#lockTime').textContent = `${p(n.getHours())}:${p(n.getMinutes())}`;
      view.querySelector('#lockDate').textContent = `${n.getMonth() + 1}月${n.getDate()}日 星期${['日', '一', '二', '三', '四', '五', '六'][n.getDay()]}`;
    };
    tick();
    /* 锁屏时钟交给 viewLife 托管，解锁 / 切页都会自动清掉 interval 与监听 */
    const t = VP.viewLife ? VP.viewLife.interval(view, tick, 10000) : setInterval(tick, 10000);
    view.querySelector('#unlockBtn').onclick = () => { clearInterval(t); VP.home(); };
    return view;
  }
  VP.registerView('lock', renderLock);
})();
