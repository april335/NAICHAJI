const { launch, sleep } = require('./_cdp');
const raw = '名字：林晚舟\n年龄：24\n性别：女\n语言：中文\n外貌：黑长直发，眉眼清冷，常穿米色风衣\n· 性格：安静克制，在旧书店打工\n身世：父母早逝，由外祖母抚养长大';
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i=0;i<40;i++){if(await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.roleFormUI`)===true)break;await sleep(250)}
  await p.ev(`VP.go('roleEdit', {}); 1`); await sleep(450);
  await p.ev(`(() => { const t = document.querySelector('#fPersona'); t.value = ${JSON.stringify(raw)}; t.dispatchEvent(new Event('input',{bubbles:true})); return 1; })()`);
  await sleep(150);
  await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(1200);
  await p.shot('_org_panel');
  console.log('TEXT', await p.ev(`document.querySelector('.pf-org')?.innerText?.slice(0,900)`));
  console.log('ERRS', JSON.stringify(p.errors));
  await p.close(); process.exit(0);
})();
