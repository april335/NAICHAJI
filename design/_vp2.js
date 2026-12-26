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
  await sleep(800);
  await c.eval(`(() => { const s = document.createElement('style'); s.textContent = '*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}'; document.head.appendChild(s); })()`);
  await sleep(500);
  const tops = JSON.parse(await c.eval(`JSON.stringify([...document.querySelectorAll('.doc-head,.sec')].map(el=>Math.floor(el.getBoundingClientRect().top+window.scrollY)))`));
  for (let i = 0; i < tops.length; i++) {
    await c.eval(`window.scrollTo(0, ${Math.max(0, tops[i] - 10)})`);
    await sleep(300);
    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync('E:/xiaoshouji/design/_nb' + i + '.png', Buffer.from(shot.data, 'base64'));
  }
  console.log('done');
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
