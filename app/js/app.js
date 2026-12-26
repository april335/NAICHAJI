/* ===== app.js · 视图注册中心 / 导航栈 / 状态栏 / 启动引导 ===== */
(() => {

  /* ---------- 真机全屏模式：手机浏览器打开时去掉桌面预览外壳 ---------- */
  const portrait = window.innerHeight > window.innerWidth;
  const isMobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
    || (navigator.maxTouchPoints > 1 && portrait && window.innerWidth < 600);
  if (isMobile) document.body.classList.add('vp-full');

  /* ---------- 主题渐变层重绘（iOS Safari 兼容） ----------
     主题变量一变，Safari 有时不会立刻重绘这个 fixed 图层的渐变（表现为中间一段颜色停在旧值）。
     先摘掉 transform 丢掉旧的合成层缓存，强制一次重排，再重新挂回 translateZ(0) 让它重新合成。 */
  /* ---------- 主题变量刷新 ----------
     1) 全屏渐变层重挂 translateZ(0)，让 iOS Safari 重建合成层、重新绘制渐变；
     2) 桌面层（.home）若为「跟随主题」壁纸：清掉可能残留的 inline background 并强制重排，
        确保切换预设 / 夜间后 --desk-* 变量立即作用到桌面容器（自定义壁纸不动）。 */
  VP.themeLayerRepaint = () => {
    const el = document.getElementById('bgGradientLayer');
    if (el) {
      el.style.transform = 'none';
      void el.offsetHeight;
      el.style.transform = 'translateZ(0)';
    }
    const home = document.querySelector('.home');
    if (home) {
      if (home.dataset.wall !== 'custom') {
        home.dataset.wall = 'theme';
        home.style.background = '';
      }
      void home.offsetHeight;
    }
  };

  /* ---------- 主题（夜间模式） ---------- */
  VP.applyTheme = (theme) => {
    const dark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    const sb = document.getElementById('statusbar');
    if (sb) sb.classList.toggle('on-dark', dark);
    VP.themeLayerRepaint();
  };

  /* ---------- 美化主题（配色预设） ---------- */
  VP.applyBeautify = (key) => {
    const k = String(key || 'default');
    document.documentElement.setAttribute('data-beautify', k);
    VP.themeLayerRepaint();
  };

  /* ---------- 视图注册与导航栈 ---------- */
  const views = VP._views;

  const stack = []; // [{ id, params }]
  VP.currentView = null;

  /* ---------- 离开守卫统一入口 ----------
     编辑页通过 VP.viewLife.setGuard(fn) 登记是否 dirty；go/back/home/replace/replaceTop/backTo
     全部先走这里，确认框弹出期间挡住重复触发。保存 / 删除等有意的离开走 clearGuard 豁免。 */
  function guardProceed(run) {
    const guard = (VP.viewLife && VP.viewLife.getGuard) ? VP.viewLife.getGuard() : null;
    if (typeof guard !== 'function') { run(); return; }
    let dirty = false;
    try { dirty = !!guard(); } catch (e) { dirty = false; }
    if (!dirty) { run(); return; }
    const mask = document.getElementById('maskGeneric');
    if (mask && mask.classList.contains('show')) return;
    VP.confirm('有未保存的修改', '当前编辑内容尚未保存，直接离开将丢失这些修改。', () => {
      if (VP.viewLife && VP.viewLife.clearGuard) VP.viewLife.clearGuard();
      run();
    });
  }

  /* 离开恋恋应用（回桌面 / 去聊天 / 去别的应用）时，
     先把本轮事件封口成摘要写入长期记忆档案 —— 对应「恋恋软件退出时同步」。
     这是本项目的「路由守卫」等价物：只做两个轻量字符串判断，
     真正的封口（journal 压缩 + 多个 IDB 事务）排到首屏渲染后的空闲时段，
     绝不在跳转同步链上执行，避免与通讯页首屏读库抢连接、拖慢挂载。 */
  function sealIfLeavingLove(nextId) {
    const prev = VP.currentView || '';
    if (!/^love/.test(prev)) return;
    if (/^love/.test(nextId || '')) return;
    const perf = VP.perf;
    if (perf) perf.mark('guard.loveSeal.scheduled');
    const deferToIdle = perf ? perf.idle : (fn) => setTimeout(fn, 0);
    deferToIdle(() => {
      try {
        if (perf) perf.time('guard.loveSeal');
        if (VP.loveMem && VP.loveMem.sealAll) VP.loveMem.sealAll();
        if (perf) perf.timeEnd('guard.loveSeal', 'guard.loveSeal.done');
      } catch (e) { /* 封口失败不影响跳转，journal 已同步落盘 */ }
    });
  }

  async function show(id, params) {
    const perf = VP.perf;
    /* 计时从 VP.go / router.replace 开始；直接调 show（rerender / 启动引导）时兜底起一段 */
    if (perf && !perf.navActive()) perf.beginNav(id, { via: 'show' });
    const content = document.getElementById('content');
    const renderFn = views[id];
    if (!renderFn) { console.warn('未注册的视图：', id); return; }

    /* 路由跳转 / 重绘：锚定菜单必须立刻收起，否则会脱离原气泡悬挂在下一页 */
    if (VP.msgMenu && VP.msgMenu.close) VP.msgMenu.close();
    /* 先清理上一个视图：定时器 / interval / 事件监听 / 挂载后后台任务全部撤销。
       恋恋页面离开后不会再有任务驻留主线程阻塞通讯页渲染。 */
    if (VP.viewLife) VP.viewLife.leaveCurrent();
    content.innerHTML = '';
    /* 切换视图时清掉旧页面对通讯首屏数据的订阅，避免已卸载页面被后台刷新误更新 */
    if (VP.chatsData && VP.chatsData.resetSubscribers) VP.chatsData.resetSubscribers();
    if (perf) perf.mark('container.cleared');

    let el;
    if (perf) perf.time('render.' + id);
    try { el = await renderFn(params || {}); }
    catch (e) {
      console.error('视图渲染失败', id, e);
      el = VP.h('view');
      el.innerHTML = `<div class="nav"><button class="back" data-back>←</button><div class="title">出错了</div></div>
        <div class="body"><div class="empty">页面渲染失败：${VP.esc(e.message || e)}<br>请返回重试</div></div>`;
    }
    if (perf) perf.timeEnd('render.' + id, 'render.done');
    el.classList.add('view');
    if (!el.classList.contains('active')) el.classList.add('active');
    /* 视图作用域标记：CSS 按页面精准覆盖（仿微信视觉层只命中对话通讯模块，不波及其它 App） */
    el.dataset.view = id;
    if (/^(chats|contacts|moments|mine|chat|groupChat|groupList|chatSetting|chatNotify|chatBackground|chatsettings|chatsettingsNotify|chatsettingsAi|stickerManage|wallet|walletLogs)$/.test(id)) el.dataset.wx = '1';
    /* 应用级美化：把「当前视图属于哪个应用」标到 data-app 上，并按该应用的配置补 data-appskin
       与用户 token。未配置的应用不会写任何属性（= 完全跟随全局主题，行为与改动前一致）。 */
    if (VP.appbeauty) VP.appbeauty.apply(el, id);

    /* 【首屏优先】渲染函数一返回立刻挂载，绝不等 Char / 网络请求。
       重型初始化统一用 VP.viewLife.defer 登记，在下面 runDeferred 才启动。 */
    content.appendChild(el);
    /* 所有导航返回按钮统一换成同款加粗 SVG（只改图标，不改事件与跳转） */
    if (VP.normalizeBackIcons) VP.normalizeBackIcons(el);
    if (VP.viewLife) VP.viewLife.attach(el);
    if (perf) { perf.mark('mounted'); perf.endNav(); }  // firstPaintMs 定格在挂载完成

    // 视图切换后重建各操作的独立结果条（保证提示跨页面常驻、不被覆盖丢失）
    if (VP.renderFeedback) VP.renderFeedback(el);
    VP.currentView = id;
    // 状态栏文字颜色跟随当前主题（夜间模式用浅色文字）
    const darkTheme = document.documentElement.getAttribute('data-theme') === 'dark';
    document.getElementById('statusbar').classList.toggle('on-dark', darkTheme);
    // 桌面壁纸只属于桌面视图：非桌面页清除状态栏上的壁纸背景，恢复透明（露出 --screen）
    if (id !== 'desktop') {
      const sb = document.getElementById('statusbar');
      if (sb) { sb.style.background = ''; sb.style.backgroundSize = ''; sb.style.backgroundPosition = ''; }
    }
    // 全局兜底：任意界面（含报错页）的左箭头 ← 均可返回上一级
    const backBtn = el.querySelector('[data-back]');
    if (backBtn && !backBtn.onclick) backBtn.addEventListener('click', () => VP.back());
    const body = el.querySelector('.body, .chat-body');
    if (body) body.scrollTop = body.scrollTop; // 保持滚动位置语义

    /* 首屏已可见，再执行后台重活（消息读取 / 初遇开场白 / 绑定邀请 Char 请求…） */
    if (VP.viewLife) VP.viewLife.runDeferred(el);
  }

  /* 进入通讯体系任意页面时兜底预加载首屏数据：同步触发、不 await，
     与路由跳转并行；load 内部去重，恋恋点击事件已触发过时不会产生第二次请求。 */
  function maybePreloadChats(id) {
    if (!VP.chatsData) return;
    if (/^(chats|chat|contacts|moments)$/.test(id || '')) VP.chatsData.preload();
  }
  VP.go = (id, params) => guardProceed(() => {
    if (VP.perf) VP.perf.beginNav(id, { via: 'go' });
    maybePreloadChats(id);
    sealIfLeavingLove(id);    stack.push({ id, params: params || {} });
    show(id, params);
  });
  VP.back = () => guardProceed(() => {
    if (stack.length > 1) stack.pop();
    const top = stack[stack.length - 1] || { id: 'desktop', params: {} };
    sealIfLeavingLove(top.id);
    show(top.id, top.params);
  });
  VP.home = () => guardProceed(() => {
    sealIfLeavingLove('desktop');
    stack.length = 0;
    stack.push({ id: 'desktop', params: {} });
    show('desktop', {});
  });
  /* 用目标页替换当前栈顶（不新增历史层级、不丢弃下层）：
     开场准备向导完成后进舞台、舞台内跳转后回到舞台等场景用，避免返回键退回向导。 */
  VP.replaceTop = (id, params) => guardProceed(() => {
    params = params || {};
    if (VP.perf) VP.perf.beginNav(id, { via: 'replaceTop' });
    maybePreloadChats(id);
    sealIfLeavingLove(id);
    if (stack.length) stack[stack.length - 1] = { id, params };
    else stack.push({ id, params });
    show(id, params);
  });
  /* 回到栈中最近一次出现的某个视图（并丢弃它上面的层级）；栈里没有则直接 go */
  VP.backTo = (id, params) => {
    let done = false;
    guardProceed(() => {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i] && stack[i].id === id) {
          stack.length = i + 1;
          if (params) stack[i] = { id, params };
          sealIfLeavingLove(id);
          show(id, (stack[i] && stack[i].params) || {});
          done = true;
          return;
        }
      }
      VP.go(id, params || {});
    });
    return done;
  };

  /* ---------- 显式路由（删除角色等「不可回退」跳转专用） ----------
     本项目是零构建 H5，没有 URL 路由，因此以「路径 → 视图 id」映射 + 导航栈替换
     实现 router.replace('/chat') 的语义：直接把栈重置成目标页，绝不使用
     history.back() / VP.back()。这样从会话页点进详情页再删除角色时，
     不会退回那个已被删除的会话页造成报错或白屏。 */
  const ROUTES = {
    '/': 'desktop', '/desktop': 'desktop',
    '/chat': 'chats', '/chat/contacts': 'contacts', '/chat/moments': 'moments'
  };
  VP.router = {
    resolve(path) {
      if (!path) return 'desktop';
      if (ROUTES[path]) return ROUTES[path];
      if (VP._views[path]) return path;   // 也允许直接传视图 id
      return 'desktop';
    },
    replace(path, params) {
      const id = this.resolve(path);
      params = params || {};
      guardProceed(() => {
        if (VP.perf) VP.perf.beginNav(id, { via: 'replace' });
        maybePreloadChats(id);
        sealIfLeavingLove(id);
        stack.length = 0;                  // 丢弃详情页 / 会话页等全部历史层级
        stack.push({ id: 'desktop', params: {} });
        if (id !== 'desktop') stack.push({ id, params });
        show(id, params);
      });
      return id;
    },
    go(path, params) { return VP.go(this.resolve(path), params); },
    /* 重置为「桌面 → base → target」两层可见历史并打开 target（线下舞台回线上聊天用：
       回退时落在线上会话列表 base='chats'，而不是退回线下页） */
    replaceTo(baseId, id, params) {
      params = params || {};
      guardProceed(() => {
        if (VP.perf) VP.perf.beginNav(id, { via: 'replaceTo' });
        maybePreloadChats(id);
        sealIfLeavingLove(id);
        stack.length = 0;
        stack.push({ id: 'desktop', params: {} });
        if (baseId && baseId !== 'desktop') stack.push({ id: baseId, params: {} });
        stack.push({ id, params });
        show(id, params);
      });
      return id;
    },
    current() { return VP.currentView; }
  };

  /* 回到「聊天」主界面（会话列表）：清掉中间层级，
     避免从新建人设表单 / 其它 tab 进入对话后按 ← 退回那些页面 */
  VP.toChats = () => VP.router.replace('/chat');
  /* 回到恋恋首页：主通讯里完成绑定邀请后跳回，避免 ← 又退回那一段会话 */
  VP.toLove = () => guardProceed(() => {
    sealIfLeavingLove('love');
    stack.length = 0;
    stack.push({ id: 'desktop', params: {} });
    stack.push({ id: 'love', params: {} });
    show('love', {});
  });
  VP.rerender = () => {
    const top = stack[stack.length - 1];
    if (top) show(top.id, top.params);
  };

  /* ---------- 状态栏时钟 ---------- */
  function tickStatus() {
    const n = new Date();
    const p = (x) => String(x).padStart(2, '0');
    document.getElementById('sbTime').textContent = `${p(n.getHours())}:${p(n.getMinutes())}`;
  }
  tickStatus();
  setInterval(tickStatus, 10000);

  /* ---------- 全局返回键（部分安卓浏览器物理返回近似） ---------- */
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && stack.length > 1) VP.back();
  });

  /* ---------- 退出时把本轮事件封口写入恋恋长期记忆档案 ----------
     journal 在事件发生时已同步写 localStorage，这里只做「封口 + 摘要 + 尝试入库」，
     即使 pagehide 阶段来不及完成 IDB 事务，下次启动 flushAll 也会补上。 */
  const sealLoveMemory = () => {
    try { if (VP.loveMem && VP.loveMem.sealAll) VP.loveMem.sealAll(); } catch (e) { /* 忽略 */ }
  };
  /* ---------- 退出 / 退到后台时把「待整理」的记忆补一条 ----------
     只处理已达标（due）且开了「会话结束补记」的会话；pagehide 阶段来不及完成也没关系，
     下次启动时由 memoryResumeFlush 补上（同一区间幂等，不会重复写）。 */
  const sealMemory = () => {
    try { if (VP.store.flushMemoryOnLeave) VP.store.flushMemoryOnLeave(); } catch (e) { /* 忽略 */ }
  };
  window.addEventListener('pagehide', sealLoveMemory);
  window.addEventListener('beforeunload', () => { sealLoveMemory(); sealMemory(); });
  window.addEventListener('pagehide', sealMemory);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { sealLoveMemory(); sealMemory(); }
  });

  /* ---------- 多标签页同步 ----------
     其它标签页写库后通过 BroadcastChannel / storage ping 广播；本页失效首屏缓存，
     非编辑态页面自动重绘，编辑 / 聊天输入中的页面只提示不打断。 */
  let syncTimer = null;
  function onRemoteChange(msg) {
    if (!msg || msg.app !== 'VirtualPhoneAIWorld') return;
    try { if (VP.chatsData && VP.chatsData.invalidate) VP.chatsData.invalidate(); } catch (e) { /* 忽略 */ }
    const cur = VP.currentView || '';
    if (/^(roleEdit|offlineProspectForm|offlineStage|offlineStageSettings|offlineGuide)$/.test(cur)) {
      VP.toast('其它标签页已更新数据，当前编辑内容不受影响');
      return;
    }
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      if (!VP.currentView || !document.querySelector('#content .view')) return;
      try { VP.rerender(); } catch (e) { /* 忽略 */ }
      VP.toast('其它标签页已更新，当前页已刷新');
    }, 200);
  }
  let lastSyncTs = 0;
  function acceptSync(msg) {
    if (!msg || msg.app !== 'VirtualPhoneAIWorld') return;
    const ts = Number(msg.ts) || 0;
    if (ts && ts <= lastSyncTs) return;
    lastSyncTs = ts || Date.now();
    onRemoteChange(msg);
  }
  function setupSync() {
    try {
      if (VP.db && VP.db.syncChannel) {
        VP.db.syncChannel.onmessage = (e) => acceptSync(e && e.data);
      }
    } catch (e) { /* 忽略 */ }
    window.addEventListener('storage', (e) => {
      if (!e || e.key !== 'vp.sync.ping' || !e.newValue) return;
      try { acceptSync(JSON.parse(e.newValue)); } catch (err) { /* 忽略 */ }
    });
  }
  setupSync();

  /* ---------- 启动引导 ---------- */
  (async () => {
    const dbg = (m) => {
      if (location.search.indexOf('debug') < 0) return;
      document.getElementById('content').innerHTML = '<div style="padding:40px 16px;font-size:12px;color:#333">boot: ' + m + '</div>';
    };
    try {
      dbg('初始化数据库…');
      await VP.db.init();
      dbg('db=' + VP.db.mode);
      if (VP.db.mode === 'ls') {
        console.warn('[VP] 存储降级提示：IndexedDB 不可用，使用 localStorage（约 5MB 上限）');
      }
      // 把旧版 WebCrypto AES-GCM 密文迁移为不依赖安全上下文的本地编码（失败不影响启动）
      await VP.store.migrateLegacyKeys();
      dbg('keys ok');
      // 把上次退出时残留的恋恋记忆 journal 合并进长期记忆档案（失败不影响启动）
      try { if (VP.loveMem) await VP.loveMem.flushAll(); } catch (e) { /* 忽略 */ }
      dbg('love memory ok');
      await VP.store.getSettings();
      /* 美化统一入口：预设主题 + 自定义 CSS + 开屏动画都在 VP.beauty.boot 里收口
         （内部会调 flow.bootSkin，保证自定义 CSS 最后注入、优先级最高） */
      await VP.beauty.boot();
      dbg('beauty ok');
      /* 媒体引用渲染兜底 + 应用映射自检（仅控制台 warn，不阻断启动） */
      try { if (VP.media && VP.media.observe) VP.media.observe(); } catch (e) { /* 忽略 */ }
      try { if (VP.appRegistry && VP.appRegistry.validate) VP.appRegistry.validate(VP._views); } catch (e) { /* 忽略 */ }
      await VP.flow.startGlobalTimer();
      dbg('timer ok');
      /* 上次退出时还没整理的记忆：空闲时间已过就补跑（不阻塞首屏，失败静默） */
      if (VP.store.memoryResumeFlush) VP.store.memoryResumeFlush().catch(() => { });
      /* 查手机：到点还没发作的「发现」补上（只补「过一会儿」这种定时反应） */
      if (VP.peek && VP.peek.resume) VP.peek.resume().catch(() => { });

      const settings = await VP.store.getSettings();
      if (settings.lockEnabled) {
        VP.go('lock', {});
      } else {
        VP.home();
      }
    } catch (e) {
      console.error('启动失败', e);
      const content = document.getElementById('content');
      content.innerHTML = `<div class="view active"><div class="body"><div class="empty">启动失败：${VP.esc(e.message || e)}<br>请刷新重试或清理浏览器数据</div></div></div>`;
    }
  })();
})();
