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
    const live=s?.source==='Biquote · ScoreCM'||s?.source==='Exness · WebSocket'&&s.mode==='live';
    return live&&s.symbol==='XAUUSD'&&s.status==='open'&&!s.waitingForBar&&
      !s.replay&&!s.archive&&!s.delayed&&!s.historical&&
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

// 模拟持仓只处理传入的行情，不访问交易账户、网络或浏览器存储。
(function(root){
 'use strict';
 const positive=x=>Number.isFinite(x)&&x>0;
 const direction=x=>x===1||x===-1;
 const size=x=>Number.isFinite(x)&&x>=.01&&x<=1&&Math.abs(x*100-Math.round(x*100))<1e-9;
 const periodOK=p=>[60,300,1800,3600].includes(p);
 const timestamp=(mode,t)=>positive(t)&&(mode==='live'||(mode==='replay'&&Number.isSafeInteger(t)&&t%60===0));
 const price=x=>Number(x.toFixed(10));
 const level=x=>x===null||positive(x);
 const ensure=(condition,message)=>{if(!condition)throw new Error(message)};

 function valid(mode,q,now){
   if(!q||!positive(now)||!timestamp(mode,q.time)||q.time>now)return false;
   if(mode==='live')return !q.replay&&!q.archive&&q.mode!=='replay'&&root.GoldTrade.fresh(q,now);
   return q.status==='replay'&&q.source==='Exness'&&now-q.time<60&&
     positive(q.bid)&&positive(q.ask)&&q.ask>=q.bid;
 }

 // 每手 100 盎司，步长 0.01 手正好是 1 盎司。报价已包含买卖点差。
 function pnl(p,mark){
   if(!p||!direction(p.side)||!size(p.lots)||!positive(p.entry)||!positive(mark))return null;
   const dollars=price(mark-p.entry)*p.side*Math.round(p.lots*100);
   const mills=Math.round(Math.abs(dollars)*1000+1e-8);
   return !Number.isSafeInteger(mills)?null:mills===0?0:Math.sign(dollars)*mills/1000;
 }

 function closingPrice(p,q){
   return p.side===1?q.bid:p.mode==='live'?q.ask:price(q.bid+p.spread);
 }
 const traceLimit=180;
 // 仅记录实际见到的平仓侧报价，同秒保留最后一笔，空白时段不插值。
 function observe(p,t,mark){
   const points=p.trace;
   const last=points.at(-1);
   if(last&&t<last[0])return;
   if(last&&Math.floor(t)===Math.floor(last[0])){
     points[points.length-1]=[t,mark];
     return;
   }
   points.push([t,mark]);
   if(points.length<=traceLimit)return;
   // 保留首末与最高、最低观察价。其余点中取与两邻点围成面积最小的一点删去。
   let high=0,low=0;
   for(let i=1;i<points.length;i++){
     if(points[i][1]>points[high][1])high=i;
     if(points[i][1]<points[low][1])low=i;
   }
   let remove=-1,least=Infinity,span=Infinity;
   for(let i=1;i<points.length-1;i++){
     if(i===high||i===low)continue;
     const a=points[i-1],b=points[i],c=points[i+1],dt=c[0]-a[0];
     const area=Math.abs((b[1]-a[1])*dt-(c[1]-a[1])*(b[0]-a[0]));
     if(remove<0||area<least||area===least&&dt<span){remove=i;least=area;span=dt}
   }
   points.splice(remove,1);
   p.compressed=true;
 }
 function checkLevels(side,mark,stop,take){
   ensure(level(stop)&&level(take),'止盈和止损请填写正数，或留空。');
   ensure(stop===null||side*(mark-stop)>0,side>0?'多单止损必须低于当前卖出价。':'空单止损必须高于当前买入价。');
   ensure(take===null||side*(take-mark)>0,side>0?'多单止盈必须高于当前卖出价。':'空单止盈必须低于当前买入价。');
 }
 function open(options,q,now){
   const {mode,side,lots,stop=null,take=null,period}=options||{};
   ensure(valid(mode,q,now),'请等待当前模式的有效报价。');
   if(mode==='live'&&options.source!=null)ensure(options.source===q.source,'挂单与报价来源不一致。');
   ensure(periodOK(period)&&direction(side),'请选择有效的周期和方向。');
   ensure(size(lots),'手数范围为 0.01 至 1.00，按 0.01 手递增。');
   const p={mode,side,lots:Math.round(lots*100)/100,stop,take,period,start:q.time,
     entry:side===1?q.ask:q.bid,spread:price(q.ask-q.bid),last:q.time,gap:false,ambiguous:false,trace:[],compressed:false};
   if(mode==='live')p.source=q.source;
   const mark=closingPrice(p,q);
   checkLevels(side,mark,stop,take);
   observe(p,q.time,mark);
   return p;
 }

 function trigger(p,mark){
   if(p.stop!==null&&p.side*(mark-p.stop)<=0)return '止损';
   if(p.take!==null&&p.side*(mark-p.take)>=0)return '止盈';
   return null;
 }
 function finish(p,t,exit,reason){
   const net=pnl(p,exit);
   ensure(net!==null,'无法核算模拟盈亏，请检查价格。');
   observe(p,t,exit);
   return Object.assign(p,{last:t,finished:t,exit,reason,net});
 }

 function minute(b){
   return b&&timestamp('replay',b.t)&&!b.isOpen&&!b.forming&&!b.partialStart&&!b.sampledOnly&&
     !b.incomplete&&!b.partial&&b.complete!==false&&b.isClosed!==false&&b.closed!==false&&
     (b.source==null||b.source==='Exness')&&[b.o,b.h,b.l,b.c].every(positive)&&
     b.l<=Math.min(b.o,b.c)&&b.h>=Math.max(b.o,b.c);
 }
 // 旧版实时持仓只来自 ScoreCM，不能用切换后的报价结算。
 const sameSource=(p,q)=>p.mode!=='live'||(p.source??'Biquote · ScoreCM')===q.source;
 function update(p,q,now,bars=[]){
   if(!p||p.finished||!valid(p.mode,q,now)||!sameSource(p,q)||q.time<p.last)return p;
   if(p.mode==='live'){
     if(q.time-p.last>10)p.gap=true;
     p.last=q.time;
     const mark=closingPrice(p,q),reason=trigger(p,mark);
     if(reason)return finish(p,q.time,mark,reason);
     observe(p,q.time,mark);
     return p;
   }
   if(q.time===p.last)return p;
   const mark=bid=>p.side===1?bid:price(bid+p.spread);
   for(const b of Array.isArray(bars)?bars:[]){
     if(!b||b.t<p.last||b.t+60>q.time||!minute(b))continue;
     if(b.t>p.last)p.gap=true;
     const end=b.t+60;
     // 先检验这一分钟的开盘。跳空时不假设还能按原来的触发价成交。
     const opening=mark(b.o),first=trigger(p,opening);
     if(first)return finish(p,end,opening,first);
     const loss=trigger(p,mark(p.side===1?b.l:b.h))==='止损';
     const gain=trigger(p,mark(p.side===1?b.h:b.l))==='止盈';
     if(loss||gain){
       p.ambiguous=loss&&gain;
       return finish(p,end,loss?p.stop:p.take,loss?'止损':'止盈');
     }
     p.last=end;
     observe(p,end,mark(b.c));
   }
   if(p.last<q.time){
     // 跳过缺失分钟，仅以仍可核对的最新分钟收价继续，不捏造缺口内的路径。
     p.gap=true;
     p.last=q.time;
     const last=closingPrice(p,q),reason=trigger(p,last);
     if(reason)return finish(p,q.time,last,reason);
     observe(p,q.time,last);
   }
   return p;
 }

 function actionable(p,q,now){
   ensure(p&&!p.finished,'模拟持仓已结束或不存在。');
   ensure(valid(p.mode,q,now),'请等待当前模式的有效报价。');
   ensure(sameSource(p,q),'持仓与报价来源不一致。');
   ensure(q.time>=p.last,'报价已回退，请返回原跟踪时刻。');
   ensure(p.mode!=='replay'||q.time===p.last,'请先核对跳转期间的完整分钟线。');
 }
 function close(p,q,now){
   actionable(p,q,now);
   update(p,q,now);
   return p.finished?p:finish(p,q.time,closingPrice(p,q),'手动平仓');
 }
 function amend(p,levels,q,now){
   actionable(p,q,now);
   const {stop=p.stop,take=p.take}=levels||{};
   checkLevels(p.side,closingPrice(p,q),stop,take);
   update(p,q,now);
   return p.finished?p:Object.assign(p,{stop,take});
 }

 function restore(raw){
   if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
   const {mode,side,lots,stop,take,period,start,entry,spread,last,gap,ambiguous=false,
     finished,exit,reason,net,trace=[],compressed=false}=raw;
   if(!timestamp(mode,start)||!timestamp(mode,last)||last<start||!periodOK(period)||
      !direction(side)||!size(lots)||!positive(entry)||!Number.isFinite(spread)||spread<0||
      (side===1&&spread>=entry)||!level(stop)||!level(take)||
      (stop!==null&&take!==null&&side*(take-stop)<=0)||
      typeof gap!=='boolean'||typeof ambiguous!=='boolean')return null;
   if(!Array.isArray(trace)||trace.length>traceLimit||typeof compressed!=='boolean'||
      (compressed&&trace.length<2))return null;
   const p={mode,side,lots,stop,take,period,start,entry,spread,last,gap,ambiguous,trace:[],compressed};
   if(mode==='live'){
     p.source=raw.source??'Biquote · ScoreCM';
     if(!['Biquote · ScoreCM','Exness · WebSocket'].includes(p.source))return null;
   }
   // 旧记录无轨迹时保留空数组。若旧持仓继续跟踪，仅保存恢复后的真实观察。
   for(const point of trace){
     if(!Array.isArray(point)||point.length!==2)return null;
     const [t,mark]=point;
     if(!timestamp(mode,t)||t<start||t>last||pnl(p,mark)===null||
        (p.trace.length&&Math.floor(t)<=Math.floor(p.trace.at(-1)[0])))return null;
     p.trace.push([t,mark]);
   }
   const tail=p.trace.at(-1);
   if(tail&&(tail[0]!==last||finished!==undefined&&tail[1]!==exit))return null;
   if(finished===undefined){
     return ambiguous||[exit,reason,net].some(x=>x!==undefined)?null:p;
   }
   if(finished!==last||!positive(exit)||!Number.isFinite(net)||pnl(p,exit)!==net||
      !['手动平仓','止盈','止损'].includes(reason)||
      (reason!=='手动平仓'&&trigger(p,exit)!==reason)||
      (ambiguous&&(mode!=='replay'||reason!=='止损'||take===null||exit!==stop)))return null;
   return Object.assign(p,{finished,exit,reason,net});
 }
 root.GoldPaper=Object.freeze({open,valid,pnl,update,amend,close,restore});
})(typeof window==='undefined'?globalThis:window);
