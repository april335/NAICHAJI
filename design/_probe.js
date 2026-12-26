const CDP='http://127.0.0.1:9226';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const list=await (await fetch(CDP+'/json/list')).json(); const page=list.find(t=>t.type==='page');
  const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  let id=0; const pend=new Map(); ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m.result);pend.delete(m.id);}};
  const send=(method,params={})=>new Promise(res=>{const i=++id;pend.set(i,res);ws.send(JSON.stringify({id:i,method,params}));});
  const ev=async expr=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails) return 'EXC:'+JSON.stringify(r.exceptionDetails).slice(0,200); return r.result&&r.result.value;};
  await send('Runtime.enable');
  await ev(`(async()=>{VP.go('offlineHome')})()`); await sleep(800);
  console.log(await ev(`(()=>{const q=s=>document.querySelector(s),cs=(e,p)=>e?getComputedStyle(e)[p]:null; return JSON.stringify({device:q('.device')&&[Math.round(q('.device').getBoundingClientRect().width),Math.round(q('.device').getBoundingClientRect().height)], screenBg:cs(q('.screen'),'backgroundColor'), statusBg:cs(q('.statusbar'),'backgroundColor'), statusH:Math.round(q('.statusbar').getBoundingClientRect().height), statusColor:cs(q('.statusbar'),'color'), viewBg:cs(q('.view'),'backgroundColor'), navBg:cs(q('.nav'),'backgroundColor'), navH:Math.round(q('.nav').getBoundingClientRect().height), titleFs:cs(q('.nav .title'),'fontSize'), bodyBg:cs(q('.body'),'backgroundColor'), secHeadBg:cs(q('.sec-head'),'backgroundColor'), btnR:cs(q('.btn'),'borderRadius')})})()`));
  console.log(await ev(`(async()=>{VP.go('chat')})()`)); await sleep(300);
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
