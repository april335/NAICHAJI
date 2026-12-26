const { launch, sleep } = require('./_cdp.js');
(async () => {
  const c = await launch();
  await c.send('Page.navigate', { url: 'http://127.0.0.1:8412/?t=' + Date.now() });
  for (let i = 0; i < 100; i++) { if (await c.ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3200);
  await c.ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  const seed = await c.ev(`(async()=>{
    const sch = await VP.store.newScheme({schemeName:'测试对话2',schemeType:'chat',baseUrl:'http://stub',modelName:'stub',isGlobalDefault:true});
    await VP.db.put('offlineConfig',{id:'offline',globalBackground:{type:'color',value:'',opacity:100},chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,stage:{setupDone:true,showSprite:false,statusBubble:true,dlgStyle:'card',fontSize:17,textSpeed:0.8,autoPlay:false,outfit:'cf',outfitsByRole:{},scene:'book',customScene:'',customSceneName:'',v:3},updatedAt:VP.now()});
    const p = await VP.db.put('offlineProspects',{id:VP.uuid(),name:'沈知夏',remark:'',avatar:'',avatarColor:'#8a9bb5',age:'',gender:'女',language:'中文',intro:'',appearance:'',persona:'安静温柔，喜欢在雨天散步。',enableOpening:false,openingScript:'',worldTreeEnabled:true,worldBookIds:[],disabledGlobalIds:[],chatApiSchemeId:sch.id,imageApiSchemeId:null,momentAutoPublish:false,bindMaskDraft:null,meetStory:'在旧书店门口躲雨时认识。',isPreFriend:true,createdAt:VP.now(),updatedAt:VP.now()});
    const prospects = await VP.db.getAll('offlineProspects'); const pr = prospects.find(x=>x.name==='沈知夏');
    const chat = {id:VP.uuid(),aiRoleId:pr.id,title:'初识邂逅 - 沈知夏',prospectId:pr.id,chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,archived:false,lastText:'',replyLength:'medium',autoMsg:false,autoMsgGap:180,eventEnded:false,autoMem:false,autoMemEvery:10,autoMemPending:0,autoMemCursor:'',createdAt:VP.now(),updatedAt:VP.now()};
    await VP.db.put('offlineChats', chat);
    window.__aiSeq = 0;
    window.__plain = false;
    VP.ai.callChat = async (o) => { await new Promise(r=>setTimeout(r,120)); return {ok:true, content: window.__plain ? '她侧过身，把伞往你这边挪了挪。' : '她低头笑了笑，把书页轻轻抚平。\\nOPTIONS: 问她在看什么 | 安静地陪她站一会儿'}; };
    VP.chatSetting && VP.saveChatSetting(pr.id,{refImage: (()=>{const cv=document.createElement('canvas');cv.width=100;cv.height=160;const x=cv.getContext('2d');x.fillStyle='#aac';x.fillRect(0,0,100,160);return cv.toDataURL();})(), refEnabled:true});
    return {prospectId: pr.id, chatId: chat.id};
  })()`);
  console.log('seed', seed, 'config=', await c.ev(`(async()=>{const cfg=await VP.db.get('offlineConfig','offline'); return JSON.stringify(cfg.stage)})()`));
  // go stage for prospect
  await c.ev(`VP.home(); VP.go('offlineStage',{chatId:${JSON.stringify(seed.chatId)},roleId:${JSON.stringify(seed.prospectId)},roleName:'沈知夏',from:'home'})`);
  await sleep(900);
  console.log('stage prospect:', await c.ev(`JSON.stringify({view:VP.currentView, chip:!!document.querySelector('#ovCardBtn'), chipTx:document.querySelector('#ovCardBtn')?.textContent, sprite:document.querySelector('#ovSprite')?.className, tools:[...document.querySelectorAll('.ov-tool')].map(b=>b.textContent.trim())})`));
  await c.shot('p2_prospect_stage');
  // click exit -> toast
  await c.ev(`document.querySelector('#ovExitBtn').click()`); await sleep(400);
  console.log('prospect exit:', await c.ev(`JSON.stringify({view:VP.currentView, toast:document.querySelector('#toast')?.textContent, toastCls:document.querySelector('#toast')?.className})`));
  // card exchange flow
  await c.ev(`document.querySelector('#ovCardBtn').click()`); await sleep(450);
  await c.shot('p2_card_dialog1');
  console.log('dialog1:', await c.ev(`JSON.stringify({mask:document.querySelector('#maskGeneric')?.className, title:document.querySelector('#dialogGeneric .title, #dialogGeneric .dlg-title, #dialogGeneric')?.innerText.slice(0,80), btns:[...document.querySelectorAll('#dialogGeneric button')].map(b=>b.textContent.trim())})`));
  await c.ev(`(()=>{const b=[...document.querySelectorAll('#dialogGeneric button')].find(x=>/下一步/.test(x.textContent)); if(b) b.click();})()`); await sleep(500);
  await c.shot('p2_card_dialog2');
  console.log('dialog2:', await c.ev(`JSON.stringify({txt:document.querySelector('#dialogGeneric')?.innerText.slice(0,90), btns:[...document.querySelectorAll('#dialogGeneric button')].map(b=>b.textContent.trim())})`));
  await c.ev(`(()=>{const b=[...document.querySelectorAll('#dialogGeneric button')].find(x=>/接受并添加好友/.test(x.textContent)); if(b) b.click();})()`);
  await sleep(1100);
  await c.shot('p2_card_done');
  console.log('after accept:', await c.ev(`(async()=>{const role=await VP.store.getRole(${JSON.stringify(seed.prospectId)}); const pr=await VP.db.get('offlineProspects',${JSON.stringify(seed.prospectId)}); const chat=await VP.db.get('offlineChats',${JSON.stringify(seed.chatId)}); return JSON.stringify({view:VP.currentView, roleOk:!!role, roleName:role&&role.name, origin:role&&role.friendOrigin, prospectGone:!pr, chatProspectId:chat&&chat.prospectId, chatTitle:chat&&chat.title, chip:!!document.querySelector('#ovCardBtn'), mask:document.querySelector('#maskGeneric')?.className, dlgTxt:document.querySelector('#dialogGeneric')?.innerText.slice(0,80), btns:[...document.querySelectorAll('#dialogGeneric button')].map(b=>b.textContent.trim())});})()`));
  // click alert -> online chat
  await c.ev(`(()=>{const b=[...document.querySelectorAll('#dialogGeneric button')].find(x=>/前往线上聊天/.test(x.textContent)); if(b) b.click();})()`);
  await sleep(900);
  console.log('after to chat:', await c.ev(`JSON.stringify({view:VP.currentView, hasChat:!!document.querySelector('.view[data-view="chat"]'), toast:document.querySelector('#toast')?.textContent})`));
  await c.shot('p2_online_chat');
  // stage again as friend: 回线上 exits to online chat via router.replaceTo
  await c.ev(`VP.go('offlineStage',{chatId:${JSON.stringify(seed.chatId)},roleId:${JSON.stringify(seed.prospectId)},roleName:'沈知夏',from:'home'})`); await sleep(800);
  console.log('friend stage:', await c.ev(`JSON.stringify({view:VP.currentView, chip:!!document.querySelector('#ovCardBtn'), tools:[...document.querySelectorAll('.ov-tool')].map(b=>b.textContent.trim())})`));
  await c.ev(`document.querySelector('#ovExitBtn').click()`); await sleep(900);
  console.log('friend exit:', await c.ev(`JSON.stringify({view:VP.currentView, hasChat:!!document.querySelector('.view[data-view="chat"]')})`));
  await c.shot('p2_friend_exit_online');
  // select chat check back goes chats? navigate back -> chats
  await c.ev(`VP.back()`); await sleep(700);
  console.log('after back from chat:', await c.ev(`VP.currentView`));
  // autoplay test
  const pid = JSON.stringify(seed.prospectId);
  const autoExpr = `(async()=>{
    window.__plain = true;
    const cfg=await VP.db.get('offlineConfig','offline');
    cfg.stage.autoPlay=true; cfg.stage.showSprite=true;
    await VP.db.put('offlineConfig',cfg);
    const now=VP.now();
    const chat={id:'auto_chat',aiRoleId:${pid},title:'线下邂逅 - 沈知夏',chatApiSchemeId:cfg.chatApiSchemeId,imageApiSchemeId:'',autoImage:false,archived:false,lastText:'',replyLength:'medium',autoMsg:false,autoMsgGap:180,eventEnded:false,autoMem:false,autoMemEvery:10,autoMemPending:0,autoMemCursor:'',createdAt:now,updatedAt:now};
    await VP.db.put('offlineChats',chat);
    await VP.db.put('offlineMessages',{id:'am1',chatId:'auto_chat',role:'ai',text:'雨慢慢小了，屋檐上的水珠一颗颗往下落。',imageUrl:'',sceneType:'offline',createdAt:now});
    VP.go('offlineStage',{chatId:'auto_chat',roleId:${pid},roleName:'沈知夏',from:'home'});
  })()`;
  await c.ev(autoExpr);
  await sleep(1000);
  console.log('autoplay before:', await c.ev("(async()=>{const ms=await VP.db.getAll('offlineMessages'); return JSON.stringify(ms.filter(m=>m.chatId==='auto_chat').map(m=>m.role+':'+m.text.slice(0,18)));})()"));
  await sleep(3300);
  console.log('autoplay after:', await c.ev("(async()=>{const ms=await VP.db.getAll('offlineMessages'); return JSON.stringify(ms.filter(m=>m.chatId==='auto_chat').map(m=>m.role+':'+m.text.slice(0,18)));})()"));
  await c.shot('p2_autoplay');
  // rowChat navigation from stage
  await c.ev(`document.querySelector('#ovGear').click()`); await sleep(700);
  await c.ev(`(()=>{const b=document.querySelector('#rowChat'); b.scrollIntoView(); b.click();})()`); await sleep(900);
  console.log('rowChat:', await c.ev(`JSON.stringify({view:VP.currentView, title:document.querySelector('.nav .title')?.textContent})`));
  await c.ev(`(()=>{const b=document.querySelector('[data-back]'); if(b) b.click();})()`); await sleep(900);
  console.log('back from full chat:', await c.ev(`VP.currentView`));
  console.log('errors:', c.errors);
  await c.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
