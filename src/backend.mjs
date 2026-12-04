import { analyzeTechnical } from './technical.mjs';
const TWSE = 'https://openapi.twse.com.tw/v1/exchangeReport/';
const TWSE_OPEN = 'https://openapi.twse.com.tw/v1/opendata/';
const TPEX = 'https://www.tpex.org.tw/openapi/v1/';
const CODE = /^(?:\d{4}|00\d{3,4}[A-Z]?)$/;
const TSMC_PLAY_CODES = new Set([
  '2330', '6789', '3131', '3583', '6640', '3443', '3661', '3034',
  '2379', '3711', '2454', '2303', '5347', '6488', '2383', '6213',
  '3533', '2059', '6669', '2345', '3017', '2404', '6196'
]);
const TOPIC_KEYWORDS = [
  { topic: 'AI / 伺服器', keys: ['AI', '伺服器', 'GB200', '輝達', 'NVIDIA', '散熱', 'BBU'], filterKey: '電腦及週邊設備業' },
  { topic: '半導體 / CoWoS', keys: ['台積電', '半導體', 'CoWoS', '先進封裝', '晶圓', '設備'], filterKey: '半導體業' },
  { topic: '重電 / 綠能', keys: ['重電', '電網', '台電', '儲能', '綠能', '變壓器'], filterKey: '電機機械' },
  { topic: '航運 / 貨櫃', keys: ['航運', '貨櫃', '散裝', '運價', '長榮', '陽明'], filterKey: '航運業' },
  { topic: '金融 / 高股息', keys: ['金融', '金控', '殖利率', '高股息', '降息'], filterKey: '金融保險業' },
  { topic: '網通 / 光通訊', keys: ['光通訊', 'CPO', '矽光子', '網通', '低軌衛星'], filterKey: '通信網路業' },
  { topic: '電子零組件 / PCB', keys: ['PCB', 'CCL', '載板', '銅箔', '零組件'], filterKey: '電子零組件業' },
  { topic: '生技 / 醫療', keys: ['生技', '新藥', '醫材', 'CDMO'], filterKey: '生技醫療業' }
];

const memory = new Map();
const errorText = e => /redirect/i.test(e.message || '') ? '官方來源重新導向，暫時無法連線' : String(e.message || '來源連線失敗').slice(0, 120);
const n = v => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/,/g, '').trim();
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(s)) return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
};
const round = v => Number.isFinite(v) ? Math.round(v * 10000) / 10000 : null;
const round2 = v => Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function day(v) {
  const s = String(v || '').trim();
  const m = s.match(/^(\d{3,4})\/(\d{1,2})\/(\d{1,2})$/);
  if (m) return `${+m[1] < 1911 ? +m[1] + 1911 : +m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if (/^\d{7}$/.test(s)) return `${+s.slice(0, 3) + 1911}-${s.slice(3, 5)}-${s.slice(5)}`;
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

const twDate = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

async function upstream(url, ttl = 600) {
  const key = new Request('https://radar-cache.invalid/v4/' + encodeURIComponent(url));
  const now = Date.now();
  const hit = memory.get(url);
  if (hit && hit.expires > now) return hit.data;
  if (typeof caches !== 'undefined') {
    try {
      const cached = await caches.default.match(key);
      if (cached) return cached.json();
    } catch { /* Hosting may not grant edge cache access; use bounded in-memory cache. */ }
  }
  const res = await fetch(url, {
    headers: { 'Accept': 'application/json', 'User-Agent': 'TaiwanStockRadar/4.0' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw Error(`官方來源 HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > 10000000) throw Error('官方資料超過容量上限');
  let data;
  try { data = JSON.parse(text); } catch { throw Error('官方來源未回傳 JSON'); }
  if (data?.stat && String(data.stat).toUpperCase() !== 'OK') throw Error(data.stat);
  if (typeof caches !== 'undefined') {
    try {
      await caches.default.put(key, new Response(JSON.stringify(data), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` }
      }));
    } catch { /* Cache availability must never block official data. */ }
  }
  if (memory.size > 120) memory.delete(memory.keys().next().value);
  memory.set(url, { data, expires: now + ttl * 1000 });
  return data;
}

async function upstreamText(url, ttl = 1800) {
  const now = Date.now();
  const hit = memory.get('txt:' + url);
  if (hit && hit.expires > now) return hit.data;
  const res = await fetch(url, {
    headers: { 'Accept': 'application/rss+xml, application/xml, text/xml', 'User-Agent': 'TaiwanStockRadar/4.0' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) throw Error(`RSS HTTP ${res.status}`);
  const text = await res.text();
  if (memory.size > 120) memory.delete(memory.keys().next().value);
  memory.set('txt:' + url, { data: text, expires: now + ttl * 1000 });
  return text;
}

function dailyRows(rows, market) {
  if (!Array.isArray(rows)) throw Error('官方日行情格式變更');
  return rows.map(r => {
    const code = market === '上市' ? r.Code : r.SecuritiesCompanyCode;
    if (!CODE.test(code || '')) return null;
    const price = n(market === '上市' ? r.ClosingPrice : r.Close);
    const change = n(r.Change);
    const date = day(r.Date);
    if (!date) return null;
    const volShares = n(market === '上市' ? r.TradeVolume : r.TradingShares);
    return {
      code,
      name: market === '上市' ? r.Name : r.CompanyName,
      market,
      sector: '未提供產業分類',
      price: price > 0 ? price : null,
      changePct: price > 0 && change !== null && price - change > 0 ? round(change / (price - change) * 100) : null,
      change,
      volume: volShares,
      dailyVolumeLots: volShares !== null ? round2(volShares / 1000) : null,
      avgVol5d: null,
      isTsmcPlay: TSMC_PLAY_CODES.has(code),
      source: market === '上市' ? '臺灣證券交易所 STOCK_DAY_ALL（盤後日資料）' : '證券櫃檯買賣中心 OpenAPI（盤後日資料）',
      asOf: date,
      isSample: false
    };
  }).filter(Boolean);
}

async function marketSnapshot() {
  const result = await Promise.allSettled([
    upstream(TWSE + 'STOCK_DAY_ALL'),
    upstream(TPEX + 'tpex_mainboard_quotes').catch(() => upstream(TPEX + 'tpex_mainboard_daily_close_quotes')),
    upstream(TWSE + 'MI_INDEX')
  ]);
  const allPrices = {}, errors = [];
  for (let i = 0; i < 2; i++) {
    try {
      if (result[i].status === 'rejected') throw result[i].reason;
      for (const row of dailyRows(result[i].value, i === 0 ? '上市' : '上櫃')) allPrices[row.code] = row;
    } catch (e) {
      if (i === 1) {
        try {
          const anchor = Object.values(allPrices).map(p => p.asOf).filter(Boolean).sort().at(-1);
          if (!anchor) throw Error('無法確認最新官方交易日');
          const p = await upstream('https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=' + anchor.replaceAll('-', '/') + '&type=EW&response=json');
          const table = p.tables?.[0];
          if (!Array.isArray(table?.data) || !table.data.length || day(p.date) !== anchor) throw Error('官方備援無指定交易日資料');
          const records = table.data.map(r => ({ Date: p.date, SecuritiesCompanyCode: r[0], CompanyName: r[1], Close: r[2], Change: r[3], TradingShares: r[7] }));
          for (const row of dailyRows(records, '上櫃')) allPrices[row.code] = { ...row, source: '證券櫃檯買賣中心 afterTrading/otc（盤後日資料）' };
        } catch (fallbackError) {
          errors.push('上櫃批次行情暫不可用：' + errorText(fallbackError) + '；輸入代號可嘗試個股歷史日線');
        }
      } else {
        errors.push('上市盤後行情：' + errorText(e));
      }
    }
  }
  let taiex = null;
  try {
    if (result[2].status === 'rejected') throw result[2].reason;
    const r = result[2].value.find(x => x['指數'] === '發行量加權股價指數');
    if (!r) throw Error('缺少加權指數');
    taiex = {
      price: n(r['收盤指數']),
      change: n(r['漲跌點數']) * (r['漲跌'] === '-' ? -1 : 1),
      changePct: n(r['漲跌百分比']) * (r['漲跌'] === '-' ? -1 : 1),
      asOf: day(r['日期']),
      source: '臺灣證券交易所 MI_INDEX（盤後指數）'
    };
  } catch (e) {
    errors.push('大盤：' + errorText(e));
  }
  return { allPrices, errors, taiex };
}

async function fetchT86(anchorDate) {
  const history=[];if(!anchorDate)return {map:{},date:null,history};
  const base=new Date(anchorDate+'T00:00:00Z');
  for(let offset=0;offset<15&&history.length<5;offset++){
    const dt=new Date(+base-offset*86400000);if([0,6].includes(dt.getUTCDay()))continue;
    const ymd=dt.toISOString().slice(0,10).replaceAll('-','');
    try{const p=await upstream(`https://www.twse.com.tw/rwd/zh/fund/T86?response=json&date=${ymd}&selectType=ALLBUT0999`,1800);
      if(!Array.isArray(p.data)||!p.data.length||day(p.date||ymd)!==day(ymd))break;
      const map={};for(const row of p.data){const code=String(row[0]||'').trim();if(!CODE.test(code))continue;
        const f=n(row[4]),t=n(row[10]),net=n(row.at(-1));map[code]={foreignLots:f===null?null:round2(f/1000),trustLots:t===null?null:round2(t/1000),instNetLots:net===null?null:round2(net/1000)};}
      history.push({date:day(ymd),map});
    }catch{break; /* An unverified weekday gap must not manufacture consecutive sessions. */}
  }
  return {map:history[0]?.map||{},date:history[0]?.date||null,history};
}

function parseRssHeadlines(xmlText) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xmlText)) !== null && items.length < 30) {
    const block = m[1];
    const tMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
    const lMatch = block.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/i);
    const title = (tMatch?.[1] || '').replace(/<[^>]+>/g, '').trim();
    const url = (lMatch?.[1] || '').trim();
    if (title) items.push({ title, url });
  }
  return items;
}

