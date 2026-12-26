const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 40; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.router`) === true) break; await sleep(250); }
  await sleep(400);
  const bak = await p.ev(`(async () => {
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    return JSON.stringify({ ls, roles: await VP.db.getAll('aiRoles'), rels: await VP.db.getAll('aiFriendRelations'), ext: await VP.db.getAll('externalNodes'), settings: await VP.db.get('appSettings','main') });
  })()`);

  const persona = '她在旧书店打工，与店长老陈是师徒，和隔壁咖啡店的苏禾是好友；与许家二小姐许明微关系紧张，唯一的亲人是外祖母沈婉。';
  const seed = await p.ev(`(async () => {
    const a = await VP.store.createRole({ name: '林晚舟', persona: ${JSON.stringify(persona)}, gender: '女', age: 24 });
    const b = await VP.store.createRole({ name: '苏禾', persona: '咖啡店店主。', gender: '女', age: 26 });
    return JSON.stringify({ a: a.id, b: b.id });
  })()`);
  const S = JSON.parse(seed);

  const cands = await p.ev(`(async () => JSON.stringify(await VP.relDetect.parsePersona(${JSON.stringify(persona)}, '${S.a}')))()`);
  console.log('CANDS', cands);

  const setTheme = (t, b) => p.ev(`(() => { document.documentElement.dataset.theme='${t}'; document.documentElement.dataset.beautify='${b}'; return 1; })()`);
  await setTheme('light', 'default');

  await p.ev(`VP.go('profile', { roleId: '${S.a}' }); 1`); await sleep(600);
  await p.ev(`document.querySelector('.body')?.scrollTo(0, 9999); 1`); await sleep(200);
  await p.shot('_vd_01_profile');

  await p.ev(`document.querySelector('#btnRnDetect')?.click(); 1`); await sleep(550);
  await p.shot('_vd_02_detect');
  console.log('DETECT_TEXT', await p.ev(`document.querySelector('.view.active')?.innerText?.slice(0, 400)`));

  await p.ev(`document.querySelector('#rdOk')?.click(); 1`); await sleep(600);
  await p.shot('_vd_03_done');
  console.log('AFTER_IMPORT', await p.ev(`(async () => JSON.stringify({
    nodes: (await VP.store.listExternalNodes()).map(n => ({name:n.name,source:n.source})),
    rels: (await VP.store.listRelations()).length, undo: !!VP.relDetect.readUndo()
  }))()`));

  await p.ev(`document.querySelector('#dialogGeneric .foot button')?.click(); 1`); await sleep(500);
  console.log('AFTER_UNDO', await p.ev(`(async () => JSON.stringify({
    nodes: (await VP.store.listExternalNodes()).length,
    rels: (await VP.store.listRelations()).length, undo: !!VP.relDetect.readUndo()
  }))()`));

  /* 再导入一次用于查看落地后的关系网界面 */
  await p.ev(`VP.go('relationDetect', { roleId: '${S.a}' }); 1`); await sleep(500);
  await p.ev(`document.querySelector('#rdOk')?.click(); 1`); await sleep(500);
  await p.ev(`document.querySelector('#dialogGeneric [data-x="ok"]')?.click(); 1`); await sleep(500);

  await p.ev(`document.querySelector('#rnAdd')?.click(); 1`); await sleep(300);
  await p.shot('_vd_04_sheet');
  await p.ev(`document.querySelector('[data-act="person"]')?.click(); 1`); await sleep(300);
  await p.shot('_vd_05_newperson');
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]')?.click(); 1`); await sleep(300);

  await p.ev(`document.querySelector('[data-tab="profile"]')?.click(); 1`); await sleep(300);
  await p.shot('_vd_06_people');
  const extId = await p.ev(`(async () => (await VP.store.listExternalNodes())[0]?.id || '')()`);
  await p.ev(`VP.go('relationProfile', { type:'external', id:'${extId}' }); 1`); await sleep(450);
  await p.shot('_vd_07_detail');

  /* 夜间主题复核 */
  await setTheme('dark', 'night');
  await p.ev(`VP.go('relationnet', { tab:'profile' }); 1`); await sleep(400);
  await p.shot('_vd_08_people_dark');
  await p.ev(`VP.go('profile', { roleId: '${S.a}' }); 1`); await sleep(500);
  await p.ev(`document.querySelector('.body')?.scrollTo(0, 9999); 1`); await sleep(200);
  await p.shot('_vd_09_profile_dark');

  console.log('ERRS', JSON.stringify(p.errors.filter(x => !x.includes('zotero'))));
  await p.ev(`(async (bak) => {
    const b = JSON.parse(bak);
    for (const t of ['aiRoles','aiFriendRelations','externalNodes']) await VP.db.clear(t);
    if (b.roles && b.roles.length) await VP.db.bulkPut('aiRoles', b.roles);
    if (b.rels && b.rels.length) await VP.db.bulkPut('aiFriendRelations', b.rels);
    if (b.ext && b.ext.length) await VP.db.bulkPut('externalNodes', b.ext);
    if (b.settings) await VP.db.put('appSettings', b.settings);
    for (const k of Object.keys(localStorage)) localStorage.removeItem(k);
    for (const k of Object.keys(b.ls)) localStorage.setItem(k, b.ls[k]);
    return 1;
  })(${JSON.stringify(bak)})`);
  await p.close(); process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
