const fs = require('fs');
const CDP = 'http://127.0.0.1:9227';
const APP = 'http://127.0.0.1:8412/?t=' + Date.now();
const OUT = 'E:/xiaoshouji/design/e2e_';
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
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push('EXC:' + (m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
      errors.push(m.params.type.toUpperCase() + ':' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || '')).join(' ').slice(0, 260));
    }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails).slice(0, 400);
    return r.result && r.result.value;
  };
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(OUT + name + '.png', Buffer.from(r.data, 'base64')); };
  const log = (...a) => console.log(...a);

  await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 391, height: 824, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: APP });
  for (let i = 0; i < 100; i++) { if (await ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3600);
  await ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  log('boot view=', await ev('VP.currentView'));

  // ---- stub AI + seed data ----
  const seed = await ev(`(async()=>{
    window.__aiSeq = 0;
    const png = (color, label) => {
      const c = document.createElement('canvas'); c.width = 300; c.height = 534;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 534); g.addColorStop(0, color); g.addColorStop(1, '#ffffff');
      x.fillStyle = g; x.fillRect(0, 0, 300, 534);
      x.fillStyle = 'rgba(30,40,60,.55)'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center';
      x.fillText(label, 150, 280);
      x.beginPath(); x.arc(150, 150, 56, 0, Math.PI * 2); x.fillStyle = 'rgba(255,235,215,.95)'; x.fill();
      x.beginPath(); x.arc(150, 330, 82, Math.PI, 0); x.fillStyle = '#57627a'; x.fill();
      return c.toDataURL('image/png');
    };
    window.__png = png;
    const img = png('#a9c4e6', '立绘 Refer');
    const schemeChat = await VP.store.newScheme({ schemeName: '测试对话', schemeType: 'chat', baseUrl: 'http://stub', modelName: 'stub', isGlobalDefault: true });
    const schemeImg = await VP.store.newScheme({ schemeName: '测试生图', schemeType: 'image', baseUrl: 'http://stub', modelName: 'stub', isGlobalDefault: true });
    const role = await VP.store.createRole({ name: '林晚舟', persona: '温柔而清醒，喜欢在雨天的旧书店里消磨下午。', gender: '女', avatarColor: '#6f7d95' });
    await VP.db.put('offlineConfig', { id: 'offline', globalBackground: { type: 'color', value: '', opacity: 100 }, chatApiSchemeId: schemeChat.id, imageApiSchemeId: schemeImg.id, autoImage: true, updatedAt: VP.now() });
    if (VP.saveChatSetting) VP.saveChatSetting(role.id, { refImage: img, refEnabled: true });
    window.__replies = [
      '旧书店里只剩最后一盏暖黄的灯，雨声落在木窗上。\\n她抬头看见你，轻轻合上手里的书。\\n「你来了。我还在想，今天会不会有人推门进来。」\\nOPTIONS: 走过去坐下，问她看的是什么书 | 把湿透的伞靠在门边，笑着说抱歉来晚了 | 站在书架旁，先看看她合上的那本书',
      '她笑了笑，把书往你这边推了推。\\n「这本旧版的诗集，扉页上还有人写过字。」\\nOPTIONS: 低头去读扉页上的留言 | 问她还记得第一次来这里是什么时候'
    ];
    VP.ai.callChat = async (o) => {
      const i = (window.__aiSeq++) % window.__replies.length;
      const text = window.__replies[i];
      const hasImage = /旧书店里只剩/.test(text);
      await new Promise(r => setTimeout(r, 180));
      return { ok: true, content: text + (hasImage ? '\\nIMAGE: 雨夜旧书店里暖黄的灯与窗边的两个人' : '') };
    };
    VP.ai.callImage = async (o) => {
      await new Promise(r => setTimeout(r, 120));
      return { ok: true, imageBase64: png('#b7d0b0', 'Generated') };
    };
    return { roleId: role.id, chatScheme: schemeChat.id, imgScheme: schemeImg.id, imgLen: img.length };
  })()`);
  log('seed', JSON.stringify(seed));

  // ---- go offlineHome and click through ----
  await ev(`VP.go('offlineHome')`); await sleep(800); await shot('01_home');
  log('home roles:', await ev(`JSON.stringify({roles:document.querySelectorAll('.ol-role').length, view:VP.currentView})`));
  await ev(`document.querySelector('.ol-role').click()`); await sleep(200);
  await ev(`document.querySelector('#olStart').click()`); await sleep(500); await shot('02_mode');
  log('dialog:', await ev(`JSON.stringify({mask:document.querySelector('#maskGeneric')?.className, btns:[...document.querySelectorAll('#dialogGeneric button')].map(b=>b.textContent.trim()+'|'+b.className)})`));
  await ev(`(()=>{const b=[...document.querySelectorAll('#dialogGeneric button')].find(x=>/确认/.test(x.textContent)); if(b) b.click();})()`);
  await sleep(900);
  log('after confirm view=', await ev('VP.currentView'));
  await shot('03_guide1');
  log('guide1:', await ev(`JSON.stringify({
    view: VP.currentView,
    slots: [...document.querySelectorAll('.ov-slot')].map(s=>({k:s.dataset.slot, hasImg:!!s.querySelector('img'), sel:s.classList.contains('is-sel'), sub:s.querySelector('.ov-snm i')?.textContent})),
    refImg: !!document.querySelector('.ov-refthumb img'),
    gmainH: Math.round(document.querySelector('.ov-gmain')?.getBoundingClientRect().height||0),
    gbtn:(()=>{const b=document.querySelector('.ov-gbtn'); if(!b) return null; const c=getComputedStyle(b); return {bg:c.backgroundColor,bd:c.borderTopWidth+' '+c.borderTopStyle+' '+c.borderTopColor,r:c.borderRadius,h:c.height};})(),
    sheetRect:(()=>{const w=document.querySelector('.ov-sheet'); if(!w) return null; const r=w.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})()
  })`));

  // slot -> picker (AI generate)
  await ev(`document.querySelector('.ov-slot[data-slot="sy"]').click()`); await sleep(450);
  await shot('04_picker');
  log('picker:', await ev(`JSON.stringify({sheet:!!document.querySelector('.ov-sheet'), radios:document.querySelectorAll('.ov-radio').length, sheetRect:(()=>{const w=document.querySelector('.ov-sheet'); if(!w) return null; const r=w.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)};})()})`));
  await ev(`(()=>{document.querySelector('[data-pickmode="ai"]').click();})()`); await sleep(250);
  await ev(`(()=>{const ta=document.querySelector('#ovRefPrompt'); const s=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; s.call(ta,'棉质睡衣、刚睡醒的慵懒气质'); ta.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#ovRefGen').click();})()`);
  await sleep(800); await shot('05_picker_gen');
  log('picker after gen:', await ev(`JSON.stringify({preview:!!document.querySelector('.ov-presets .ov-pset.is-on img'), genTxt:document.querySelector('#ovRefGen')?.textContent})`));
  await ev(`document.querySelector('#ovRefOk').click()`); await sleep(500);
  log('after picker ok:', await ev(`JSON.stringify({sheet:!!document.querySelector('.ov-sheet'), slots:[...document.querySelectorAll('.ov-slot')].map(s=>s.dataset.slot+':'+s.querySelector('.ov-snm i')?.textContent)})`));
  await shot('06_guide1_after');

  await ev(`document.querySelector('#ovGNext').click()`); await sleep(400); await shot('07_guide2');
  await ev(`document.querySelector('[data-gscene="night"]').click()`); await sleep(250);
  await ev(`(()=>{const inp=document.querySelector('#ovGPrompt'); const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(inp,'凌晨的天台，远处有霓虹和薄雾'); inp.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#ovGGen').click();})()`);
  await sleep(900); await shot('08_guide2_gen');
  log('guide2:', await ev(`JSON.stringify({scards:[...document.querySelectorAll('.ov-scard')].map(c=>c.dataset.gscene+(c.classList.contains('is-sel')?'*':'')), hasCustom:!!document.querySelector('[data-gscene="custom"] img')})`));
  await ev(`document.querySelector('#ovGNext').click()`); await sleep(400); await shot('09_guide3');
  log('guide3:', await ev(`JSON.stringify({pv:!!document.querySelector('.ov-pv'), pvSprite:!!document.querySelector('.ov-pv-sprite img'), summ:[...document.querySelectorAll('.ov-srow')].map(r=>r.innerText.replace(/\\n/g,' '))})`));
  await ev(`document.querySelector('#ovGDone').click()`); await sleep(1000);
  log('after done view=', await ev('VP.currentView'));
  await shot('10_stage_empty');
  log('stage:', await ev(`JSON.stringify({
    view:VP.currentView, root:!!document.querySelector('.ov-root.ov-stage'), scene:!!document.querySelector('#ovScene svg, #ovScene img'),
    sprite:!!document.querySelector('#ovSprite img'), dlg:document.querySelector('#ovDlg')?.innerText.slice(0,80), place:document.querySelector('#ovPlaceTx')?.textContent,
    caret:getComputedStyle(document.querySelector('#ovCaret')).display, tools:[...document.querySelectorAll('.ov-tool')].map(b=>b.textContent.trim())
  })`));

  // ---- free action panel ----
  await ev(`document.querySelector('#ovSay').click()`); await sleep(350); await shot('11_stage_act');
  log('act:', await ev(`JSON.stringify({actHidden:document.querySelector('#ovAct').hidden, sugs:document.querySelectorAll('.ov-sug').length, cnt:document.querySelector('#ovActCnt').textContent})`));
  await ev(`(()=>{const ta=document.querySelector('#ovActInput'); const s=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; s.call(ta,'我走过去，把椅子轻轻拉开坐下。'); ta.dispatchEvent(new Event('input',{bubbles:true})); window.__before=ta.value; document.querySelector('#ovActSend').click();})()`);
  await sleep(400); await shot('12_stage_wait');
  await sleep(3400); await shot('13_stage_reply');
  log('stage reply:', await ev(`JSON.stringify({
    dlg:document.querySelector('#ovDlg')?.innerText.slice(0,140), choices:document.querySelectorAll('.ov-choice').length,
    freeline:!!document.querySelector('#ovFreeLine'), favor:document.querySelector('#ovFavor')?.textContent, status:document.querySelector('#ovStatus')?.textContent,
    spriteImg:!!document.querySelector('#ovSprite img'), caret:getComputedStyle(document.querySelector('#ovCaret')).display
  })`));

  // ---- click choice 1 ----
  await ev(`document.querySelector('.ov-choice[data-choice="1"]')?.click()`); await sleep(3600); await shot('14_stage_choice');
  log('after choice:', await ev(`JSON.stringify({choices:document.querySelectorAll('.ov-choice').length, dlg:document.querySelector('#ovDlg')?.innerText.slice(0,120), favor:document.querySelector('#ovFavor')?.textContent})`));

  // ---- tap caret continue ----
  await ev(`document.querySelector('#ovCaret').click()`); await sleep(3200); await shot('15_stage_continue');
  log('after continue:', await ev(`JSON.stringify({view:VP.currentView, dlgh:Math.round(document.querySelector('#ovDlg')?.getBoundingClientRect().height||0), txt:document.querySelector('#ovDlg')?.innerText.slice(0,90)})`));

  // ---- outfit sheet ----
  await ev(`document.querySelector('#ovOutfitBtn').click()`); await sleep(450); await shot('16_outfit');
  log('outfit sheet:', await ev(`JSON.stringify({sheet:!!document.querySelector('.ov-sheet'), cards:document.querySelectorAll('.ov-ocard').length, tags:[...document.querySelectorAll('.ov-tag')].map(t=>t.textContent), sel:document.querySelector('.ov-ocard.is-sel .ov-onm')?.textContent})`));
  await ev(`document.querySelector('.ov-ocard [data-wear="sy"]').click()`); await sleep(350);
  log('after wear sy:', await ev(`(async()=>{const c=await VP.db.get('offlineConfig','offline'); return JSON.stringify({sel:document.querySelector('.ov-ocard.is-sel .ov-onm')?.textContent, sprite:!!document.querySelector('#ovSprite img'), outfit:c.stage.outfit, own:(c.stage.outfitsByRole[${JSON.stringify(seed.roleId)}]?.sy||'').slice(0,22)})})()`));
  await shot('17_outfit_sy');
  await ev(`document.querySelector('.ov-cta[data-ovclose]')?.click()`); await sleep(300);

  // ---- scene sheet ----
  await ev(`document.querySelector('#ovSceneBtn').click()`); await sleep(450); await shot('18_scene');
  log('scene sheet:', await ev(`JSON.stringify({scards:[...document.querySelectorAll('.ov-sheet .ov-scard')].map(c=>c.dataset.scene+(c.classList.contains('is-sel')?'*':'')), hasCustom:!!document.querySelector('.ov-sheet [data-scene="custom"] img')})`));
  await ev(`document.querySelector('.ov-sheet [data-scene="night"]').click()`); await sleep(350); await shot('19_scene_night');
  log('after scene night:', await ev(`JSON.stringify({place:document.querySelector('#ovPlaceTx')?.textContent, sceneHtml:document.querySelector('#ovScene')?.innerHTML.slice(0,90)})`));
  await ev(`document.querySelector('.ov-sheet .ov-cta[data-ovclose]')?.click()`); await sleep(300);

  // ---- settings ----
  await ev(`document.querySelector('#ovGear').click()`); await sleep(700); await shot('20_settings');
  log('settings:', await ev(`JSON.stringify({view:VP.currentView, cards:document.querySelectorAll('.ov-gcard').length, rows:[...document.querySelectorAll('.ov-glab')].map(x=>x.textContent), sw:[...document.querySelectorAll('.ov-gsw')].map(b=>b.id+':'+b.classList.contains('is-on')), fs:document.querySelector('#fsVal')?.textContent})`));
  await ev(`document.querySelector('#ovSetBack').click()`); await sleep(700);
  log('back from settings view=', await ev('VP.currentView'));
  await ev(`document.querySelector('#ovGear').click()`); await sleep(600);
  await ev(`document.querySelector('#swSprite').click()`); await sleep(100); await ev(`document.querySelector('#fsPlus').click()`); await sleep(350);
  await ev(`document.querySelector('#rowRef').click()`); await sleep(450); await shot('21_set_ref_picker');
  log('settings ref picker:', await ev(`JSON.stringify({sheet:!!document.querySelector('.ov-sheet'), radios:document.querySelectorAll('.ov-radio').length})`));
  await ev(`document.querySelector('.ov-veil')?.click()`); await sleep(250);
  await ev(`document.querySelector('#ovSetBack').click()`); await sleep(800); await shot('22_stage_textmode');
  log('text mode stage:', await ev(`JSON.stringify({spriteEmpty:document.querySelector('#ovSprite').classList.contains('is-empty'), hasImg:!!document.querySelector('#ovSprite img'), fs:document.querySelector('.ov-stage')?.style.getPropertyValue('--ov-fs'), dlgClear:document.querySelector('#ovDlg')?.className, view:VP.currentView, stats:(()=>{const c=document.querySelector('.ov-dlg'); const r=c.getBoundingClientRect(); return {w:Math.round(r.width),h:Math.round(r.height)}})()})`));

  // re-enable sprite, reset font, then rowGuide
  await ev(`document.querySelector('#ovGear').click()`); await sleep(600);
  await ev(`document.querySelector('#swSprite').click()`); await sleep(80); await ev(`document.querySelector('#fsMinus').click()`); await sleep(300);
  await ev(`document.querySelector('#rowGuide').click()`); await sleep(800); await shot('23_guide_from_settings');
  log('guide from settings:', await ev(`JSON.stringify({view:VP.currentView, skip:!!document.querySelector('.ov-skip'), slots:document.querySelectorAll('.ov-slot').length, refImg:!!document.querySelector('.ov-refthumb img')})`));
  await ev(`document.querySelector('.ov-skip').click()`); await sleep(900);
  log('after skip view=', await ev('VP.currentView'), 'sprite=', await ev(`!!document.querySelector('#ovSprite img')`));
  await shot('24_stage_back');

  // replay test
  await ev(`document.querySelector('#ovGear').click()`); await sleep(600);
  await ev(`document.querySelector('#rowReplay').click()`); await sleep(1300);
  log('replay view=', await ev('VP.currentView'));
  await shot('25_stage_replay');

  // themes: five presets + dark
  const themes = [['default','light'], ['editorial','light'], ['pixel','light'], ['brutal','light'], ['night','dark'], ['default','dark']];
  for (const [p, th] of themes) {
    await ev(`VP.applyBeautify(${JSON.stringify(p)}); VP.applyTheme(${JSON.stringify(th)});`);
    await sleep(400);
    await shot('30_theme_' + p + '_' + th);
  }
  // stage sheet in brutal for contrast check
  await ev(`VP.applyBeautify('default'); VP.applyTheme('light');`); await sleep(250);

  // back from stage -> should offlineHome
  await ev(`VP.back()`); await sleep(700);
  log('after back view=', await ev('VP.currentView'));
  await shot('26_after_back');

  log('errors:', JSON.stringify(errors.slice(0, 20)));
  await bsend('Target.closeTarget', { targetId: t.targetId });
  process.exit(0);
})().catch(e => { console.error('ERR', e && e.stack || e); process.exit(1); });