async function marketFundamentals(anchorDate) {
  const [bwRes, revRes, indRes, t86Res, rss1Res, rss2Res] = await Promise.allSettled([
    upstream(TWSE + 'BWIBBU_ALL', 3600),
    upstream(TWSE_OPEN + 't187ap05_L', 3600),
    upstream(TWSE_OPEN + 't187ap03_L', 86400),
    fetchT86(anchorDate),
    upstreamText('https://tw.stock.yahoo.com/rss?category=tw-market', 1800),
    upstreamText('https://news.cnyes.com/rss/cat/tw_stock.xml', 1800)
  ]);

  const peMap = {}, revMap = {}, sectorMap = {};
  if (bwRes.status === 'fulfilled' && Array.isArray(bwRes.value)) {
    for (const r of bwRes.value) {
      if (!CODE.test(r.Code || '')) continue;
      peMap[r.Code] = { pe: n(r.PEratio), pb: n(r.PBratio), yieldPct: n(r.DividendYield) };
    }
  }
  if (revRes.status === 'fulfilled' && Array.isArray(revRes.value)) {
    for (const r of revRes.value) {
      const c = String(r['公司代號'] || '').trim();
      if (!CODE.test(c)) continue;
      const yoy = n(r['營業收入-去年同月增減(%)']);
      if (yoy !== null) revMap[c] = round2(yoy);
    }
  }
  if (indRes.status === 'fulfilled' && Array.isArray(indRes.value)) {
    for (const r of indRes.value) {
      const c = String(r['公司代號'] || '').trim();
      if (!CODE.test(c)) continue;
      const rawSec=String(r['產業別']||'').trim();
      const names={'24':'半導體業','25':'電腦及週邊設備業','26':'光電業','27':'通信網路業','28':'電子零組件業','29':'電子通路業','30':'資訊服務業','31':'其他電子業','04':'紡織纖維','05':'電機機械','20':'其他業','15':'航運業','17':'金融保險業','22':'生技醫療業'};
      const sec=names[rawSec]||(/^\d+$/.test(rawSec)?'產業代碼 '+rawSec:rawSec);
      if (sec) sectorMap[c] = sec;
    }
  }
  const t86 = t86Res.status === 'fulfilled' ? t86Res.value : { map: {}, date: null };
  const headlines = [
    ...(rss1Res.status === 'fulfilled' ? parseRssHeadlines(rss1Res.value) : []),
    ...(rss2Res.status === 'fulfilled' ? parseRssHeadlines(rss2Res.value) : [])
  ];
  return { peMap, revMap, sectorMap, instMap:t86.map,instDate:t86.date,instHistory:t86.history||[],headlines, warnings:[...(t86.date?[]:['法人資料不足，未推定連買日數或法人研究分']),...[bwRes,revRes,indRes,t86Res,rss1Res,rss2Res].map((r,i)=>r.status==='rejected'?['估值','營收','產業','法人','新聞一','新聞二'][i]+'來源暫不可用':null).filter(Boolean)]};
}

