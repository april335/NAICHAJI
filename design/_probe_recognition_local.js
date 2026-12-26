/* 本地识别链路边界探针（线上除关系网外与本地一致） */
const { launch, sleep } = require('./_cdp');

(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 100; i++) {
    if (await p.ev('!!(window.VP && VP.relDetect && VP.personaFields && VP.love && VP.currentView)') === true) break;
    await sleep(250);
  }
  await sleep(400);

  console.log('=== 关系网识别：边界用例 ===');
  const edgeCases = [
    { id: 'E1 否定句', text: '她和许明微不是朋友，两人其实并无往来。' },
    { id: 'E2 列表自定义标签', text: '【重要的人】\n- 监护人：沈婉\n- 死敌：许明微\n- 心上人：阿澈' },
    { id: 'E3 多个称谓并列', text: '父亲林国栋、母亲沈婉、弟弟林屿都住在老街。' },
    { id: 'E4 英文/中点名', text: '与安娜·李是好友，上司是 Mike Chen，妹妹是林小满。' },
    { id: 'E5 长句共指', text: '她提起过一个叫周砚的人。周砚对她一直态度冷淡，甚至处处针对。' },
    { id: 'E6 同一人多关系演化', text: '大学同学顾言后来成了她的未婚夫，两人曾是好友。' },
    { id: 'E7 反向「她的哥哥」', text: '林晓的哥哥林泽在码头工作，她和邻居阿婆关系不错。' }
  ];
  for (const c of edgeCases) {
    const expr = `(async()=>{try{const a=await VP.relDetect.parsePersona(${JSON.stringify(c.text)},'',{ai:false});return JSON.stringify(a.map(x=>x.name+'/'+x.label))}catch(e){return 'EXC:'+String(e)}})()`;
    console.log(c.id + ': ' + await p.ev(expr));
  }

  console.log('\n=== 资料字段整理（VP.personaFields.parse / keywordImport）===');
  const orgCases = [
    '名字：林澄 · 年龄：24岁 · 性别：女性 · 语言：中文/English · 外貌：黑长直，身高168\n性格：安静，口头禅「少管我」',
    '姓名 林晚舟\n年龄 24岁（1998年生）\n性别 女\n身高 165cm\n3月14日生日',
    '名字：阿澈\n年龄：不详\n性别：保密\n备注：旧书店常客\n口头禅：随便',
    '名字：林澄·苏\n年龄：24\n外貌：眉眼清冷，声线偏低，个子高挑\n关系：与店长老陈是师徒',
    '林澄，24岁，女，黑长直，性格安静，在旧书店打工，口头禅「少管我」'
  ];
  for (let i = 0; i < orgCases.length; i++) {
    const expr = `(()=>{const r=VP.personaFields.parse(${JSON.stringify(orgCases[i])});return JSON.stringify(r.found.map(x=>({label:x.label,key:x.key,val:x.value,empty:x.empty,narrowed:x.narrowed})))})()`;
    console.log(`ORG${i}: ${await p.ev(expr)}`);
    if (i === 4) {
      console.log('NAT' + i + ': ' + await p.ev(`(async()=>{try{const r=await VP.keywordImport.extractNatural(${JSON.stringify(orgCases[i])});return JSON.stringify(r)}catch(e){return 'EXC:'+e}})()`));
    }
  }

  console.log('\n=== 关系网 AI JSON 解析（模拟 AI 回调）===');
  const aiRaw = [
    '```json\n[{"name":"林国栋","label":"家人","identity":"父亲","quote":"父亲：林国栋"},{"name":"周姨","label":"同事","identity":"老板娘","quote":"老板娘周姨"}]\n```',
    '好的，结果如下：\n{"relations":[{"人物":"苏禾","关系":"闺蜜","原文证据":"与苏禾是多年闺蜜"}]}\n希望有帮助。',
    '[{"name":"老板娘","label":"同事","quote":"老板娘周姨"},{"name":"许明微","label":"敌对关系","quote":"与许明微关系紧张"}]'
  ];
  const origCallChat = await p.ev(`typeof VP.ai.callChat`);
  console.log('AI.callChat=', origCallChat);
  for (let i = 0; i < aiRaw.length; i++) {
    const expr = `(async()=>{
      const old = VP.ai.callChat;
      VP.ai.callChat = async () => ({ content: ${JSON.stringify(aiRaw[i])} });
      try {
        const role = { id: '__probe_ai__', name: '探针', persona: '与苏禾是多年闺蜜' };
        const c = await VP.relDetect.detectRole(role, '__probe_ai__', { ai: true });
        VP.relDetect.clearDetectCache('__probe_ai__');
        return JSON.stringify(c.map(x => x.name + '/' + x.label + ' [' + x.source + ']'));
      } catch (e) { return 'EXC:' + String(e); }
      finally { VP.ai.callChat = old; }
    })()`;
    console.log(`AI${i}: ${await p.ev(expr)}`);
  }

  console.log('\n=== 控制台错误 ===', p.errors.length, p.errors.slice(0, 5).join(' || '));
  await p.close();
})();
