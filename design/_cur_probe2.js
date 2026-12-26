const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 40; i++) {
    const gone = await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.router`);
    if (gone === true) break;
    await sleep(250);
  }
  await sleep(400);
  const info = await p.ev(`(async () => {
    const d = await VP.db.getAll('aiRoles');
    const n = [];
    const r = await VP.db.getAll('aiFriendRelations');
    const s = await VP.store.getSettings();
    return JSON.stringify({
      hash: location.hash,
      roles: d.length, nodes: n.length, rels: r.length,
      roleNames: d.slice(0, 10).map(x => x.name),
      nodeNames: n.slice(0, 10).map(x => x.name),
      theme: document.documentElement.dataset.theme,
      beauty: document.documentElement.dataset.beautify,
      splash: !!document.getElementById('splashLayer'),
      content: (document.getElementById('content')||{}).innerText?.slice(0, 200),
      relCount: (s.relationProfile ? Object.keys(s.relationProfile).length : 0)
    });
  })()`);
  console.log('INFO', info);
  await p.shot('_cur2_home');
  await p.ev(`VP.go('relationnet'); 1`); await sleep(500); await p.shot('_cur2_rn_graph');
  await p.ev(`document.querySelector('[data-tab="profile"]')?.click(); 1`); await sleep(300); await p.shot('_cur2_rn_people');
  await p.ev(`document.querySelector('#rnAdd')?.click(); 1`); await sleep(300); await p.shot('_cur2_rn_add');
  await p.ev(`document.querySelector('#dialogGeneric .cancel,#dialogGeneric [data-cancel]')?.click(); 1`);
  const roles = JSON.parse(info).roles;
  if (roles) {
    await p.ev(`VP.go('profile', {id: (await VP.store.listRoles())[0]?.id}); 1`); await sleep(500); await p.shot('_cur2_profile');
  }
  console.log('ERRS', JSON.stringify(p.errors.filter(x => !x.includes('zotero'))));
  await p.close(); process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
