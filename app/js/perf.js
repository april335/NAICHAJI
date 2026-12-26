/* ===== perf.js · 首屏耗时日志 + 视图生命周期中枢 =====
   本项目是零构建纯 H5，没有 Vue 的 router.beforeEach / onMounted。
   等价链路是：VP.go() → app.js show()（先清空 content → await renderFn → 最后 appendChild）。
   只要 renderFn 里 await 了一个 Char / 网络请求，整页 DOM 就要等回包才挂载 ——
   这就是「1 个角色也白屏 30 秒」的根因（与数据量无关）。
   本模块提供两件事：
     1) VP.perf    ：console.time / timeEnd 分段耗时日志 + 首屏 firstPaintMs 报告
     2) VP.viewLife：切换视图时清理定时器 / 监听 / 后台任务；defer 让重活在
                     appendChild 之后才启动，首屏优先、Char 请求后台化。
   开关：URL 带 ?perf=1 或 localStorage['vp.perf']='1' 时打印详细日志；
        关闭时静默，但仍记录 VP.perf.report() 供验收读取。 */
(() => {
  'use strict';

  const now = () => (typeof performance !== 'undefined' && performance.now)
    ? performance.now() : Date.now();

  /* ==================== 1. 耗时日志 ==================== */
  let enabled = false;
  try {
    const q = (typeof location !== 'undefined' && location.search) || '';
    enabled = /[?&]perf=1/.test(q)
      || (typeof localStorage !== 'undefined' && localStorage.getItem('vp.perf') === '1');
  } catch (e) { enabled = false; }

  const timers = new Map();
  let nav = null;
  let lastNav = null;

  function host() { return nav || lastNav; }

  function beginNav(id, extra) {
    nav = {
      id, from: VP.currentView || '', t0: now(), at: Date.now(),
      renderMs: null, firstPaintMs: null, deferred: [], stages: [],
      extra: extra || {}
    };
    lastNav = nav;
    if (enabled) { try { console.time('[VP] nav ' + id + ' → firstPaint'); } catch (e) { } }
    mark('nav.start');
    return nav;
  }
  function navActive() { return !!nav; }

  function mark(stage, detail) {
    const h = host();
    if (!h) return;
    h.stages.push({ stage, t: Math.round(now() - h.t0), detail: detail || '' });
  }

  function time(label) {
    timers.set(label, now());
    if (enabled) { try { console.time('[VP] ' + label); } catch (e) { } }
  }
  function timeEnd(label, stage) {
    const s = timers.get(label);
    const cost = s == null ? 0 : Math.round(now() - s);
    timers.delete(label);
    if (enabled) { try { console.timeEnd('[VP] ' + label); } catch (e) { } }
    const h = host();
    if (h) {
      h.stages.push({ stage: stage || label, t: Math.round(now() - h.t0), cost, detail: label });
      if (stage === 'render.done') h.renderMs = cost;
    }
    return cost;
  }

  function endNav() {
    if (!nav) return lastNav;
    nav.firstPaintMs = Math.round(now() - nav.t0);
    mark('firstPaint');
    if (enabled) {
      try { console.timeEnd('[VP] nav ' + nav.id + ' → firstPaint'); } catch (e) { }
      try {
        console.groupCollapsed('[VP] 首屏耗时 ' + nav.id + '：' + nav.firstPaintMs + 'ms'
          + '（render ' + (nav.renderMs == null ? '-' : nav.renderMs) + 'ms）');
        nav.stages.forEach(s => console.log(
          ('     ' + s.t).slice(-6) + 'ms  ' + s.stage
          + (s.cost != null ? '  [' + s.cost + 'ms]' : '')
          + (s.detail && s.detail !== s.stage ? '  ' + s.detail : '')));
        console.groupEnd();
      } catch (e) { }
    }
    const out = nav;
    nav = null;
    return out;
  }

  function report() {
    const h = host();
    if (!h) return null;
    return {
      id: h.id, from: h.from, at: h.at,
      renderMs: h.renderMs,
      firstPaintMs: h.firstPaintMs == null ? Math.round(now() - h.t0) : h.firstPaintMs,
      deferred: h.deferred.slice(), stages: h.stages.slice()
    };
  }

  /* 排到首屏之后的空闲时段：requestIdleCallback 优先，老环境退化到宏任务 */
  function idle(fn) {
    if (typeof requestIdleCallback === 'function') {
      try { return requestIdleCallback(fn, { timeout: 3000 }); } catch (e) { /* 退化 */ }
    }
    return setTimeout(fn, 0);
  }

  VP.perf = {
    beginNav, endNav, navActive, mark, time, timeEnd, report, idle,
    enable() { enabled = true; }, disable() { enabled = false; },
    isEnabled() { return enabled; },
    get last() { return lastNav; }
  };

  /* ==================== 2. 视图生命周期 ====================
     每个 view 元素挂一个 ctx；切换视图时统一 dispose：
     清定时器 / interval / 事件监听，并标记后台任务 cancelled。 */
  let currentCtx = null;
  /* 渲染函数执行期间新视图尚未 appendChild，此时登记的守卫先暂存，attach 时落到新视图 ctx */
  let pendingGuard = null;

  function ctxOf(el, create) {
    if (!el) return null;
    if (!el._vpLife && create) {
      el._vpLife = {
        el, cancelled: false,
        timers: new Set(), intervals: new Set(), controllers: new Set(),
        listeners: [], cleanups: [], deferred: []
      };
    }
    return el._vpLife || null;
  }

  function dispose(c) {
    if (!c || c.cancelled) return 0;
    c.cancelled = true;
    let n = 0;
    c.timers.forEach(id => { clearTimeout(id); n++; });
    c.intervals.forEach(id => { clearInterval(id); n++; });
    /* 离开页面时中断本页发起的在途请求（含流式），不再占连接与主线程 */
    c.controllers.forEach(ctrl => {
      try { ctrl._vpViewAborted = true; ctrl.abort(); n++; } catch (e) { }
    });
    c.controllers.clear();
    c.listeners.forEach(x => {
      try { x.target.removeEventListener(x.type, x.fn, x.opts); n++; } catch (e) { }
    });
    c.cleanups.forEach(fn => { try { fn(c); n++; } catch (e) { } });
    c.timers.clear(); c.intervals.clear();
    c.listeners.length = 0; c.cleanups.length = 0; c.deferred.length = 0;
    return n;
  }

  function leaveCurrent() {
    pendingGuard = null;
    if (!currentCtx) return 0;
    const n = dispose(currentCtx);
    currentCtx = null;
    return n;
  }

  function attach(el) {
    if (currentCtx && currentCtx.el === el) return currentCtx;
    const g = pendingGuard;               // 先取出，leaveCurrent 会清空暂存
    leaveCurrent();
    currentCtx = ctxOf(el, true);
    if (g) currentCtx.guard = g;
    return currentCtx;
  }

  function defer(el, fn, label) {
    const c = ctxOf(el, true);
    c.deferred.push({ fn, label: label || 'task' });
    return c;
  }

  /* 首屏 appendChild 之后才调用：任务排到下一个宏任务，浏览器先画首屏 */
  function runDeferred(el) {
    const c = ctxOf(el, false);
    if (!c || !c.deferred.length) return 0;
    const tasks = c.deferred.splice(0);
    tasks.forEach(t => {
      const tid = setTimeout(() => {
        c.timers.delete(tid);
        if (c.cancelled) return;
        const t0 = now();
        const h = host();
        if (h) h.deferred.push({ label: t.label, startMs: Math.round(t0 - h.t0) });
        try {
          const p = t.fn(c);
          if (p && typeof p.then === 'function') {
            p.then(() => {
              const hh = host();
              if (hh) hh.deferred.push({ label: t.label + '.done', costMs: Math.round(now() - t0) });
            }).catch(e => console.warn('[VP] 挂载后任务失败：' + t.label, e));
          }
        } catch (e) { console.warn('[VP] 挂载后任务异常：' + t.label, e); }
      }, 0);
      c.timers.add(tid);
    });
    return tasks.length;
  }

  function timer(el, fn, ms) {
    const c = ctxOf(el, true);
    const tid = setTimeout(() => {
      c.timers.delete(tid);
      if (!c.cancelled) { try { fn(); } catch (e) { console.warn('[VP] 定时任务异常', e); } }
    }, ms);
    c.timers.add(tid);
    return tid;
  }

  function interval(el, fn, ms) {
    const c = ctxOf(el, true);
    const tid = setInterval(() => {
      if (!c.cancelled) { try { fn(); } catch (e) { console.warn('[VP] 周期任务异常', e); } }
    }, ms);
    c.intervals.add(tid);
    return tid;
  }

  function on(el, target, type, fn, opts) {
    const c = ctxOf(el, true);
    const t = target || el;
    t.addEventListener(type, fn, opts);
    c.listeners.push({ target: t, type, fn, opts });
    return fn;
  }

  function cleanup(el, fn) {
    const c = ctxOf(el, true);
    c.cleanups.push(fn);
    return fn;
  }

  /* 离开守卫：由编辑页登记「是否有未保存修改」，所有导航入口（返回 / Esc / Home /
     replace）统一先问它，避免只绑 [data-back] 被其它入口绕过丢草稿。 */
  function setGuard(fn) {
    const val = typeof fn === 'function' ? fn : null;
    const c = currentCtx || ctxOf(document.querySelector('#content .view'), false);
    if (c) c.guard = val; else pendingGuard = val;
    return c;
  }
  function getGuard() {
    if (currentCtx && typeof currentCtx.guard === 'function') return currentCtx.guard;
    return typeof pendingGuard === 'function' ? pendingGuard : null;
  }
  function clearGuard() {
    pendingGuard = null;
    if (currentCtx) currentCtx.guard = null;
  }

  /* 登记一个在途请求的 AbortController 到当前视图；切页时自动 abort。
     返回注销函数，请求结束（成功/失败/超时）后调用，避免集合无限增长。 */
  function trackRequest(ctrl) {
    const c = currentCtx;
    if (!c || !ctrl || typeof ctrl.abort !== 'function') return () => { };
    c.controllers.add(ctrl);
    return () => c.controllers.delete(ctrl);
  }

  VP.viewLife = {
    attach, defer, runDeferred, timer, interval, on, cleanup, trackRequest,
    setGuard, getGuard, clearGuard,
    leaveCurrent, dispose, cancel(el) { const c = ctxOf(el, false); return c ? dispose(c) : 0; },
    current() { return currentCtx; },
    /* 测试用：读取状态 */
    stats() {
      const c = currentCtx;
      return c ? {
        cancelled: c.cancelled, timers: c.timers.size, intervals: c.intervals.size,
        controllers: c.controllers.size,
        listeners: c.listeners.length, cleanups: c.cleanups.length, deferred: c.deferred.length
      } : null;
    }
  };
})();
