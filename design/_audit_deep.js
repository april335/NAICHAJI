const { launch, sleep } = require('./_cdp');
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 60; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && VP.currentView`) === true) break; await sleep(250); }
  await sleep(800);

  /* 1. 群聊输入栏在夜间主题下的实际背景 */
  const gc = await p.ev(`(async () => {
    const out = {};
    for (const [be, th] of [['default','light'],['default','dark'],['night','light'],['editorial','light']]) {
      document.documentElement.dataset.beautify = be;
      document.documentElement.dataset.theme = th;
      await VP.store.saveSettings({}); // noop
      const s = document.createElement('style'); s.id='__tmp'; document.head.appendChild(s);
      VP.go('groupList',{}); await new Promise(r=>setTimeout(r,200));
      out[be+'/'+th] = {
        panelVar: getComputedStyle(document.documentElement).getPropertyValue('--panel').trim() || '(未定义)',
        cardVar: getComputedStyle(document.documentElement).getPropertyValue('--card').trim(),
        screenVar: getComputedStyle(document.documentElement).getPropertyValue('--screen').trim()
      };
      s.remove();
    }
    const el = document.querySelector('.gc-inputbar');
    return JSON.stringify({vars:out, gcInputbarExists:!!el, gcBg: el ? getComputedStyle(el).backgroundColor : null});
  })()`);
  console.log('GROUP_PANEL', gc);

  /* 2. 造一个角色 + 各模块关联数据 → 删除 → 查残留 */
  const del = await p.ev(`(async () => {
    const id = 'AUDIT_DEL_ROLE_001';
    await VP.db.put('aiRoles', {id, name:'审计测试角色', persona:'测试', createdAt:VP.now()});
    await VP.db.put('chatSessions', {id:'AUDIT_SESSION_001', aiRoleId:id, messages:[], createdAt:VP.now()});
    await VP.db.put('emotionStates', {id, emotionState:{mood:'happy'}});
    await VP.db.put('peekDevices', {id, snapshot:{}, actions:[], reaction:{}});
    await VP.db.put('offlineChats', {id:'AUDIT_OFFCHAT_001', aiRoleId:id, createdAt:VP.now()});
    await VP.db.put('offlineMessages', {id:'AUDIT_OFFMSG_001', chatId:'AUDIT_OFFCHAT_001', role:'ai', text:'hi'});
    await VP.db.put('globalChatStickers', {id:'AUDIT_STK_001', aiRoleId:id, name:'测试表情', dataUrl:''});
    await VP.db.put('groupChats', {id:'AUDIT_GROUP_001', name:'测试群', ownerId:'me', memberIds:['me',id]});
    await VP.db.put('groupMembers', {id:'AUDIT_GM_001', groupId:'AUDIT_GROUP_001', aiRoleId:id, memberName:'审计测试角色'});
    await VP.db.put('groupMessages', {id:'AUDIT_GMSG_001', groupId:'AUDIT_GROUP_001', senderType:'char', senderId:id, text:'群消息'});
    await VP.db.put('bindings', {id:'AUDIT_BIND_001', aiRoleId:id, maskId:'m1'});
    await VP.db.put('externalNodes', {id:'AUDIT_EXT_001', name:'测试节点', source:'persona'});
    await VP.db.put('aiFriendRelations', {id:'AUDIT_REL_001', endA:{type:'contact',id}, endB:{type:'external',id:'AUDIT_EXT_001'}, label:'朋友', relationStatus:'active'});
    await VP.store.deleteRole(id);
    const tables = ['aiRoles','chatSessions','emotionStates','peekDevices','offlineChats','offlineMessages','globalChatStickers','groupChats','groupMembers','groupMessages','bindings','externalNodes','aiFriendRelations'];
    const res = {};
    for (const t of tables) {
      const rows = await VP.db.getAll(t);
      res[t] = rows.filter(r => JSON.stringify(r).includes(id) || JSON.stringify(r).includes('AUDIT_')).length;
    }
    return JSON.stringify(res);
  })()`);
  console.log('DELETE_RESIDUE', del);

  /* 3. 5 主题 × 暗色：全视图横向溢出与异常小字号 */
  const themes = [['default','light'],['default','dark'],['editorial','light'],['pixel','light'],['brutal','light'],['night','light']];
  const views = await p.ev(`Object.keys(VP._views).sort()`);
  const bad = [];
  for (const [be, th] of themes) {
    await p.ev(`(() => { document.documentElement.dataset.beautify=${JSON.stringify(be)}; document.documentElement.dataset.theme=${JSON.stringify(th)}; return 1; })()`);
    for (const id of views) {
      await p.ev(`VP.go(${JSON.stringify(id)}, {}); 1`);
      await sleep(45);
      const r = await p.ev(`(() => {
        const v = document.querySelector('#content .view'); if (!v) return null;
        const cw = v.clientWidth, sw = v.scrollWidth;
        const over = [...v.querySelectorAll('*')].filter(e => {
          const b = e.getBoundingClientRect(); return b.width > 0 && b.right > cw + 4 && getComputedStyle(e).position !== 'fixed';
        }).slice(0,3).map(e => (e.className && typeof e.className==='string' ? e.className : e.tagName) + ':' + Math.round(e.getBoundingClientRect().right));
        return JSON.stringify({sw,cw,over});
      })()`);
      let j; try { j = JSON.parse(r); } catch(e) { continue; }
      if (j && (j.sw > j.cw + 3 || j.over.length)) bad.push({theme:be+'/'+th, view:id, ...j});
    }
  }
  console.log('OVERFLOW_CASES', bad.length);
  bad.slice(0, 40).forEach(x => console.log(' ', x.theme, x.view, x.sw+'/'+x.cw, x.over.join(',')));
  await p.close(); process.exit(0);
})();
