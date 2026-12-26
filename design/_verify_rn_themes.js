const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 40; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.router`) === true) break; await sleep(250); }
  await sleep(350);
  const persona = '她在旧书店打工，与店长老陈是师徒，和隔壁咖啡店的苏禾是好友；与许家二小姐许明微关系紧张，唯一的亲人是外祖母沈婉。';
  const ids = await p.ev(`(async () => {
    const a = await VP.store.createRole({ name: '林晚舟', persona: ${JSON.stringify(persona)}, gender: '女', age: 24 });
    const n = await VP.store.saveExternalNode({ name: '沈婉', source: 'persona' });
    await VP.store.relate({ type: 'contact', id: a.id }, { type: 'external', id: n.id }, '家人');
    return JSON.stringify({ role: a.id, ext: n.id });
  })()`);
  const S = JSON.parse(ids);
  const presets = ['default', 'editorial', 'pixel', 'brutal', 'night'];
  const rows = [];
  for (const be of presets) {
    for (const th of ['light', 'dark']) {
      await p.ev(`(() => { document.documentElement.dataset.beautify='${be}'; document.documentElement.dataset.theme='${th}'; return 1; })()`);
      await p.ev(`VP.go('profile', { roleId: '${S.role}' }); 1`); await sleep(260);
      const m1 = await p.ev(`(() => {
        const c = document.querySelector('.rn-detect-card'); if (!c) return null;
        const cs = getComputedStyle(c), b = getComputedStyle(c.querySelector('.detect-hd .tt b'));
        return { bg: cs.backgroundColor, border: cs.borderColor, br: cs.borderRadius,
          title: b.fontSize + '/' + b.color, cardW: Math.round(c.getBoundingClientRect().width),
          overflow: c.scrollWidth > c.clientWidth + 1 };
      })()`);
      await p.ev(`VP.go('relationDetect', { roleId: '${S.role}' }); 1`); await sleep(260);
      const m2 = await p.ev(`(() => {
        const c = document.querySelector('.rn-cand'), h = document.querySelector('.detect-hint');
        return { candBg: c && getComputedStyle(c).backgroundColor, hint: h && getComputedStyle(h).fontSize,
          over: [...document.querySelectorAll('.rn-cand')].some(x => x.scrollWidth > x.clientWidth + 1) };
      })()`);
      await p.ev(`VP.go('relationnet', { tab:'profile' }); 1`); await sleep(260);
      await p.ev(`document.querySelector('#rnAdd')?.click(); 1`); await sleep(180);
      const m3 = await p.ev(`(() => {
        const s = document.querySelector('.rn-act-sheet'), it = s && s.querySelector('.rn-sh-item');
        return { sheetBg: s && getComputedStyle(s).backgroundColor, itemColor: it && getComputedStyle(it).color,
          tags: document.querySelectorAll('.src-tag').length };
      })()`);
      rows.push({ be, th, ...m1, ...m2, ...m3 });
      await p.ev(`VP.back(); 1`); await sleep(80);
    }
  }
  console.log(JSON.stringify(rows, null, 1));
  console.log('ERRS', JSON.stringify(p.errors));
  await p.ev(`(async () => {
    await VP.db.delete('aiRoles', '${S.role}');
    await VP.db.delete('externalNodes', '${S.ext}');
    const rs = await VP.db.getAll('aiFriendRelations');
    for (const r of rs) if (JSON.stringify(r).includes('${S.role}') || JSON.stringify(r).includes('${S.ext}')) await VP.db.delete('aiFriendRelations', r.id);
  })(); 1`);
  await p.close(); process.exit(0);
})();
