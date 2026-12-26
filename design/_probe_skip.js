const { launch, sleep } = require('./_cdp.js');
(async () => {
  const c = await launch();
  await c.send('Page.navigate', { url: 'http://127.0.0.1:8412/?t=' + Date.now() });
  for (let i = 0; i < 100; i++) { if (await c.ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3200);
  await c.ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  const seed = await c.ev(`(async()=>{
    const sch=await VP.store.newScheme({schemeName:'s5',schemeType:'chat',baseUrl:'http://x',modelName:'m',isGlobalDefault:true});
    const r=await VP.store.createRole({name:'无图角色',persona:'还没有参考图的角色。',avatarColor:'#8a9bb5'});
    await VP.db.put('offlineConfig',{id:'offline',globalBackground:{type:'color',value:'',opacity:100},chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,updatedAt:VP.now()});
    const chat={id:'skip_chat',aiRoleId:r.id,title:'线下邂逅 - 无图角色',chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,archived:false,lastText:'',replyLength:'medium',createdAt:VP.now(),updatedAt:VP.now()};
    await VP.db.put('offlineChats',chat);
    window.__aiSeq=0;
    VP.ai.callChat=async()=>({ok:true, content:'她把书合上，抬头看你，眼神里带着一点好奇。「你也是来躲雨的？」\\nOPTIONS: 点点头，说是来避雨的 | 问她这本书好不好看'});
    VP.home(); VP.go('offlineGuide',{chatId:'skip_chat',roleId:r.id,roleName:'无图角色',from:'home'});
    return {roleId:r.id};
  })()`);
  await sleep(900);
  await c.shot('skip_guide_noimg');
  console.log('guide noimg:', await c.ev(`JSON.stringify({view:VP.currentView, refImg:!!document.querySelector('.ov-refthumb img'), placeholder:!!document.querySelector('.ov-refthumb svg'), slotSvgs:document.querySelectorAll('.ov-slot svg').length, sub:[...document.querySelectorAll('.ov-slot .ov-snm i')].map(x=>x.textContent), refTitle:document.querySelector('.ov-refinfo .ov-rk')?.textContent, refBtn:document.querySelector('#ovGRefChange')?.textContent})`));
  await c.ev(`document.querySelector('.ov-skip').click()`); await sleep(900);
  console.log('after skip:', await c.ev(`JSON.stringify({view:VP.currentView, spriteCls:document.querySelector('#ovSprite')?.className, dlg:document.querySelector('#ovDlg')?.innerText.slice(0,30), caret:getComputedStyle(document.querySelector('#ovCaret')).display})`));
  await c.shot('skip_stage_noimg');
  // tap caret to open story (opening)
  await c.ev(`document.querySelector('#ovCaret').click()`); await sleep(2600);
  console.log('after opening:', await c.ev(`JSON.stringify({choices:document.querySelectorAll('.ov-choice').length, dlg:document.querySelector('#ovDlg')?.innerText.slice(0,80)})`));
  await c.shot('skip_stage_noimg_reply');
  await c.ev(`VP.back()`); await sleep(700);
  console.log('back view:', await c.ev('VP.currentView'));
  console.log('errors:', c.errors);
  await c.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
