/* 关系网识别 8 段固定回归集（基线 + 实现验收共用） */
const { launch, sleep } = require('./_cdp');

const SAMPLES = [
  {
    id: 'S0',
    text: '她在旧书店打工，与店长老陈是师徒，和苏禾是好友；与许明微关系紧张，唯一的亲人是外祖母沈婉。',
    expect: [
      { name: '老陈', label: '师徒' },
      { name: '苏禾', label: '好友' },
      { name: '许明微', label: '敌对' },
      { name: '沈婉', label: '家人' }
    ]
  },
  {
    id: 'S1',
    text: '林澄，24岁，旧书店店员。性格安静，口头禅「少管我」。认识的人不多，除了老板娘周姨，就只有发小陆遥。',
    expect: [
      { name: '周姨' },
      { name: '陆遥', label: '好友' }
    ]
  },
  {
    id: 'S2',
    text: '她有一个弟弟叫林屿，母亲早逝；大学同学顾言曾在图书馆帮过她，两人后来成了恋人。',
    expect: [
      { name: '林屿', label: '家人' },
      { name: '顾言' }
    ]
  },
  {
    id: 'S3',
    text: '【人物关系】\n- 父亲：林国栋\n- 母亲：沈婉\n- 好友：苏禾、陆遥\n- 上司：店长老陈',
    expect: [
      { name: '林国栋', label: '家人' },
      { name: '沈婉', label: '家人' },
      { name: '苏禾', label: '好友' },
      { name: '陆遥', label: '好友' },
      { name: '老陈' }
    ]
  },
  {
    id: 'S4',
    text: '我和我的同桌江晚关系很好，她哥是江辰，我们常常一起去那家桂花糕店。',
    expect: [
      { name: '江晚' },
      { name: '江辰', label: '家人' }
    ]
  },
  {
    id: 'S5',
    text: '某天在雨里遇到了许明微，她对我态度很冷淡，好像一直不喜欢我。',
    expect: [{ name: '许明微', label: '敌对' }]
  },
  {
    id: 'S6',
    text: '与苏禾是多年闺蜜；和许明微是大学同学，也是职场上的竞争对手。',
    expect: [
      { name: '苏禾', label: '好友' },
      { name: '许明微' }
    ]
  },
  {
    id: 'S7',
    text: '她与「阿澈」相识于旧书店，后来阿澈成了她的未婚夫。',
    expect: [{ name: '阿澈', label: '恋人' }]
  }
];

const JUNK = /^(是|成了|成了她|我的|她的|他的|唯一|一位|多年|大学|关系|一直|只有|除了|所有|大家|这个|那个)/;

(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) {
    if (await p.ev("!!(window.VP && VP.relDetect && VP.currentView)") === true) break;
    await sleep(200);
  }
  await sleep(500);

  let pass = 0, fail = 0;
  console.log('=== 8 段人设识别回归集 ===');
  for (const s of SAMPLES) {
    const raw = await p.ev(`(async()=>{
      try {
        const c = await VP.relDetect.parsePersona(${JSON.stringify(s.text)}, '', { source: '回归集', ai: false });
        return JSON.stringify((c || []).map(x => ({ name: x.name, label: x.label, word: x.word, quote: x.quote })));
      } catch (e) { return JSON.stringify({ err: String(e && e.stack || e) }); }
    })()`);
    const parsed = JSON.parse(raw);
    const cands = Array.isArray(parsed) ? parsed : [];
    const errs = [];
    if (parsed.err) errs.push('异常:' + parsed.err.slice(0, 120));
    const junk = cands.filter(c => JUNK.test(String(c.name || '')));
    if (junk.length) errs.push('垃圾姓名:' + junk.map(c => c.name).join(','));
    if (s.id === 'S2' && cands.some(c => c.name === '林屿' && c.label === '恋人')) errs.push('共指错指:林屿/恋人');
    if (s.id === 'S6' && cands.some(c => c.name === '竞争')) errs.push('抽象词误作人名:竞争');
    for (const e of s.expect) {
      const hit = cands.find(c => c.name === e.name && (!e.label || c.label === e.label));
      if (!hit) {
        const sameName = cands.find(c => c.name === e.name);
        errs.push(`缺少 ${e.name}${e.label ? '/' + e.label : ''}` + (sameName ? `(实际标签 ${sameName.label})` : ''));
      }
    }
    const ok = errs.length === 0;
    ok ? pass++ : fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${s.id} [${cands.length}条] ${cands.map(c => c.name + '/' + c.label).join('、') || '（空）'}`
      + (errs.length ? '  << ' + errs.join('；') : ''));
  }

  /* 附加：空缓存不锁死、规则版本、学习表接口存在性 */
  const extraRaw = await p.ev(`(async()=>{
    const out = {};
    out.exports = Object.keys(VP.relDetect || {});
    out.ruleVersion = VP.relDetect && VP.relDetect.RULE_VERSION || null;
    try {
      const role = await VP.store.createRole({ name: '回归测试角色', persona: '与苏禾是多年闺蜜' });
      await VP.relDetect.clearDetectCache(role.id);
      const c1 = await VP.relDetect.detectRole(role, role.id, { ai: false });
      const cache = JSON.parse(localStorage.getItem('vp.rn.detect.cache') || '{}')[role.id];
      out.firstLen = c1.length;
      out.cacheEmpty = !!(cache && cache.empty);
      await VP.store.deleteRole(role.id);
      out.cleanupOk = !(await VP.db.get('aiRoles', role.id));
    } catch (e) { out.err = String(e && e.message || e); }
    return JSON.stringify(out);
  })()`);
  const extra = JSON.parse(extraRaw);
  console.log('EXTRA', extraRaw);

  console.log(`RESULT pass=${pass} fail=${fail} consoleErrors=${p.errors.length}`);
  if (p.errors.length) console.log('ERRS', p.errors.slice(0, 4).join(' || '));
  await p.close();
  process.exit(fail ? 1 : 0);
})();
