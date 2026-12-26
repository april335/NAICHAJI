const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 60; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && VP.currentView`) === true) break; await sleep(250); }
  const r = await p.ev(`(async()=>{
    const out={};
    out.lsKeys = Object.keys(localStorage).sort();
    const bk = await VP.db.exportBackup();
    out.backupTables = Object.keys(bk.data).length;
    out.backupVersion = bk.backupVersion;
    out.perf = VP.perf && VP.perf.report ? VP.perf.report() : null;
    return JSON.stringify(out);
  })()`);
  console.log(r);
  await p.close(); process.exit(0);
})();
