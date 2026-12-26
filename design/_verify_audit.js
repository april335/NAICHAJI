/* 全功能审计改动 · 端到端验证（独立 browserContext，不污染已有数据） */
const fs = require('fs');
const CDP = 'http://127.0.0.1:9227';
const APP = 'http://127.0.0.1:8412/index.html?v=' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const R = [];
function chk(name, cond, extra) {
  R.push({ name, pass: !!cond, extra: extra === undefined ? '' : String(extra).slice(0, 300) });
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && extra !== '' ? '  -> ' + String(extra).slice(0, 260) : ''));
}
function J(s) { try { return JSON.parse(s); } catch (e) { return { __raw: s }; } }

async function browserConn() {
  const v = await (await fetch(CDP + '/json/version')).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send };
}

async function makePage(targetId) {
  const list = await (await fetch(CDP + '/json/list')).json();
  const page = list.find(x => x.id === targetId);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC:' + JSON.stringify(m.params.exceptionDetails).slice(0, 400));
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      errors.push(m.params.type.toUpperCase() + ':' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || '')).join(' ').slice(0, 300));
    }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails).slice(0, 400);
    return r.result && r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 391, height: 824, deviceScaleFactor: 1, mobile: true });
  return { ev, send, errors, ws: () => ws.close() };
}

async function waitFor(p, expr, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 5000)) {
    if (await p.ev('(' + expr + ') === true') === true) return true;
    await sleep(120);
  }
  return false;
}

async function boot(p) {
  await p.send('Page.navigate', { url: APP });
  for (let i = 0; i < 120; i++) {
    const ok = await p.ev(`!!(window.VP && VP.currentView && VP.store && VP.db && VP.media && VP.prefs)`);
    if (ok === true) break;
    await sleep(200);
  }
  await sleep(900);
  // 去掉开屏 / 首次引导层
  await p.ev(`(()=>{document.querySelectorAll('#splashLayer,.onboard,.guide-mask').forEach(e=>e.remove());const sp=document.getElementById('skipSplash'); if(sp) sp.click(); return 1;})()`);
  await sleep(400);
}

