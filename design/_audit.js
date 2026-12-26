const fs = require('fs');
const CDP = 'http://127.0.0.1:9226';
const APP = 'http://127.0.0.1:8412/?t=' + Date.now();
const OUT = 'E:/xiaoshouji/design/_aud_';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const list = await (await fetch(CDP + '/json/list')).json();
  let page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const fn = pend.get(m.id); pend.delete(m.id); fn(m.result); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description); return r.result && r.result.value; };
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + name + '.png', Buffer.from(r.data, 'base64')); };
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 391, height: 824, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: APP });
  for (let i = 0; i < 80; i++) { if (await ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3800);
  await ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  console.log('state:', await ev(`JSON.stringify({view:VP.currentView, beautify:document.documentElement.dataset.beautify, theme:document.documentElement.dataset.theme})`));
  // seed temp data in this audit profile only
  const seed = await ev(`(async()=>{
    const r = await VP.store.createRole({ name:'林晚舟', persona:'温柔而清醒，喜欢在雨天的书店里消磨下午。', gender:'女', avatarColor:'#6f7d95' });
    const chat = await VP.db.put('offlineChats', { id:'audit_chat_1', aiRoleId:r.id, chatApiSchemeId:'', imageApiSchemeId:'', autoImage:true, globalBackground:null, sessionBackground:null, createdAt:VP.now(), updatedAt:VP.now(), archived:false, title:'线下邂逅 - 林晚舟', lastText:'那家旧书店还在开吗？', eventEnded:false, autoMsg:false, autoMem:false, autoMemPending:0, autoMemEvery:20, replyLength:'medium', endingSummaryAt:0 });
    await VP.db.put('offlineMessages', { id:'m1', chatId:'audit_chat_1', role:'user', text:'终于见到你了。', imageUrl:'', sceneType:'offline', createdAt:VP.now()-60000 });
    await VP.db.put('offlineMessages', { id:'m2', chatId:'audit_chat_1', role:'ai', text:'嗯，比想象中还要安静。你来了就好。', imageUrl:'', sceneType:'offline', createdAt:VP.now()-30000 });
    return r.id;
  })()`);
  console.log('seeded role', seed);
  const go = async (v, p) => { await ev(`(async()=>{VP.go(${JSON.stringify(v)}, ${JSON.stringify(p || {})})})()`); await sleep(900); };
  await go('offlineHome'); await shot('home');
  console.log('HOME dims:', await ev(`(()=>{const q=s=>document.querySelector(s); const v=q('.view'); const nav=q('.nav'); const t=q('.nav .title'); return JSON.stringify({view:v.dataset.view, navH:Math.round(nav.getBoundingClientRect().height), title:t.textContent.trim(), bg:getComputedStyle(v).backgroundColor, roleRow:!!q('.ol-role')})})()`));
  await go('offlineChat', { chatId: 'audit_chat_1', roleId: seed, roleName: '林晚舟' }); await shot('chat');
  console.log('CHAT:', await ev(`(()=>{const q=s=>document.querySelector(s), cs=(e,p)=>e?getComputedStyle(e)[p]:null; return JSON.stringify({title:q('.nav .title')?.textContent.trim(), bubbles:document.querySelectorAll('#olChatBody .bubble').length, inputbar:cs(q('.ol-inputbar'),'backgroundColor'), navH:Math.round(q('.nav').getBoundingClientRect().height), bodyBg:cs(q('#olChatBody'),'backgroundColor')})})()`));
  await go('offlineSettings', { chatId: 'audit_chat_1', roleId: seed, roleName: '林晚舟' }); await shot('settings');
  const H = await ev('document.querySelector(".body").scrollHeight'); console.log('settings scrollHeight', H);
  await ev(`document.querySelector('.body').scrollTop = 800`); await sleep(300); await shot('settings2');
  await go('offlineHome');
  await ev(`(()=>{const r=document.querySelector('.ol-role'); if(r) r.click();})()`); await sleep(300);
  await ev(`(()=>{const b=document.querySelector('#olStart'); if(b&&!b.disabled) b.click();})()`); await sleep(500); await shot('mode-dialog');
  console.log('MODE DLG:', await ev(`(()=>{const d=document.querySelector('#dialogGeneric'); return JSON.stringify({cls:d.className, w:Math.round(d.getBoundingClientRect().width), html:d.innerText.slice(0,200)})})()`));
  console.log('views list has offline:', await ev(`JSON.stringify(Object.keys(VP._views).filter(k=>/offline|prospect/.test(k)))`));
  process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
