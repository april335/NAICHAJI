/* 75 视图 × 5 套美化 × 明/暗 主题：报错 / 溢出 / 白屏 扫描 */
const fs = require('fs');
const CDP = 'http://127.0.0.1:9227';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const THEMES = ['default', 'editorial', 'pixel', 'brutal', 'night'];
const MODES = ['light', 'dark'];

async function browserConn() {
  const v = await (await fetch(CDP + '/json/version')).json();
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  return { send };
}

(async () => {
  const b = await browserConn();
  const t = await b.send('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch(CDP + '/json/list')).json();
  const pg = list.find(x => x.id === t.targetId);
  const ws = new WebSocket(pg.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); let errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC:' + JSON.stringify(m.params.exceptionDetails).slice(0, 300));
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      errors.push(m.params.type.toUpperCase() + ':' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || '')).join(' ').slice(0, 240));
    }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails).slice(0, 300);
    return r.result && r.result.value;
  };
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync('E:/xiaoshouji/design/' + name + '.png', Buffer.from(r.data, 'base64')); };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 391, height: 824, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?v=' + Date.now() });
  for (let i = 0; i < 120; i++) { if (await ev("!!(window.VP && VP.currentView && VP._views)") === true) break; await sleep(200); }
  await sleep(900);
  await ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove(); return 1;})()`);
  const views = await ev(`Object.keys(VP._views).sort()`);
  console.log('VIEWS', views.length);
  const fails = [];
  const SHOTS = { chats: 1, groupList: 1, peek: 1, album: 1, memory: 1, worldtree: 1 };
  let total = 0;
  for (const k of THEMES) {
    for (const tmode of MODES) {
      await ev(`VP.applyBeautify(${JSON.stringify(k)}); VP.applyTheme(${JSON.stringify(tmode)}); 1`);
      await sleep(120);
      for (const vid of views) {
        errors = [];
        total++;
        await ev(`VP.go(${JSON.stringify(vid)}, {}); 1`);
        await sleep(150);
        const info = await ev(`(()=>{
          const v = document.querySelector('#content .view');
          const tx = v ? v.innerText : '';
          const r = v ? v.getBoundingClientRect() : null;
          return JSON.stringify({ view: VP.currentView, has: !!v, sw: v ? v.scrollWidth : 0, cw: v ? v.clientWidth : 0,
            h: r ? Math.round(r.height) : 0, broken: tx.indexOf('页面渲染失败') >= 0 || tx.indexOf('出错了') >= 0 });
        })()`);
        let j; try { j = JSON.parse(info); } catch (e) { j = { broken: true, sw: 0, cw: 0, h: 0, view: '' }; }
        const flags = [];
        if (!j.has || j.broken) flags.push('BROKEN');
        if (errors.length) flags.push('ERR:' + errors[0]);
        if (j.sw > j.cw + 2) flags.push('OVERFLOW:' + j.sw + '/' + j.cw);
        if (j.h < 100) flags.push('SHORT:' + j.h);
        if (flags.length) fails.push({ beautify: k, theme: tmode, view: vid, flags });
        if (k === 'night' && tmode === 'dark' && SHOTS[vid]) await shot('_th_night_dark_' + vid);
        if (k === 'default' && tmode === 'light' && SHOTS[vid]) await shot('_th_light_' + vid);
      }
    }
  }
  fs.writeFileSync('E:/xiaoshouji/design/_verify_themes.json', JSON.stringify({ total, fails }, null, 2));
  console.log('TOTAL', total, 'FAIL', fails.length);
  fails.slice(0, 40).forEach(f => console.log(f.beautify, f.theme, f.view, f.flags.join(' | ')));
  await b.send('Target.closeTarget', { targetId: t.targetId });
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
