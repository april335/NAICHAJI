const fs = require('fs');
const CDP = 'http://127.0.0.1:9227';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launch(opts) {
  opts = opts || {};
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
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC:' + JSON.stringify(m.params.exceptionDetails).slice(0, 700));
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      errors.push(m.params.type.toUpperCase() + ':' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || '')).join(' ').slice(0, 260));
    }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails).slice(0, 500);
    return r.result && r.result.value;
  };
  const shot = async (name, outDir) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync((outDir || 'E:/xiaoshouji/design/') + name + '.png', Buffer.from(r.data, 'base64')); };
  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: (opts.w || 391), height: (opts.h || 824), deviceScaleFactor: 1, mobile: true });
  const close = async () => { try { await bsend('Target.closeTarget', { targetId: t.targetId }); } catch (e) { } };
  return { ev, shot, send, close, errors, bsend, t, sleep };
}
module.exports = { launch, sleep };