function enrichWithFundamentals(stock, fund) {
  const code = stock.code;
  const peInfo = fund.peMap[code] || {};
  const inst = fund.instMap[code] || {};
  const revYoY = fund.revMap[code] ?? stock.revYoY ?? null;
  const sector = fund.sectorMap[code] || stock.sector || '未提供產業分類';
  const foreignLots = inst.foreignLots ?? stock.foreignLots ?? null;
  const trustLots = inst.trustLots ?? stock.trustLots ?? null;
  const instNetLots = inst.instNetLots ?? stock.instNetLots ?? null;
  const dailyFlows = fund.instHistory || [];
  let instDays = null;
  if (dailyFlows.length >= 3 && dailyFlows.slice(0,3).every(x => x.map[code]?.instNetLots !== null && x.map[code]?.instNetLots !== undefined)) {
    instDays = 0;
    for (const x of dailyFlows) { if (!(x.map[code]?.instNetLots > 0)) break; instDays++; }
  }
  return {
    ...stock,
    sector,
    pe: peInfo.pe ?? stock.pe ?? null,
    pb: peInfo.pb ?? stock.pb ?? null,
    yieldPct: peInfo.yieldPct ?? stock.yieldPct ?? null,
    revYoY,
    foreignLots,
    trustLots,
    instNetLots,
    instDays,
    instHistory:dailyFlows.map(x=>({date:x.date,...(x.map[code]||{})})),
    instAsOf: fund.instDate || null,
    instDaysIsMinimum: instDays !== null && instDays === dailyFlows.length,
    isTsmcPlay: TSMC_PLAY_CODES.has(code) || Boolean(stock.isTsmcPlay)
  };
}

function scoreStock(s) {
  const breakdown = [], valid = x => typeof x === 'number' && Number.isFinite(x);
  let shortScore = null, longScore = null;
  const lots = s.dailyVolumeLots ?? (valid(s.volume) ? s.volume / 1000 : null);
  if (valid(s.changePct) && valid(s.instNetLots) && lots > 0) {
    const changePts = clamp(s.changePct * 3, -15, 15);
    const flowPct = s.instNetLots / lots * 100;
    const flowPts = clamp(flowPct, -20, 20);
    shortScore = Math.round(clamp(50 + changePts + flowPts, 0, 100));
    breakdown.push({label:'短線：當日漲跌貢獻（基準50分）',pts:round2(changePts),max:15,pct:Math.abs(changePts)/15*100});
    breakdown.push({label:'短線：法人淨買超占當日成交量貢獻',pts:round2(flowPts),max:20,pct:Math.abs(flowPts)/20*100});
  }
  const core=[];
  if(valid(s.revYoY))core.push({label:'營收年增率',value:clamp(50+s.revYoY,0,100),weight:30});
  if(valid(s.pe)&&s.pe>0)core.push({label:'本益比研究條件',value:clamp(100-s.pe*2,0,100),weight:25});
  if(valid(s.yieldPct)&&s.yieldPct>=0)core.push({label:'殖利率研究條件',value:clamp(s.yieldPct*15,0,100),weight:20});
  if(valid(s.pb)&&s.pb>0)core.push({label:'股價淨值比研究條件',value:clamp(100-s.pb*15,0,100),weight:15});
  if(core.length>=2){longScore=Math.round(core.reduce((a,x)=>a+x.value*x.weight,0)/core.reduce((a,x)=>a+x.weight,0));
    for(const x of core)breakdown.push({label:'長線：'+x.label,pts:round2(x.value),max:100,pct:x.value});}
  const tag=shortScore>=68&&longScore>=68?'BOTH':shortScore!==null&&shortScore>=60?'SHORT':longScore!==null&&longScore>=60?'LONG':'NONE';
  // Technical signals are displayed separately and never change the daily ranking score.
  return {...s,shortScore,longScore,tag,breakdown,scoreBasis:'同一資料日的價量／法人與基本面研究分（未經回測，非勝率）',scoreCoverage:{short:shortScore!==null,long:longScore!==null},entryZone:s.entryZone||null,stopLoss:s.stopLoss??null,takeProfit:s.takeProfit??null};
}

function parseHistory(p, market) {
  const table = market === '上市' ? p : p.tables?.[0];
  if (!table || !Array.isArray(table.data)) throw Error('歷史日線格式變更或查無資料');
  const fields = (table.fields || []).map(f => typeof f === 'string' ? f : f.title || f.name || '');
  const volumeField = fields.find(x => /成交.*(?:股數|仟股|千股|張數)/.test(x)) || '';
  const volumeMultiplier = market === '上櫃' && /仟股|千股|張數/.test(volumeField) ? 1000 : 1;
  if (market === '上櫃' && !volumeField) throw Error('無法確認上櫃成交量單位，停止計算');
  return table.data.map(r => ({
    d: day(r[0]),
    v: n(r[1]) === null ? null : n(r[1]) * volumeMultiplier,
    o: n(r[3]), h: n(r[4]), l: n(r[5]), c: n(r[6])
  })).filter(r => r.d && r.c > 0 && r.o > 0 && r.h > 0 && r.l > 0 && r.h >= r.l);
}

function mean(a) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }

function ema(values, period) {
  const out = Array(values.length).fill(null);
  if (values.length < period) return out;
  let v = mean(values.slice(0, period));
  out[period - 1] = v;
  for (let i = period; i < values.length; i++) {
    v = values[i] * 2 / (period + 1) + v * (1 - 2 / (period + 1));
    out[i] = v;
  }
  return out;
}

function detectClassicSignals(rows,metrics){return analyzeTechnical(rows,metrics).observations.filter(x=>x.status==='hit').map(x=>x.label);}

