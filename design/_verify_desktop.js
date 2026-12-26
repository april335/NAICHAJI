const { launch, sleep } = require('./_cdp.js');
(async () => {
  const c = await launch({ w: 391, h: 824 });
  const ev = c.ev;
  await c.send('Page.navigate', { url: 'http://127.0.0.1:8412/?t=' + Date.now() });
  for (let i = 0; i < 100; i++) { if (await ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3000);
  await ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  const reset = async (preset, cfg, clock) => {
    await ev(`(async()=>{
      await VP.store.saveSettings({ theme:'light', lockEnabled:false,
        desktopConfig: Object.assign({ wallpaper:{type:'theme',value:''}, cols:4, iconOrder:VP.store.DEFAULT_ICON_ORDER.slice(), icons:{} }, ${JSON.stringify(cfg || {})}),
        clockConfig: Object.assign({ widgetEnable:true, widgetSize:'medium', showSecond:false, fontFamily:'system', fontWeight:'normal', textAlign:'center', timeGap:8, customBg:false, bgColor:'', textColor:'', borderRadius:12, shadowEnable:false }, ${JSON.stringify(clock || {})}) });
      if (VP.beauty && VP.beauty.setPreset) await VP.beauty.setPreset(${JSON.stringify(preset || 'default')});
      VP.home();
    })()`);
    await sleep(800);
  };
  const center = async key => JSON.parse(await ev(`(()=>{const e=document.querySelector('[data-key="${key}"]'); const r=e.getBoundingClientRect(); return JSON.stringify({x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height});})()`));
  const mkDrag = async (key) => {
    const p = await center(key);
    await c.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:p.x, y:p.y });
    await c.send('Input.dispatchMouseEvent', { type:'mousePressed', x:p.x, y:p.y, button:'left', buttons:1, clickCount:1 });
    await sleep(560);
    return p;
  };
  const moveTo = async (from, to, steps) => {
    for (let i=1;i<=steps;i++){ await c.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:from.x+(to.x-from.x)*i/steps, y:from.y+(to.y-from.y)*i/steps, buttons:1 }); await sleep(40); }
    await sleep(220);
  };
  const drop = async (to) => {
    await c.send('Input.dispatchMouseEvent', { type:'mouseReleased', x:to.x, y:to.y, button:'left', buttons:0, clickCount:1 });
    await sleep(450);
  };
  const order = async () => ev(`(async()=>{const s=await VP.store.getSettings(); return JSON.stringify({saved:s.desktopConfig.iconOrder, dom:[...document.querySelector('#deskGrid').children].map(x=>x.dataset.key)});})()`);
  await reset('default', {}, {});
  console.log('1) default order:', await ev(`JSON.stringify(VP.store.DEFAULT_ICON_ORDER)`));
  console.log('1b) personalize keys:', await ev(`(()=>{try{return [...]document.querySelectorAll('x')].length}catch(e){return 'n/a'}})()`));

  // brutal ghost consistency
  await reset('brutal', {}, {});
  await c.shot('_fix_brutal');
  let a = await mkDrag('forum'); let b = await center('album');
  await moveTo(a, b, 6);
  await c.shot('_fix_brutal_drag');
  console.log('2) brutal ghost vs src:', await ev(`(()=>{const g=document.querySelector('.app-ghost'), s=document.querySelector('.app-src'); if(!g||!s) return 'no ghost/src'; const pick=e=>{const ic=e.querySelector('.ic'), cs=getComputedStyle(ic), nm=getComputedStyle(e.querySelector('.nm')); return {bg:cs.backgroundColor, bd:cs.borderTopWidth+' '+cs.borderTopColor, rad:cs.borderRadius, sh:cs.boxShadow.slice(0,50), w:Math.round(e.querySelector('.ic').getBoundingClientRect().width), nmColor:nm.color, cls:e.className};}; return JSON.stringify({g:pick(g), s:pick(s)});})()`));
  await drop(b);
  console.log('2b) brutal drop order:', await order());

  // clock horizontal lock
  await reset('default', {}, {});
  let clk = await center('clock'); let dst = await center('api');
  await mkDrag('clock');
  await moveTo(clk, { x: dst.x + 140, y: clk.y + 180 }, 6);
  await c.shot('_fix_clock_drag');
  console.log('3) clock ghost:', await ev(`(()=>{const g=document.querySelector('.app-ghost'); if(!g) return 'none'; const r=g.getBoundingClientRect(); return JSON.stringify({x:Math.round(r.x), w:Math.round(r.width), cx:Math.round(r.x+r.width/2), vw:innerWidth, srcX:(()=>{const s=document.querySelector('.app-src'); const q=s.getBoundingClientRect(); return Math.round(q.x);})()});})()`));
  await drop({ x: dst.x + 140, y: clk.y + 180 });

  // drop below grid -> end
  await reset('default', {}, {});
  a = await mkDrag('chats');
  await moveTo(a, { x: 40, y: 640 }, 6);
  console.log('4) below-grid mid:', await ev(`JSON.stringify({overIndex:VP.desktopDrag.state.overIndex, invalid:VP.desktopDrag.state.invalid})`));
  await drop({ x: 40, y: 640 });
  console.log('4b) below-grid order:', await order());

  // hidden clock preserves order
  await reset('default', { iconOrder: ['chats','forum','clock','love','worldtree','relationnet','api','logs','album','memory','beauty','settings','offline'] }, { widgetEnable:false });
  a = await mkDrag('chats'); b = await center('settings');
  await moveTo(a, b, 6); await drop(b);
  console.log('5) hidden clock order:', await order());

  // invalid cancel: drag outside left
  await reset('default', {}, {});
  a = await mkDrag('forum');
  await moveTo(a, { x: 1, y: a.y }, 6);
  console.log('6) invalid state:', await ev(`JSON.stringify({invalid:VP.desktopDrag.state.invalid, ghostCls:document.querySelector('.app-ghost')?.className, bar:document.querySelector('.drag-bar')?.innerText.replace(/\\n/g,' ')})`));
  await drop({ x: 1, y: a.y });
  console.log('6b) after cancel toast:', await ev(`JSON.stringify({toast:document.querySelector('#toast')?.textContent, order:(await VP.store.getSettings()).desktopConfig.iconOrder})`.replace('await','(async()=>0)()') ));
  console.log('6c) order:', await order());

  // long name
  await ev(`(async()=>{const s=await VP.store.getSettings(); const icons={}; ['chats','forum'].forEach(k=>icons[k]={label:k==='chats'?'W'.repeat(18):'角色关系网', emoji:''}); await VP.store.saveSettings({desktopConfig:Object.assign({},s.desktopConfig,{cols:4,icons})}); VP.home();})()`);
  await sleep(700);
  await c.shot('_fix_longname');
  console.log('7) longname:', await ev(`(()=>{const apps=[...document.querySelectorAll('.app')].slice(0,2); return JSON.stringify(apps.map(a=>{const n=a.querySelector('.nm'); const r=n.getBoundingClientRect(), ar=a.getBoundingClientRect(); return {t:n.textContent.slice(0,14), nmW:Math.round(r.width), cellW:Math.round(ar.width), h:Math.round(r.height), ov:n.scrollWidth>n.clientWidth+1};}));})()`));

  // clock square default theme card visible?
  await reset('default', {}, { widgetSize: 'square' });
  await c.shot('_fix_clock_square');
  console.log('8) square clock:', await ev(`(()=>{const k=document.querySelector('.clock'); const cs=getComputedStyle(k); return JSON.stringify({bg:cs.backgroundColor, bd:cs.borderTopWidth+' '+cs.borderTopStyle, rad:cs.borderRadius, sh:cs.boxShadow.slice(0,40)});})()`));

  // night + light wallpaper
  await ev(`(async()=>{const s=await VP.store.getSettings(); await VP.store.saveSettings({theme:'dark', desktopConfig:Object.assign({},s.desktopConfig,{wallpaper:{type:'gradient',value:'radial-gradient(120% 80% at 30% 0%, #d3e5f4 0%, #e8eff6 55%, #dde8f2 100%)'}})}); if(VP.beauty&&VP.beauty.setPreset) await VP.beauty.setPreset('night'); VP.home();})()`);
  await sleep(750);
  await c.shot('_fix_night_wall');
  console.log('9) night wall:', await ev(`(()=>{const h=document.querySelector('.home'), n=document.querySelector('.app .nm'); return JSON.stringify({wall:h.dataset.wall, nameColor:getComputedStyle(n).color, homeBg:getComputedStyle(h).backgroundColor, scrim:getComputedStyle(h).getPropertyValue('--desk-scrim')});})()`));
  // lock screen dark
  await ev(`(async()=>{await VP.store.saveSettings({lockEnabled:true}); VP.go('lock');})()`);
  await sleep(700);
  await c.shot('_fix_lock_dark');
  console.log('10) lock:', await ev(`(()=>{const v=document.querySelector('.view.active'); const cs=getComputedStyle(v); return JSON.stringify({view:VP.currentView, bg:cs.backgroundImage.slice(0,90), color:cs.color});})()`));
  console.log('errors:', c.errors);
  await c.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
