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
  const ws = new WebSocket(page.webSocketUrl || page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'file:///E:/xiaoshouji/design/peek-ui-redesign.html?t=' + Date.now() });
  await sleep(1300);
  const info = JSON.parse(await ev(`JSON.stringify({
    H: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth,
    pairs: [...document.querySelectorAll('.pair')].map(el => { const r = el.getBoundingClientRect(); return {x:Math.floor(r.left+scrollX), y:Math.floor(r.top+scrollY), w:Math.ceil(r.width), h:Math.ceil(r.height)}; }),
    before: (() => { const sc=document.querySelector('.col.before .screen'); const r=e=>{if(!e)return null;const a=e.getBoundingClientRect(),b=sc.getBoundingClientRect();return {y:Math.round(a.top-b.top),h:Math.round(a.height)}};
      return {lock:r(sc.querySelector('.pk-lock')),me:r(sc.querySelector('.pk-me')),grid:r(sc.querySelector('.pk-grid')),acts:r(sc.querySelector('.pk-acts')),foot:r(sc.querySelector('.pk-foot'))}; })(),
    after: (() => { const sc=document.querySelector('.col.after .screen'); const r=e=>{if(!e)return null;const a=e.getBoundingClientRect(),b=sc.getBoundingClientRect();return {y:Math.round(a.top-b.top),h:Math.round(a.height)}};
      return {lock:r(sc.querySelector('.pk2-lock')),alert:r(sc.querySelector('.pk2-alert')),me:r(sc.querySelector('.pk2-me')),bdry:r(sc.querySelector('.pk2-bdry')),grid:r(sc.querySelector('.pk2-grid')),acts:r(sc.querySelector('.pk2-acts')),foot:r(sc.querySelector('.pk2-homebar')),
        overflow: sc.scrollWidth > sc.clientWidth+2, footIn: (()=>{const f=sc.querySelector('.pk2-foot')||sc.querySelector('.pk2-homebar');if(!f)return null;return f.getBoundingClientRect().bottom<=sc.getBoundingClientRect().bottom+1})()}; })()
  })`));
  console.log('INFO', JSON.stringify(info));
  for (let i = 0; i < info.pairs.length; i++) {
    const p = info.pairs[i];
    const sc = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: Math.max(0,p.y-8), width: 1440, height: p.h + 16, scale: 0.88 } });
    fs.writeFileSync(`E:/xiaoshouji/design/_pk_0${i+1}.png`, Buffer.from(sc.data, 'base64'));
  }
  const full = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1440, height: info.H, scale: 0.55 } });
  fs.writeFileSync('E:/xiaoshouji/design/peek-ui-redesign.png', Buffer.from(full.data, 'base64'));
  await bsend('Target.closeTarget', { targetId: t.targetId });
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
