// 色块和参考交易共用的因果规则。K 线时间均指开盘，状态时间均指收盘。
(function(root){
 'use strict';
 const valid=b=>b&&!b.partialStart&&!b.sampledOnly&&Number.isSafeInteger(b.t)&&
   [b.o,b.h,b.l,b.c].every(Number.isFinite)&&b.l>0&&b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c);
 const px=v=>Math.round(v*1000)/1000;
 function closed(rows,period,now){
   if(!Array.isArray(rows)||![60,300].includes(period)||!Number.isFinite(now))return [];
   let last=-1;
   const out=[];
   for(const b of rows){
     if(!valid(b)||b.t%period||b.t+period>now)continue;
     if(b.t<=last)return [];
     last=b.t;out.push(b);
   }
   return out;
 }
 // 同周期通道与原看板一致。趋势只使用完整的 5 分钟（M1）或 30 分钟（M5）时段。
 function zones(rows,period,now) {
   const bars=closed(rows,period,now);
   const higher=period===60?300:1800, size=higher/period;
   const list=[],tr=[],typ=[],touchedUp=[],touchedDown=[],lastSignal=[-6,-6];
   const higherCloses=[];
   let segment=0,trend=0,lastHigher=0,hSum=0,range=0;
   for(let i=0;i<bars.length;i++){
     const b=bars[i],time=b.t+period;
     if(i&&b.t!==bars[i-1].t+period)segment=i;
     if(time%higher===0 && i-segment+1>=size){
       lastHigher=time;
       const price=Math.round(b.c*1e6);
       higherCloses.push(price);hSum+=price;
       if(higherCloses.length>20)hSum-=higherCloses.shift();
       trend=higherCloses.length===20?Math.sign(price*20-hSum):0;
     }
     const prev=i?bars[i-1].c:b.c;
     tr.push(Math.max(b.h,prev)-Math.min(b.l,prev));
     typ.push((b.h+b.l+b.c)/3);
     range+=tr[i]-(i>=100?tr[i-100]:0);
     if(i<100)continue;
     let weighted=0;
     for(let j=i-55;j<=i;j++)weighted+=(j-i+56)*typ[j];
     const mid=weighted/1596, band=range/40;
     touchedUp[i]=b.l<=mid-band;
     touchedDown[i]=b.h>=mid+band;
     if(i<106||i-segment<15)continue;
     let high=-Infinity,low=Infinity,long=false,short=false;
     for(let j=i-5;j<i;j++){
        high=Math.max(high,bars[j].h);low=Math.min(low,bars[j].l);
        long=long||touchedUp[j];short=short||touchedDown[j];
     }
     const side=long&&b.c>high?1:short&&b.c<low?-1:0;
     if(!side||high<=low)continue;
     const d=side===1?1:0;
     if(i-lastSignal[d]<=5)continue;
     lastSignal[d]=i;
     let atr=0;
     for(let j=i-14;j<i;j++)atr+=tr[j];
     atr=+(atr/14).toFixed(9);
     if(!(atr>0))continue;
     const edge=side===1?high:low,excess=side*(b.c-edge);
     list.push({period,index:i,time,side,high,low,edge,atr,close:b.c,
       trendAligned:lastHigher>time-higher&&trend===side,trend:lastHigher>time-higher?trend:0,
       body:side*(b.c-b.o)/atr,width:(high-low)/atr,excess:excess/atr,
       closeRank:(side===1?b.c-b.l:b.h-b.c)/Math.max(b.h-b.l,1e-9),
       level:b.c-side*Math.min(atr/4,excess/2),quality:'watch',reason:'等待回踩和分钟收盘'});
   }
   return list;
 }
 function confirm(z,minuteMap,asOf){
   const {side,time,edge,level}=z;
   let touched=false;
   for(let n=1;n<=2;n++){
     const end=time+60*n;
     if(end>asOf)return {...z,touched,nextClose:end,reason:touched?'回踩到位，等收盘':'等待回踩'};
     const bar=minuteMap.get(end-60);
     if(!bar||!valid(bar)){
       if(asOf<end+15)return {...z,missing:true,reason:'等待完整分钟线'};
       return {...z,quality:'invalid',invalidAt:end+15,reason:'分钟线缺失，跳过'};
     }
     const extreme=side===1?bar.l:bar.h;
     if(side*(extreme-edge)<=0)return {...z,quality:'invalid',invalidAt:end,reason:'回到原区间'};
     if(side*(extreme-level)<=1e-9)touched=true;
     if(touched&&side*(bar.c-bar.o)>0){
       return {...z,quality:'confirmed',confirmedAt:end,minute:n,confirmPrice:bar.c,
         turn:side*(bar.c-bar.o)/z.atr,reason:'回踩后收回'};
     }
   }
   return {...z,quality:'invalid',invalidAt:time+120,reason:touched?'未收回':'未回踩'};
 }
 function evaluate(rows,minutes,period,asOf){
   const m=new Map(closed(minutes,60,asOf).map(b=>[b.t,b]));
   const beginning=m.keys().next().value;
   return zones(rows,period,asOf).map(z=>beginning==null||z.time<beginning?
     {...z,missing:true,reason:'缺少对应分钟，未核验'}:confirm(z,m,asOf));
 }
 // 只使用成交前的 ATR 作为点差分母，防止提高点差反而放宽筛选。
 const config=period=>({minutes:period===60?15:60,spreadCap:period===60 ? .10 : .15,protection:false,fail:false});
 const ny=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
 function entryFilter(z,bid,ask,mark){
    if(!z||z.quality!=='confirmed'||z.minute!==1)return '只跟踪首分钟收回的突破';
    const cost=costCheck(z,bid,ask,mark);
    if(cost)return cost;
    const {minutes,spreadCap}=config(z.period);
    if(ask-bid>z.atr*spreadCap+1e-9)return '点差超过近期平均波幅的 '+Math.round(spreadCap*100)+'%';
    if(z.period===300&&(z.side===1?z.atr<2:z.atr>=2))return '当前波动不符合 5 分钟筛选条件';
    const [h,m]=ny.format(new Date(z.confirmedAt*1000)).split(':').map(Number);
    if(h*60+m>=16*60+59-minutes&&h*60+m<18*60+5)return '接近换日时段，跳过';
    return '';
 }
 function distance(z,spread){
   const scale=z.period===60?15:12;
   return px(px(Math.min(4,Math.max(z.period===60 ? .2 : .5,z.atr/2,spread*3)))*Math.sqrt(scale));
 }
 function costCheck(z,bid,ask,mark){
   if(![bid,ask,mark,z.confirmPrice,z.atr].every(Number.isFinite)||bid<=0||ask<bid||z.atr<=0)return '报价异常';
   if(z.side*(mark-z.edge)<=0)return '已回到原区间';
   if(Math.abs(mark-z.confirmPrice)>distance(z,ask-bid)*.1)return '已偏离确认价';
   return '';
 }
 function start(z,bid,ask,time,policy=config(z.period)){
   const entry=z.side===1?ask:bid,risk=distance(z,ask-bid);
   return {period:z.period,side:z.side,entry,risk,stop:px(entry-z.side*risk),take:px(entry+z.side*risk),
    start:time,end:time+policy.minutes*60,best:0,edge:z.edge,protection:policy.protection,fail:policy.fail};
 }
 // 退出统一按可平仓一侧报价；只收紧风险，不扩大初始止损。
 function exit(plan,bid,ask,time,broken=false) {
   const mark=plan.side===1?bid:ask;
   if(plan.side*(mark-plan.stop)<=0)return plan.protected?'保护线触发':'触及参考止损';
   if(plan.side*(mark-plan.take)>=0)return '触及参考止盈';
   if(time>=plan.end)return '到达跟踪时限';
   if(plan.fail&&broken)return '收盘回到原区间';
   if(plan.protection){
     plan.best=Math.max(plan.best,(mark-plan.entry)*plan.side);
     if(plan.best>=plan.risk*.75){
       plan.protected=true;
       plan.stop=px(plan.entry+plan.side*(plan.best-plan.risk*.5));
     }
   }
   return '';
 }
 // M5 保留上一版准入条件。M1 仅以观察模式跟踪，不把有色块等同于可下单。
 function gate(z,q,vote){
    if(!z||z.quality!=='confirmed'||z.minute!==1)return '只跟踪首分钟回踩收回';
    if(z.period===60)return entryFilter(z,q.bid,q.ask,q.price);
    if(z.side===1?z.atr<2:z.atr>=2)return '波动条件不匹配';
    const cost=costCheck(z,q.bid,q.ask,q.price);
    if(cost)return cost;
    if(q.ask-q.bid>distance(z,q.ask-q.bid)*.1)return '点差过大';
    if(!vote?.available||vote.targetOpen!==z.time)return '缺少同一时段的方向核对';
    return vote.side===-z.side?'近邻方向与突破相反':'';
 }
 function fresh(s,now){
    return s?.source==='Biquote · ScoreCM'&&s.symbol==='XAUUSD'&&s.status==='open'&&!s.waitingForBar&&
      [s.time,now,s.bid,s.ask,s.price].every(Number.isFinite)&&s.time<=now&&now-s.time<=10&&
      s.time>0&&s.bid>0&&s.ask>=s.bid&&s.price>=s.bid&&s.price<=s.ask;
 }
 function launch(z,q){
    const plan=start(z,q.bid,q.ask,q.time);
    return {...plan,zone:z,last:q.time,guard:{...plan,protection:true},alerts:[]};
 }
 function advance(p,q,now,active){
    if(!p||p.finished)return;
    const usable=active&&fresh(q,now)&&q.time>=p.last;
    // 报价必须连续。到期后最多再等 10 秒，断档时不以恢复后的价格补算盈亏。
    if((usable?q.time:now)-p.last>10||now-p.end>10)p.gap=true;
    if(p.gap){
       if(now>=p.end){p.finished=now;p.reason='已到时限，缺少连续报价';delete p.exit}
       return;
    }
    if(!usable)return;
    p.last=q.time;
    if(now>=p.end&&q.time<p.end)return;
    const mark=p.side>0?q.bid:q.ask;
    // 恰好到期仍按触价顺序判定。之后首个报价只用于时限退出，不能追认触价。
    const reason=q.time>p.end?'到达跟踪时限':exit(p,q.bid,q.ask,q.time);
    if(reason){
      p.reason=reason;p.finished=q.time;p.exit=mark;return;
    }
    if(!p.pullbackAt && exit(p.guard,q.bid,q.ask,q.time)==='保护线触发'){
       p.pullbackAt=q.time;p.pullbackPrice=mark;
    }
    if(p.side*(q.price-p.edge)<=0||Math.abs(q.price-p.zone.confirmPrice)>p.risk*.1||q.ask-q.bid>p.risk*.1)p.noEntry=true;
 }
 root.GoldTrade=Object.freeze({zones,closed,confirm,evaluate,config,distance,costCheck,entryFilter,start,exit,gate,fresh,launch,advance});
})(typeof window==='undefined'?globalThis:window);
