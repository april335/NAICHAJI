const fs = require('fs');
const CDP = 'http://127.0.0.1:9224';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function target() { const list = await (await fetch(CDP + '/json/list')).json(); return list.find(t => t.type === 'page'); }
class Conn {
  constructor(ws) { this.ws = ws; this.id = 0; this.pend = new Map(); }
  static async open(url) { const ws = new WebSocket(url); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); const c = new Conn(ws); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && c.pend.has(m.id)) { const { res, rej } = c.pend.get(m.id); c.pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } }; return c; }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pend.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.value; }
}
(async () => {
  const t = await target(); const c = await Conn.open(t.webSocketDebuggerUrl);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'file:///E:/xiaoshouji/design/offline-ui-redesign.html' });
  await sleep(1200);
  const rects = JSON.parse(await c.eval(`JSON.stringify([...document.querySelectorAll('.doc-head,.sec')].map((el,i)=>{const r=el.getBoundingClientRect();return {i,x:0,y:Math.max(0,Math.floor(r.top+window.scrollY-14)),w:1440,h:Math.ceil(r.height+28)}}))`));
  for (const r of rects) {
    const shot = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 } });
    const name = 'E:/xiaoshouji/design/_sec' + r.i + '.png';
    fs.writeFileSync(name, Buffer.from(shot.data, 'base64'));
    console.log('saved', name, JSON.stringify(r));
  }
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
