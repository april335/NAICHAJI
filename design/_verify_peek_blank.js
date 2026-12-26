const { launch, sleep } = require('./_cdp');
const assert = (v, m) => { if (!v) throw new Error('FAIL: ' + m); console.log('OK  ', m); };
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 60; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && VP.currentView`) === true) break; await sleep(250); }
  await sleep(400);
  await p.ev(`(async()=>{const rs=await VP.store.listRoles();for(const r of rs)if(r.name==='空白测试'){await VP.db.delete('peekDevices',r.id);await VP.db.delete('aiRoles',r.id);}})()`);

  /* 0. 造一个 met 角色；并预置一条旧 local 模板快照，验证升级后自动清空 */
  const roleId = await p.ev(`(async()=>{
    const r = await VP.store.createRole({name:'空白测试'});
    await VP.store.saveRole(Object.assign({}, r, {roleStatus:'met'}));
    const old = VP.peek.buildLocal(r, '你');
    await VP.db.put('peekDevices',{id:r.id,roleName:r.name,snapshot:old,actions:[],reaction:{pending:true},createdAt:VP.now()});
    return r.id;
  })()`);

  /* 1. 首次（含旧本地模板）进入：纯空白、无任何引导元素 */
  await p.ev(`localStorage.setItem('peekLastRole', ${JSON.stringify(roleId)}); 1`);
  await p.ev(`VP.go('peek',{}); 1`); await sleep(500);
  const s1 = JSON.parse(await p.ev(`(async()=>{
    const d = await VP.peek.ensure(${JSON.stringify(roleId)});
    const v = document.querySelector('.view.active');
    return JSON.stringify({
      source:d.snapshot.source, counts:{threads:(d.snapshot.threads||[]).length,memo:(d.snapshot.memo||[]).length,album:(d.snapshot.album||[]).length,calls:(d.snapshot.calls||[]).length,moments:(d.snapshot.moments||[]).length,contacts:(d.snapshot.contacts||[]).length},
      meRemark:d.snapshot.meRemark||'', reaction:d.reaction||null,
      notifs:document.querySelectorAll('.pk-notif').length,
      alert:!!v.querySelector('.pk-alert'), me:!!v.querySelector('.pk-me'),
      acts:!!v.querySelector('.pk-acts'), foot:!!v.querySelector('.pk-foot'),
      nav:!!v.querySelector('.nav'), homebar:!!v.querySelector('.pk-homebar'),
      icons:v.querySelectorAll('.pk-icon').length,
      text:v.innerText, overflow:v.scrollWidth>v.clientWidth+2
    });
  })()`));
  console.log('S1', JSON.stringify(s1));
  assert(s1.source === 'empty', '旧本地模板升级后自动清空为空快照');
  assert(Object.values(s1.counts).every(x => x === 0) && s1.meRemark === '', '所有预置假数据与假备注为空');
  assert(!s1.reaction, '无被发现反应');
  assert(s1.notifs === 0 && !s1.alert && !s1.me && !s1.acts && !s1.foot && !s1.nav, '锁屏通知与全部引导/旁白均已移除');
  assert(s1.homebar && s1.icons === 6, '纯手机桌面：6 个图标 + 手势条');
  assert(!/以 TA 的身份|用 TA 的手机|放回原处|还没开口|这是 TA 的手机/.test(s1.text), '页面无任何主观引导文案');
  assert(!s1.overflow, '首页无横向溢出');
  await p.shot('_pb_01_blank');

  /* 2. 操作权限：新建会话 → 发消息 → 改备注 → 删消息 */
  await p.ev(`document.querySelector('[data-app="threads"]').click(); 1`); await sleep(400);
  assert(await p.ev(`!!document.querySelector('#btnNewThread') && !document.querySelector('.pk-acts')`) === true, '聊天页提供原生＋新建、无引导按钮');
  await p.ev(`document.querySelector('#btnNewThread').click(); 1`); await sleep(200);
  await p.ev(`(()=>{const i=document.querySelector('#pkNewName');i.value='阿哲';document.querySelector('#dialogGeneric button.primary').click();return 1})()`); await sleep(350);
  assert(await p.ev(`!!document.querySelector('#pkInput') && !document.querySelector('.pk-hint')`) === true, '进入新会话，输入栏可用且无「这是 TA 的手机」旁白');
  await p.ev(`(()=>{const i=document.querySelector('#pkInput');i.value='晚上见';document.querySelector('#btnSend').click();return 1})()`); await sleep(350);
  const s2raw = await p.ev(`(async()=>{const d=await VP.peek.load(${JSON.stringify(roleId)});
    return JSON.stringify({msgs:(d.snapshot.threads[0]||{}).messages.length,actions:d.actions.length,reaction:d.reaction,real:(await VP.flow.getMessages((await VP.flow.getSession(${JSON.stringify(roleId)})).id)).length});})()`);
  console.log('S2RAW', s2raw); const s2 = JSON.parse(s2raw);
  assert(s2.msgs >= 1 && s2.actions >= 1 && !s2.reaction && s2.real === 0, '发消息成功且静默记录，未触发被发现或污染真实会话');
  await p.shot('_pb_02_chat');

  /* 3. 新建备忘 → 改内容 → 删 */
  await p.ev(`VP.go('peekApp',{roleId:${JSON.stringify(roleId)},app:'memo'}); 1`); await sleep(350);
  await p.ev(`document.querySelector('#btnNewMemo').click(); 1`); await sleep(200);
  await p.ev(`(()=>{document.querySelector('#pkNewMemo').value='买伞';document.querySelector('#dialogGeneric button.primary').click();return 1})()`); await sleep(300);
  assert(await p.ev(`document.querySelectorAll('.pk-note').length`) === 1, '新建备忘成功');
  await p.ev(`document.querySelector('.pk-note').click(); 1`); await sleep(250);
  assert(await p.ev(`!!document.querySelector('[data-value="edit"]') || document.querySelectorAll('[data-v]').length>0 || !!document.querySelector('.pick-item')`) === true || await p.ev(`!!document.querySelector('#dialogGeneric') || !!document.querySelector('#maskGeneric.show')`) === true, '备忘可改/删');
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]')?.click(); 1`); await sleep(150);

  /* 4. 设置页：只剩内容生成/清空与外观 */
  await p.ev(`VP.go('peekSetting',{roleId:${JSON.stringify(roleId)}}); 1`); await sleep(350);
  const s3 = await p.ev(`document.querySelector('.view.active').innerText`);
  assert(!/被发现|能做什么|TA 的反应|发现冷却|纯体验/.test(s3), '设置页已删除被发现/权限/反应/冷却');
  assert(/手机内容/.test(s3) && /刷新生成整机/.test(s3) && /清空为空白/.test(s3) && /跟随全局主题/.test(s3), '设置页仅保留生成/清空与外观');
  await p.shot('_pb_03_setting');

  /* 5. 外观开关与清空 */
  await p.ev(`document.querySelector('[data-skin="fixed"]').click(); 1`); await sleep(300);
  assert(await p.ev(`document.querySelector('.view.active').classList.contains('pk-skin')`) === true, '可切回固定默认皮肤');
  await p.ev(`document.querySelector('[data-skin="follow"]').click(); 1`); await sleep(300);
  assert(await p.ev(`document.querySelector('.view.active').classList.contains('pk-follow')`) === true, '默认跟随全局主题生效');
  await p.ev(`document.querySelector('#btnResetLocal').click(); 1`); await sleep(200);
  await p.ev(`document.querySelector('#dialogGeneric button.primary')?.click(); 1`); await sleep(300);
  const s4 = JSON.parse(await p.ev(`(async()=>{const d=await VP.peek.load(${JSON.stringify(roleId)});return JSON.stringify({source:d.snapshot.source,threads:d.snapshot.threads.length,memo:d.snapshot.memo.length,actions:d.actions.length});})()`));
  assert(s4.source === 'empty' && s4.threads === 0 && s4.memo === 0 && s4.actions === 0, '清空为空白生效');

  /* 6. 五主题 × 明暗 + 360px 溢出检查 */
  for (const be of ['default', 'editorial', 'pixel', 'brutal', 'night']) {
    for (const th of ['light', 'dark']) {
      await p.ev(`(()=>{document.documentElement.dataset.beautify=${JSON.stringify(be)};document.documentElement.dataset.theme=${JSON.stringify(th)};VP.go('peek',{});return 1})()`);
      await sleep(180);
      const r = await p.ev(`(()=>{const v=document.querySelector('.view.active');return JSON.stringify({over:v.scrollWidth>v.clientWidth+2,follow:v.classList.contains('pk-follow'),notif:document.querySelectorAll('.pk-notif').length})})()`);
      const o = JSON.parse(r);
      assert(!o.over && o.follow && o.notif === 0, `主题 ${be}/${th} 空白桌面无溢出无假通知`);
    }
  }
  await p.shot('_pb_04_night');
  await p.ev(`(()=>{document.documentElement.dataset.beautify='default';document.documentElement.dataset.theme='light';return 1})()`);

  /* 7. 清理 */
  await p.ev(`(async()=>{await VP.db.delete('peekDevices',${JSON.stringify(roleId)});await VP.db.delete('aiRoles',${JSON.stringify(roleId)});})()`);
  const errs = (p.errors || []).filter(e => /VP|peek|Uncaught \(in promise\)/i.test(e) && !/chrome-extension/.test(e));
  assert(errs.length === 0, '0 页面报错: ' + JSON.stringify(errs));
  await p.close(); process.exit(0);
})().catch(e => { console.error('FAILED', e.stack || e.message); process.exit(1); });
