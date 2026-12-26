const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) { if (await p.ev("!!(window.VP && VP.relDetect && VP.currentView)") === true) break; await sleep(200); }
  await sleep(400);
  const r = await p.ev(`(async()=>{
    const role = await VP.store.createRole({ name:'识别回归B', persona:'除了老板娘周姨，就只有发小陆遥。' });
    await VP.relDetect.clearDetectCache(role.id);
    const c1 = await VP.relDetect.detectRole(role, role.id, { ai:false });
    const cache = JSON.parse(localStorage.getItem('vp.rn.detect.cache')||'{}');
    /* 模拟旧版空缓存：同 sig，empty:true */
    cache[role.id].empty = true; cache[role.id].cands = [];
    localStorage.setItem('vp.rn.detect.cache', JSON.stringify(cache));
    const c2 = await VP.relDetect.detectRole(role, role.id, {});
    const out = {
      ruleN: c1.length, ruleNames: c1.map(x=>x.name+'/'+x.label),
      afterEmptyCacheN: c2.length, afterEmptyCacheNames: c2.map(x=>x.name+'/'+x.label),
      meta: c2._meta,
      sources: (await VP.relDetect.collectSources(role)).map(s=>s.source)
    };
    await VP.store.deleteRole(role.id);
    return JSON.stringify(out);
  })()`);
  console.log(r);
  console.log('ERRS', p.errors.length, p.errors.slice(0,3).join(' || '));
  await p.close(); process.exit(0);
})();
