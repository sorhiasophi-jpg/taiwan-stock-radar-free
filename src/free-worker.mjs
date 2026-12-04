// Heavy full-market processing runs in scripts/prepare.mjs, never in this Worker.
// D1 Free + Workers Free; no R2, AI binding, model API, or paid service.
const FREE_VERSION='6.0.0-free';
const validCode=c=>/^(?:\d{4}|00\d{3,4}[A-Z]?)$/.test(c);
const validGen=g=>typeof g==='string'&&/^[a-z0-9-]{1,64}$/.test(g);
const answer=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function dbGet(env,key){const row=await env.DB.prepare('SELECT value FROM store WHERE key=?').bind(key).first();return row?JSON.parse(row.value):null;}
async function dbPut(env,key,value){await env.DB.prepare('INSERT INTO store(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(key,JSON.stringify(value),new Date().toISOString()).run();}
function freeRole(req,env){if(tokenMatches(req,env.RADAR_ACCESS_TOKEN))return 'owner';if(tokenMatches(req,env.RADAR_VIEWER_TOKEN))return 'viewer';return null;}
async function freeLimit(req,env){if(!env.RATE_LIMITER)return;const r=await env.RATE_LIMITER.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'});if(!r.success)throw Object.assign(Error('查詢過於頻繁，請稍後再試'),{status:429});}
async function dispatchPreparation(env){
 if(!env.GH_DISPATCH_TOKEN||!env.GH_REPOSITORY)return false;
 if(!/^[\w.-]+\/[\w.-]+$/.test(env.GH_REPOSITORY))throw Error('背景工作設定無效');
 const response=await fetch(`https://api.github.com/repos/${env.GH_REPOSITORY}/actions/workflows/prepare.yml/dispatches`,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.GH_DISPATCH_TOKEN,Accept:'application/vnd.github+json','User-Agent':'Taiwan-Stock-Radar','Content-Type':'application/json'},body:JSON.stringify({ref:'main'}),signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw Error('背景工作啟動失敗（HTTP '+response.status+'）');return true;
}
async function activeReport(env){const active=await dbGet(env,'active');return active?{generation:active.generation,meta:await dbGet(env,'stage/'+active.generation)}:null;}
async function publishPrepared(env,{scheduledTime=null,manual=false}={}){
 const startedAt=new Date().toISOString(),active=await activeReport(env),candidate=await dbGet(env,'candidate'),meta=candidate?await dbGet(env,'stage/'+candidate.generation):null;
 const result={version:FREE_VERSION,trigger:manual?'manual-publication':'cloudflare-cron',scheduledFor:Number.isFinite(scheduledTime)?new Date(scheduledTime).toISOString():null,startedAt,asOf:active?.meta?.asOf||null};
 if(!meta||!meta.complete||meta.asOf<(active?.meta?.asOf||'')){Object.assign(result,{status:'not_ready',message:'背景資料尚未準備完成或資料日倒退，保留先前有效報表'});}
 else if(active?.meta?.asOf===meta.asOf&&!manual){Object.assign(result,{status:'unchanged',message:'沒有新完成交易日，不重複推播'});}
 else {
  const old=await dbGet(env,'active'),next={generation:candidate.generation,asOf:meta.asOf,publishedAt:startedAt};
  if(old){const changed=await env.DB.prepare("UPDATE store SET value=?,updated_at=? WHERE key='active' AND value=?").bind(JSON.stringify(next),startedAt,JSON.stringify(old)).run();if(!changed.meta.changes)throw Error('另一更新已先發布，請重新讀取狀態');}
  else await env.DB.prepare("INSERT INTO store(key,value,updated_at) VALUES('active',?,?) ON CONFLICT(key) DO NOTHING").bind(JSON.stringify(next),startedAt).run();
  Object.assign(result,{status:'updated',asOf:meta.asOf,count:meta.count,preparedAt:meta.generatedAt,message:'已發布背景準備完成的真實資料'});
 }
 // Telegram remains optional. Only one notification per completed data date.
 const notified=await dbGet(env,'telegram/date');
 if(result.status==='updated'&&meta?.telegramText&&notified?.asOf!==meta.asOf){try{result.telegram=await sendTelegram(env,meta.telegramText);if(result.telegram.status==='sent')await dbPut(env,'telegram/date',{asOf:meta.asOf});}catch{result.telegram={status:'failed',message:'Telegram發送失敗，報表仍已保存'};}}
 result.completedAt=new Date().toISOString();await dbPut(env,'run',result);return result;
}
async function internalRequest(req,env,url){
 if(!tokenMatches(req,env.RADAR_UPLOAD_TOKEN))return answer({error:'Unauthorized'},401);
 if(req.method==='GET'&&url.pathname==='/internal/context')return answer({active:await activeReport(env),subscription:await dbGet(env,'alerts/settings'),run:await dbGet(env,'run'),manualRequest:await dbGet(env,'manual-request'),preparation:await dbGet(env,'preparation')});
 if(req.method!=='POST')return answer({error:'Method not allowed'},405);
 const raw=await req.text();if(raw.length>180000)return answer({error:'Upload chunk too large'},413);const body=JSON.parse(raw);
 if(url.pathname==='/internal/upload'){
  if(!validGen(body.generation)||!Array.isArray(body.stocks)||body.stocks.length>20)return answer({error:'Invalid upload'},400);
  const now=new Date().toISOString(),queries=[];
  for(const stock of body.stocks){if(!validCode(stock.code)||stock.isSample===true||!(stock.price===null||typeof stock.price==='number'&&Number.isFinite(stock.price)&&stock.price>0))return answer({error:'Invalid real stock record'},400);queries.push(env.DB.prepare('INSERT INTO store(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(`q/${body.generation}/${stock.code}`,JSON.stringify(stock),now));}
  if(queries.length)await env.DB.batch(queries);return answer({saved:queries.length});
 }
 if(url.pathname==='/internal/complete'){
  const {generation,meta}=body;if(!validGen(generation)||!meta||!/^\d{4}-\d{2}-\d{2}$/.test(meta.asOf)||!Number.isInteger(meta.count)||meta.count<1||!Array.isArray(meta.screenerStocks)||meta.screenerStocks.length>40)return answer({error:'Invalid manifest'},400);
  const count=await env.DB.prepare('SELECT COUNT(*) AS count FROM store WHERE key LIKE ?').bind(`q/${generation}/%`).first();
  if(count.count!==meta.count)return answer({error:'Incomplete generation; previous report kept'},409);
  const old=await activeReport(env);if(old?.meta?.asOf>meta.asOf)return answer({error:'Date regression'},409);
  await dbPut(env,'stage/'+generation,{...meta,complete:true});await dbPut(env,'candidate',{generation});
  await dbPut(env,'preparation',{status:'ready',asOf:meta.asOf,completedAt:new Date().toISOString()});
  return answer({ready:true,asOf:meta.asOf});
 }
 if(url.pathname==='/internal/publish')return answer(await publishPrepared(env,{manual:true}));
 if(url.pathname==='/internal/failure'){await dbPut(env,'preparation',{status:'failed',message:'背景資料取得或保存失敗，保留原報表',completedAt:new Date().toISOString()});return answer({saved:true});}
 if(url.pathname==='/internal/cleanup'){
  const active=await dbGet(env,'active'),candidate=await dbGet(env,'candidate'),cutoff=new Date(Date.now()-7*86400000).toISOString();
  await env.DB.prepare("DELETE FROM store WHERE updated_at<? AND (key LIKE 'q/%' OR key LIKE 'stage/%' OR key LIKE 'raw/%') AND key NOT LIKE ? AND key NOT LIKE ? AND key!=? AND key!=?").bind(cutoff,`q/${active?.generation||'none'}/%`,`q/${candidate?.generation||'none'}/%`,'stage/'+(active?.generation||'none'),'stage/'+(candidate?.generation||'none')).run();return answer({cleaned:true});
 }
 return answer({error:'Unknown internal endpoint'},404);
}
async function freeReport(url,env){
 const codes=(url.searchParams.get('codes')||'2330').split(',');if(codes.length>4||!codes.length||codes.some(c=>!validCode(c)))return answer({error:'一次最多4檔有效代號'},400);
 const active=await activeReport(env);if(!active?.meta)return answer({error:'尚未建立每日報表，請由擁有者啟動背景更新'},503);
 const {generation,meta}=active,stocks=[],allPrices={},errors=[...(meta.warnings||[])];
 for(const code of codes){
  const base=await dbGet(env,`q/${generation}/${code}`)||{code,name:code,market:'上櫃',asOf:meta.asOf,historyFallback:true,source:'批次行情未涵蓋；嘗試個股官方日線／第三方備援',isSample:false};
  let result=await dbGet(env,`raw/${FREE_VERSION}/${meta.asOf}/${code}`);
  if(!result){try{result=await stockHistory(base,{calculate:false});if(!result.noAnalysis)await dbPut(env,`raw/${FREE_VERSION}/${meta.asOf}/${code}`,result);}catch{result={...base,noAnalysis:true,history:[]};errors.push(code+'歷史日線暫不可用');}}
  // Current daily facts always override previously cached fundamentals.
  if(!base.historyFallback)result={...result,...base,history:result.history,analysisAsOf:result.analysisAsOf,analysisSource:result.analysisSource,analysisNote:result.analysisNote,historyErrors:result.historyErrors,noAnalysis:result.noAnalysis};
  stocks.push(result);allPrices[code]=base;
 }
 const live=await liveQuotes(codes,allPrices);
 const {telegramText,...publicMeta}=meta;
 return answer({report:{...publicMeta,allPrices,stocks,isSample:false,source:'D1已保存每日報表；技術觀察由目前裝置計算',jobStatus:await dbGet(env,'run')},live:{prices:live.prices,taiex:live.taiex||meta.taiex,isSample:false,source:'官方MIS，失敗時使用明示日期盤後行情'},errors:[...errors,...live.errors],fetchedAt:new Date().toISOString()});
}
async function freeFetch(req,env,ctx){
 const url=new URL(req.url);
 if(!url.pathname.startsWith('/api/')&&!url.pathname.startsWith('/internal/'))return handle(req,{},ctx);
 try{
  if(url.pathname.startsWith('/internal/'))return await internalRequest(req,env,url);
  const role=freeRole(req,env);if(!role)return answer({error:'需要有效存取金鑰'},401);
  if(role==='viewer'&&req.method!=='GET')return answer({error:'檢視金鑰不可修改雲端資料'},403);await freeLimit(req,env);
  if(req.method==='GET'&&url.pathname==='/api/report')return await freeReport(url,env);
  if(req.method==='GET'&&url.pathname==='/api/status')return answer({version:FREE_VERSION,run:await dbGet(env,'run'),preparation:await dbGet(env,'preparation'),hasSnapshot:!!await dbGet(env,'active'),accessRole:role,telegramConfigured:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),schedule:{time:'08:00',timezone:'Asia/Taipei',engine:'Cloudflare native Cron publication + GitHub Actions preparation',usesAI:false,freeOnly:true}});
  if(req.method==='POST'&&url.pathname==='/api/refresh'){
   const previous=await dbGet(env,'manual-request');if(previous?.at&&Date.now()-Date.parse(previous.at)<300000)return answer({message:'背景更新已提出，請稍候完成；五分鐘內不重複啟動'},202);
   await dbPut(env,'manual-request',{at:new Date().toISOString()});
   let started=false;try{started=await dispatchPreparation(env);}catch{}
   return answer({message:started?'已啟動背景抓價，完成後自動更新；不使用AI':'已排入免費背景更新，約每30分鐘檢查一次；GitHub排程可能延遲，完成後自動讀取。不使用AI。'},202);
  }
  if(req.method==='POST'&&url.pathname==='/api/alerts'){
   const body=await req.json();if(!Array.isArray(body.items)||body.items.length>4)return answer({error:'雲端警示最多4檔'},400);
   const items=body.items.map(x=>({code:String(x.code||''),stopLoss:n(x.stopLoss),targetPrice:n(x.targetPrice)}));if(items.some(x=>!validCode(x.code)||x.stopLoss!==null&&x.stopLoss<0||x.targetPrice!==null&&x.targetPrice<0))return answer({error:'代號或價位無效'},400);
   await dbPut(env,'alerts/settings',{enabled:body.enabled===true,items,updatedAt:new Date().toISOString()});return answer({saved:true,count:items.length});
  }
  return answer({error:'不支援的方法或介面'},405);
 }catch(error){return answer({error:error.status===429?error.message:'服務暫不可用，原資料保留；請稍後重試'},error.status||502);}
}
async function freeScheduled(event,env,ctx){const task=publishPrepared(env,{scheduledTime:event.scheduledTime});ctx.waitUntil(task);await task;}
export {freeFetch,freeScheduled,publishPrepared,dbGet,dbPut};
export default {fetch:freeFetch,scheduled:freeScheduled};