function indicators(history) {
  const rows = [...new Map(history.map(r => [r.d, r])).values()].sort((a, b) => a.d.localeCompare(b.d));
  const c = rows.map(r => r.c);
  const len = c.length;
  const ma = k => len >= k ? round2(mean(c.slice(-k))) : null;
  const avgVol5d = len >= 5 && rows.slice(-5).every(r => r.v !== null) ? round2(mean(rows.slice(-5).map(r => r.v)) / 1000) : null;

  let k = null, d = null, prevK = null, prevD = null;
  if (len >= 9) {
    k = 50; d = 50;
    for (let i = 8; i < len; i++) {
      const slice = rows.slice(i - 8, i + 1);
      const low = Math.min(...slice.map(r => r.l));
      const high = Math.max(...slice.map(r => r.h));
      const rsv = high === low ? 50 : (rows[i].c - low) / (high - low) * 100;
      prevK = k; prevD = d;
      k = k * 2 / 3 + rsv / 3;
      d = d * 2 / 3 + k / 3;
    }
  }

  let rsi = null, atr = null;
  if (len >= 15) {
    let gain = 0, loss = 0, tr = 0;
    for (let i = 1; i <= 14; i++) {
      const diff = c[i] - c[i - 1];
      gain += Math.max(diff, 0);
      loss += Math.max(-diff, 0);
      tr += Math.max(rows[i].h - rows[i].l, Math.abs(rows[i].h - c[i - 1]), Math.abs(rows[i].l - c[i - 1]));
    }
    gain /= 14; loss /= 14; atr = tr / 14;
    for (let i = 15; i < len; i++) {
      const diff = c[i] - c[i - 1];
      gain = (gain * 13 + Math.max(diff, 0)) / 14;
      loss = (loss * 13 + Math.max(-diff, 0)) / 14;
      const r = rows[i];
      atr = (atr * 13 + Math.max(r.h - r.l, Math.abs(r.h - c[i - 1]), Math.abs(r.l - c[i - 1]))) / 14;
    }
    rsi = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }

  const e12 = ema(c, 12), e26 = ema(c, 26);
  const diffs = e26.map((v, i) => v === null ? null : e12[i] - v).filter(v => v !== null);
  const signal = ema(diffs, 9);
  const dif = diffs.at(-1) ?? null;
  const sig = signal.at(-1) ?? null;
  const hist = dif !== null && sig !== null ? dif - sig : null;
  const prevDif = diffs.at(-2) ?? null;
  const prevSig = signal.at(-2) ?? null;
  const prevHist = prevDif !== null && prevSig !== null ? prevDif - prevSig : null;

  const ma20 = ma(20);
  const std = len >= 20 ? Math.sqrt(mean(c.slice(-20).map(x => (x - mean(c.slice(-20))) ** 2))) : null;
  const bbWidthPct = std !== null && ma20 > 0 ? round2(std * 4 / ma20 * 100) : null;
  const lastVolume = rows.at(-1)?.v;
  const previousVol = len >= 6 && rows.slice(-6, -1).every(r => r.v !== null) ? mean(rows.slice(-6, -1).map(r => r.v)) : null;
  const volRatio = lastVolume !== null && previousVol > 0 ? round2(lastVolume / previousVol) : null;

  const observation = analyzeTechnical(rows,{ma5:ma(5),ma10:ma(10),ma20,ma60:ma(60),k,d,prevK,prevD,rsi,hist,prevHist,bbWidthPct,volRatio,atr,bbUpper:std===null?null:ma20+2*std,bbLower:std===null?null:ma20-2*std});
  const classicSignals = observation.observations.filter(x=>x.status==='hit').map(x=>x.label);

  const lastClose = rows.at(-1)?.c ?? null;
  let entryZone = null, stopLoss = null, takeProfit = null;
  if (ma20 > 0 && lastClose > 0 && atr > 0) {
    const lo = round2(Math.min(ma20 * 1.005, lastClose * 0.985));
    const hi = round2(Math.max(lo, Math.min(ma20 * 1.03, lastClose * 1.005)));
    const stop = round2(Math.min(ma20 * 0.96, lo - 2 * atr));
    const target = round2(Math.max(lastClose * 1.12, hi + 2 * (lo - stop)));
    if(stop>0&&stop<lo&&lo<=hi&&hi<target){entryZone=`${lo} - ${hi}`;stopLoss=stop;takeProfit=target;}
  }

  return {
    ma5: ma(5), ma10: ma(10), ma20, avgVol5d,
    entryZone, stopLoss, takeProfit,
    tech: {
      k: round2(k), d: round2(d),
      kdSignal: k === null ? '資料不足' : prevK <= prevD && k > d ? '黃金交叉' : prevK >= prevD && k < d ? '死亡交叉' : k > d ? 'K高於D' : 'K不高於D',
      rsi14: round2(rsi),
      rsiSignal: rsi === null ? '資料不足' : rsi >= 70 ? '高於70' : rsi <= 30 ? '低於30' : '介於30與70',
      atr14: round2(atr), ma60: ma(60),
      macdDif: round2(dif), macdSig: round2(sig), macdHist: round2(hist),
      macdSignal: hist === null ? '資料不足' : hist >= 0 ? 'DIF高於訊號線' : 'DIF低於訊號線',
      bbWidthPct, volRatio, classicSignals, ...observation
    }
  };
}

async function yahooHistory(stock) {
  const symbol = stock.code + (stock.market === '上櫃' ? '.TWO' : '.TW');
  const p = await upstream('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&range=6mo&events=div%2Csplits', 600);
  const r = p.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r || !q || r.meta?.symbol !== symbol || r.meta?.currency !== 'TWD' || r.meta?.exchangeTimezoneName !== 'Asia/Taipei') throw Error('備援市場或幣別不符');
  const rows = (r.timestamp || []).map((t, i) => ({
    d: new Date(t * 1000 + 8 * 3600000).toISOString().slice(0, 10),
    o: n(q.open[i]), h: n(q.high[i]), l: n(q.low[i]), c: n(q.close[i]), v: n(q.volume[i])
  })).filter(x => x.d <= stock.asOf && x.c > 0 && x.o > 0 && x.h > 0 && x.l > 0 && x.h >= x.l);
  const last = rows.at(-1);
  if (!last) throw Error('備援無已完成日線');
  if (last.d === stock.asOf && stock.price > 0 && Math.abs(last.c - stock.price) > Math.max(0.01, stock.price * 0.0001)) throw Error('備援收盤價與官方同日行情不符，停止計算');
  rows.companyName = r.meta.shortName || r.meta.longName || stock.code;
  return rows;
}

