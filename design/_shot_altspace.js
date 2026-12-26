const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) { if (await p.ev("!!(window.VP && VP.currentView && VP.altSpace)") === true) break; await sleep(200); }
  await sleep(800);
  await p.ev(`(()=>{document.querySelectorAll('#splashLayer,.onboard,.guide-mask').forEach(e=>e.remove());const sp=document.getElementById('skipSplash'); if(sp) sp.click(); return 1;})()`);
  await sleep(300);
  await p.ev(`(async()=>{
    const r = await VP.store.createRole({ name:'林澄', gender:'女', persona:'旧书店工作，口头禅少管我' });
    window.__rid = r.id;
    await VP.identity.ensureDefaultMask();
    await VP.altSpace.createRequest({ roleId:r.id, space:'main', direction:'c2u', message:'我好像在别处见过你，加个好友吧。' });
    await VP.altSpace.acceptRequest((await VP.altSpace.listRequests('main'))[0].id);
    VP.space.set('alt');
    await VP.altSpace.createRequest({ roleId:r.id, space:'alt', direction:'u2c', message:'你好林澄，想认识一下。' });
    await VP.altSpace.saveConfig(r.id, { state:'suspicious', clues:[{key:'k1',kind:'habit',weight:1,desc:'两号都提到那家桂花糕店'},{key:'k2',kind:'place',weight:1,desc:'两号都提到靠窗位置'}], suspicionScore:2 });
    return 1;
  })()`);
  await sleep(400);
  await p.ev(`VP.go('friendRequests'); 1`); await sleep(500);
  await p.shot('_alt_friendRequests', 'E:/xiaoshouji/design/');
  await p.ev(`VP.go('profile', { roleId: window.__rid }); 1`); await sleep(500);
  await p.shot('_alt_profile', 'E:/xiaoshouji/design/');
  await p.ev(`VP.go('chats'); 1`); await sleep(500);
  await p.shot('_alt_chats', 'E:/xiaoshouji/design/');
  console.log('ERRS', p.errors.length, p.errors.slice(0,3).join(' || '));
  await p.close(); process.exit(0);
})();
