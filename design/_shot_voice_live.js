const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 80; i++) {
    if (await p.ev("!document.getElementById('splashLayer') && !!window.VP && VP.currentView") === true) break;
    await sleep(200);
  }
  await sleep(600);
  for (const v of ['settings', 'voiceSettings', 'voiceModels', 'voiceVoice', 'voicePermStatus', 'callLogs']) {
    await p.ev('VP.go(' + JSON.stringify(v) + ',{});1');
    await sleep(350);
    const info = await p.ev(`(() => {
      const e = document.querySelector('#content .view');
      return { t: (e ? e.innerText : '').slice(0, 60).replace(/\\s+/g, ' '), sw: e ? e.scrollWidth : 0, cw: e ? e.clientWidth : 0 };
    })()`);
    console.log(v, JSON.stringify(info));
    await p.shot('live-' + v);
  }
  const errs = (p.errors || []).filter(x => !/chrome-extension/.test(String(x)));
  console.log('ERRS', errs.length, errs.slice(0, 3));
  await p.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
