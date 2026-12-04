// Deterministic observations on completed, unadjusted daily bars. No model calls.
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
const rnd=x=>finite(x)?Math.round(x*100)/100:null;
const num=x=>finite(x)?rnd(x):'缺資料';
export function analyzeTechnical(input,m={}){
 const rows=[...new Map(input.map(x=>[x.d,x])).values()].sort((a,b)=>a.d.localeCompare(b.d));
 const len=rows.length,last=rows.at(-1),prev=rows.at(-2),asOf=last?.d||null,observations=[];
 const add=(id,label,category,severity,ready,hit,rule,evidence)=>observations.push({id,label,category,severity,status:ready?(hit?'hit':'not_met'):'insufficient',asOf,rule,evidence:ready?evidence:'資料不足，無法判定'});
 const enough=n=>len>=n;
 const volReady=n=>enough(n)&&rows.slice(-n).every(r=>finite(r.v)&&r.v>=0);
 const prior20=enough(21)?rows.slice(-21,-1):[];
 const resistance20=prior20.length?Math.max(...prior20.map(r=>r.h)):null;
 const support20=prior20.length?Math.min(...prior20.map(r=>r.l)):null;
 const prevMA=n=>enough(n+1)?avg(rows.slice(-n-1,-1).map(r=>r.c)):null;
 const ratio=m.volRatio,bias20=m.ma20>0&&last?100*(last.c/m.ma20-1):null;
 const vr=finite(ratio),crossReady=finite(m.k)&&finite(m.d)&&finite(m.prevK)&&finite(m.prevD)&&len>=10;
 const bbReady=finite(m.bbUpper)&&finite(m.bbLower)&&m.bbUpper>m.bbLower;
 const priceReady=last&&prev;
 const candleReady=!!priceReady&&[last,prev].every(r=>[r.o,r.h,r.l,r.c].every(x=>finite(x)&&x>0)&&r.h>=Math.max(r.o,r.c)&&r.l<=Math.min(r.o,r.c)&&r.h>=r.l);
 const body=candleReady?Math.abs(last.c-last.o):null,range=candleReady?last.h-last.l:null;
 const upper=candleReady?last.h-Math.max(last.o,last.c):null,lower=candleReady?Math.min(last.o,last.c)-last.l:null;
 const trendReady=[m.ma5,m.ma10,m.ma20,m.ma60].every(x=>finite(x)&&x>0);
 add('ma_bull','📈 均線多頭排列','趨勢','positive',trendReady,m.ma5>m.ma10&&m.ma10>m.ma20&&m.ma20>m.ma60,'MA5 > MA10 > MA20 > MA60',`MA ${[m.ma5,m.ma10,m.ma20,m.ma60].map(num).join(' / ')}`);
 add('ma_bear','⚠️ 均線空頭排列','趨勢','risk',trendReady,m.ma5<m.ma10&&m.ma10<m.ma20&&m.ma20<m.ma60,'MA5 < MA10 < MA20 < MA60',`MA ${[m.ma5,m.ma10,m.ma20,m.ma60].map(num).join(' / ')}`);
 const maCross=enough(21)&&finite(m.ma5)&&finite(m.ma20);
 add('ma_cross_up','✨ 5／20日線黃金交叉','趨勢','positive',maCross,prevMA(5)<=prevMA(20)&&m.ma5>m.ma20,'前日 MA5 ≤ MA20，當日 MA5 > MA20',`前日 ${num(prevMA(5))}/${num(prevMA(20))}；當日 ${num(m.ma5)}/${num(m.ma20)}`);
 add('ma_cross_down','⚠️ 5／20日線死亡交叉','趨勢','risk',maCross,prevMA(5)>=prevMA(20)&&m.ma5<m.ma20,'前日 MA5 ≥ MA20，當日 MA5 < MA20',`前日 ${num(prevMA(5))}/${num(prevMA(20))}；當日 ${num(m.ma5)}/${num(m.ma20)}`);
 add('breakout','🔥 K棒帶量突破','價量','positive',candleReady&&enough(21)&&vr,last?.c>last?.o&&last?.c>resistance20&&ratio>=1.3,'紅K收盤 > 前20日最高價；量 ≥ 前5日均量1.3倍（均不含今日）',`收 ${num(last?.c)}；壓力 ${num(resistance20)}；量比 ${num(ratio)}x`);
 add('breakdown','⚠️ 帶量跌破20日支撐','價量','risk',candleReady&&enough(21)&&vr,last?.c<support20&&ratio>=1.3,'收盤 < 前20日最低價；量比 ≥ 1.3',`收 ${num(last?.c)}；支撐 ${num(support20)}；量比 ${num(ratio)}x`);
 add('volume_spike','🔊 放量觀察','價量','watch',vr,ratio>=2,'當日成交量／前5日均量 ≥ 2',`量比 ${num(ratio)}x`);
 add('volume_dry','🧘 量縮觀察','價量','watch',vr,ratio<=0.6,'當日成交量／前5日均量 ≤ 0.6',`量比 ${num(ratio)}x`);
 add('distribution','⚠️ 爆量長黑','價量','risk',candleReady&&vr,last?.c<last?.o&&last?.c/last?.o<=0.975&&ratio>=2,'黑K實體 ≥ 2.5%；量比 ≥ 2',`開 ${num(last?.o)}；收 ${num(last?.c)}；量比 ${num(ratio)}x`);
 add('upper_shadow','⚠️ 長上影壓力','K棒','risk',candleReady&&range>0,upper>=Math.max(body*2,range*0.4),'上影 ≥ 實體2倍且 ≥ 全K棒40%',`上影 ${num(upper)}；實體 ${num(body)}；全幅 ${num(range)}`);
 add('lower_shadow','🔎 長下影承接觀察','K棒','watch',candleReady&&range>0,lower>=Math.max(body*2,range*0.4),'下影 ≥ 實體2倍且 ≥ 全K棒40%',`下影 ${num(lower)}；實體 ${num(body)}；全幅 ${num(range)}`);
 add('doji','🔎 十字線／猶豫觀察','K棒','watch',candleReady&&range>0,body/range<=0.1,'實體／全K棒範圍 ≤ 10%；全幅須 > 0',`實體 ${num(body)}；全幅 ${num(range)}`);
 add('engulf_up','✨ 多方吞噬（條件式）','K棒','positive',candleReady,prev?.c<prev?.o&&last?.c>last?.o&&last?.o<=prev?.c&&last?.c>=prev?.o,'前黑後紅，當日實體包覆前日實體',`前開收 ${num(prev?.o)}/${num(prev?.c)}；今開收 ${num(last?.o)}/${num(last?.c)}`);
 add('engulf_down','⚠️ 空方吞噬（條件式）','K棒','risk',candleReady,prev?.c>prev?.o&&last?.c<last?.o&&last?.o>=prev?.c&&last?.c<=prev?.o,'前紅後黑，當日實體包覆前日實體',`前開收 ${num(prev?.o)}/${num(prev?.c)}；今開收 ${num(last?.o)}/${num(last?.c)}`);
 add('kd_up','⚡ KD 低檔黃金交叉','動能','positive',crossReady,m.prevK<=m.prevD&&m.k>m.d&&m.k<=45,'前K ≤ D，今K > D且K ≤ 45',`前 ${num(m.prevK)}/${num(m.prevD)}；今 ${num(m.k)}/${num(m.d)}`);
 add('kd_down','⚠️ KD 高檔死亡交叉','動能','risk',crossReady,m.prevK>=m.prevD&&m.k<m.d&&m.k>=55,'前K ≥ D，今K < D且K ≥ 55',`前 ${num(m.prevK)}/${num(m.prevD)}；今 ${num(m.k)}/${num(m.d)}`);
 const macdReady=finite(m.hist)&&finite(m.prevHist);
 add('macd_up','🚀 MACD 翻紅','動能','positive',macdReady,m.hist>0&&m.prevHist<=0,'DIF－訊號線由 ≤0 轉為 >0',`前柱 ${num(m.prevHist)}；今柱 ${num(m.hist)}`);
 add('macd_down','⚠️ MACD 翻綠','動能','risk',macdReady,m.hist<0&&m.prevHist>=0,'DIF－訊號線由 ≥0 轉為 <0',`前柱 ${num(m.prevHist)}；今柱 ${num(m.hist)}`);
 add('volume_macd','🚀 帶量突破＋MACD 翻紅','動能','positive',macdReady&&vr&&enough(21),m.hist>0&&m.prevHist<=0&&ratio>=1.3&&last?.c>resistance20,'前20日高點突破、量比≥1.3且MACD翻紅同日成立',`量比 ${num(ratio)}x；收 ${num(last?.c)}；壓力 ${num(resistance20)}；前今柱 ${num(m.prevHist)}/${num(m.hist)}`);
 add('rsi_hot','⚠️ RSI 過熱觀察','動能','risk',finite(m.rsi),m.rsi>=70,'RSI(14 Wilder) ≥ 70；不直接判定反轉',`RSI ${num(m.rsi)}`);
 add('rsi_cold','🔎 RSI 超賣觀察','動能','watch',finite(m.rsi),m.rsi<=30,'RSI(14 Wilder) ≤ 30；不直接判定止跌',`RSI ${num(m.rsi)}`);
 add('bias_hot','⚠️ 20日線正乖離偏大','趨勢','risk',finite(bias20),bias20>=10,'收盤相對 MA20 正乖離 ≥ 10%',`乖離 ${num(bias20)}%`);
 add('bb_squeeze','🎯 布林壓縮蓄勢','波動','watch',finite(m.bbWidthPct),m.bbWidthPct<=8.5,'布林20日±2σ寬度／中軌 ≤ 8.5%；方向未確認',`寬度 ${num(m.bbWidthPct)}%`);
 add('bb_upper','🔎 收盤突破布林上軌','波動','watch',bbReady,last?.c>m.bbUpper,'收盤 > 布林20日＋2σ；不直接推定買點',`收 ${num(last?.c)}；上軌 ${num(m.bbUpper)}`);
 add('bb_lower','⚠️ 收盤跌破布林下軌','波動','risk',bbReady,last?.c<m.bbLower,'收盤 < 布林20日－2σ',`收 ${num(last?.c)}；下軌 ${num(m.bbLower)}`);
 const atrPct=m.atr>0&&last?m.atr/last.c*100:null;
 add('atr_high','⚠️ 波動偏大','波動','risk',finite(atrPct),atrPct>=5,'ATR14／收盤 ≥ 5%',`ATR占比 ${num(atrPct)}%`);
 const calmReady=volReady(6),early=rows.slice(-6,-3),recent=rows.slice(-3);
 add('stabilizing','🧘 下跌收斂止穩（觀察）','價量','watch',calmReady,calmReady&&early[2].c<early[0].c*0.99&&recent.every(r=>(r.h-r.l)/r.c<0.028)&&avg(recent.map(r=>r.v))<avg(early.map(r=>r.v))*0.9&&last.c>=prev.c*0.995,'前3日下跌>1%，後3日每日振幅<2.8%、均量縮10%，末日跌幅≤0.5%',`近3日量 ${num(avg(recent.map(r=>r.v)))}；前3日量 ${num(avg(early.map(r=>r.v)))}`);
 let w=false,wEvidence='';
 if(enough(22)){const window=rows.slice(-22,-1),left=window.slice(0,10),right=window.slice(10);const low1=Math.min(...left.map(r=>r.l)),low2=Math.min(...right.map(r=>r.l));const i=left.findIndex(r=>r.l===low1),j=10+right.findIndex(r=>r.l===low2);const mid=window.slice(i+1,j);const neck=mid.length?Math.max(...mid.map(r=>r.h)):Infinity;w=j-i>=4&&Math.abs(low1-low2)/Math.min(low1,low2)<=0.035&&neck>Math.max(low1,low2)*1.04&&last.c>neck&&prev.c<=neck;wEvidence=`兩低 ${num(low1)}/${num(low2)}；頸線 ${num(neck)}；前收/今收 ${num(prev.c)}/${num(last.c)}`;}
 add('double_bottom','✨ W底頸線突破（條件式）','型態','positive',enough(22),w,'前21日兩半區低點相差≤3.5%、相隔≥4日；當日首次收破中間頸線；非完整型態確認',wEvidence);
 const gaps=[];
 for(let i=Math.max(1,len-60);i<len;i++){
  const a=rows[i-1],b=rows[i];if(!(b.l>a.h||b.h<a.l))continue;
  const direction=b.l>a.h?'up':'down',lo=direction==='up'?a.h:b.h,hi=direction==='up'?b.l:a.l;
  let status='open',filledAt=null,remainingLo=lo,remainingHi=hi;
  for(const r of rows.slice(i+1)){
   if(direction==='up'){if(r.l<=lo){status='filled';filledAt=r.d;break;}if(r.l<remainingHi){remainingHi=r.l;status='partial';}}
   else{if(r.h>=hi){status='filled';filledAt=r.d;break;}if(r.h>remainingLo){remainingLo=r.h;status='partial';}}
  }
  gaps.push({date:b.d,direction,lower:rnd(lo),upper:rnd(hi),status,filledAt,remainingLower:status==='filled'?null:rnd(remainingLo),remainingUpper:status==='filled'?null:rnd(remainingHi)});
 }
 const latest=gaps.find(g=>g.date===asOf),up=latest?.direction==='up',down=latest?.direction==='down';
 const gapEvidence=latest?`${latest.date} ${num(latest.lower)}–${num(latest.upper)}`:'當日全K棒沒有與前日分離的價差';
 add('gap_up','🔺 向上跳空缺口','缺口','watch',candleReady,up,'當日最低價 > 前日最高價（全K棒缺口）',gapEvidence);
 add('gap_down','⚠️ 向下跳空缺口','缺口','risk',candleReady,down,'當日最高價 < 前日最低價（全K棒缺口）',gapEvidence);
 add('gap_breakaway','🔺 向上突破缺口（條件式）','缺口','positive',candleReady&&enough(21)&&vr,up&&last?.c>resistance20&&ratio>=1.3,'向上全K缺口＋收破前20日高點＋量比≥1.3',`${gapEvidence}；壓力 ${num(resistance20)}；量比 ${num(ratio)}x`);
 add('gap_common','🔎 區間普通缺口（觀察）','缺口','watch',candleReady&&enough(21),(up&&last?.c<=resistance20)||(down&&last?.c>=support20),'當日有全K缺口，但收盤仍在前20日高低範圍',`${gapEvidence}；區間 ${num(support20)}–${num(resistance20)}`);
 add('gap_continuation','🔎 持續缺口候選（待確認）','缺口','watch',candleReady&&finite(m.ma20)&&enough(21),up&&last.c>m.ma20&&m.ma20>prevMA(20)&&gaps.some(g=>g.direction==='up'&&g.date<asOf&&g.status!=='filled'),'MA20上升且收盤在線上，新向上缺口前仍有未補向上缺口；僅候選',gapEvidence);
 add('gap_exhaustion','⚠️ 高檔缺口／竭盡風險（待確認）','缺口','risk',candleReady&&finite(bias20)&&vr,up&&bias20>=10&&ratio>=2,'向上缺口＋正乖離≥10%＋量比≥2；需後續反轉／回補才可確認竭盡',`${gapEvidence}；乖離 ${num(bias20)}%；量比 ${num(ratio)}x`);
 const priorGap=gaps.filter(g=>g.date<asOf).at(-1);let island=false;
 if(latest&&priorGap&&latest.direction!==priorGap.direction){const i=rows.findIndex(r=>r.d===priorGap.date),islandBars=rows.slice(i,-1);if(islandBars.length>=1&&islandBars.length<=5)island=down&&priorGap.direction==='up'?Math.min(...islandBars.map(r=>r.l))>Math.max(rows[i-1].h,last.h):up&&priorGap.direction==='down'&&Math.max(...islandBars.map(r=>r.h))<Math.min(rows[i-1].l,last.l);}
 add('gap_island','🔎 島形反轉（條件式）','缺口',down?'risk':'watch',candleReady&&enough(3),island,'相反全K缺口夾住1–5根K，島內全範圍與兩側分離；不推定後續方向',gapEvidence);
 const filled=gaps.filter(g=>g.filledAt===asOf);
 add('gap_filled','🔎 缺口今日完全回補','缺口','watch',candleReady&&enough(3),filled.length>0,'後續最低價觸及向上缺口下緣，或最高價觸及向下缺口上緣',filled.map(g=>`${g.date} ${g.lower}–${g.upper}`).join('；')||'今日無已知缺口完全回補');
 let obv=null,cmf20=null;
 if(volReady(len)&&len>=2){let value=0;for(let i=1;i<len;i++)value+=Math.sign(rows[i].c-rows[i-1].c)*rows[i].v;obv=value;}
 if(volReady(20)){const window=rows.slice(-20),total=window.reduce((s,r)=>s+r.v,0);if(total>0)cmf20=window.reduce((s,r)=>s+(r.h===r.l?0:(2*r.c-r.h-r.l)/(r.h-r.l))*r.v,0)/total;}
 add('cmf_in','🔎 CMF20 買壓觀察','資金','watch',finite(cmf20),cmf20>=0.1,'20日 Chaikin Money Flow ≥ 0.1；不等於法人資金流',`CMF20 ${num(cmf20)}`);
 add('cmf_out','⚠️ CMF20 賣壓觀察','資金','risk',finite(cmf20),cmf20<=-0.1,'20日 Chaikin Money Flow ≤ -0.1；不等於法人資金流',`CMF20 ${num(cmf20)}`);
 return {observations,gaps,obv:rnd(obv),cmf20:rnd(cmf20),resistance20:rnd(resistance20),support20:rnd(support20),bias20:rnd(bias20),atrPct:rnd(atrPct),bbUpper:rnd(m.bbUpper),bbLower:rnd(m.bbLower),bbPercentB:bbReady?rnd((last.c-m.bbLower)/(m.bbUpper-m.bbLower)):null,roc10:enough(11)?rnd((last.c/rows.at(-11).c-1)*100):null,observationNote:'規則式觀察、非勝率；使用未還原完成日線，缺口可能受除權息或分割影響。OBV自已載入窗口首日歸零。缺口僅回看已載入最後60根，不能推定窗口外未補缺口。'};
}
