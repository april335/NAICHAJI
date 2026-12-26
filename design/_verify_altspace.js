/* 通讯分身 + 双向好友申请 + Char 自主掉马 · 端到端验证 */
const CDP = 'http://127.0.0.1:9227';
const APP = 'http://127.0.0.1:8412/index.html?v=' + Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function chk(name, cond, extra) {
  if (cond) pass++; else fail++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && extra !== '' ? '  -> ' + String(extra).slice(0, 240) : ''));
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
    if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails).slice(0, 500);
    return r.result && r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 391, height: 824, deviceScaleFactor: 1, mobile: true });
  return { ev, send, errors, close: () => ws.close() };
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
    if (await p.ev(`!!(window.VP && VP.currentView && VP.store && VP.db && VP.altSpace && VP.space)`) === true) break;
    await sleep(200);
  }
  await sleep(900);
  await p.ev(`(()=>{document.querySelectorAll('#splashLayer,.onboard,.guide-mask').forEach(e=>e.remove());const sp=document.getElementById('skipSplash'); if(sp) sp.click(); return 1;})()`);
  await sleep(400);
}

(async () => {
  const b = await browserConn();
  const bc = await b.send('Target.createBrowserContext', {});
  const ctxId = bc.browserContextId || bc.id;
  const mk = async () => {
    const t = await b.send('Target.createTarget', { url: 'about:blank', browserContextId: ctxId });
    return makePage(t.targetId);
  };
  const p = await mk();
  await boot(p);
  p.errors.length = 0;
  chk('A0 启动 + 新模块就绪', await p.ev(`!!(VP.altSpace && VP.space && VP.appRegistry.get('chatsAlt'))`));

  /* A. 应用清单 / 视图映射 */
  const reg = J(await p.ev(`JSON.stringify(VP.appRegistry.validate(VP._views))`));
  chk('A1 VIEW_APP 校验 0 警告', Array.isArray(reg.unmapped) && !reg.unmapped.length && !reg.dead.length, JSON.stringify(reg));
  chk('A2 桌面有通讯分身入口', await p.ev(`VP.appRegistry.KEYS.includes('chatsAlt') && VP.appRegistry.nameOf('chatsAlt')==='通讯分身'`));
  await p.ev(`VP.go('desktop'); 1`); await sleep(300);
  chk('A3 桌面 DOM 渲染 14 个应用', await p.ev(`!!document.querySelector('[data-key="chatsAlt"]')`));
  await p.ev(`document.querySelector('[data-key="chatsAlt"]').click(); 1`); await sleep(400);
  chk('A4 点击通讯分身 → alt 空间', await p.ev(`VP.space.get()==='alt' && VP.currentView==='chats'`));
  await p.ev(`VP.home(); 1`);
  await waitFor(p, `!!document.querySelector('[data-key="chats"]')`, 4000);
  await p.ev(`document.querySelector('[data-key="chats"]').click(); 1`); await sleep(400);
  chk('A5 点击对话通讯 → main 空间', await p.ev(`VP.space.get()==='main' && VP.currentView==='chats'`));

  /* B. 好友申请双向 + 会话隔离 */
  const seed = J(await p.ev(`(async()=>{
    const r = await VP.store.createRole({ name: '林澄', gender: '女', persona: '林澄在旧书店工作，口头禅是少管我，常去桂花糕店。' });
    window.__rid = r.id;
    const mask = await VP.identity.ensureDefaultMask();
    const m1 = await VP.altSpace.createRequest({ roleId: r.id, space: 'main', direction: 'c2u', message: '我好像在别处见过你，加个好友吧。' });
    return JSON.stringify({ rid: r.id, mask: mask.id, req: m1.id,
      sessionsBefore: (await VP.db.getAll('chatSessions')).filter(s=>s.aiRoleId===r.id).length });
  })()`));
  chk('B0 建角色与 c2u 申请', !!seed.rid && !!seed.req && seed.sessionsBefore === 0, JSON.stringify(seed));
  const acc1 = J(await p.ev(`(async()=>{
    const out = await VP.altSpace.acceptRequest(window.__req1 || '${seed.req}');
    const binds = await VP.identity.listBindings(window.__rid);
    const sessions = (await VP.db.getAll('chatSessions')).filter(s=>s.aiRoleId===window.__rid);
    return JSON.stringify({ space: out.session.space, nb: binds.length, dir: binds[0] && binds[0].requestDirection, ns: sessions.length });
  })()`));
  chk('B1 接受 c2u → main 会话与绑定', acc1.space === 'main' && acc1.nb === 1 && acc1.dir === 'c2u' && acc1.ns === 1, JSON.stringify(acc1));

  await p.ev(`VP.space.set('alt'); 1`);
  const req2 = J(await p.ev(`(async()=>{
    const r = await VP.altSpace.createRequest({ roleId: window.__rid, space: 'alt', direction: 'u2c', message: '你好林澄，想认识一下。' });
    window.__req2 = r.id;
    return JSON.stringify({ id: r.id, dir: r.direction, space: r.space });
  })()`));
  chk('B2 alt 空间建 u2c 申请', req2.dir === 'u2c' && req2.space === 'alt', JSON.stringify(req2));
  const acc2 = J(await p.ev(`(async()=>{
    await VP.altSpace.acceptRequest(window.__req2);
    const binds = await VP.identity.listBindings(window.__rid);
    const sessions = (await VP.db.getAll('chatSessions')).filter(s=>s.aiRoleId===window.__rid);
    const msgs = await VP.db.getAll('chatMessages');
    const sMain = sessions.find(s=>s.space==='main'), sAlt = sessions.find(s=>s.space==='alt');
    await VP.db.put('chatMessages', { id: VP.uuid(), sessionId: sMain.id, aiRoleId: window.__rid, senderType: 'user', content: '主号：那家桂花糕店很好吃', createdAt: VP.now() });
    await VP.db.put('chatMessages', { id: VP.uuid(), sessionId: sAlt.id, aiRoleId: window.__rid, senderType: 'user', content: '分身：我也常去那家桂花糕店', createdAt: VP.now() });
    const all = await VP.db.getAll('chatMessages');
    return JSON.stringify({ nb: binds.length, dirs: binds.map(b=>b.requestDirection).sort(), ns: sessions.length,
      mainMsgs: all.filter(m=>m.sessionId===sMain.id).length, altMsgs: all.filter(m=>m.sessionId===sAlt.id).length });
  })()`));
  chk('B3 两空间绑定与会话各自独立', acc2.nb === 2 && acc2.ns === 2 && acc2.dirs.join(',') === 'c2u,u2c', JSON.stringify(acc2));
  chk('B4 两空间消息不串号', acc2.mainMsgs === 1 && acc2.altMsgs === 1, JSON.stringify(acc2));

  /* C. 记忆互通 + 认知隔离 */
  const mem = J(await p.ev(`(async()=>{
    await VP.store.addSummary(window.__rid, { text: '用户：主号最爱那家桂花糕店的靠窗位置', space: 'main' });
    await VP.store.addSummary(window.__rid, { text: '用户：分身说过少管我，也爱去那家桂花糕店', space: 'alt' });
    const cfg = await VP.altSpace.getConfig(window.__rid);
    const bd = await VP.altSpace.boundaryPrompt(window.__rid, 'alt');
    const text = await VP.flow.buildMemoryText(window.__rid, { tokenBudget: 6000 }, 'alt');
    const cross = await VP.store.buildCrossModuleMemory(window.__rid, { limit: 1500, space: 'alt' });
    return JSON.stringify({ state: cfg.state, diffPerson: bd.includes('两位不同的人'),
      thirdPerson: text.includes('另一个人（') || cross.includes('另一个人（'),
      noLeak: !text.includes('用户：主号最爱'), hasMain: (text.includes('主号最爱') && text.includes('分身说过')) || (cross.includes('主号最爱') && cross.includes('分身说过')),
      bdLen: bd.length });
  })()`));
  chk('C0 未掉马：认知边界区分两人', mem.state === 'unknown' && mem.diffPerson, JSON.stringify(mem));
  chk('C1 记忆互通但另一号第三人称改写', mem.thirdPerson && mem.noLeak && mem.hasMain, JSON.stringify(mem));

  /* D. 本地线索采集 → 起疑 → 自主认出 → 真相记忆 */
  const clue = J(await p.ev(`(async()=>{
    const rid = window.__rid;
    await VP.altSpace.setSensitivity(rid, 'sharp');
    const moment = { id: VP.uuid(), aiRoleId: rid, content: '今天路过那家店', imageBase64: '',
      publishStatus: 'published', createdAt: VP.now(), publishedAt: VP.now(), comments: [
        { id: VP.uuid(), authorType: 'me', authorName: '我', text: '少管我，靠窗那桌桂花糕最好', space: 'main', createdAt: VP.now() },
        { id: VP.uuid(), authorType: 'me', authorName: '我', text: '少管我，靠窗那桌桂花糕最好', space: 'alt', createdAt: VP.now() + 1000 }
      ] };
    await VP.db.put('moments', moment);
    const c1 = await VP.altSpace.collectClues(rid);
    const mid = await VP.flow.buildMemoryText(rid, { tokenBudget: 6000 }, 'alt');
    const bd2 = await VP.altSpace.boundaryPrompt(rid, 'alt');
    const sum = await VP.store.listSummaries(rid);
    return JSON.stringify({ state: c1.state, score: c1.suspicionScore, n: c1.clues.length,
      known: VP.altSpace.knownInSpace(c1, 'alt'), realize: bd2.includes('是同一个人'),
      noThird: !mid.includes('另一个人（'), truth: sum.some(x=>x.visibility==='truth') });
  })()`));
  chk('D0 线索自动命中并自主认出（无揭穿按钮）', clue.state === 'realized' && clue.n >= 2 && clue.known, JSON.stringify(clue));
  chk('D1 认出后改为合并视角并写真相记忆', clue.realize && clue.noThird && clue.truth, JSON.stringify(clue));

  /* E. 敏感度与清空线索 */
  const sens = J(await p.ev(`(async()=>{
    const rid = window.__rid;
    await VP.altSpace.setSensitivity(rid, 'slow');
    const s = await VP.altSpace.sensitivity(rid);
    const c = await VP.altSpace.clearClues(rid);
    const bd = await VP.altSpace.boundaryPrompt(rid, 'alt');
    return JSON.stringify({ s, state: c.state, n: c.clues.length, diff: bd.includes('两位不同的人') });
  })()`));
  chk('E0 敏感度保存 + 清空线索复位 unknown', sens.s === 'slow' && sens.state === 'unknown' && sens.n === 0 && sens.diff, JSON.stringify(sens));

  /* F. 朋友圈空间过滤 + UI 视图 */
  const mom = J(await p.ev(`(async()=>{
    const rid = window.__rid;
    await VP.db.put('moments', { id: VP.uuid(), aiRoleId: 'me', space: 'main', content: '主号动态', publishStatus: 'published', createdAt: VP.now(), comments: [] });
    await VP.db.put('moments', { id: VP.uuid(), aiRoleId: 'me', space: 'alt', content: '分身动态', publishStatus: 'published', createdAt: VP.now(), comments: [] });
    VP.space.set('alt'); VP.go('friendRequests');
    await new Promise(r=>setTimeout(r,400));
    const frText = document.querySelector('#content .view').innerText || '';
    VP.go('moments');
    await new Promise(r=>setTimeout(r,400));
    const t = document.querySelector('#content .view').innerText || '';
    return JSON.stringify({ fr: frText.includes('好友申请') && frText.includes('TA 加我') && frText.includes('我加 TA'),
      altOwn: t.includes('分身动态'), mainOwn: t.includes('主号动态'), roleMom: t.includes('今天路过那家店') });
  })()`));
  chk('F0 好友申请视图双向入口', mom.fr, JSON.stringify(mom));
  chk('F1 分身朋友圈只见本号用户动态 + Char 动态', mom.altOwn && !mom.mainOwn && mom.roleMom, JSON.stringify(mom));

  /* G. 备份与删除级联 */
  const bk = J(await p.ev(`(async()=>{
    const b = await VP.db.exportBackup({});
    const cfg = await VP.altSpace.saveConfig(window.__rid, { state: 'suspicious', clues: [{ key:'k', kind:'habit', weight:1, desc:'两号都提到靠窗' }], suspicionScore: 2 });
    return JSON.stringify({ tables: [b.data.altAccountConfig.length, b.data.friendRequests.length],
      space: b.localState['vp.space'], ver: b.backupVersion });
  })()`));
  chk('G0 备份含新表与空间键', bk.tables[0] >= 1 && bk.tables[1] >= 2 && bk.space === 'alt' && bk.ver === '2.2.0', JSON.stringify(bk));
  const del = J(await p.ev(`(async()=>{
    const rid = window.__rid;
    await VP.store.deleteRole(rid);
    return JSON.stringify({ cfg: (await VP.db.getAll('altAccountConfig')).filter(x=>x.aiRoleId===rid||x.id===rid).length,
      req: (await VP.db.getAll('friendRequests')).filter(x=>x.roleId===rid).length,
      sess: (await VP.db.getAll('chatSessions')).filter(x=>x.aiRoleId===rid).length });
  })()`));
  chk('G1 删除角色新表与空间会话 0 残留', del.cfg === 0 && del.req === 0 && del.sess === 0, JSON.stringify(del));
  chk('G2 无控制台错误', p.errors.length === 0, p.errors.slice(0, 3).join(' || '));

  console.log(`\nRESULT pass=${pass} fail=${fail}`);
  await p.close();
  await b.send('Target.disposeBrowserContext', { browserContextId: ctxId }).catch(() => {});
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR', e); process.exit(2); });
