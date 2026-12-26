const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  await sleep(1800);
  const info = await p.ev(`(async () => {
    const d = await VP.db.all('aiRoles');
    const n = await VP.db.all('externalNodes');
    const r = await VP.db.all('relations');
    const s = await VP.store.settings();
    return JSON.stringify({
      view: location.hash, routes: Object.keys(VP.router.routes || {}),
      roles: d.length, nodes: n.length, rels: r.length,
      roleNames: d.slice(0, 8).map(x => x.name),
      nodeNames: n.slice(0, 8).map(x => x.name),
      theme: document.documentElement.dataset.theme,
      beauty: document.documentElement.dataset.beautify,
      ids: [...document.querySelectorAll('.app-icon,[data-app],.dsk-item')].slice(0, 30).map(e => e.dataset.app || e.id || e.className)
    });
  })()`);
  console.log('INFO', info);
  await p.shot('_cur_01_home');
  await p.ev(`VP.go('relationnet'); 1`);
  await sleep(900);
  console.log('RN', await p.ev(`document.querySelector('#stage,#view,.view')?.innerText?.slice(0, 600)`));
  await p.shot('_cur_02_rn_graph');
  await p.ev(`document.querySelector('[data-tab="profile"]')?.click(); 1`);
  await sleep(500);
  await p.shot('_cur_03_rn_people');
  await p.ev(`document.querySelector('#rnAdd')?.click(); 1`);
  await sleep(400);
  await p.shot('_cur_04_rn_add');
  console.log('ERRS', JSON.stringify(p.errors));
  await p.close(); process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
