const { launch, sleep } = require('./_cdp.js');
(async () => {
  const c = await launch({ w: 360, h: 640 });
  await c.send('Page.navigate', { url: 'http://127.0.0.1:8412/?t=' + Date.now() });
  for (let i = 0; i < 100; i++) { if (await c.ev('!!(window.VP && VP.currentView && VP._views && VP.store)')) break; await sleep(200); }
  await sleep(3200);
  await c.ev(`(()=>{const sp=document.getElementById('splashLayer'); if(sp) sp.remove();})()`);
  const seed = await c.ev(`(async()=>{
    const cvs=document.createElement('canvas'); cvs.width=360; cvs.height=640; const x=cvs.getContext('2d');
    const g=x.createLinearGradient(0,0,0,640); g.addColorStop(0,'#9fb8d6'); g.addColorStop(1,'#eef3f8'); x.fillStyle=g; x.fillRect(0,0,360,640);
    x.fillStyle='#62718a'; x.beginPath(); x.arc(180,210,70,0,6.3); x.fill(); x.fillRect(100,290,160,220);
    const img=cvs.toDataURL('image/png');
    const sch=await VP.store.newScheme({schemeName:'s3',schemeType:'chat',baseUrl:'http://x',modelName:'m',isGlobalDefault:true});
    const r=await VP.store.createRole({name:'林晚舟',persona:'测试',avatarColor:'#6f7d95'});
    VP.saveChatSetting(r.id,{refImage:img,refEnabled:true});
    await VP.db.put('offlineConfig',{id:'offline',globalBackground:{type:'color',value:'',opacity:100},chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,stage:{setupDone:true,showSprite:true,statusBubble:true,dlgStyle:'card',fontSize:17,textSpeed:0.56,autoPlay:false,outfit:'cf',outfitsByRole:{},scene:'book',customScene:'',customSceneName:'',v:3},updatedAt:VP.now()});
    const roles=await VP.db.getAll('aiRoles'); const role=roles.find(x=>x.name==='林晚舟');
    const chat={id:'misc_chat',aiRoleId:role.id,title:'线下邂逅 - 林晚舟',chatApiSchemeId:sch.id,imageApiSchemeId:'',autoImage:false,archived:false,lastText:'',replyLength:'medium',createdAt:VP.now(),updatedAt:VP.now()};
    await VP.db.put('offlineChats',chat);
    return {roleId:role.id, chatId:'misc_chat', img};
  })()`);
  // 1) enterChat dispatch: setupDone=true -> direct offlineStage
  await c.ev(`VP.go('offlineHome')`); await sleep(700);
  await c.ev(`(()=>{const rows=[...document.querySelectorAll('.ol-role')]; const row=rows.find(r=>r.dataset.name==='林晚舟'); row.click();})()`); await sleep(200);
  await c.ev(`document.querySelector('#olStart').click()`); await sleep(450);
  await c.ev(`(()=>{const b=[...document.querySelectorAll('#dialogGeneric button')].find(x=>/确认/.test(x.textContent)); b.click();})()`); await sleep(900);
  console.log('dispatch setupDone=true ->', await c.ev('VP.currentView'));
  // seed messages for small screen check
  await c.ev(`(async()=>{ const now=VP.now()-5000;
    await VP.db.put('offlineMessages',{id:'mm1',chatId:'misc_chat',role:'user',text:'我走过去，把椅子轻轻拉开坐下。',imageUrl:'',sceneType:'offline',createdAt:now});
    await VP.db.put('offlineMessages',{id:'mm2',chatId:'misc_chat',role:'ai',text:'旧书店里只剩最后一盏暖黄的灯，雨声落在木窗上。她抬头看见你，轻轻合上手里的书。「你来了。我还在想，今天会不会有人推门进来。」',imageUrl:'',sceneType:'offline',createdAt:now+1000,options:['走过去坐下，问她看的是什么书','把湿透的伞靠在门边，笑着说抱歉来晚了','站在书架旁，先看看她合上的那本书']});
    await VP.db.put('offlineMessages',{id:'mm3',chatId:'misc_chat',role:'ai',text:'[图片]',imageUrl:${JSON.stringify(seed.img)},sceneType:'offline',createdAt:now+2000});
    VP.rerender(); })()`);
  await sleep(1100);
  await c.shot('misc_small_stage');
  console.log('small stage:', await c.ev(`(()=>{const d=document.querySelector('#ovDlg'); const r=d.getBoundingClientRect(); return JSON.stringify({vw:innerWidth, sw:document.documentElement.scrollWidth, dlg:{y:Math.round(r.top),h:Math.round(r.height),bottom:Math.round(r.bottom)}, vh:innerHeight, choices:document.querySelectorAll('.ov-choice').length, scroll:d.scrollHeight>d.clientHeight});})()`));
  // guide1 at small size
  await c.ev(`VP.go('offlineGuide',{chatId:'misc_chat',roleId:${JSON.stringify(seed.roleId)},roleName:'林晚舟'})`); await sleep(800);
  await c.shot('misc_small_guide1');
  console.log('small guide1:', await c.ev(`(()=>{const g=document.querySelector('.ov-gmain'); const f=document.querySelector('.ov-gfoot2'); const fr=f.getBoundingClientRect(); return JSON.stringify({vw:innerWidth, sw:document.documentElement.scrollWidth, gmainH:Math.round(g.getBoundingClientRect().height), gScroll:g.scrollHeight, foot:{y:Math.round(fr.top),bottom:Math.round(fr.bottom)}, vh:innerHeight});})()`));
  await c.ev(`document.querySelector('#ovGNext').click()`); await sleep(400); await c.shot('misc_small_guide2');
  await c.ev(`document.querySelector('.ov-iconbtn#ovGSkipIcon')?.click()`); await sleep(700);
  // settings at small
  await c.ev(`document.querySelector('#ovGear').click()`); await sleep(700); await c.shot('misc_small_settings');
  console.log('small settings:', await c.ev(`JSON.stringify({vw:innerWidth, sw:document.documentElement.scrollWidth})`));
  console.log('errors', c.errors);
  await c.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
