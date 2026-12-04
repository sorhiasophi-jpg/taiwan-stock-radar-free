import {refreshMarket,holdingAlerts} from '../src/backend.mjs';
const root=new URL(process.env.RADAR_URL||'');
if(root.protocol!=='https:'||root.username||root.password||root.search||root.hash)throw Error('Set a credential-free HTTPS RADAR_URL');
const token=process.env.RADAR_UPLOAD_TOKEN;if(!token||token.length<24)throw Error('Missing upload secret');
async function api(path,body){
 for(let attempt=0;attempt<3;attempt++){
  try{const r=await fetch(new URL(path,root.origin),{method:body?'POST':'GET',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error('HTTP '+r.status+' '+path);return await r.json();}
  catch(e){if(attempt===2)throw e;await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));}
 }
}
class MemoryStore{data=new Map();async get(k){const value=this.data.get(k);return value?{json:async()=>JSON.parse(value)}:null;}async put(k,v){this.data.set(k,String(v));}}
try{
 const context=await api('/internal/context'),store=new MemoryStore();
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).split(':').map(Number);
 const requested=context.manualRequest?.at&&(context.preparation?.status!=='ready'||Date.parse(context.manualRequest.at)>Date.parse(context.preparation?.completedAt||'1970-01-01'));
 if(process.env.GITHUB_EVENT_NAME==='schedule'&&context.active&&!requested&&parts[0]!==7&&!(parts[0]===8&&parts[1]<30)){console.log('No pending manual update; next scheduled market preparation remains unchanged.');process.exit(0);}

 if(context.active?.meta)await store.put('market/latest-v5.json',JSON.stringify({asOf:context.active.meta.asOf,allPrices:{}}));
 if(context.subscription)await store.put('alerts/settings-v5.json',JSON.stringify(context.subscription));
 const result=await refreshMarket({BUCKET:store},{notify:false,force:true,trigger:'github-actions'});
 const snapshot=JSON.parse(store.data.get('market/latest-v5.json'));
 if(!snapshot||result.status!=='updated')throw Error('No complete market report');
 const generation='g-'+Date.now().toString(36),quotes=Object.values(snapshot.allPrices);
 for(let i=0;i<quotes.length;i+=20){await api('/internal/upload',{generation,stocks:quotes.slice(i,i+20).map(s=>{const {tech,history,...rest}=s;return rest;})});}
 const analyses=[...store.data.entries()].filter(([k])=>k.startsWith('analysis/')).map(([,v])=>JSON.parse(v));
 const alertLines=context.subscription?.enabled?holdingAlerts(context.subscription,snapshot,analyses):['未啟用雲端持股警示'];
 const lines=snapshot.screenerStocks.slice(0,5).map(s=>`${s.code} ${s.name}｜短 ${s.shortScore??'缺資料'}／長 ${s.longScore??'缺資料'}`);
 const {allPrices,...meta}=snapshot;
 meta.count=quotes.length;
 meta.screenerStocks=meta.screenerStocks.map(s=>{const {tech,history,...rest}=s;return {...rest,noAnalysis:true,entryZone:null,stopLoss:null,takeProfit:null};});
 meta.telegramText=`台股早報｜資料日 ${meta.asOf}\n${lines.join('\n')}\n持股提醒：${alertLines.join('；')||'未觸發價位或均線條件'}\n研究分非勝率。`;
 await api('/internal/complete',{generation,meta});
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
 if(!context.active||hour>=8)await api('/internal/publish',{});
 await api('/internal/cleanup',{});
 // Only public market metadata is committed, never alert codes, notes, or secrets.
 if(process.env.GITHUB_ACTIONS==='true'){
  const {mkdir,writeFile}=await import('node:fs/promises');await mkdir('data',{recursive:true});
  await writeFile('data/public-status.json',JSON.stringify({asOf:meta.asOf,preparedAt:meta.generatedAt,count:meta.count,usesAI:false},null,2)+'\n');
 }
 console.log(JSON.stringify({prepared:true,asOf:meta.asOf,count:meta.count,generation}));
}catch(error){await api('/internal/failure',{}).catch(()=>{});console.error('Preparation failed; previous published report remains. '+error.message);process.exitCode=1;}
