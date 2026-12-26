const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) { if (await p.ev("!!(window.VP && VP.relDetect && VP.currentView)") === true) break; await sleep(200); }
  await sleep(600);
  const samples = [
    '她在旧书店打工，与店长老陈是师徒，和苏禾是好友；与许明微关系紧张，唯一的亲人是外祖母沈婉。',
    '林澄，24岁，旧书店店员。性格安静，口头禅「少管我」。认识的人不多，除了老板娘周姨，就只有发小陆遥。',
    '她有一个弟弟叫林屿，母亲早逝；大学同学顾言曾在图书馆帮过她，两人后来成了恋人。',
    '【人物关系】\n- 父亲：林国栋\n- 母亲：沈婉\n- 好友：苏禾、陆遥\n- 上司：店长老陈',
    '我和我的同桌江晚关系很好，她哥是江辰，我们常常一起去那家桂花糕店。',
    '某天在雨里遇到了许明微，她对我态度很冷淡，好像一直不喜欢我。',
    '与苏禾是多年闺蜜；和许明微是大学同学，也是职场上的竞争对手。',
    '她与「阿澈」相识于旧书店，后来阿澈成了她的未婚夫。'
  ];
  for (let i = 0; i < samples.length; i++) {
    const r = await p.ev(`(async()=>{try{const c=await VP.relDetect.parsePersona(${JSON.stringify(samples[i])}, '', {source:'测试'});return JSON.stringify(c.map(x=>x.name+'/'+x.label+'('+x.word+')'));}catch(e){return 'ERR '+e.message;}})()`);
    console.log('S' + i + ':', r);
  }
  const extra = await p.ev(`(async()=>{
    const out = {};
    const roles = await VP.store.listRoles();
    out.roleCount = roles.length;
    out.sampleRoles = roles.slice(0,3).map(r=>({name:r.name, persona:String(r.persona||'').slice(0,160), remark:r.remark,intro:r.intro,worldBookIds:r.worldBookIds}));
    try { out.scheme = await VP.store.resolveScheme(roles[0] && roles[0].id, 'chat'); out.schemeName = out.scheme && out.scheme.name; } catch(e){ out.schemeErr = e.message; }
    out.cache = localStorage.getItem('vp.rn.detect.cache') || '';
    out.errors = window.__vpErrors || [];
    return JSON.stringify(out);
  })()`);
  console.log('EXTRA', extra.slice(0, 1200));
  console.log('ERRS', p.errors.slice(0, 5).join(' || '));
  await p.close(); process.exit(0);
})();
