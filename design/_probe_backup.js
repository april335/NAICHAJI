const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) { if (await p.ev("!!(window.VP && VP.currentView && VP.viewLife)") === true) break; await sleep(200); }
  await sleep(900);
  await p.ev("VP.go('backup'); 1"); await sleep(600);
  const r = await p.ev(`JSON.stringify((()=>{const v=document.querySelector('#content .view'); const t=v.innerText||''; const ks=[...v.querySelectorAll('input[type=checkbox]')].map(i=>({id:i.id,checked:i.checked})); return {len:t.length, text:t.slice(0,220).replace(/\\n+/g,' | '), ks};})())`);
  console.log(r);
  await p.shot('_shot_backup', 'E:/xiaoshouji/design/');
  console.log('ERRS', p.errors.slice(0,3).join(' || '));
  await p.close(); process.exit(0);
})();