(async () => {
  const b = await browserConn();
  const bc = await b.send('Target.createBrowserContext', {});
  const ctxId = bc.browserContextId || bc.id;
  const mk = async (url) => {
    const t = await b.send('Target.createTarget', { url: url || 'about:blank', browserContextId: ctxId });
    return makePage(t.targetId);
  };
  const p = await mk();
  await boot(p);
  chk('boot ok (fresh context)', await p.ev('!!(VP.currentView && VP.db && VP.prefs && VP.media)'), await p.ev('VP.currentView'));

  /* ================= A. 空态统一（无角色） ================= */
  p.errors.length = 0;
  await p.ev(`VP.go('chats'); 1`);
  await waitFor(p, `!!document.querySelector('#chatEmptyAdd')`, 4000);
  const chatEmpty = J(await p.ev(`JSON.stringify({ cta: !!document.querySelector('#chatEmptyAdd'), ico: !!document.querySelector('.empty .e-ico'), txt: (document.querySelector('.empty')||{}).innerText||'' })`));
  chk('A1 chats 空态含图标+主按钮', chatEmpty.cta && chatEmpty.ico, chatEmpty.txt.replace(/\n/g, ' | '));
  await p.ev(`document.querySelector('#chatEmptyAdd').click(); 1`);
  await sleep(500);
  chk('A2 chats 空态主按钮 → roleEdit', await p.ev('VP.currentView') === 'roleEdit', await p.ev('VP.currentView'));

  await p.ev(`VP.go('groupList'); 1`);
  await waitFor(p, `!!document.querySelector('#glEmptyNew')`, 3000);
  chk('A3 groupList 空态主按钮', await p.ev(`!!document.querySelector('#glEmptyNew')`) === true);

  await p.ev(`VP.go('album'); 1`);
  await waitFor(p, `!!document.querySelector('#abGoMoments')`, 3000);
  chk('A4 album 空态主按钮', await p.ev(`!!document.querySelector('#abGoMoments')`) === true);
  await p.ev(`document.querySelector('#abGoMoments').click(); 1`);
  await sleep(500);
  chk('A5 album 空态主按钮 → moments', await p.ev('VP.currentView') === 'moments', await p.ev('VP.currentView'));

  await p.ev(`VP.go('relationPickRole'); 1`);
  await waitFor(p, `!!document.querySelector('#rprNewRole')`, 3000);
  chk('A6 relationPickRole 空态主按钮', await p.ev(`!!document.querySelector('#rprNewRole')`) === true);
  await p.ev(`document.querySelector('#rprNewRole').click(); 1`);
  await sleep(500);
  chk('A7 relationPickRole 主按钮 → roleEdit', await p.ev('VP.currentView') === 'roleEdit', await p.ev('VP.currentView'));

  await p.ev(`VP.go('memory'); 1`);
  await waitFor(p, `!!document.querySelector('#memNewRole')`, 3000);
  chk('A8 memory 空态主按钮', await p.ev(`!!document.querySelector('#memNewRole')`) === true);

  await p.ev(`VP.go('peek'); 1`);
  await waitFor(p, `!!document.querySelector('#pkNewRole')`, 3000);
  chk('A9 peek 空态主按钮', await p.ev(`!!document.querySelector('#pkNewRole')`) === true);

  await p.ev(`VP.go('worldtree'); 1`);
  await sleep(500);
  const wtEmpty = J(await p.ev(`JSON.stringify({ ico: !!document.querySelector('.empty .e-ico'), t: (document.querySelector('.empty')||{}).innerText||'' })`));
  chk('A10 worldtree 空态含图标', wtEmpty.ico, wtEmpty.t.replace(/\n/g, ' | '));

  await p.ev(`VP.go('forum'); 1`);
  await waitFor(p, `!!document.querySelector('#fEmptyNew')`, 4000);
  chk('A11 forum 空态主按钮', await p.ev(`!!document.querySelector('#fEmptyNew')`) === true);

  chk('A12 空态阶段 0 控制台报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= B. 播种角色 + 关系识别 + 缓存 + AI 抽取 ================= */
  p.errors.length = 0;
  const seed = J(await p.ev(`(async()=>{
    const r1 = await VP.store.createRole({ name: '沈青', gender: '女' });
    r1.persona = '沈青在旧书店打工，与店长老陈是师徒，和苏禾是好友；与许明微关系紧张。';
    r1.appearance = '常穿浅蓝色衬衫，戴一副旧眼镜';
    await VP.store.saveRole(r1);
    const r2 = await VP.store.createRole({ name: '苏禾', gender: '女' });
    window.__r1 = r1.id; window.__r2 = r2.id;
    return JSON.stringify({ r1: r1.id, r2: r2.id });
  })()`));
  chk('B0 创建 2 个角色', seed.r1 && seed.r2, JSON.stringify(seed));

  const det = J(await p.ev(`(async()=>{
    const r1 = await VP.store.getRole(window.__r1);
    const segs = await VP.relDetect.collectSources(r1);
    const c1 = await VP.relDetect.detectRole(r1, r1.id, { ai: false });
    const cache1 = JSON.parse(localStorage.getItem('vp.rn.detect.cache') || '{}');
    const c2 = await VP.relDetect.detectRole(r1, r1.id, { ai: false });
    return JSON.stringify({
      segCount: segs.length,
      segSources: segs.map(s=>s.source),
      c1: c1.map(x=>({name:x.name,label:x.label,source:x.source,match:!!x.match})),
      cacheHit: !!cache1[r1.id], c1len: c1.length, c2len: c2.length
    });
  })()`));
  chk('B1 collectSources 多来源', det.segCount >= 1, JSON.stringify(det.segSources));
  chk('B2 规则识别出 2+ 人物关系并带来源', det.c1len >= 2 && det.c1.every(x => x.source), JSON.stringify(det.c1));
  chk('B2b 识别结果标记来源与匹配', det.c1.some(x => x.name === '老陈' || x.name === '苏禾'), JSON.stringify(det.c1));
  chk('B3 识别结果写入缓存', det.cacheHit === true);

  const detAi = J(await p.ev(`(async()=>{
    const r1 = await VP.store.getRole(window.__r1);
    const origResolve = VP.store.resolveScheme;
    const origCall = VP.ai.callChat;
    let called = 0;
    VP.store.resolveScheme = async () => ({ id: 'stub', schemeType: 'chat', schemeName: 'stub' });
    VP.ai.callChat = async (o) => {
      called++;
      return { content: JSON.stringify([{ name: '许明微', label: '敌对', identity: '对手', quote: '与许明微关系紧张', source: '角色设定' }, { name: 'AI怪人', label: '好友', identity: '朋友', quote: 'x', source: 'AI补' }]) };
    };
    VP.relDetect.clearDetectCache(r1.id);
    const out = await VP.relDetect.detectRole(r1, r1.id, {});
    const cache = JSON.parse(localStorage.getItem('vp.rn.detect.cache') || '{}')[r1.id] || {};
    VP.store.resolveScheme = origResolve; VP.ai.callChat = origCall;
    return JSON.stringify({ called, ai: cache.ai === true, items: out.map(x=>({name:x.name,source:x.source})), aic: out.filter(x=>String(x.source).indexOf('AI')===0).length });
  })()`));
  chk('B4 AI 抽取被调用并合并（来源标记 AI·）', detAi.called === 1 && detAi.ai && detAi.aic >= 1, JSON.stringify(detAi.items));
  chk('B4b 规则候选仍然保留（合并而非替换）', (detAi.items || []).some(x => x.source === '角色设定'), JSON.stringify(detAi.items));

  // 识别确认页渲染：来源 + 身份 展示 + 手动添加一条
  await p.ev(`VP.relDetect.clearDetectCache(); VP.go('relationDetect', { roleId: window.__r1 }); 1`);
  await sleep(700);
  const detView = J(await p.ev(`JSON.stringify({ t: (document.querySelector('#content .view')||{}).innerText||'', hasManual: !!document.querySelector('#rdAddManual'), hasPaste: document.body.innerText.includes('粘贴人设') })`));
  chk('B5 识别确认页展示来源与身份', /来源：/.test(detView.t) && /身份：/.test(detView.t), detView.t.slice(0, 220).replace(/\n/g, ' | '));
  chk('B5b 识别确认页有「手动添加一条」', detView.hasManual === true);
  chk('B6 识别阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= C. 媒体管线：压缩 / 去重 / 回显 / GC ================= */
  p.errors.length = 0;
  const md = J(await p.ev(`(async()=>{
    const c = document.createElement('canvas'); c.width = 400; c.height = 300;
    const x = c.getContext('2d'); x.fillStyle = '#88aadd'; x.fillRect(0, 0, 400, 300);
    x.fillStyle = '#fff'; x.fillRect(80, 80, 120, 90);
    const url = c.toDataURL('image/png');
    window.__png = url;
    const t1 = await VP.media.save(url);
    const t2 = await VP.media.save(url);
    const rows = await VP.db.getAll('mediaAssets');
    const got = await VP.media.resolve(t1);
    const img = document.createElement('img'); img.src = t1; img.id = 'vpTestImg';
    document.body.appendChild(img);
    await new Promise(r => setTimeout(r, 300));
    const srcNow = img.getAttribute('src') || '';
    window.__mediaTok = t1;
    img.remove();
    return JSON.stringify({ t1, same: t1 === t2, isTok: t1.indexOf('media:') === 0, rows: rows.length,
      dataPrefix: String((rows[0]||{}).dataUrl || '').slice(0, 23), size: (rows[0]||{}).size || 0,
      resolved: String(got).slice(0, 23), hydrated: srcNow.indexOf('data:image/') === 0 });
  })()`));
  chk('C1 媒体存为 media: 引用且同图去重', md.isTok && md.same && md.rows === 1, JSON.stringify(md));
  chk('C2 压缩为 JPEG', String(md.dataPrefix).indexOf('data:image/jpeg') === 0, md.dataPrefix);
  chk('C3 img[src=media:] 自动回显 dataURL', md.hydrated === true, md.resolved);
  const gcRes = J(await p.ev(`(async()=>{ const n = await VP.media.gc(); return JSON.stringify({ n, left: (await VP.db.getAll('mediaAssets')).length }); })()`));
  chk('C4 gc 回收无引用素材', gcRes.n >= 1 && gcRes.left === 0, JSON.stringify(gcRes));
  chk('C5 媒体阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= D. 备份导出 / 导入（本地配置 + 密钥剥离 + 媒体开关） ================= */
  p.errors.length = 0;
  const bk1 = J(await p.ev(`(async()=>{
    localStorage.setItem('vp_chat_bg_global', '#112233');
    localStorage.setItem('vp.customFont.meta', JSON.stringify({ name: '测试字体', size: 1024 }));
    localStorage.setItem('vp.customFont.data', 'FONT_DATA_XYZ');
    localStorage.setItem('LVM_ARCHIVES_V1', JSON.stringify([{ id: 'a1', text: '档案' }]));
    localStorage.setItem('chat_setting_' + window.__r1, JSON.stringify({ foo: 1 }));
    localStorage.setItem('vp.rn.layout.v1', JSON.stringify({ a: 1 }));
    localStorage.setItem('vp.perf', '1');
    localStorage.setItem('vp.chatsFirstScreen.v1', '{"x":1}');
    await VP.store.newScheme({ schemeName: '备份测试方案', schemeType: 'image', baseUrl: 'http://127.0.0.1:1', modelKey: '', apiKeyEnc: await VP.crypto.encrypt('sk-TESTSECRET'), modelName: 'm', isGlobalDefault: true });
    window.__mediaTok2 = await VP.media.save(window.__png);
    await VP.store.addAlbumImage(window.__r1, window.__png, '备份相册图', 'moment', 'online');
    window.__bk = await VP.db.exportBackup();
    window.__bkLite = await VP.db.exportBackup({ includeMedia: false });
    window.__bkKeys = await VP.db.exportBackup({ includeKeys: true });
    const b = window.__bk, lite = window.__bkLite, bkKeys = window.__bkKeys;
    const lsKeys = Object.keys(b.localState || {});
    const sch = (b.data.apiSchemes || []).find(x => x.schemeName === '备份测试方案') || {};
    const schK = (bkKeys.data.apiSchemes || []).find(x => x.schemeName === '备份测试方案') || {};
    const liteJson = JSON.stringify(lite);
    return JSON.stringify({
      keysIncluded: b.keysIncluded, mediaIncluded: b.mediaIncluded,
      lsCount: lsKeys.length, lsHasBg: lsKeys.includes('vp_chat_bg_global'), lsHasFont: lsKeys.includes('vp.customFont.data'),
      lsHasLove: lsKeys.includes('LVM_ARCHIVES_V1'), lsHasChatSet: lsKeys.includes('chat_setting_' + window.__r1),
      lsHasExcludedPerf: lsKeys.includes('vp.perf'), lsHasExcludedFirst: lsKeys.includes('vp.chatsFirstScreen.v1'),
      noPlainKey: JSON.stringify(b).indexOf('sk-TESTSECRET') < 0,
      stripped: sch.apiKeyEnc === '' && sch.keyStripped === true,
      withKeyKept: !!schK.apiKeyEnc && !schK.keyStripped,
      liteMedia: lite.mediaIncluded === false && (lite.data.mediaAssets || []).length === 0,
      liteNoMediaRef: liteJson.indexOf('media:') < 0,
      liteNoDataUrl: liteJson.indexOf('data:image/') < 0,
      fullHasMediaRow: (b.data.mediaAssets || []).length >= 1,
      fullAlbumHasRef: (b.data.albumImages || []).some(x => String(x.imageBase64).indexOf('media:') === 0)
    });
  })()`));
  chk('D1 导出默认不含密钥（剥离 + 无明文）', bk1.keysIncluded === false && bk1.stripped && bk1.noPlainKey, JSON.stringify({ stripped: bk1.stripped, noPlain: bk1.noPlainKey }));
  chk('D1b 显式勾选密钥时保留密文', bk1.withKeyKept === true);
  chk('D2 localState 带白名单键且排除缓存键', bk1.lsHasBg && bk1.lsHasFont && bk1.lsHasLove && bk1.lsHasChatSet && !bk1.lsHasExcludedPerf && !bk1.lsHasExcludedFirst, JSON.stringify(bk1).slice(0, 120) + ' count=' + bk1.lsCount);
  chk('D3 完整包带媒体（业务行存 media: 引用）', bk1.fullHasMediaRow && bk1.fullAlbumHasRef);
  chk('D4 轻量包剔除媒体与图片', bk1.liteMedia && bk1.liteNoMediaRef && bk1.liteNoDataUrl, JSON.stringify({ liteMedia: bk1.liteMedia, noRef: bk1.liteNoMediaRef, noData: bk1.liteNoDataUrl }));

  // 修改本机数据后导入还原
  const bk2 = J(await p.ev(`(async()=>{
    localStorage.setItem('vp_chat_bg_global', '#ff0000');
    localStorage.setItem('vp.customFont.data', 'CHANGED');
    localStorage.removeItem('LVM_ARCHIVES_V1');
    localStorage.setItem('vp.perf', 'kept');
    localStorage.setItem('vp.chatsFirstScreen.v1', '{"x":2}');
    const r = await VP.store.getRole(window.__r1); r.name = '被改名'; await VP.store.saveRole(r);
    await VP.db.importBackup(JSON.stringify(window.__bk));
    const r2 = await VP.store.getRole(window.__r1);
    const imgs = await VP.db.getAll('mediaAssets');
    const alb = await VP.db.getAll('albumImages').then(a => a.find(x => x.caption === '备份相册图'));
    const imgEl = document.createElement('img'); imgEl.src = alb ? alb.imageBase64 : ''; document.body.appendChild(imgEl);
    await new Promise(x => setTimeout(x, 250));
    const hyd = (imgEl.getAttribute('src') || '').indexOf('data:image/') === 0; imgEl.remove();
    return JSON.stringify({
      bg: localStorage.getItem('vp_chat_bg_global'), font: localStorage.getItem('vp.customFont.data'),
      love: localStorage.getItem('LVM_ARCHIVES_V1'),
      perfKept: localStorage.getItem('vp.perf') === 'kept',
      firstExists: localStorage.getItem('vp.chatsFirstScreen.v1') !== null,
      firstVal: localStorage.getItem('vp.chatsFirstScreen.v1'),
      name: r2 && r2.name, mediaRows: imgs.length, albumRef: alb && alb.imageBase64.slice(0, 6), hyd,
      chatSet: !!localStorage.getItem('chat_setting_' + window.__r1)
    });
  })()`));
  chk('D5 导入还原字体/背景/恋恋/会话设置', bk2.bg === '#112233' && bk2.font === 'FONT_DATA_XYZ' && bk2.love && bk2.love.indexOf('档案') >= 0 && bk2.chatSet, JSON.stringify(bk2).slice(0, 200));
  chk('D5b 导入还原业务数据与媒体渲染', bk2.name === '沈青' && bk2.mediaRows >= 1 && bk2.albumRef === 'media:' && bk2.hyd, JSON.stringify({ name: bk2.name, mediaRows: bk2.mediaRows, hyd: bk2.hyd }));
  chk('D6 导入不改写排除键（性能开关与首屏缓存不被备份覆盖）', bk2.perfKept && bk2.firstVal !== '{"x":1}' && bk2.firstVal !== '{"x":1}', JSON.stringify({ perf: bk2.perfKept, first: bk2.firstVal }));
  chk('D7 备份阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= E. 离开守卫（返回 / Esc / 取消 / 确认） ================= */
  p.errors.length = 0;
  await p.ev(`VP.go('chats'); 1`); await sleep(450);
  await p.ev(`VP.go('roleEdit', { roleId: window.__r1 }); 1`);
  await waitFor(p, `VP.currentView === 'roleEdit' && !!document.querySelector('#fName')`, 4000);
  await sleep(300);
  const g0 = J(await p.ev(`JSON.stringify({ hasGuard: typeof VP.viewLife.getGuard() === 'function', dirty: VP.viewLife.getGuard() ? !!VP.viewLife.getGuard()() : null })`));
  chk('E1 编辑页登记守卫且初始不脏', g0.hasGuard && g0.dirty === false, JSON.stringify(g0));
  await p.ev(`(()=>{ const i = document.querySelector('#fName'); i.value = i.value + 'X'; i.dispatchEvent(new Event('input', {bubbles:true})); return 1; })()`);
  await sleep(120);
  chk('E1b 修改后守卫判定为脏', await p.ev(`VP.viewLife.getGuard() ? VP.viewLife.getGuard()() === true : false`) === true);
  await p.ev(`VP.back(); 1`); await sleep(200);
  const guard1 = J(await p.ev(`JSON.stringify({ view: VP.currentView, mask: document.getElementById('maskGeneric').classList.contains('show'), txt: (document.getElementById('dialogGeneric')||{}).innerText||'' })`));
  chk('E2 返回触发未保存确认框', guard1.view === 'roleEdit' && guard1.mask && /未保存/.test(guard1.txt), guard1.txt.replace(/\n/g, ' | '));
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]').click(); 1`); await sleep(150);
  chk('E3 取消后留在编辑页且输入保留', await p.ev('VP.currentView') === 'roleEdit' && J(await p.ev(`JSON.stringify({ mask: document.getElementById('maskGeneric').classList.contains('show'), val: document.querySelector('#fName').value })`)).val.endsWith('X'));
  await p.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); 1`); await sleep(200);
  const esc = J(await p.ev(`JSON.stringify({ view: VP.currentView, mask: document.getElementById('maskGeneric').classList.contains('show') })`));
  chk('E4 Esc 同样触发确认框', esc.view === 'roleEdit' && esc.mask === true);
  await p.ev(`document.querySelector('#dialogGeneric [data-x="ok"]').click(); 1`); await sleep(500);
  chk('E5 确认离开后执行返回并清除守卫', await p.ev('VP.currentView') !== 'roleEdit' && await p.ev(`!VP.viewLife.getGuard()`) === true, await p.ev('VP.currentView'));
  // Home 守卫：再次进入、改脏、调 VP.home()
  await p.ev(`VP.go('roleEdit', { roleId: window.__r1 }); 1`); await waitFor(p, `VP.currentView === 'roleEdit' && !!document.querySelector('#fName')`, 4000); await sleep(250);
  await p.ev(`(()=>{ const i = document.querySelector('#fName'); i.value = i.value + 'Y'; i.dispatchEvent(new Event('input', {bubbles:true})); VP.home(); return 1; })()`); await sleep(200);
  const homeG = J(await p.ev(`JSON.stringify({ view: VP.currentView, mask: document.getElementById('maskGeneric').classList.contains('show') })`));
  chk('E6 Home 同样经过守卫', homeG.view === 'roleEdit' && homeG.mask === true);
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]').click(); 1`); await sleep(120);
  // 正常保存不应触发守卫：点保存按钮
  chk('E7 守卫阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= F. 删除角色级联全表清理 ================= */
  p.errors.length = 0;
  const dc = J(await p.ev(`(async()=>{
    const r3 = await VP.store.createRole({ name: '待删角色' });
    const rid = r3.id, r1 = window.__r1;
    const put = (t, row) => VP.db.put(t, Object.assign({ id: VP.uuid() }, row));
    const c2 = document.createElement('canvas'); c2.width = 120; c2.height = 90;
    const x2 = c2.getContext('2d'); x2.fillStyle = '#ff8800'; x2.fillRect(0, 0, 120, 90);
    x2.fillStyle = '#003366'; x2.fillRect(20, 20, 40, 30);
    const uniqRef = await VP.media.save(c2.toDataURL('image/png'));
    const uniqId = uniqRef.slice('media:'.length);
    // 单聊
    await VP.db.put('chatSessions', { id: 'sess_' + rid, aiRoleId: rid, title: 't' });
    await VP.db.put('chatMessages', { id: 'msg_' + rid, sessionId: 'sess_' + rid, aiRoleId: rid, content: 'hi' });
    await put('moments', { aiRoleId: rid, content: 'm' });
    const alb = await VP.store.addAlbumImage(rid, uniqRef, '删除测试图', 'moment', 'online');
    await put('aiFriendRelations', { aiRoleAId: rid, aiRoleBId: r1, relationStatus: 'active' });
    await VP.db.put('worldTreeRules', { id: 'book_' + rid, scope: 'role', bindAiRoleId: rid, title: '专属书' });
    await VP.db.put('worldBookEntries', { id: 'ent_' + rid, bookId: 'book_' + rid, content: '条目' });
    await VP.db.put('aiReplyConfig', { id: rid, aiRoleId: rid });
    await VP.db.put('offlineConfig', { id: rid, aiRoleId: rid });
    await put('offlineChats', { aiRoleId: rid });
    await put('offlineMessages', { chatId: 'oc_' + rid, aiRoleId: rid });
    await put('offlineProspects', { aiRoleId: rid });
    await VP.db.put('emotionStates', { id: rid, charId: rid });
    await VP.db.put('peekDevices', { id: rid, aiRoleId: rid, snapshot: {} });
    await put('bindings', { charId: rid });
    // 群 A：只有 r3 一个 char → 整群删除
    await VP.db.put('groupChats', { id: 'gA_del', groupId: 'gA_del', groupName: '独群' });
    await put('groupMembers', { groupId: 'gA_del', memberType: 'char', memberId: rid });
    await put('groupMembers', { groupId: 'gA_del', memberType: 'user', memberId: 'me' });
    await put('groupMessages', { groupId: 'gA_del', senderType: 'char', senderId: rid });
    await put('groupStickers', { groupId: 'gA_del' });
    // 群 B：r3 + r1 → 群保留，只清 r3 成员行与消息
    await VP.db.put('groupChats', { id: 'gB_del', groupId: 'gB_del', groupName: '混合群' });
    await put('groupMembers', { groupId: 'gB_del', memberType: 'char', memberId: rid });
    await put('groupMembers', { groupId: 'gB_del', memberType: 'char', memberId: r1 });
    await put('groupMessages', { groupId: 'gB_del', senderType: 'char', senderId: rid });
    await put('groupMessages', { groupId: 'gB_del', senderType: 'char', senderId: r1 });
    // 其它
    await put('externalNodes', { name: '外部人', linkContactId: rid });
    await put('walletLogs', { aiRoleId: rid });
    await put('loveSessions', { aiRoleId: rid });
    await put('loveBonds', { aiRoleId: rid });
    await put('globalChatStickers', { aiRoleId: rid });
    await put('singleChatStickers', { chatId: rid });
    localStorage.setItem('chat_setting_' + rid, JSON.stringify({ a: 1 }));
    localStorage.setItem('daily_count_' + rid, JSON.stringify({ count: 1 }));
    localStorage.setItem('peekLastRole', rid);
    window.__r3 = rid;
    await VP.store.deleteRole(rid);
    // 校验
    const tables = VP.db.tables || [];
    const residual = [];
    for (const t of tables) {
      const rows = await VP.db.getAll(t);
      if (JSON.stringify(rows).indexOf(rid) >= 0) residual.push(t);
    }
    const gB = await VP.db.get('groupChats', 'gB_del');
    const gAm = await VP.db.getAll('groupMembers').then(a => a.filter(x => x.groupId === 'gA_del'));
    const gBm = await VP.db.getAll('groupMembers').then(a => a.filter(x => x.groupId === 'gB_del'));
    const gBmsgs = await VP.db.getAll('groupMessages').then(a => a.filter(x => x.groupId === 'gB_del'));
    const ent = await VP.db.get('worldBookEntries', 'ent_' + rid);
    const roleGone = !(await VP.store.getRole(rid));
    return JSON.stringify({
      roleGone, residual,
      gA: !(await VP.db.get('groupChats', 'gA_del')) && gAm.length === 0,
      gBkept: !!gB && gBm.length === 1 && gBm[0].memberId === r1 && gBmsgs.length === 1 && gBmsgs[0].senderId === r1,
      entGone: !ent,
      lsGone: localStorage.getItem('chat_setting_' + rid) === null && localStorage.getItem('daily_count_' + rid) === null && localStorage.getItem('peekLastRole') !== rid,
      mediaGone: !(await VP.db.get('mediaAssets', uniqId)),
      uniqId,
    });
  })()`));
  chk('F1 删除角色本身', dc.roleGone === true);
  chk('F2 全表无残留引用', Array.isArray(dc.residual) && dc.residual.length === 0, JSON.stringify(dc.residual));
  chk('F3 独群整群删除 / 混合群保留其它成员', dc.gA && dc.gBkept, JSON.stringify({ gA: dc.gA, gB: dc.gBkept }));
  chk('F4 专属世界书条目清理', dc.entGone === true);
  chk('F5 角色相关 localStorage 清理', dc.lsGone === true);
  chk('F6 删除后媒体回收', dc.mediaGone === true);
  chk('F7 删除阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= G. 多标签同步（同 browserContext 第二页） ================= */
  const p2 = await mk();
  await boot(p2);
  await p2.ev(`VP.go('album'); 1`); await sleep(500);
  const before2 = await p2.ev(`(document.querySelector('#content .view')||{}).innerText || ''`);
  await p.ev(`(async()=>{ await VP.store.addAlbumImage(window.__r1, window.__png, '跨标签同步相册', 'moment', 'online'); return 1; })()`);
  let synced = false;
  for (let i = 0; i < 20; i++) {
    if (await p2.ev(`((document.querySelector('#content .view')||{}).innerText || '').indexOf('跨标签同步相册') >= 0`) === true) { synced = true; break; }
    await sleep(150);
  }
  const p2img = await p2.ev(`(()=>{ const im = document.querySelector('#content .view img'); return im ? (im.getAttribute('src')||'').slice(0, 15) : ''; })()`);
  chk('G1 第二个标签页自动同步刷新', synced, 'before empty=' + !/相册还是空的/.test(before2));
  chk('G2 跨页 media: 图片正确回显', String(p2img).indexOf('data:image/') === 0, p2img);
  chk('G3 多标签阶段 0 报错', p.errors.length === 0 && p2.errors.length === 0, p.errors.concat(p2.errors).join(' || '));

  /* ================= H. 主题变量与查手机跟随 ================= */
  await p.ev(`VP.viewLife.clearGuard(); 1`);
  await p.ev(`VP.applyBeautify('night'); VP.applyTheme('dark'); 1`);
  await p.ev(`VP.go('peek', {}); 1`); await sleep(700);
  const hs = J(await p.ev(`(()=>{
    const root = getComputedStyle(document.documentElement);
    const v = document.querySelector('#content .view');
    const cs = v ? getComputedStyle(v) : null;
    return JSON.stringify({
      panel: root.getPropertyValue('--panel').trim(), accent: root.getPropertyValue('--accent').trim(),
      cls: v ? v.className : '', bg: cs ? cs.backgroundColor : '',
      pkBody: (()=>{ const b = document.querySelector('.pk-chat-body,.body'); return b ? getComputedStyle(b).backgroundColor : ''; })(),
      hexVars: /^#|^rgb/.test(root.getPropertyValue('--panel').trim()) || /^#|^rgb/.test(root.getPropertyValue('--accent').trim())
    });
  })()`));
  chk('H1 :root 定义 --panel/--accent 且为实际色值', hs.panel && hs.accent && hs.hexVars, JSON.stringify({ panel: hs.panel, accent: hs.accent }));
  chk('H2 查手机默认跟随全局主题（pk-follow）', String(hs.cls).indexOf('pk-follow') >= 0, hs.cls);
  chk('H3 夜间查手机不再硬编码白底', hs.bg !== 'rgb(255, 255, 255)' && hs.bg !== 'rgba(0, 0, 0, 0)', hs.bg + ' / body ' + hs.pkBody);
  await p.ev(`VP.applyBeautify('default'); VP.applyTheme('light'); 1`);

  /* ================= I. 整理字段学习表（标签→字段） ================= */
  p.errors.length = 0;
  const org = J(await p.ev(`(async()=>{
    try {
      const ki = VP.keywordImport;
      const parsed = await ki.parse('年龄：24\\n身高：168cm\\n口头禅：少管我\\n最喜欢的食物：草莓蛋糕', { name: '测试' }, '');
      const found = (parsed && parsed.found) || [];
      const labels = found.map(x => x && (x.label + '→' + x.key));
      window.__orgParse = parsed;
      return JSON.stringify({ keys: Object.keys(ki), labels, n: found.length, text: parsed && parsed.text, by: found.map(x=>x.by) });
    } catch (e) { return JSON.stringify({ err: String(e && e.stack || e), keys: Object.keys(VP.keywordImport||{}) }); }
  })()`));
  if (org.err) console.log('   [I1 err]', org.err);
  chk('I1 整理字段 parse 给出逐条候选', Array.isArray(org.labels) && org.labels.length >= 3, (org.labels || []).join(', '));
  chk('I2 学习表相关接口就绪', await p.ev(`!!(VP.personaFields && VP.personaFields.parse && VP.keywordImport && VP.keywordImport.result)`) === true, (org.keys || []).join(','));
  const learn = J(await p.ev(`(async()=>{
    const r = await VP.store.getRole(window.__r1);
    r.persona = '沈青在旧书店打工，与店长老陈是师徒，和苏禾是好友。\\n口头禅：少管我\\n身高：168cm\\n最喜欢的食物：草莓蛋糕';
    await VP.store.saveRole(r);
    VP.go('roleEdit', { roleId: r.id });
    await new Promise(x => setTimeout(x, 700));
    const txt = (document.querySelector('#content .view')||{}).innerText || '';
    return JSON.stringify({ hasOrgBtn: !!document.querySelector('#orgBtn'), txt: txt.slice(0, 80) });
  })()`));
  chk('I3 角色编辑页整理字段入口可用', learn.hasOrgBtn === true);
  chk('I4 整理字段阶段 0 报错', p.errors.length === 0, p.errors.join(' || '));

  /* ================= 收尾 ================= */
  const fails = R.filter(x => !x.pass);
  console.log('\n==== SUMMARY total=' + R.length + ' pass=' + (R.length - fails.length) + ' fail=' + fails.length + ' ====');
  if (fails.length) fails.forEach(f => console.log('FAILED:', f.name, '->', f.extra));
  fs.writeFileSync('E:/xiaoshouji/design/_verify_audit.json', JSON.stringify({ at: Date.now(), results: R, errors: p.errors, errors2: p2.errors }, null, 2));
  // 关闭页面与临时 context（不删除业务数据属于临时 context，自动隔离）
  try { await p.ws(); } catch (e) { }
  try { await p2.ws(); } catch (e) { }
  try { await b.send('Target.disposeBrowserContext', { browserContextId: ctxId }); } catch (e) { }
  process.exit(fails.length ? 1 : 0);
})().catch(async (e) => {
  console.error('SCRIPT ERROR', e);
  fs.writeFileSync('E:/xiaoshouji/design/_verify_audit_err.txt', String(e && e.stack || e));
  process.exit(2);
});
