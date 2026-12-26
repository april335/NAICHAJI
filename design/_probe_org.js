const { launch, sleep } = require('./_cdp');
const cases = [
  ['标准标签', '名字：林晚舟\n年龄：24\n性别：女\n语言：中文\n外貌：黑长直发，眉眼清冷，常穿米色风衣\n· 性格：安静克制，在旧书店打工'],
  ['同行逗号标签', '姓名：沈婉，年龄：67岁，性别：女，使用语种：中文\n样貌：银白短发，眼角有细纹，总是穿深蓝毛衣\n身世：林晚舟的外祖母，年轻时做过中学教师'],
  ['无标点分隔', '· 名字 林晚舟 · 年龄 24 · 性别 女\n· 外貌：清秀，长发\n· 性格温和，喜欢旧书'],
  ['自然语言无标签', '林晚舟，24岁，女，中国人，黑长直发，眉眼清冷。她在旧书店打工，与店长老陈是师徒。'],
  ['冒号在句中', '联系方式：微信 linwanzhou123\n备注：她不喜欢被叫全名\n外貌：身高165，偏瘦']
];
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i=0;i<40;i++){if(await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.keywordImport`)===true)break;await sleep(250)}
  for (const [name, raw] of cases) {
    const r = await p.ev(`(async () => {
      const parsed = await VP.keywordImport.parse(${JSON.stringify(raw)}, {}, null);
      const res = VP.keywordImport.result(parsed.found, {}, parsed.text, Object.fromEntries(parsed.found.map(e=>[e.i,true])));
      return JSON.stringify({found: parsed.found.map(e=>({label:e.label,key:e.key,kind:e.kind,before:e.before,value:e.value,drop:e.dropFromBody,raw:e.raw})), set: res.set, rest: res.rest});
    })()`);
    console.log('===', name, '===');
    console.log(r);
  }
  await p.close(); process.exit(0);
})();
