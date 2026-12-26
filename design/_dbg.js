const fs = require('fs');
const CDP = 'http://127.0.0.1:9224';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function target() {
  const list = await (await fetch(CDP + '/json/list')).json();
  return list.find(t => t.type === 'page');
}
class Conn {
  constructor(ws) { this.ws = ws; this.id = 0; this.pend = new Map(); this.events = []; }
  static async open(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const c = new Conn(ws);
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.method) c.events.push(m);
      if (m.id && c.pend.has(m.id)) {
        const { res, rej } = c.pend.get(m.id); c.pend.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      }
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => { this.pend.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result && r.result.value;
  }
}
(async () => {
  const t = await target();
  const c = await Conn.open(t.webSocketDebuggerUrl);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await c.send('Page.navigate', { url: 'file:///E:/xiaoshouji/design/offline-ui-redesign.html' });
  await sleep(1500);
  const info = await c.eval(`(() => {
    const ss = [...document.styleSheets].map(s => { let n = -1; try { n = s.cssRules.length; } catch(e) { n = 'err:' + e.message; } return n; });
    const de = document.documentElement, b = document.body;
    const rect = sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
    const cs = sel => { const el = document.querySelector(sel); if (!el) return null; const s = getComputedStyle(el); return { display: s.display, color: s.color, bg: s.backgroundColor, font: s.fontSize, pos: s.position }; };
    return JSON.stringify({
      sheets: ss, docH: de.scrollHeight, docW: de.scrollWidth, bodyH: b.scrollHeight,
      page: rect('.page'), head: rect('.doc-head'), sec1: rect('.sec'),
      phone: rect('.phone'), screen: rect('.screen'), bodyCS: cs('body'), secCS: cs('.sec'), phoneCS: cs('.phone'),
      titleColor: getComputedStyle(document.querySelector('.doc-head h1')).color,
      titleFont: getComputedStyle(document.querySelector('.doc-head h1')).fontSize
    }, null, 1);
  })()`);
  console.log(info);
  console.log('EXC:', c.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => JSON.stringify(e.params).slice(0, 200)));
  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync('E:/xiaoshouji/design/_dbg.png', Buffer.from(shot.data, 'base64'));
  console.log('shot saved');
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
