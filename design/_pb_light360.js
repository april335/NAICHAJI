const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 360, h: 740 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 60; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && VP.currentView`) === true) break; await sleep(250); }
  const rid = await p.ev(`(async()=>{
    const r = await VP.store.createRole({name:'浅色测试'});
    await VP.store.saveRole(Object.assign({}, r, {roleStatus:'met'}));
    localStorage.setItem('peekLastRole', r.id);
    return r.id;
  })()`);
  await p.ev(`(()=>{document.documentElement.dataset.beautify='default';document.documentElement.dataset.theme='light';VP.go('peek',{});return 1})()`);
  await sleep(450);
  console.log('LIGHT360', await p.ev(`(()=>{const v=document.querySelector('.view.active');return JSON.stringify({over:v.scrollWidth>v.clientWidth+2,icons:v.querySelectorAll('.pk-icon').length,notifs:v.querySelectorAll('.pk-notif').length,bg:getComputedStyle(v).backgroundColor,text:v.innerText.replace(/\\n/g,'|')})})()`));
  await p.shot('_pb_05_light360');
  await p.ev(`(async()=>{await VP.db.delete('peekDevices',${JSON.stringify(rid)});await VP.db.delete('aiRoles',${JSON.stringify(rid)});})()`);
  console.log('ERRS', JSON.stringify((p.errors || []).filter(e => !/chrome-extension/.test(e))));
  await p.close(); process.exit(0);
})();
