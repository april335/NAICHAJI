/* 线上识别问题排查探针：线上旧版关系网 + 本地其余识别链路 */
const { launch, sleep } = require('./_cdp');

const SAMPLES = [
  { id: 'S0', text: '她在旧书店打工，与店长老陈是师徒，和苏禾是好友；与许明微关系紧张，唯一的亲人是外祖母沈婉。' },
  { id: 'S1', text: '林澄，24岁，旧书店店员。性格安静，口头禅「少管我」。认识的人不多，除了老板娘周姨，就只有发小陆遥。' },
  { id: 'S2', text: '她有一个弟弟叫林屿，母亲早逝；大学同学顾言曾在图书馆帮过她，两人后来成了恋人。' },
  { id: 'S3', text: '【人物关系】\n- 父亲：林国栋\n- 母亲：沈婉\n- 好友：苏禾、陆遥\n- 上司：店长老陈' },
  { id: 'S4', text: '我和我的同桌江晚关系很好，她哥是江辰，我们常常一起去那家桂花糕店。' },
  { id: 'S5', text: '某天在雨里遇到了许明微，她对我态度很冷淡，好像一直不喜欢我。' },
  { id: 'S6', text: '与苏禾是多年闺蜜；和许明微是大学同学，也是职场上的竞争对手。' },
  { id: 'S7', text: '她与「阿澈」相识于旧书店，后来阿澈成了她的未婚夫。' }
];

async function openPage(p, url, waitExpr) {
  await p.send('Page.navigate', { url });
  for (let i = 0; i < 100; i++) {
    try {
      if (await p.ev(waitExpr) === true) break;
    } catch (e) { }
    await sleep(250);
  }
  await sleep(400);
}

