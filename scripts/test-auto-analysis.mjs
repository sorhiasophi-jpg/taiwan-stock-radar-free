import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {indicators} from '../src/backend.mjs';
const html=await readFile(new URL('../src/app.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('    const trackedCodes ='),html.indexOf("    document.getElementById('refreshPricesBtn').addEventListener"));
const codes=['2330',...Array.from({length:40},(_,i)=>String(1000+i))];
const bars=Array.from({length:70},(_,i)=>({d:new Date(Date.UTC(2026,8,i+1)).toISOString().slice(0,10),o:99,c:100,h:101,l:98,v:1000}));
const calls=[];let generation=1,clock=Date.now(),failCode=null;
const context=vm.createContext({Map,Set,Date:class extends Date{static now(){return clock;}},
 document:{hidden:false,getElementById:()=>({disabled:false,setAttribute(){},classList:{contains:()=>true}})},
 holdings:[],watchlist:new Set(),reportData:{stocks:[]},livePricesData:null,selectedStockCode:null,
 reportOrigin:'',liveOrigin:'',reportError:'',liveError:'',renderAll(){},showToast(){},showDetailModal(){},
 normalizeLive:x=>x,normalizeReport:data=>({...data,stocks:data.stocks.map(s=>s.history?.length?{...s,...indicators(s.history)}:s)}),
 apiFetch:async path=>{
  const batch=new URL(path,'https://test').searchParams.get('codes').split(',');calls.push(batch);
  if(batch.includes(failCode)){failCode=null;throw Error('upstream temporarily unavailable');}
  const quotes=codes.map(code=>({code,name:code,noAnalysis:true,price:100,asOf:'2026-12-03',shortScore:60}));
  return {ok:true,json:async()=>({report:{asOf:'2026-12-04',generatedAt:'generation-'+generation,screenerStocks:quotes,
    stocks:batch.map(code=>({...quotes.find(s=>s.code===code),history:bars,noAnalysis:false,analysisAsOf:bars.at(-1).d,analysisSource:'test-fixture'}))},
    live:{prices:{}},fetchedAt:'test'})};
 }});
new vm.Script(source).runInContext(context);
const run=()=>vm.runInContext('tryLoadLiveReport()',context);
const state=()=>context.reportData.stocks;
await run();
assert.equal(state().length,41);assert(state().every(s=>s.history?.length===70&&!s.noAnalysis));
assert(calls.every(batch=>batch.length<=4));
assert.equal(calls.length,11);console.log('PASS all 41 cards load automatically in bounded batches without the manual 20-stock cap');
const afterFirst=calls.length;await run();
assert.equal(calls.length,afterFirst+1);assert(state().every(s=>s.history?.length===70));
console.log('PASS minute refresh preserves all prior batches even when history date differs from report date');
generation++;failCode='1004';const beforeFailure=calls.length;await run();
assert.equal(state().filter(s=>s.noAnalysis).length,4);assert(state().filter(s=>!s.noAnalysis).length===37);
assert(calls.length>beforeFailure+2);console.log('PASS new report discards old analysis and a failed batch does not block later stocks');
const beforeCooldown=calls.length;await run();assert.equal(calls.length,beforeCooldown+1);
assert.match(vm.runInContext('technicalStateText(reportData.stocks.find(s=>s.noAnalysis))',context),/暫缺/);
clock+=10*60*1000+1;await run();assert(state().every(s=>!s.noAnalysis));
console.log('PASS missing history has an honest status, cooldown and automatic retry');
context.document.hidden=true;generation++;const beforeHidden=calls.length;await run();assert.equal(calls.length,beforeHidden+1);
context.document.hidden=false;await run();assert(state().every(s=>!s.noAnalysis));
console.log('PASS hidden page pauses new automatic batches and foreground refresh resumes');
console.log('5 automatic-analysis integration checks passed');
