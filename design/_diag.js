const CDP = 'http://127.0.0.1:9224';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function target() { const list = await (await fetch(CDP + '/json/list')).json(); return list.find(t => t.type === 'page'); }
class Conn {
  constructor(ws) { this.ws = ws; this.id = 0; this.pend = new Map(); }
  static async open(url) { const ws = new WebSocket(url); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; }); const c = new Conn(ws); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && c.pend.has(m.id)) { const { res, rej } = c.pend.get(m.id); c.pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } }; return c; }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pend.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0,300)); return r.result && r.result.value; }
}
(async () => {
  const t = await target(); const c = await Conn.open(t.webSocketDebuggerUrl);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'file:///E:/xiaoshouji/design/offline-ui-redesign.html' });
  await sleep(1000);
  await c.eval('window.scrollTo(0,665)'); await sleep(300);
  const out = await c.eval(`(() => {
    const info = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return { tag: el.tagName, cls: el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className, id: el.id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), pos: s.position, z: s.zIndex, bg: s.backgroundColor, radius: s.borderRadius, overflow: s.overflow }; };
    const at = document.elementFromPoint(500, 100);
    const chain = []; let cur = at; while (cur && chain.length < 8) { chain.push(info(cur)); cur = cur.parentElement; }
    const stack = document.elementsFromPoint(500, 100).slice(0, 6).map(info);
    // elements with large rect intersecting point (500,100)
    const big = [...document.querySelectorAll('body *')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 500 && r.height > 150 && r.left <= 500 && r.right >= 500 && r.top <= 100 && r.bottom >= 100; }).slice(0, 10).map(info);
    return JSON.stringify({ at: info(at), chain, stack, big }, null, 1);
  })()`);
  console.log(out);
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
