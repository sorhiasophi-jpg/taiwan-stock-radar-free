// Plain HTTP verification: no AI services or model keys.
const origin=new URL(process.env.RADAR_URL||'');
if(origin.protocol!=='https:')throw Error('RADAR_URL must be the deployed HTTPS URL');
if(origin.username||origin.password||origin.search||origin.hash)throw Error('Do not put credentials in the URL');
const token=process.env.RADAR_ACCESS_TOKEN;
if(!token||token.length<24)throw Error('Set RADAR_ACCESS_TOKEN to the owner secret in this process environment');
async function request(path,body){
 const response=await fetch(new URL(path,origin.origin),{method:body?'POST':'GET',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(240000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error('Verification HTTP '+response.status+' at '+path);
 return data;
}
const before=await request('/api/status');
if(before.accessRole!=='owner')throw Error('Owner access required');
const report=await request('/api/report?codes=2330');
if(!before.hasSnapshot||!report.report?.stocks?.length)throw Error('No saved market report');
console.log(JSON.stringify({verified:true,asOf:report.report.asOf,run:before.run,preparation:before.preparation,scheduleConfiguration:before.schedule,note:'Independent authenticated readback passed. Use the web refresh button to queue a background update; timed scheduling is verified separately.'},null,2));
