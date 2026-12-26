const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) { if (await p.ev("!!(window.VP && VP.keywordImport && VP.currentView)") === true) break; await sleep(200); }
  await sleep(500);
  const raw = await p.ev(`(async()=>{
    const out = {};
    try {
      const rawText = '年龄：24\\n身高：168cm\\n口头禅：少管我\\n最喜欢的食物：草莓蛋糕';
      out.rawText = rawText;
      const parsed = await VP.keywordImport.parse(rawText, { name: '测试' }, '');
      out.keys = Object.keys(parsed || {});
      out.foundN = (parsed && parsed.found || []).length;
      out.found = (parsed && parsed.found || []).map(e => e.label + ':' + e.key + ':' + e.by);
      out.text = parsed && parsed.text;
      out.natural = parsed && parsed.natural;
    } catch (e) { out.err = String(e && e.stack || e); }
    return JSON.stringify(out);
  })()`);
  console.log(raw);
  await p.close(); process.exit(0);
})();
