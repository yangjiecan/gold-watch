// 大周期只能由同源、完整的 5 分钟线构成。所有时间为 UTC 秒，end 为收盘时刻。
(function(root){
 'use strict';
 const step=300,limit=287;
 function valid(b) {
   return b && !b.isOpen && !b.partialStart && !b.sampledOnly && !b.partial && !b.incomplete &&
     b.complete!==false && b.closed!==false && b.isClosed!==false &&
     (b.tickVolume==null || Number.isSafeInteger(b.tickVolume)&&b.tickVolume>0) &&
     [b.o,b.h,b.l,b.c].every(Number.isFinite) && b.l>0 &&
     b.l<=Math.min(b.o,b.c) && b.h>=Math.max(b.o,b.c);
 }
 function empty(period,end,reason){
   return {period,end,available:false,side:0,distance:null,efficiency:null,slope:null,reason};
 }
 function upper(values,t) {
   let a=0,b=values.length;
   while(a<b){
     const i=(a+b)>>>1;
     if(values[i]<=t)a=i+1;else b=i;
   }
   return a;
 }
 // 走势与指标共用同一套时间边界。任何一根子线缺失时都不能拼成完整蜡烛。
 function combine(bars,first,last,start,unit=step) {
   let h=-Infinity,l=Infinity;
   for(let i=first;i<=last;i++){
     const b=bars[i];
     if(!valid(b)||b.t!==start+(i-first)*unit)return null;
     h=Math.max(h,b.h);l=Math.min(l,b.l);
   }
   return {t:start,o:bars[first].o,h,l,c:bars[last].c};
 }
 // 仅供图表。实时必须明确传入此刻的 M5 快照，回放只允许使用游标前已收盘的子线。
 function candles(rows,period,asOf,{liveBar=null,replay=false}={}){
   if(!Array.isArray(rows)||![1800,3600].includes(period)||!Number.isFinite(asOf)||asOf<=0)return [];
   const current=Math.floor(asOf/period)*period,slot=Math.floor(asOf/step)*step;
   const groups=new Map();
   let source=null;
   function accept(b){
     if(b.source&&source&&source!==b.source)return false;
     if(b.source)source=b.source;
     const start=Math.floor(b.t/period)*period;
     if(!groups.has(start))groups.set(start,[]);
     groups.get(start).push(b);
     return true;
   }
   for(const b of rows){
     if(!Number.isSafeInteger(b?.t)||b.t<=0||b.t%step!==0||b.t+step>asOf)continue;
     if(!accept(b))return [];
   }
   const live=!replay&&liveBar?.t===slot&&liveBar.observedAt===asOf;
   if(live&&!accept({...liveBar,isOpen:false}))return [];
   const out=[];
   for(const [start,parts] of groups){
     const forming=start===current;
     if(forming&&!live&&!replay)continue;
     const expected=forming?(slot-start)/step+Number(live):period/step;
     if(!expected||parts.length!==expected)continue;
     const bar=combine(parts,0,parts.length-1,start);
     if(!bar)continue;
     if(out.length&&start<=out.at(-1).t)return [];
     out.push({...bar,forming,observedAt:forming?(live?asOf:slot):start+period});
   }
   return withMean(out);
 }
 function withMean(rows){
   const closes=[];
   return rows.map(b=>{
     if(!b.forming){
       closes.push(b.c);
       if(closes.length>20)closes.shift();
     }
     const ma20=!b.forming&&closes.length===20?closes.reduce((a,v)=>a+v,0)/20:null;
     return {...b,ma20};
   });
 }
 function complete(b,period,asOf){
   return valid(b)&&!b.forming&&Number.isSafeInteger(b.t)&&b.t>0&&b.t%period===0&&
      b.t+period<=asOf&&(b.observedAt==null||b.observedAt<=asOf);
 }
 // 旧版本地页面只提供分钟档案。仅从五根连续、完整的同源分钟线还原更早的 M5。
 function fromMinutes(rows,period,asOf){
   const five=[];
   for(let i=4;i<rows.length;i++){
     const t=rows[i].t+60;
     if(t%step||t>asOf)continue;
     const bar=combine(rows,i-4,i,t-step,60);
     if(bar)five.push(bar);
   }
   return candles(five,period,asOf);
 }
 function providerBars(data,period){
   const interval=period===1800?'30m':period===3600?'1h':null;
   if(!interval||data?.symbol!=='XAUUSD'||data.interval!==interval||!Array.isArray(data.bars))return [];
   if(data.source&&data.source!=='ScoreCM.com')return [];
   const rows=new Map();
   for(const r of data.bars){
     if(r?.isOpen!==false||typeof r.openTime!=='string'||!/(?:Z|[+-]\d\d:\d\d)$/.test(r.openTime))continue;
     const t=Date.parse(r.openTime)/1000;
     const vals=[r.open,r.high,r.low,r.close,r.tickVolume];
     if(!vals.every(v=>typeof v==='number'||typeof v==='string'&&v.trim()))continue;
     const [o,h,l,c,tickVolume]=vals.map(Number);
     const b={t,o,h,l,c,tickVolume,forming:false,observedAt:t+period};
     if(!complete(b,period,Infinity))continue;
     const prev=rows.get(t);
     if(prev&&['o','h','l','c'].some(k=>b[k]!==prev[k]))return [];
     rows.set(t,b);
   }
   return [...rows.values()].sort((a,b)=>a.t-b.t);
 }
 // 原生历史只用来向左扩展。逐根核对重合的已收盘四价，禁止覆盖本页蜡烛或填补中间的缺口。
 function extend(bars,history,period,asOf){
   if(!bars?.length||!history?.length||![1800,3600].includes(period)||!Number.isFinite(asOf))return bars;
   const known=new Map(bars.filter(b=>complete(b,period,asOf)).map(b=>[b.t,b]));
   const older=[];
   let matched=false,last=0,source=bars[0].source;
   for(const b of history){
     if(!complete(b,period,asOf))continue;
     if(b.t<=last||source&&b.source&&b.source!==source)return bars;
     if(b.source)source=b.source;
     last=b.t;
     const same=known.get(b.t);
     if(same){
       if(['o','h','l','c'].some(k=>b[k]!==same[k]))return bars;
       matched=true;
     }
     if(b.t<bars[0].t)older.push({...b,forming:false,observedAt:b.t+period});
   }
   return matched&&older.length?withMean(older.concat(bars)):bars;
 }
 // 大周期只标记本周期已发生的突破，不运行小周期回踩、入场或退出策略。
 function breakouts(bars,period,asOf){
   if(!Array.isArray(bars)||![1800,3600].includes(period)||!Number.isFinite(asOf))return [];
   const zones=[],last=new Map();
   for(let i=5;i<bars.length;i++){
     const current=bars[i];
     if(!complete(current,period,asOf))continue;
     const prior=bars.slice(i-5,i);
     if(!prior.every((b,j)=>complete(b,period,asOf)&&b.t===current.t-(5-j)*period&&
        Number.isFinite(b.upper)&&Number.isFinite(b.lower)&&Number.isFinite(b.mid)&&b.upper>b.mid&&b.mid>b.lower))continue;
     const high=Math.max(...prior.map(b=>b.h)),low=Math.min(...prior.map(b=>b.l));
     if(high<=low)continue;
     const side=current.c>high&&prior.some(b=>b.l<=b.lower)?1:
                current.c<low&&prior.some(b=>b.h>=b.upper)?-1:0;
     if(!side||i-(last.get(side)??-6)<=5)continue;
     last.set(side,i);
     zones.push({period,time:current.t+period,side});
   }
   return zones;
 }
 function build(bars,period){
   const size=period/step,group=[],byEnd=new Map();
   for(let i=size-1;i<bars.length;i++){
     const end=bars[i].t+step;
     if(end%period!==0)continue;
     const first=i-size+1;
     const combined=combine(bars,first,i,end-period);
     if(!combined)continue;
     const {h:high,l:low}=combined;
     const close=bars[i].c,prior=group.at(-1)?.close??close;
     group.push({close,first,tr:Math.max(high,prior)-Math.min(low,prior)});
     const n=group.length;
     if(n<21)continue;
     let sum=0,tr=0,travel=0;
     for(let j=n-20;j<n;j++){
       sum+=group[j].close;
       if(j>=n-14)tr+=group[j].tr;
       if(j>=n-10)travel+=Math.abs(group[j].close-group[j-1].close);
     }
     if(!(tr>0))continue;
     const mean=sum/20,atr=tr/14,distance=(close-mean)/atr;
     const efficiency=travel?Math.abs(close-group[n-11].close)/travel:0;
     const slope=(close-group[n-21].close)/20/atr;
     // 均线附近留四分之一根平均真实波幅作为中性区。方向只描述背景。
     const side=Math.abs(distance)<.25?0:Math.sign(distance);
     byEnd.set(end,{first:group[n-21].first,result:{
       period,end,available:true,close,mean,atr,distance,efficiency,slope,side,
       high,low,open:bars[first].o,closes:group.slice(-20).map(bar=>bar.close),
       steady:!!side&&side*slope>0&&efficiency>=.3
     }});
   }
   return (t,begin)=>{
     const end=Math.floor(t/period)*period;
     const row=byEnd.get(end);
     if(!row||row.first<begin)return empty(period,end,'缺少完整大周期线');
     return {...row.result};
   };
 }
 function series(rows) {
   const bars=[],ends=[];
   let source='',invalidSince=Infinity;
   for(const b of Array.isArray(rows)?rows:[]){
     if(!Number.isSafeInteger(b?.t)||b.t<=0||b.t%step!==0)continue;
     if(b.t+step<=ends.at(-1)||(b.source&&source&&source!==b.source)){
       invalidSince=Math.min(invalidSince,b.t+step);continue;
     }
     if(b.source)source=b.source;
     bars.push(b);ends.push(b.t+step);
   }
   const m=build(bars,1800),h=build(bars,3600);
   return {at(t){
     if(!Number.isFinite(t)||t<=0||t>=invalidSince||ends[upper(ends,t)-1]!==Math.floor(t/step)*step)
       return {m30:empty(1800,null,'等待连续 5 分钟行情'),h1:empty(3600,null,'等待连续 5 分钟行情')};
     const first=Math.max(0,upper(ends,t)-limit);
     return {m30:m(t,first),h1:h(t,first)};
   }};
 }
 function classify(context,side=0){
   const {m30:a,h1:b}=context;
   if(!a.available||!b.available)return 'missing';
   if(!a.side||!b.side)return 'neutral';
   if(a.side!==b.side)return 'mixed';
   return !side?'aligned':a.side===side?'with':'against';
 }
 // 与原止盈止损分开跟踪。只检查入场之后新完成的半小时，不能拿入场前的背景当退出时点。
 function checkExit(p,q,ctx){
   if(!p||p.period!==300||p.gap||p.finished||p.halfHourAt||!p.contextEnabled||
      !Number.isFinite(q?.time)||q.time<p.start||q.time>=p.end||p.last!==q.time||
      !Number.isFinite(q.bid)||q.bid<=0||!Number.isFinite(q.ask)||q.ask<q.bid)return;
   const cut=Math.floor(q.time/1800)*1800;
   if(cut<=p.start || cut<=(p.halfHourChecked||0))return;
   const bar=ctx?.m30;
   if(!bar?.available||bar.end!==cut||q.time-cut>10){
     if(q.time-cut>10){p.halfHourChecked=cut;p.contextMissing=true}
     return;
   }
   p.halfHourChecked=cut;
   if(bar.side===-p.side){
     p.halfHourAt=q.time;
     p.halfHourPrice=p.side===1?q.bid:q.ask;
   }
 }
 function firstExit(p){
   if(!p.contextEnabled||p.contextMissing||p.gap||!p.finished)return null;
   if(p.halfHourAt&&(!p.pullbackAt||p.halfHourAt<=p.pullbackAt))return p.halfHourPrice;
   return p.pullbackPrice??p.exit;
 }
 root.GoldContext=Object.freeze({series,candles,fromMinutes,providerBars,extend,breakouts,classify,checkExit,firstExit});
})(typeof window==='undefined'?globalThis:window);