(async () => {
  /* ---------- 1. 线上旧版关系网 8 段 ---------- */
  const live = await launch({ w: 391, h: 824 });
  await openPage(live, 'https://virtual-phone-ai.app.workbuddy.host/?sharecode=FRNC3TQX4O&_=' + Date.now(),
    '!!(window.VP && VP.relDetect && VP.currentView)');
  console.log('=== 线上关系网 8 段基线 ===');
  console.log('LIVE_META', await live.ev(`JSON.stringify({sw: (performance.getEntriesByType('resource').find(r=>r.name.includes('relationnet.js'))||{}).name, hasRule: !!VP.relDetect.RULE_VERSION})`));
  let livePass = 0;
  for (const s of SAMPLES) {
    const raw = await live.ev(`(async()=>{try{const c=await VP.relDetect.parsePersona(${JSON.stringify(s.text)},'',{source:'线上探针',ai:false});return JSON.stringify((c||[]).map(x=>x.name+'/'+x.label))}catch(e){return JSON.stringify({err:String(e)})}})()`);
    const arr = JSON.parse(raw);
    const bad = Array.isArray(arr) ? arr.filter(x => /^(是|成了|我的|她的|唯一|多年|大学|娘|学|竞争)/.test(x.split('/')[0])) : [];
    const ok = Array.isArray(arr) && arr.length > 0 && bad.length === 0;
    if (ok) livePass++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${s.id} [${Array.isArray(arr) ? arr.length : 0}条] ${Array.isArray(arr) ? arr.join('、') : raw}`);
  }
  console.log(`LIVE_RESULT pass=${livePass}/8`);
  await live.close();

  /* ---------- 2. 本地全识别链路 ---------- */
  const p = await launch({ w: 391, h: 824 });
  await openPage(p, 'http://127.0.0.1:8412/index.html?_=' + Date.now(),
    '!!(window.VP && VP.relDetect && VP.personaFields && VP.love && VP.flow && VP.currentView)');

  console.log('\n=== 本地关系网：新边界用例 ===');
  const edgeCases = [
    { id: 'E1 否定句', text: '她和许明微不是朋友，两人其实并无往来。' },
    { id: 'E2 列表自定义标签', text: '【重要的人】\n- 监护人：沈婉\n- 死敌：许明微\n- 心上人：阿澈' },
    { id: 'E3 多个称谓并列', text: '父亲林国栋、母亲沈婉、弟弟林屿都住在老街。' },
    { id: 'E4 英文/中点名', text: '与安娜·李是好友，上司是 Mike Chen，妹妹是林小满。' },
    { id: 'E5 长句共指', text: '她提起过一个叫周砚的人。周砚对她一直态度冷淡，甚至处处针对。' },
    { id: 'E6 同一人多关系演化', text: '大学同学顾言后来成了她的未婚夫，两人曾是好友。' }
  ];
  for (const c of edgeCases) {
    const raw = await p.ev(`(async()=>try{const a=await VP.relDetect.parsePersona(${JSON.stringify(c.text)},'',{ai:false});return JSON.stringify(a.map(x=>x.name+'/'+x.label))}catch(e){return 'EXC:'+e})()`);
    console.log(`${c.id}: ${raw}`);
  }

  console.log('\n=== 个人资料字段整理（VP.personaFields）===');
  const orgCases = [
    '名字：林澄 · 年龄：24岁 · 性别：女性 · 语言：中文/English · 外貌：黑长直，身高168\n性格：安静，口头禅「少管我」',
    '姓名 林晚舟\n年龄 24岁（1998年生）\n性别 女\n身高 165cm\n3月14日生日',
    '名字：阿澈\n年龄：不详\n性别：保密\n备注：旧书店常客\n口头禅：随便',
    '名字：林澄·苏\n年龄：24\n外貌：眉眼清冷，声线偏低，个子高挑\n关系：与店长老陈是师徒'
  ];
  for (let i = 0; i < orgCases.length; i++) {
    const raw = await p.ev(`(()=>{
      const parsed = VP.personaFields.parse(${JSON.stringify(orgCases[i])}) || [];
      const out = parsed.map(x => ({label:x.label, key:x.key, value:x.value, narrow:x.key!=null?VP.personaFields.narrow(x.key,x.value):undefined}));
      return JSON.stringify(out);
    })()`);
    console.log(`ORG${i}: ${raw}`);
  }

  console.log('\n=== 恋恋绑定意图识别（VP.love.detectLoveIntent）===');
  const loveCases = [
    '我愿意和你在一起，[[LOVE_ACCEPT]]',
    '[[LOVE_REJECT]] 抱歉，我还没准备好',
    '抱歉，我现在还不想谈恋爱，不过很感谢你',
    '我当然愿意，只是怕自己还没准备好',
    '```json\n[[LOVE_BIND]]{"bindIntent":"accept","reply":"好"}\n```',
    '[[LOVE_BIND]]{"bindIntent":"maybe","reply":"再说吧"}',
    '我不愿意，但也不是讨厌你'
  ];
  for (const t of loveCases) {
    console.log('LOVE ' + JSON.stringify(t) + ' -> ' + await p.ev(`JSON.stringify(VP.love.detectLoveIntent(${JSON.stringify(t)}))`));
  }

  console.log('\n=== 消息标记解析（VP.flow）===');
  console.log('MONEY', await p.ev(`JSON.stringify(VP.flow.parseMoneyMarkers('给你发个红包[[redpacket:¥18.80|买糖]]和[[transfer:50]]，别客气'))`));
  console.log('MONEY_BAD', await p.ev(`JSON.stringify(VP.flow.parseMoneyMarkers('[[redpacket:abc|备注]]这是正文'))`));
  console.log('IMAGE', await p.ev(`JSON.stringify(VP.flow.parseImageMarker('今天下雪了\\nIMAGE: 窗外飘雪的旧书店\\n记得添衣'))`));
  console.log('OFFLINE', await p.ev(`JSON.stringify(VP.flow.parseOfflineApplyMarker('要不要一起去吃饭？\\n[[offlineApply:对方想约你一起吃饭|吃饭]]'))`));

  console.log('\n=== 控制台错误 ===', p.errors.length, p.errors.slice(0, 5).join(' || '));
  await p.close();
})();
