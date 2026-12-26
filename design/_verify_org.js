const { launch, sleep } = require('./_cdp');
const assert = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg); console.log('OK  ', msg); };
(async () => {
  const p = await launch({ w: 391, h: 824 });
  await p.send('Page.navigate', { url: 'http://127.0.0.1:8412/index.html?_=' + Date.now() });
  for (let i = 0; i < 40; i++) { if (await p.ev(`!document.getElementById('splashLayer') && !!window.VP && !!VP.keywordImport`) === true) break; await sleep(250); }
  await sleep(300);
  await p.ev(`VP.go('roleEdit', {}); 1`); await sleep(450);

  const parseCase = async (raw) => JSON.parse(await p.ev(`(async () => {
    const d = await VP.keywordImport.parse(${JSON.stringify(raw)}, {}, null);
    const sel = {}; d.found.forEach(e => sel[e.i] = true);
    return JSON.stringify({ found: d.found.map(e => ({i:e.i,label:e.label,key:e.key,kind:e.kind,before:e.before})),
      res: VP.keywordImport.result(d.found, {}, d.text, sel, d.extracted) });
  })()`));

  /* 1. 标准多行标签 */
  let r = await parseCase('名字：林晚舟\n年龄：24\n性别：女\n语言：中文\n外貌：黑长直发，眉眼清冷，常穿米色风衣\n· 性格：安静克制，在旧书店打工');
  assert(r.res.set.name === '林晚舟' && r.res.set.age === '24' && r.res.set.gender === '女'
    && r.res.set.language === '中文' && r.res.set.appearance.includes('黑长直发')
    && r.res.set.persona === '安静克制，在旧书店打工。' && r.res.rest === '', '① 标准多行标签逐字段落位且原标签清除');

  /* 2. 同行逗号标签 */
  r = await parseCase('姓名：沈婉，年龄：67岁，性别：女，使用语种：中文\n样貌：银白短发，眼角有细纹，总是穿深蓝毛衣\n身世：林晚舟的外祖母，年轻时做过中学教师');
  assert(r.res.set.name === '沈婉' && r.res.set.age === '67' && r.res.set.gender === '女'
    && r.res.set.language === '中文' && r.res.set.appearance.includes('银白短发')
    && !r.res.set.persona.includes('身世：') && r.res.rest === '', '② 同行逗号标签各归各字段，不串味');

  /* 3. · 分隔空格标签 */
  r = await parseCase('· 名字 林晚舟 · 年龄 24 · 性别 女\n· 外貌：清秀，长发\n· 性格温和，喜欢旧书');
  assert(r.res.set.name === '林晚舟' && r.res.set.age === '24' && r.res.set.gender === '女'
    && r.res.set.appearance === '清秀，长发。' && r.res.rest.includes('性格温和'), '③ 空格/·分隔标签识别，无标签句保留正文');

  /* 4. 含备注/性格/身世/职业的长人设 + 面板真实写回 */
  const longRaw = '名字：林晚舟\n备注：阿舟\n年龄：24\n性别：女\n语言：中文\n职业：旧书店店员\n性格：安静克制\n身世：父母早逝，由外祖母抚养长大';
  r = await parseCase(longRaw);
  assert(r.res.set.remark === '阿舟' && r.res.set.persona.includes('旧书店店员')
    && r.res.set.persona.includes('安静克制') && r.res.set.persona.includes('父母早逝')
    && !/职业：|性格：|身世：/.test(r.res.set.persona) && r.res.rest === '', '④ 备注落 #fRemark，描述类融合且标签清除');
  await p.ev(`(() => { const t=document.querySelector('#fPersona'); t.value=${JSON.stringify(longRaw)}; t.dispatchEvent(new Event('input',{bubbles:true})); return 1; })()`);
  await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(450);
  const panel = await p.ev(`JSON.stringify({
    cards: document.querySelectorAll('.pf-org-card').length,
    selects: document.querySelectorAll('.pf-org-key').length,
    edits: document.querySelectorAll('.pf-org-edit').length,
    tools: !!document.querySelector('.pf-org-tools'),
    right: document.querySelector('#orgRight')?.textContent,
    firstCard: document.querySelector('.pf-org-card')?.innerText
  })`);
  const P = JSON.parse(panel);
  assert(P.cards === 8 && P.selects === 8 && P.edits === 8 && P.tools, '⑤ 面板按逐条片段展示，含字段下拉与可编辑值');
  await p.shot('_og_panel_360');
  /* 全不选 → 右侧恢复全文；全选 → 右侧清空 */
  await p.ev(`document.querySelector('[data-x="none"]').click(); 1`); await sleep(120);
  const restNone = await p.ev(`document.querySelector('#orgRight').textContent`);
  assert(restNone.includes('名字：林晚舟'), '⑥「全不选」剩余正文恢复原文');
  await p.ev(`document.querySelector('[data-x="all"]').click(); 1`); await sleep(120);
  const restAll = await p.ev(`document.querySelector('#orgRight').textContent`);
  assert(restAll.includes('正文已全部整理完'), '⑦「全选」剩余正文清空');
  /* 改判一条字段 + 编辑值 */
  await p.ev(`(() => { const s=document.querySelector('.pf-org-key'); s.value='remark'; s.dispatchEvent(new Event('change',{bubbles:true})); return 1; })()`);
  await sleep(120);
  const changed = await p.ev(`document.querySelector('.pf-org-card .pf-org-key').value`);
  assert(changed === 'remark', '⑧ 字段下拉改判生效');
  await p.ev(`(() => { const s=document.querySelector('.pf-org-key'); s.value='name'; s.dispatchEvent(new Event('change',{bubbles:true})); return 1; })()`);
  await sleep(120);
  /* 确认写回 */
  await p.ev(`document.querySelector('[data-x="ok"]').click(); 1`); await sleep(300);
  const form = await p.ev(`JSON.stringify({name:document.querySelector('#fName').value,remark:document.querySelector('#fRemark').value,
    age:document.querySelector('#fAge').value,gender:document.querySelector('#fGender').value,
    look:document.querySelector('#fLook').value,persona:document.querySelector('#fPersona').value})`);
  const F = JSON.parse(form);
  assert(F.name === '林晚舟' && F.remark === '阿舟' && F.age === '24' && F.gender === '女'
    && !/职业：|性格：|身世：/.test(F.persona), '⑨ 确认后所见即所写入表单');

  /* 5. 无标签自然语言：模拟 AI 抽取 & 无方案提示 */
  const nat = '林晚舟，24岁，女，中国人，黑长直发，眉眼清冷。她在旧书店打工。';
  const natAi = await p.ev(`(async () => {
    const orig = VP.ai.callChat, origS = VP.store.resolveScheme;
    VP.store.resolveScheme = async () => ({ id:'stub', apiUrl:'http://127.0.0.1', model:'stub' });
    VP.ai.callChat = async () => ({ content: JSON.stringify({name:'林晚舟',age:'24',gender:'女',language:'中文',appearance:'黑长直发，眉眼清冷',persona:'在旧书店打工',rest:''}) });
    try { const d = await VP.keywordImport.parse(${JSON.stringify(nat)}, {}, null);
      const sel={}; d.found.forEach(e=>sel[e.i]=true);
      return JSON.stringify({natural:d.natural, found:d.found.length, res:VP.keywordImport.result(d.found,{},d.text,sel,d.extracted)});
    } finally { VP.ai.callChat = orig; VP.store.resolveScheme = origS; }
  })()`);
  const NA = JSON.parse(natAi);
  assert(NA.natural && NA.found === 6 && NA.res.set.name === '林晚舟' && NA.res.set.age === '24', '⑩ 无标签自然语言一次抽取兜底');
  const natNo = await p.ev(`(async () => { const d = await VP.keywordImport.parse(${JSON.stringify(nat)}, {}, null); return JSON.stringify({natural:d.natural,found:d.found.length}); })()`);
  assert(JSON.parse(natNo).found === 0, '⑪ 无 API 时不误报、不写库');

  /* 6. 批量 AI 归类：未知标签一次批量返回 JSON */
  const batch = await p.ev(`(async () => {
    let calls = 0; const orig = VP.ai.callChat, origS = VP.store.resolveScheme;
    VP.store.resolveScheme = async () => ({ id:'stub', apiUrl:'http://127.0.0.1', model:'stub' });
    VP.ai.callChat = async () => { calls++; return { content: JSON.stringify([{label:'拿手菜',key:'persona'},{label:'常穿衣物',key:'appearance'}]) }; };
    try { const d = await VP.keywordImport.parse('拿手菜：桂花糕\\n常穿衣物：米色风衣', {}, null);
      return JSON.stringify({calls, map:d.found.map(e=>({label:e.label,key:e.key,by:e.by}))});
    } finally { VP.ai.callChat = orig; VP.store.resolveScheme = origS; }
  })()`);
  const B = JSON.parse(batch);
  assert(B.calls === 1 && B.map[1].key === 'appearance' && B.map[0].key === 'persona', '⑫ 未知标签单次批量归类，无串行调用');

  /* 7. 取消零改动 + 已有内容覆盖确认 */
  await p.ev(`(() => { const t=document.querySelector('#fPersona'); t.value='名字：测试\\n年龄：30'; t.dispatchEvent(new Event('input',{bubbles:true})); return 1; })()`);
  const beforeCancel = await p.ev(`JSON.stringify({n:document.querySelector('#fName').value,r:document.querySelector('#fRemark').value,p:document.querySelector('#fPersona').value})`);
  await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(350);
  await p.ev(`document.querySelector('[data-x="cancel"]').click(); 1`); await sleep(150);
  const afterCancel = await p.ev(`JSON.stringify({n:document.querySelector('#fName').value,r:document.querySelector('#fRemark').value,p:document.querySelector('#fPersona').value})`);
  assert(beforeCancel === afterCancel, '⑬ 取消零改动');
  await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(350);
  await p.ev(`document.querySelector('[data-x="ok"]').click(); 1`); await sleep(200);
  const confirmShown = await p.ev(`!!document.querySelector('#dialogGeneric')`);
  assert(confirmShown, '⑭ 已有内容弹覆盖确认');
  await p.ev(`document.querySelector('#dialogGeneric [data-x="cancel"]')?.click(); 1`); await sleep(150);
  await p.ev(`document.querySelector('.pf-org [data-x="cancel"]')?.click(); 1`); await sleep(120);

  /* 8. 五主题 × 明暗、360/391px 面板排版 */
  const themes = ['default','editorial','pixel','brutal','night'];
  for (const be of themes) {
    for (const th of ['light','dark']) {
      await p.ev(`(() => { document.documentElement.dataset.beautify='${be}'; document.documentElement.dataset.theme='${th}'; return 1; })()`);
      await p.ev(`(() => { const t=document.querySelector('#fPersona'); t.value=${JSON.stringify(longRaw)}; t.dispatchEvent(new Event('input',{bubbles:true})); return 1; })()`);
      await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(180);
      const check = await p.ev(`(() => {
        const c = document.querySelector('.pf-org-card'), k = c?.querySelector('.pf-org-k'), s = c?.querySelector('.pf-org-key');
        const t = document.querySelector('.pf-org-tools');
        return JSON.stringify({ cards: document.querySelectorAll('.pf-org-card').length,
          keyH: s ? Math.round(s.getBoundingClientRect().height) : 0,
          kH: k ? Math.round(k.getBoundingClientRect().height) : 0,
          over: document.querySelector('.pf-org-list')?.scrollWidth > document.querySelector('.pf-org-list')?.clientWidth + 1,
          toolsOver: t ? t.scrollWidth > t.clientWidth + 1 : false });
      })()`);
      const C = JSON.parse(check);
      assert(C.cards === 8 && C.keyH <= 28 && !C.over && !C.toolsOver, `主题 ${be}/${th} 面板无溢出无竖排标题`);
      if (be === 'night' && th === 'dark') await p.shot('_og_night_dark');
      await p.ev(`document.querySelector('[data-x="cancel"]').click(); 1`); await sleep(80);
    }
  }
  /* 360px 窄屏 */
  await p.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
  await p.ev(`document.querySelector('#orgBtn').click(); 1`); await sleep(200);
  await p.shot('_og_360');
  const narrow = await p.ev(`(() => { const s=document.querySelector('.pf-org-key'); const list=document.querySelector('.pf-org-list');
    return JSON.stringify({keyH:Math.round(s.getBoundingClientRect().height), over:list.scrollWidth>list.clientWidth+1}); })()`);
  const N = JSON.parse(narrow);
  assert(N.keyH <= 28 && !N.over, '360px 窄屏无竖排标题与横向溢出');

  console.log('ERRS', JSON.stringify(p.errors));
  await p.close(); process.exit(0);
})().catch(e => { console.error(e.message); process.exit(1); });