async function stockHistory(stock, {calculate=true}={}) {
  const now = new Date(stock.asOf + 'T00:00:00+08:00');
  const months = [];
  now.setUTCHours(now.getUTCHours() + 8);
  for (let i = 0; i < 6; i++) {
    const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(dt.toISOString().slice(0, 7));
  }
  let rows = [];
  const errors = [];
  let officialName = stock.name;
  let historySource = stock.market === '上市' ? 'TWSE STOCK_DAY' : 'TPEx tradingStock';
  let fallbackNote = '';

  for (const month of months) {
    const url = stock.market === '上市'
      ? `https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=${month.replace('-', '')}01&stockNo=${stock.code}`
      : `https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=${stock.code}&date=${month.replace('-', '/')}/01&response=json`;
    try {
      const payload = await upstream(url, month === twDate().slice(0, 7) ? 600 : 86400 * 7);
      const responseMonth = day(payload.date || payload.tables?.[0]?.date)?.slice(0, 7);
      if (responseMonth !== month) throw Error('官方回傳月份不符');
      if (stock.market === '上櫃' && payload.code && String(payload.code) !== stock.code) throw Error('官方回傳代號不符');
      if (stock.market === '上櫃' && payload.name) officialName = payload.name;
      rows.push(...parseHistory(payload, stock.market));
    } catch (e) {
      errors.push(`${month}：${errorText(e)}`);
      break;
    }
  }

  if (errors.length) {
    try {
      rows = await yahooHistory(stock);
      if (stock.historyFallback) officialName = rows.companyName || officialName;
      fallbackNote = stock.historyFallback
        ? '官方來源暫不可用，改用第三方 Yahoo Finance；未取得官方同日行情交叉核對。'
        : '官方日線暫不可用，改用第三方 Yahoo Finance；若日期相同已核對官方收盤價。';
      historySource = 'Yahoo Finance chart（第三方日線備援；使用 close，非 adjclose）';
      errors.length = 0;
    } catch (e) {
      errors.push('日線備援：' + errorText(e));
    }
  }

  const unique = [...new Map(rows.filter(r => r.d <= stock.asOf).map(r => [r.d, r])).values()].sort((a, b) => a.d.localeCompare(b.d));
  const complete = errors.length === 0 && unique.length > 0;
  const last = unique.at(-1), prev = unique.at(-2);
  const base = stock.historyFallback && last ? {
    ...stock,
    name: officialName,
    price: last.c,
    asOf: last.d,
    volume: last.v,
    dailyVolumeLots:last.v!==null?round2(last.v/1000):null,
    avgVol5d:null,
    change: prev ? round2(last.c - prev.c) : null,
    changePct: prev ? round2((last.c / prev.c - 1) * 100) : null,
    source: historySource.startsWith('Yahoo') ? 'Yahoo Finance chart（第三方盤後日線末筆，未核對官方同日行情）' : '證券櫃檯買賣中心 tradingStock（官方歷史日線末筆，非盤中）'
  } : stock;

  const techData = complete && calculate ? indicators(unique) : {};
  const enriched = scoreStock({
    ...base,
    ...techData,
    history: unique,
    source: base.source + '；歷史：' + historySource,
    priceSource: base.source,
    analysisSource: historySource,
    asOf: base.asOf,
    analysisAsOf: unique.at(-1)?.d || null,
    historyErrors: errors,
    noAnalysis: !complete,
    analysisNote: complete
      ? `${fallbackNote}以 ${unique.length} 筆原始日線計算；KD(9,3,3)、RSI/ATR(14 Wilder)、MACD(12,26,9)、布林20日±2σ、K棒型態與 MA20 參考進出場區間。`
      : '歷史資料不完整，暫停技術指標計算；不補值。',
    news: []
  });
  return enriched;
}

function buildMarketScreener(allPrices, headlines) {
  const candidates = Object.values(allPrices).filter(s => s.price > 0 && (s.dailyVolumeLots >= 500 || TSMC_PLAY_CODES.has(s.code)));
  const scored = candidates.map(s => scoreStock({ ...s, noAnalysis: true }));
  const total=s=>(s.shortScore??0)+(s.longScore??0);
  scored.sort((a,b)=>total(b)-total(a)||a.code.localeCompare(b.code));

  const top = [];
  const seen = new Set();
  for (const s of scored) {
    if (top.length >= 30) break;
    top.push({
      ...s,
      history: [],
      analysisNote: '全市場初篩評分（點擊卡片可即時載入 6 個月日線與完整 K 棒指標）。'
    });
    seen.add(s.code);
  }
  for (const s of scored) {
    if (s.isTsmcPlay && !seen.has(s.code) && top.length < 40) {
      top.push({ ...s, history: [], analysisNote: '台積電供應鏈追蹤標的（點擊卡片可載入 6 個月日線）。' });
      seen.add(s.code);
    }
  }

  const sectorBuckets = new Map();
  for (const s of Object.values(allPrices)) {
    if (!s.sector || s.sector === '未提供產業分類' || !(s.price > 0)) continue;
    if (!sectorBuckets.has(s.sector)) sectorBuckets.set(s.sector, { name: s.sector, count: 0, instSum: 0, chgSum: 0, upCount: 0 });
    const b = sectorBuckets.get(s.sector);
    b.count += 1;
    if(typeof s.instNetLots==='number')b.instSum += s.instNetLots*s.price*1000;
    b.chgSum += s.changePct || 0;
    if ((s.changePct || 0) > 0) b.upCount += 1;
  }

  const sectors = [...sectorBuckets.values()].filter(b => b.count >= 3).map(b => ({
    name: b.name,
    label: b.name,
    filterKey: b.name,
    count: b.count,
    instSum: b.instSum,
    avgChg: round2(b.chgSum / b.count),
    upRatio: Math.round(b.upCount / b.count * 100),
    flowText:`估算 ${b.instSum>=0?'+':''}${round2(b.instSum/1e8)} 億元（當日收盤價估）`,
    note: `平均漲跌 ${b.chgSum / b.count >= 0 ? '+' : ''}${round2(b.chgSum / b.count)}%・上漲家數 ${Math.round(b.upCount / b.count * 100)}%`
  }));

  const hotNow = [...sectors].filter(s => s.instSum > 0 && s.avgChg > 0).sort((a, b) => b.instSum - a.instSum).slice(0, 3);
  const rotatingSoon = [...sectors].filter(s => s.instSum > 0 && Math.abs(s.avgChg) <= 1.2 && !hotNow.some(h => h.name === s.name)).sort((a, b) => b.instSum - a.instSum).slice(0, 3);
  const resting = [...sectors].filter(s => s.instSum < 0 || s.avgChg < -0.3).sort((a, b) => a.instSum - b.instSum).slice(0, 3);

  const hotTopics = TOPIC_KEYWORDS.map(t => {
    const matched = headlines.filter(h => t.keys.some(k => h.title.toUpperCase().includes(k.toUpperCase())));
    if (!matched.length) return null;
    const sec = sectors.find(s => s.name === t.filterKey);
    const hot = sec && sec.instSum > 0;
    return {
      topic: t.topic,
      mentions: matched.length,
      verdict: hot ? '資金湧入' : matched.length >= 3 ? '話題升溫' : '題材發酵',
      cls: hot ? 'bg-rose-100 text-rose-700' : 'bg-indigo-100 text-indigo-700',
      filterKey: t.filterKey,
      newsUrl: matched[0].url
    };
  }).filter(Boolean).sort((a, b) => b.mentions - a.mentions).slice(0, 6);

  return { screenerStocks: top, sectorRadar: { hotNow, rotatingSoon, resting, hotTopics } };
}

