const fs = require('fs');
const CDP = 'http://127.0.0.1:9227';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const v = await (await fetch(CDP + '/json/version')).json();
  const wsB = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((res, rej) => { wsB.onopen = res; wsB.onerror = rej; });
  let bId = 0; const bPend = new Map();
  wsB.onmessage = e => { const m = JSON.parse(e.data); if (m.id && bPend.has(m.id)) { bPend.get(m.id)(m.result || m.error); bPend.delete(m.id); } };
  const bsend = (method, params = {}) => new Promise(res => { const i = ++bId; bPend.set(i, res); wsB.send(JSON.stringify({ id: i, method, params })); });
  const t = await bsend('Target.createTarget', { url: 'about:blank' });
  const list = await (await fetch(CDP + '/json/list')).json();
  const page = list.find(x => x.id === t.targetId);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails).slice(0, 300); return r.result && r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///E:/xiaoshouji/design/relationnet-persona-ui.html?t=' + Date.now() });
  await sleep(1600);
  const info = JSON.parse(await ev(`JSON.stringify({
    H: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth,
    phones: [...document.querySelectorAll('.shot .phone')].map(el => { const r = el.getBoundingClientRect(); return {x: Math.floor(r.left + scrollX), y: Math.floor(r.top + scrollY), w: Math.ceil(r.width), h: Math.ceil(r.height)}; }),
    end: (() => { const r = document.querySelector('.endnote').getBoundingClientRect(); return {x: Math.floor(r.left + scrollX), y: Math.floor(r.top + scrollY), w: Math.ceil(r.width), h: Math.ceil(r.height)}; })()
  })`));
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: info.H, scale: 1 } });
  fs.writeFileSync('E:/xiaoshouji/design/relationnet-persona-ui.png', Buffer.from(shot.data, 'base64'));
  fs.writeFileSync('E:/xiaoshouji/design/_rn_rects.json', JSON.stringify(info.phones));
  console.log('saved', JSON.stringify({ H: info.H, sw: info.sw, n: info.phones.length, end: info.end, phones: info.phones }));
  for (const p of ['default','editorial','pixel','brutal','night']) {
    await ev(`document.querySelector('#themesw [data-preset="${p}"]').click(); 1`);
    await sleep(280);
    const st = JSON.parse(await ev(`JSON.stringify((() => { const s = getComputedStyle(document.documentElement); return { theme: document.documentElement.getAttribute('data-theme'), screen: s.getPropertyValue('--screen').trim(), pbg: s.getPropertyValue('--pbg').trim(), pr: s.getPropertyValue('--pr').trim() }; })())`));
    console.log('preset', p, JSON.stringify(st));
    const y0 = Math.max(0, info.phones[0].y - 26);
    const sc = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: y0, width: 1440, height: info.phones[0].h + 52, scale: 0.6 } });
    fs.writeFileSync(`E:/xiaoshouji/design/_rn_${p}.png`, Buffer.from(sc.data, 'base64'));
  }
  await bsend('Target.closeTarget', { targetId: t.targetId });
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
