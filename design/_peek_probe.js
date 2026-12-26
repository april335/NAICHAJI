const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i=0;i<60;i++){ if(await p.ev(`!document.getElementById('splashLayer') && !!window.VP && VP.currentView`)===true) break; await sleep(250); }
  await p.ev(`(async()=>{ const r=await VP.store.createRole({name:'天才',roleStatus:'met'}); await VP.store.saveSettings({peekLastRole:r.id}); return r.id; })()`);
  console.log('ROLES', await p.ev(`(async()=>{ const r=await VP.store.createRole({name:'天才',roleStatus:'met'}); return JSON.stringify(await VP.store.listRoles()); })()`));
  await p.ev(`(async()=>{const rs=await VP.store.listRoles();for(const r of rs)if(r.name==='天才')await VP.store.saveRole(Object.assign({},r,{roleStatus:'met'}));VP.go('peek',{});return 1;})()`); await sleep(600);
  console.log('DOM', await p.ev(`JSON.stringify({view:VP.currentView, notifs:[...document.querySelectorAll('.pk-notif')].map(e=>e.innerText), hasBigText:document.body.innerText.includes('不要默认'), bodyText:document.querySelector('.pk-skin')?.innerText.slice(0,300)})`));
  await p.shot('_peek_real_render');
  await p.ev(`(async()=>{ const rs=await VP.store.listRoles(); for(const r of rs) if(r.name==='天才') await VP.store.deleteRole(r.id); })()`);
  console.log('ERRS', JSON.stringify(p.errors));
  await p.close(); process.exit(0);
})();