async function liveQuotes(codes, allPrices) {
  if (!codes.length) return { prices: {}, errors: [] };
  const ex = codes.map(code => `${allPrices[code]?.market === '上櫃' ? 'otc' : 'tse'}_${code}.tw`).concat('tse_t00.tw').join('|');
  try {
    const p = await upstream('https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=' + encodeURIComponent(ex) + '&json=1&delay=0', 55);
    if (!Array.isArray(p.msgArray) || !p.msgArray.length) throw Error('未提供盤中報價');
    const prices = {};
    let taiex = null;
    for (const r of p.msgArray) {
      const price = n(r.z), prev = n(r.y);
      const date = day(r.d);
      const time = /^\d{2}:\d{2}:\d{2}$/.test(r.t || '') ? r.t : null;
      if (!(price > 0) || !date || !time) continue;
      const quote = {
        price, name: r.n,
        change: prev > 0 ? round2(price - prev) : null,
        changePct: prev > 0 ? round2((price / prev - 1) * 100) : null,
        updatedAt: date + 'T' + time + '+08:00',
        source: '臺灣證券交易所基本市況報導 MIS（可能延遲）',
        isSample: false
      };
      if (r.c === 't00') taiex = quote;
      else if (codes.includes(r.c)) prices[r.c] = quote;
    }
    return { prices, taiex, errors: Object.keys(prices).length ? [] : ['官方未提供有效盤中成交價，改用盤後參考價'] };
  } catch (e) {
    return { prices: {}, taiex: null, errors: ['盤中報價暫不可用：' + errorText(e) + '；顯示盤後日資料'] };
  }
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
});

const manifest = {
  name: '台股波段早報雷達', short_name: '台股雷達', lang: 'zh-Hant', start_url: '/', scope: '/',
  display: 'standalone', background_color: '#f8fafc', theme_color: '#0f172a',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
  ]
};

const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="40" fill="#0f172a"/><circle cx="96" cy="96" r="56" fill="none" stroke="#34d399" stroke-width="7"/><path d="M48 120 78 97 100 108 142 64M117 64h25v25" fill="none" stroke="#34d399" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const sw = `self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><h1>目前離線</h1><p>連線後重新開啟台股雷達；離線時不顯示舊行情冒充最新資料。</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})));});`;

