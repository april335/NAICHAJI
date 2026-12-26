const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 40; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP`) === true) break; await sleep(250); }
  await sleep(300);

  /* 备份现有数据，脚本最后恢复 */
  const bak = await p.ev(`(async () => {
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    return JSON.stringify({ ls, roles: await VP.db.getAll('aiRoles'), rels: await VP.db.getAll('aiFriendRelations'), ext: await VP.db.getAll('externalNodes'), settings: await VP.db.get('appSettings', 'main') });
  })()`);

  const seed = await p.ev(`(async () => {
    const a = await VP.store.createRole({ name: '林晚舟', persona: '旧书店店员，与店长老陈是师徒，和隔壁咖啡店的苏禾是好友；与许明微关系紧张，唯一的亲人是外祖母沈婉。', gender: '女', age: 24, signature: '书和咖啡都留一点余温' });
    const b = await VP.store.createRole({ name: '苏禾', persona: '隔壁咖啡店店主，林晚舟的好友。', gender: '女', age: 26 });
    const c = await VP.store.createRole({ name: '许明微', persona: '许家二小姐，与林晚舟关系紧张。', gender: '女', age: 23 });
    const x = await VP.store.saveExternalNode({ name: '老陈', note: '旧书店店长' });
    const y = await VP.store.saveExternalNode({ name: '沈婉', note: '外祖母' });
    await VP.store.relate({ type: 'contact', id: a.id }, { type: 'external', id: x.id }, '师徒', { label: '师徒', direction: 'both', color: '#07c160', weight: 4 });
    await VP.store.relate({ type: 'contact', id: a.id }, { type: 'contact', id: b.id }, '好友', { label: '好友', direction: 'both', color: '#576b95', weight: 4 });
    await VP.store.relate({ type: 'contact', id: a.id }, { type: 'contact', id: c.id }, '关系紧张', { label: '关系紧张', direction: 'both', color: '#e64340', weight: 2 });
    await VP.store.saveRelationProfile(x.id, { identity: '旧书店店长', origin: '老城区', stance: '温和严厉', secret: '知道林晚舟的身世', note: '人设识别导入' });
    await VP.store.saveRelationProfile(a.id, { identity: '旧书店店员', stance: '慢热', note: '人设识别导入' });
    return JSON.stringify({ a:a.id, b:b.id, c:c.id, x:x.id, y:y.id });
  })()`);
  const S = JSON.parse(seed);
  console.log('SEED', seed);

  const setTheme = async (theme, beautify) => p.ev(`(() => { document.documentElement.dataset.theme='${theme}'; document.documentElement.dataset.beautify='${beautify}'; return 1; })()`);

  await setTheme('dark', 'night');
  await p.ev(`VP.go('profile', {id: '${S.a}'}); 1`); await sleep(650);
  await p.shot('_real_01_profile_dark');
  await p.ev(`document.querySelector('#body, .body')?.scrollTo(0, 9999); 1`); await sleep(250);
  await p.shot('_real_01b_profile_bottom_dark');

  await p.ev(`VP.go('relationnet', {tab:'graph'}); 1`); await sleep(750);
  await p.shot('_real_02_rn_graph_dark');
  await p.ev(`document.querySelector('[data-tab="profile"]')?.click(); 1`); await sleep(400);
  await p.shot('_real_03_rn_people_dark');
  await p.ev(`document.querySelector('#rnAdd')?.click(); 1`); await sleep(350);
  await p.shot('_real_04_rn_add_dark');
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]')?.click(); 1`); await sleep(200);
  await p.ev(`VP.go('relationProfile', {type:'external', id:'${S.x}'}); 1`); await sleep(500);
  await p.shot('_real_05_rn_detail_dark');

  await setTheme('light', 'default');
  await p.ev(`VP.go('profile', {id: '${S.a}'}); 1`); await sleep(600);
  await p.ev(`document.querySelector('#body, .body')?.scrollTo(0, 9999); 1`); await sleep(250);
  await p.shot('_real_06_profile_bottom_light');
  await p.ev(`VP.go('relationnet', {tab:'graph'}); 1`); await sleep(700);
  await p.shot('_real_07_rn_graph_light');
  await p.ev(`document.querySelector('#rnAdd')?.click(); 1`); await sleep(350);
  await p.shot('_real_08_rn_add_light');

  /* 恢复原数据 */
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
  console.log('RESTORED', JSON.stringify(p.errors.filter(x => !x.includes('zotero'))));
  await p.close(); process.exit(0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
