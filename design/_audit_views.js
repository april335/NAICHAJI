const { launch, sleep } = require('./_cdp');
const fs = require('fs');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 60; i++) {
    if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.router && VP.currentView`) === true) break;
    await sleep(250);
  }
  await sleep(900);
  const views = await p.ev(`Object.keys(VP._views).sort()`);
  console.log('VIEWS', views.length);
  const out = [];
  for (const id of views) {
    p.errors.length = 0;
    const t0 = Date.now();
    await p.ev(`VP.go(${JSON.stringify(id)}, {}); 1`);
    await sleep(160);
    const info = await p.ev(`(() => {
      const v = document.querySelector('#content .view');
      const r = v ? v.getBoundingClientRect() : null;
      return JSON.stringify({
        view: VP.currentView,
        has: !!v,
        text: (v ? v.innerText : '').trim().slice(0, 120).replace(/\\s+/g,' '),
        h: r ? Math.round(r.height) : 0,
        sw: v ? v.scrollWidth : 0,
        cw: v ? v.clientWidth : 0,
        broken: (v ? v.innerText : '').includes('页面渲染失败') || (v ? v.innerText : '').includes('启动失败')
      });
    })()`);
    let j; try { j = JSON.parse(info); } catch (e) { j = { raw: info }; }
    out.push({ id, ms: Date.now() - t0, ...j, errors: p.errors.slice(0, 3) });
  }
  fs.writeFileSync('E:/xiaoshouji/design/_audit_views.json', JSON.stringify(out, null, 2));
  for (const o of out) {
    const flags = [];
    if (o.broken) flags.push('BROKEN');
    if (o.errors.length) flags.push('ERR');
    if (o.sw > o.cw + 2) flags.push('OVERFLOW:' + o.sw + '/' + o.cw);
    if (o.h < 100) flags.push('SHORT:' + o.h);
    if (flags.length) console.log(o.id.padEnd(24), flags.join(' '), '|', o.text.slice(0, 70), '|', o.errors[0] || '');
  }
  console.log('DONE', out.length, 'broken=', out.filter(x => x.broken).length, 'err=', out.filter(x => x.errors.length).length, 'overflow=', out.filter(x => x.sw > x.cw + 2).length);
  await p.close(); process.exit(0);
})();