const VERSION='5.2.0-no-ai-technical';
const SNAPSHOT='market/latest-v5.json', RUN_STATE='market/run-state-v5.json';
const flight=new Map(), limits=new Map();
async function readJSON(env,key){if(!env?.BUCKET)throw Error('尚未設定持久儲存 BUCKET');const x=await env.BUCKET.get(key);return x?x.json():null;}
async function writeJSON(env,key,value){if(!env?.BUCKET)throw Error('尚未設定持久儲存 BUCKET');await env.BUCKET.put(key,JSON.stringify(value),{httpMetadata:{contentType:'application/json'}});}
function tokenMatches(request,token){
 if(typeof token!=='string'||token.length<24)return false;
 const supplied=request.headers.get('Authorization')||'';if(supplied.length!==token.length+7)return false;
 let mismatch=0;for(let i=0;i<token.length;i++)mismatch|=supplied.charCodeAt(i+7)^token.charCodeAt(i);
 return supplied.startsWith('Bearer ')&&mismatch===0;
}
function accessRole(request,env){
 if(tokenMatches(request,env?.RADAR_ACCESS_TOKEN))return 'owner';
 if(tokenMatches(request,env?.RADAR_VIEWER_TOKEN))return 'viewer';
 return null;
}
function authorized(request,env){return accessRole(request,env)!==null;}
async function permitted(request,env,write=false){
 if(!authorized(request,env))return false;
 const key=(request.headers.get('CF-Connecting-IP')||'local')+(write?':write':':read');
 if(env?.RATE_LIMITER){const result=await env.RATE_LIMITER.limit({key});if(!result.success)return 'rate';}
 const now=Date.now(),entry=limits.get(key);if(!entry||now-entry.at>60000){if(limits.size>1000)limits.clear();limits.set(key,{at:now,count:1});return true;}
 if(++entry.count>(write?5:30))return 'rate';return true; // Per-isolate fallback; native binding is preferred in standalone deployment.
}
async function analysisFor(stock,env){
 const key=`analysis/v5/${stock.asOf}/${stock.code}.json`;
 const cached=await readJSON(env,key);if(cached?.analysisVersion===VERSION){if(stock.historyFallback)return cached;const technical={};for(const k of ['tech','history','ma5','ma10','ma20','avgVol5d','entryZone','stopLoss','takeProfit','analysisSource','analysisAsOf','analysisNote','historyErrors','noAnalysis','analysisVersion'])technical[k]=cached[k];return scoreStock({...stock,...technical});}
 const pending=flight.get(key);if(pending)return pending;
 const work=(async()=>{const result=await stockHistory(stock);const data={...result,analysisVersion:VERSION};
   // Incomplete data can be retried; do not persist it as a successful daily analysis.
   if(!result.noAnalysis)await writeJSON(env,key,data);return data;})();
 flight.set(key,work);try{return await work;}finally{flight.delete(key);}
}
async function sendTelegram(env,text){
 if(!env?.TELEGRAM_BOT_TOKEN||!env?.TELEGRAM_CHAT_ID)return {status:'not_configured'};
 const r=await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text}),signal:AbortSignal.timeout(10000)});
 const p=await r.json();if(!r.ok||p.ok!==true)throw Error('Telegram 發送失敗（HTTP '+r.status+'）');return {status:'sent'};
}
function holdingAlerts(subscription,snapshot,analyses){
 const result=[];
 for(const h of subscription?.items||[]){const q=snapshot.allPrices[h.code],a=analyses.find(x=>x.code===h.code);if(!(q?.price>0)){result.push(h.code+' 缺報價，無法判斷');continue;}
  if(h.stopLoss>0&&q.price<=h.stopLoss)result.push(`${h.code} ${q.name} 參考價 ${q.price} 已觸及停損 ${h.stopLoss}`);
  if(h.targetPrice>0&&q.price>=h.targetPrice)result.push(`${h.code} ${q.name} 參考價 ${q.price} 已達目標 ${h.targetPrice}`);
  if(a?.analysisAsOf===q.asOf){if(a.ma5>0&&q.price<a.ma5)result.push(`${h.code} 低於5日線 ${a.ma5}`);if(a.ma10>0&&q.price<a.ma10)result.push(`${h.code} 低於10日線 ${a.ma10}`);}
  else result.push(h.code+' 當日均線未取得，暫不判斷均線警示');
 }
 return result;
}
async function refreshMarket(env,{notify=false,force=false,trigger='manual',scheduledTime=null}={}){
 if(flight.has('refresh'))return flight.get('refresh');
 const work=(async()=>{
  const invocation={trigger,scheduledFor:Number.isFinite(scheduledTime)?new Date(scheduledTime).toISOString():null};
  const startedAt=new Date().toISOString(),previous=await readJSON(env,SNAPSHOT),oldRun=await readJSON(env,RUN_STATE);
  if(!force&&oldRun?.completedAt&&Date.now()-Date.parse(oldRun.completedAt)<300000)return {...oldRun,skipped:'five_minute_cooldown'};
  try{
   const snap=await marketSnapshot();if(!Object.keys(snap.allPrices).length)throw Error('官方來源全部無可用行情，保留先前報表');
   const asOf=Object.values(snap.allPrices).map(p=>p.asOf).filter(Boolean).sort().at(-1);
   if(previous?.asOf&&asOf<previous.asOf)throw Error('來源日期倒退，保留較新的已保存報表');
   if(previous?.asOf===asOf&&!force){const result={version:VERSION,...invocation,startedAt,completedAt:new Date().toISOString(),asOf,status:'unchanged',message:'無新完成交易日資料，未發送重複早報',telegram:{status:'not_sent_unchanged'},telegramAsOf:oldRun?.telegramAsOf||null};await writeJSON(env,RUN_STATE,result);return result;}
   const fund=await marketFundamentals(asOf);for(const code of Object.keys(snap.allPrices))snap.allPrices[code]=enrichWithFundamentals(snap.allPrices[code],fund);
   const screen=buildMarketScreener(snap.allPrices,fund.headlines);
   const snapshot={version:VERSION,asOf,generatedAt:new Date().toISOString(),allPrices:snap.allPrices,screenerStocks:screen.screenerStocks,sectorRadar:screen.sectorRadar,taiex:snap.taiex,instAsOf:fund.instDate,warnings:[...snap.errors,...(fund.warnings||[])],scoreBasis:'同一報表資料日的研究分；技術型態不加入榜單評分；未經回測'};
   // Persist the usable daily report first. A later history/provider failure must not erase it.
   await writeJSON(env,SNAPSHOT,snapshot);
   await writeJSON(env,`market/history-v5/${asOf}.json`,snapshot);
   const subscription=await readJSON(env,'alerts/settings-v5.json');
   const codes=[...new Set([...(subscription?.enabled?(subscription.items||[]).map(h=>h.code):[]),...screen.screenerStocks.map(s=>s.code)])].slice(0,4);
   const analyses=[];for(const code of codes){const stock=snap.allPrices[code]||{code,name:code,market:'上櫃',sector:'未提供產業分類',asOf,source:'官方批次行情未涵蓋，嘗試個股歷史日線',historyFallback:true,isSample:false};try{const a=await analysisFor(stock,env);analyses.push(a);if(!snap.allPrices[code]&&a.price>0)snap.allPrices[code]={...a,history:undefined,tech:undefined};}catch(e){snapshot.warnings.push(code+' 日線：'+errorText(e));}}
   snapshot.screenerStocks=snapshot.screenerStocks.map(s=>analyses.find(a=>a.code===s.code&&!a.noAnalysis)||s);
   await writeJSON(env,SNAPSHOT,snapshot);
   let telegram={status:notify?'pending':'not_requested'};
   if(notify&&oldRun?.telegramAsOf!==asOf){
    const alerts=subscription?.enabled?holdingAlerts(subscription,snapshot,analyses):[];
    const lines=screen.screenerStocks.slice(0,5).map(s=>`${s.code} ${s.name}｜短 ${s.shortScore??'缺資料'}／長 ${s.longScore??'缺資料'}`).join('\n');
    try{telegram=await sendTelegram(env,`台股早報｜資料基準 ${asOf}\n產生時間 ${new Date().toLocaleString('zh-TW',{timeZone:'Asia/Taipei'})}\n${lines}\n研究分非勝率、非投資建議。\n持股提醒：${subscription?.enabled?alerts.join('；')||'已設定標的未觸發價位／均線條件':'未啟用雲端持股警示'}`);}catch(e){telegram={status:'failed',message:errorText(e)};}
   }else if(notify)telegram={status:'already_sent'};
   const result={version:VERSION,...invocation,startedAt,completedAt:new Date().toISOString(),asOf,status:'updated',count:Object.keys(snap.allPrices).length,analyzed:analyses.filter(s=>!s.noAnalysis).length,warnings:snapshot.warnings,telegram,telegramAsOf:telegram.status==='sent'?asOf:oldRun?.telegramAsOf||null};
   await writeJSON(env,RUN_STATE,result);return result;
  }catch(e){await writeJSON(env,RUN_STATE,{...invocation,startedAt,completedAt:new Date().toISOString(),status:'failed',message:errorText(e),asOf:previous?.asOf||null,telegramAsOf:oldRun?.telegramAsOf||null});throw e;}
 })();flight.set('refresh',work);try{return await work;}finally{flight.delete('refresh');}
}
async function apiReport(url,env){
 const requested=(url.searchParams.get('codes')||'2330').split(',').filter(Boolean);
 if(requested.length>4||!requested.length||requested.some(c=>!CODE.test(c)))return json({error:'一次最多4檔有效代號；其他標的會分批查詢'},400);
 const snapshot=await readJSON(env,SNAPSHOT);if(!snapshot)return json({error:'尚未建立每日報表，請按「更新每日報表」'},503);
 const stocks=[],errors=[...(snapshot.warnings||[])];
 for(const code of requested){const base=snapshot.allPrices[code]||{code,name:code,market:'上櫃',sector:'未提供產業分類',asOf:snapshot.asOf,source:'官方批次行情未涵蓋，嘗試個股歷史日線',historyFallback:true,isSample:false};
  try{const a=await analysisFor(base,env);if(!(a.price>0)){errors.push(code+' 暫無可驗證報價或日線');continue;}stocks.push(a);if(!snapshot.allPrices[code])snapshot.allPrices[code]={...a,history:undefined,tech:undefined};}catch(e){errors.push(code+' 日線暫不可用：'+errorText(e));stocks.push(scoreStock({...base,noAnalysis:true,history:[]}));}}
 const live=await liveQuotes(requested,snapshot.allPrices);
 return json({report:{...snapshot,source:'已保存每日報表；逐項來源與資料基準見各標的',isSample:false,stocks,jobStatus:await readJSON(env,RUN_STATE)},live:{prices:live.prices,taiex:live.taiex||snapshot.taiex,source:'逐筆官方來源',isSample:false},errors:[...errors,...live.errors],fetchedAt:new Date().toISOString()});
}
async function handle(request,env={},ctx={}){
 const u=new URL(request.url);
 if(u.pathname.startsWith('/api/')){
  const role=accessRole(request,env);
  if(role==='viewer'&&request.method!=='GET')return json({error:'這是檢視金鑰；手動更新與雲端持股警示需要擁有者金鑰'},403);
  const allowed=await permitted(request,env,request.method==='POST');if(!allowed)return json({error:'需要登入或有效的 API 存取金鑰'},401);if(allowed==='rate')return json({error:'查詢過於頻繁，請稍後再試'},429);
  try{
   if(u.pathname==='/api/update-instructions'&&request.method==='GET')return json({version:VERSION,update:{method:'POST',path:'/api/refresh',body:{notify:true},timeoutSeconds:240},verify:{method:'GET',path:'/api/status',successStatuses:['updated','unchanged']},notes:'Owner requested daily 08:00 Asia/Taipei. Read existing state before retry after timeout. Never republish during routine updates. Only native Cloudflare Cron runs unattended; no AI scheduler. Manual HTTP writes require the owner token, never store it in source. No new completed trading date means no duplicate Telegram.'});
   if(u.pathname==='/api/status'&&request.method==='GET')return json({version:VERSION,run:await readJSON(env,RUN_STATE),hasSnapshot:!!await readJSON(env,SNAPSHOT),telegramConfigured:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),accessRole:role,schedule:{engine:'cloudflare-cron',cron:'0 0 * * *',timezone:'Asia/Taipei',time:'08:00',usesAI:false,activation:'需另以 Cloudflare 部署與觸發紀錄確認，設定值不代表已啟用'}});
   if(u.pathname==='/api/refresh'&&request.method==='POST'){const body=await request.json().catch(()=>({}));return json(await refreshMarket(env,{notify:body.notify===true,force:body.force===true}));}
   if(u.pathname==='/api/alerts'&&request.method==='POST'){
    const body=await request.json();if(!Array.isArray(body.items)||body.items.length>4) return json({error:'每日雲端持股警示最多4檔'},400);
    const items=body.items.map(h=>({code:String(h.code||''),stopLoss:n(h.stopLoss),targetPrice:n(h.targetPrice)}));if(items.some(h=>!CODE.test(h.code)||h.stopLoss!==null&&h.stopLoss<0||h.targetPrice!==null&&h.targetPrice<0))return json({error:'代號或價位無效'},400);
    await writeJSON(env,'alerts/settings-v5.json',{enabled:body.enabled===true,items,updatedAt:new Date().toISOString()});return json({saved:true,enabled:body.enabled===true,count:items.length});
   }
   if(u.pathname==='/api/report'&&request.method==='GET')return await apiReport(u,env);
   return json({error:'不支援的 API 或方法'},405);
  }catch(e){return json({error:errorText(e)},502);}
 }
 if(request.method!=='GET')return json({error:'不支援的方法'},405);
 if(u.pathname==='/manifest.webmanifest')return new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/manifest+json'}});
 if(u.pathname==='/icon-192.png'||u.pathname==='/icon-512.png')return new Response(Uint8Array.from(atob(ICONS[u.pathname]),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
 if(u.pathname==='/icon.svg')return new Response(icon,{headers:{'Content-Type':'image/svg+xml'}});
 if(u.pathname==='/sw.js')return new Response(sw,{headers:{'Content-Type':'application/javascript','Cache-Control':'no-cache','Service-Worker-Allowed':'/'}});
 if(u.pathname==='/'||u.pathname==='/index.html')return new Response(APP_HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':typeof APP_CSP!=='undefined'?APP_CSP:"default-src 'self'; frame-ancestors 'self'"}});
 return new Response('Not found',{status:404});
}
async function scheduled(event,env,ctx){
 const task=refreshMarket(env,{notify:true,trigger:'cloudflare-cron',scheduledTime:event.scheduledTime});
 ctx.waitUntil(task);
 await task; // Propagate failures to Cloudflare Cron logs instead of reporting success.
}
export {fetchT86,n,day,dailyRows,enrichWithFundamentals,scoreStock,parseHistory,indicators,detectClassicSignals,marketSnapshot,marketFundamentals,buildMarketScreener,stockHistory,liveQuotes,apiReport,handle,scheduled,refreshMarket,holdingAlerts,sendTelegram,readJSON,writeJSON};
export default {fetch:handle,scheduled};
