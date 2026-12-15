// current / estimate 保留原有五分钟近邻口径。analyze 评估同一来源的一分钟或五分钟线。
window.GoldNextCandle = (() => {
  const period = 300, neighbors = 40, validationSize = 80;

  function features(bars, i) {
    if (i < 5 || bars[i].t - bars[i-5].t !== 5*period) return null;
    let range = 0;
    for (let j=i-5;j<=i;j++) range += bars[j].h-bars[j].l;
    const scale = range/6;
    if (scale <= 0) return null;
    const b = bars[i];
    return [
      (b.c-b.o)/scale,
      (b.c-bars[i-2].o)/(scale*Math.sqrt(3)),
      (b.c-bars[i-5].o)/(scale*Math.sqrt(6)),
      b.h===b.l ? 0 : 2*(b.c-b.l)/(b.h-b.l)-1
    ].map(value => Math.max(-4,Math.min(4,value)));
  }

  function direction(up,down,flat) {
    return flat >= Math.max(up, down) ? 0 : Math.sign(up-down);
  }

  function vote(samples, point, observedAt) {
    const ranked=[];
    const prior=[0,0,0];
    for (const sample of samples) {
      if (sample.knownAt > observedAt) break;
      const distance=point.reduce((sum,x,d)=>sum+(x-sample.x[d])**2,0);
      prior[sample.y+1]++;
      ranked.push({distance, y:sample.y});
    }
    if (ranked.length<neighbors) return null;
    // 数值完全相同时保留样本时间顺序。近邻等权，平盘单列。
    ranked.sort((a,b)=>a.distance-b.distance);
    const counts=[0,0,0];
    for(let i=0;i<neighbors;i++) counts[ranked[i].y+1]++;
    const [down,flat,up]=counts;
    return {up:up/neighbors,down:down/neighbors,flat:flat/neighbors,
      side:direction(up,down,flat),baseline:direction(prior[2],prior[0],prior[1])};
  }

  function forecast(bars,quoteTime,nowSeconds,steps) {
    const validTime=Number.isFinite(quoteTime) && quoteTime>0;
    const bucket=validTime ? Math.floor(quoteTime/period)*period : null;
    const targetOpen=validTime ? bucket+(steps-1)*period : null;
    const result={available:false,reason:'',asOf:bucket,
      targetOpen,targetClose:validTime?targetOpen+period:null,
      up:null,down:null,flat:null,neighbors:0,side:0,
      validationCases:0,validationTotal:0,validationHits:0,baselineHits:0,
      validationFlat:0,validationTies:0,baselineTies:0};
    const unavailable = reason => ({...result,reason});
    if (!validTime || !Number.isFinite(nowSeconds) || Math.abs(nowSeconds-quoteTime)>10) {
      return unavailable('报价过期，等待更新');
    }
    if (Math.floor(nowSeconds/period)*period!==bucket) return unavailable('等待报价与当前五分钟时段对齐');
    if (!Array.isArray(bars)) return unavailable('缺少五分钟历史行情');

    const closed=[];
    for (const row of bars) {
      const t=Array.isArray(row)?row[0]:row?.t;
      if (!Number.isSafeInteger(t) || t%period!==0) return unavailable('历史时间格式异常');
      if (t>=bucket) continue;
      const b=Array.isArray(row)?{t,o:row[1],h:row[2],l:row[3],c:row[4]}:row;
      if (closed.length && t<=closed[closed.length-1].t) return unavailable('历史时间顺序异常');
      if (![b.o,b.h,b.l,b.c].every(Number.isFinite) || b.l<=0 ||
          b.l>Math.min(b.o,b.c) || b.h<Math.max(b.o,b.c)) return unavailable('历史五分钟报价异常');
      closed.push(b);
    }
    const last=closed.length-1;
    if (last<5 || closed[last].t!==bucket-period || closed[last].t-closed[last-5].t!==5*period) {
      return unavailable('等待最近六根连续且已收盘的五分钟 K 线');
    }
    const point=features(closed,last);
    if (!point) return unavailable('近六根 K 线缺少有效波动');
    const samples=[];
    // 最后一根已收盘线的下一根是当前时段，再后一根才是下个时段。
    for(let i=5;i+steps<closed.length;i++) {
      const b=closed[i], label=closed[i+steps];
      if (label.t-b.t!==steps*period) continue;
      const x=features(closed,i);
      if (x) samples.push({x,observedAt:b.t+period,knownAt:label.t+period,y:Math.sign(label.c-label.o)});
    }

    if (samples.length < neighbors+validationSize) return unavailable('等待足够历史完成 80 次滚动验证');
    for (const record of samples.slice(-validationSize)) {
      const forecast=vote(samples,record.x,record.observedAt);
      if (!forecast) return unavailable('等待足够历史完成 80 次滚动验证');
      result.validationCases++;
      if (record.y===0) { result.validationFlat++; continue; }
      if (forecast.side===0) { result.validationTies++; continue; }
      if (forecast.baseline===0) { result.baselineTies++; continue; }
      result.validationTotal++;
      if (forecast.side===record.y) result.validationHits++;
      if (forecast.baseline===record.y) result.baselineHits++;
    }
    const live=vote(samples,point,bucket);
    result.available=true; result.neighbors=neighbors;
    result.up=live.up; result.down=live.down; result.flat=live.flat;
    if (!live.side) result.reason='无明显方向，近邻投票平手或平盘占优';
    else if (!result.validationTotal) result.reason='无明显方向，缺少可比较的验证样本';
    else if (result.validationHits<=result.baselineHits) result.reason='无明显方向，滚动验证未超过历史多数基线';
    // 当前时段的方向供核对，排除样本不足、微弱优势和近邻分歧。
    else if (steps===1 && result.validationTotal<40) result.reason='可比较的历史样本不足 40 次';
    else if (steps===1 && (result.validationHits*2<=result.validationTotal ||
        result.validationHits-result.baselineHits<4)) result.reason='历史方向判断优势较弱';
    else if (steps===1 && Math.max(live.up,live.down)<0.6) result.reason='40 个相似样本中同向不足 24 个';
    else result.side=live.side;
    return result;
  }

  function estimate(bars,quoteTime,nowSeconds) {
    return forecast(bars,quoteTime,nowSeconds,2);
  }

  function current(bars,quoteTime,nowSeconds) {
    return forecast(bars,quoteTime,nowSeconds,1);
  }

  // 固定规则只使用观察时刻已知的 25 根连续收盘线。参数来自 2022–2024 年开发段。
  // 一分钟本根还要求振幅达到 24 根平均振幅的 1.5 倍。没有方向时不输出投票概率。
  const rules = {
    60: [
      {span:6, edge:.2, wide:true, method:'6 根区间边缘大振幅回摆'},
      {span:24, edge:.025, method:'24 根区间极端收盘回摆'}
    ],
    300: [
      {span:12, edge:.05, method:'12 根区间边缘回摆'},
      {span:24, edge:.05, method:'24 根区间边缘回摆'}
    ]
  };

  function decision(bars, i, seconds, steps) {
    const end=bars[i];
    if(i<79 || end.t-bars[i-24].t!==24*seconds) return null;
    const rule=rules[seconds][steps-1];
    let high=end.h,low=end.l,range=0,balance=0;
    for(let j=0;j<25;j++) {
      const bar=bars[i-j];
      if(j<rule.span) {
        high=Math.max(high,bar.h);
        low=Math.min(low,bar.l);
      }
      if(j<24) range+=bar.h-bar.l;
      balance+=Math.sign(bar.c-bar.o);
    }
    const width=high-low;
    const atEdge=width<=0 ? 0 :
      end.c>=high-width*rule.edge ? -1 : end.c<=low+width*rule.edge ? 1 : 0;
    const wide=!rule.wide || end.h-end.l>=range/16;
    return {side:wide?atEdge:0,atEdge,baseline:Math.sign(balance)||1,tie:balance===0};
  }

  function analyze(bars,quoteTime,nowSeconds,seconds) {
    const validPeriod=seconds===60||seconds===300;
    const bucket=validPeriod && Number.isFinite(quoteTime) && quoteTime>0 ?
      Math.floor(quoteTime/seconds)*seconds : null;
    const empty=steps=>{
      const targetOpen=bucket==null?null:bucket+(steps-1)*seconds;
      return {available:false,reason:'',side:0,asOf:bucket,targetOpen,
        targetClose:targetOpen==null?null:targetOpen+seconds,period:seconds,
        method:validPeriod?rules[seconds][steps-1].method:'',weakEvidence:steps===2,
        validationCases:0,validationTotal:0,validationHits:0,baselineHits:0,
        baselineTies:0,validationFlat:0,coverage:0,validationRate:null,baselineRate:null};
    };
    const pair={current:empty(1),next:empty(2)};
    const fail=reason=>{pair.current.reason=pair.next.reason=reason;return pair};
    if(!validPeriod) return fail('仅支持 1 分钟和 5 分钟周期');
    if(bucket==null || !Number.isFinite(nowSeconds) || nowSeconds<quoteTime ||
       nowSeconds-quoteTime>10 || Math.floor(nowSeconds/seconds)*seconds!==bucket) {
      return fail('报价过期或时段未对齐，等待更新');
    }
    if(!Array.isArray(bars)) return fail('缺少历史行情');
    const limit=seconds===60?299:287, closed=[];
    let lastTime=bucket,source=null;
    // 忽略进行中的 K 线和此后数据。缺少有效报价的分钟保留断点，不插值补齐。
    for(let j=bars.length-1;j>=0 && closed.length<limit;j--) {
      const row=bars[j],array=Array.isArray(row),t=array?row[0]:row?.t;
      if(t>=bucket) continue;
      if(!Number.isSafeInteger(t)||t<=0||t%seconds!==0||t>=lastTime) return fail('历史时间或顺序异常');
      lastTime=t;
      if(row.sampledOnly || row.partialStart || row.partial || row.incomplete || row.isOpen ||
         row.complete===false || row.closed===false || row.isClosed===false) continue;
      if(row.source!=null) {
        if(source!=null && source!==row.source) return fail('行情来源不一致');
        source=row.source;
      }
      const b=array?{t,o:row[1],h:row[2],l:row[3],c:row[4]}:row;
      const count=array?row[5]:row.tickVolume;
      if(![b.o,b.h,b.l,b.c].every(Number.isFinite) || b.l<=0 ||
         b.l>Math.min(b.o,b.c) || b.h<Math.max(b.o,b.c) ||
         (count!=null && (!Number.isSafeInteger(count)||count<=0))) return fail('历史报价不完整');
      closed.push(b);
    }
    closed.reverse();
    const last=closed.length-1;
    if(last<79) return fail('等待至少 80 根完整收盘线');
    if(closed[last].t!==bucket-seconds || closed[last].t-closed[last-24].t!==24*seconds) {
      return fail('等待最近 25 根连续收盘线');
    }
    for(const [steps,result] of [[1,pair.current],[2,pair.next]]) {
      const live=decision(closed,last,seconds,steps);
      result.available=true;
      result.side=live.side;
      result.baseline=live.baseline;
      result.reason=!live.atEdge ? '收盘位置未到区间边缘' :
        !live.side ? '末根振幅未达到近 24 根均幅的 1.5 倍' :
        result.weakEvidence ? '提前一根的历史优势较弱，仅供观察' : '区间边缘出现回摆条件';
      // 最近 180 个已知目标。每次重放同一规则，预测时点以后的价格只用于核对结果。
      for(let i=Math.max(79,last-steps-179);i+steps<=last;i++) {
        const target=closed[i+steps];
        if(target.t-closed[i].t!==steps*seconds) continue;
        result.validationCases++;
        const past=decision(closed,i,seconds,steps);
        if(!past?.side) continue;
        const actual=Math.sign(target.c-target.o);
        result.validationTotal++;
        if(!actual) result.validationFlat++;
        if(past.tie) result.baselineTies++;
        if(actual===past.side) result.validationHits++;
        if(actual===past.baseline) result.baselineHits++;
      }
      result.coverage=result.validationCases?result.validationTotal/result.validationCases:0;
      if(result.validationTotal) {
        result.validationRate=result.validationHits/result.validationTotal;
        result.baselineRate=result.baselineHits/result.validationTotal;
      }
    }
    return pair;
  }

  return Object.freeze({estimate,current,analyze});
})();

// 只由 ScoreCM 实时看板调用。每个周期保留最近 360 次现场提示，浏览器禁用存储时仅本页统计。
// 第 7、8 项保存当时大周期方向；第 9、10 项为本根和下根双边报价差。旧记录不倒填。
window.GoldForecastLog = (() => {
  const limit=360, memory=new Map();
  const supported=p=>p===60||p===300;
  const side=x=>x===0||x===1||x===-1;
  const exness='Exness · WebSocket';
  const isExness=q=>q?.source===exness && q.mode==='live';
  const key=(p,q)=>(isExness(q)?'gold-exness-forecast-live-v1-':'gold-scorecm-forecast-live-v1-')+p;

  function decode(raw,p) {
    if(!raw || raw.length>65536) return [];
    let data;
    try { data=JSON.parse(raw); } catch { return []; }
    if(!Array.isArray(data)) return [];
    const rows=[];
    for(const row of data.slice(-limit)) {
      if(!Array.isArray(row)||![6,8,10].includes(row.length)) continue;
      if(row.length>=8&&!row.slice(6,8).every(x=>x===null||side(x)))continue;
      if(row.length===10&&![8,9].every(j=>row[j]===null||
        (Number.isFinite(row[j])&&row[j===8?2:4]!==0&&typeof row[j===8?3:5]==='boolean')))continue;
      const [at,target]=row;
      if(!Number.isSafeInteger(at)||!Number.isSafeInteger(target)||target<=0||target%p!==0 ||
          at<target||at>=target+15||rows.at(-1)?.[1]>=target) continue;
      if(![2,4].every(j=>side(row[j]) && (row[j+1]===null || (row[j]!==0&&typeof row[j+1]==='boolean')))) continue;
      rows.push(row);
    }
    return rows;
  }

  function state(p,q) {
    if(!supported(p)) return {rows:[]};
    const id=key(p,q);
    let log=memory.get(id);
    if(!log) {
      log={rows:[],raw:null,local:true,id};
      memory.set(id,log);
    }
    if(log.local) {
      try {
        const raw=window.localStorage.getItem(id);
        if(raw!==log.raw) {log.rows=decode(raw,p);log.raw=raw}
      } catch { log.local=false; }
    }
    return log;
  }

  function save(log) {
    if(!log.local) return;
    try {
      log.raw=JSON.stringify(log.rows);
      window.localStorage.setItem(log.id,log.raw);
    } catch { log.local=false; }
  }

  function summary(rows) {
    function count(j) {
      const x={hits:0,total:0,cases:rows.length,unresolved:0};
      for(const row of rows) {
        if(!row[j]) continue;
        if(row[j+1]===null) x.unresolved++;
        else {x.total++;if(row[j+1]) x.hits++}
      }
      return x;
    }
    return {current:count(2),next:count(4)};
  }

  function live(row,quote) {
    return row && !row.replay && !row.archive && !row.historical && !row.delayed &&
      (row.source==null || (isExness(quote)?row.source===exness:
        ['Biquote · ScoreCM','ScoreCM','ScoreCM.com'].includes(row.source))) &&
      (row.mode==null || row.mode==='public' || row.mode==='live');
  }

  function observations(rows,p,bucket,quote) {
    if(!Array.isArray(rows)||!live(rows,quote)) return null;
    const actual=new Map();
    let last=bucket;
    for(let i=rows.length-1;i>=0&&actual.size<(p===60?299:287);i--) {
      const row=rows[i],tuple=Array.isArray(row),t=tuple?row[0]:row?.t;
      if(t>=bucket) continue;
      if(!live(row,quote)||isExness(quote)&&row.source!==exness||!Number.isSafeInteger(t)||t<=0||t%p!==0||t>=last) return null;
      last=t;
      if(row.isOpen||row.partial||row.incomplete||row.sampledOnly||row.partialStart||
         row.complete===false||row.closed===false||row.isClosed===false) continue;
      const [,o,h,l,c,ticks]=tuple?row:[t,row.o,row.h,row.l,row.c,row.tickVolume];
      if(![o,h,l,c].every(Number.isFinite)||l<=0||l>Math.min(o,c)||h<Math.max(o,c)||
         (ticks!=null&&(!Number.isSafeInteger(ticks)||ticks<=0))) continue;
      actual.set(t,Math.sign(c-o));
    }
    return actual.size>=80&&actual.has(bucket-p)?actual:null;
  }

  // 每个周期只采集开头 15 秒内首次拿到的有效双边报价。上一个时段没有现场起点时不回填。
  // 起点只留在本页内存；浏览器记录只增加已核对的净价差，不持久化原始买卖价。
  function capture(log,p,q,bucket,now,at,newLock){
    if(!q||(!isExness(q)&&q.source!=='Biquote · ScoreCM')||q.symbol!=='XAUUSD'||q.status!=='open'||q.waitingForBar||
       !live(q,q)||q.time!==at||now-bucket>=15||![q.bid,q.ask,q.price].every(Number.isFinite)||
       q.bid<=0||q.ask<q.bid||q.price<q.bid||q.price>q.ask)return false;
    const old=log.sample;
    if(old&&old.bucket>=bucket)return false;
    const rows=log.rows;
    let changed=false;
    if(old?.bucket===bucket-p){
      for(const [issue,index,side] of old.entries){
        const row=rows.findLast(r=>r[1]===issue);
        const pos=index===2?8:9;
        if(!row||row[index]!==side||row[index+1]===null||row[pos]!=null)continue;
        const net=side===1?q.bid-old.ask:old.bid-q.ask;
        while(row.length<10)row.push(null);
        row[pos]=Number(net.toFixed(6));
        changed=true;
      }
    }
    const entries=[];
    if(newLock&&newLock[2])entries.push([bucket,2,newLock[2]]);
    const prior=rows.findLast(r=>r[1]===bucket-p);
    if(prior?.[4]&&prior[5]===null)entries.push([bucket-p,4,prior[4]]);
    log.sample={bucket,bid:q.bid,ask:q.ask,entries};
    return changed;
  }

  function record(p,candles,pair,quoteTime,now,context,quote) {
    const log=state(p,quote),rows=log.rows;
    const bucket=Math.floor(now/p)*p;
    if(!supported(p)||!Number.isFinite(now)||!Number.isFinite(quoteTime)||quoteTime<=0||
       quoteTime>now||now-quoteTime>10||quoteTime<bucket||!live(pair,quote)) return summary(rows);
    const actual=observations(candles,p,bucket,quote);
    if(!actual) return summary(rows);
    let dirty=false,newLock=null;
    for(const row of rows) {
      const t=row[1];
      // 不按行号推测缺失的时段。下一根必须连同中间一根都已收盘，平盘作为未命中。
      if(t>=bucket||!actual.has(t)) continue;
      if(row[2]&&row[3]===null) {
        row[3]=actual.get(t)===row[2];dirty=true;
      }
      if(row[4]&&row[5]===null&&actual.has(t+p)) {
        row[5]=actual.get(t+p)===row[4];dirty=true;
      }
    }
    // 仅在当前时段前 15 秒锁定当时首次可计算的两个结果。观望同样锁定，不事后择优。
    if(now-bucket<15 && (!rows.length||rows.at(-1)[1]<bucket)) {
      const valid=(r,t)=>live(r,quote)&&r.available===true&&r.period===p&&r.asOf===bucket&&
        r.targetOpen===t&&r.targetClose===t+p&&side(r.side);
      let ready=valid(pair.current,bucket)&&valid(pair.next,bucket+p);
      for(let n=1;ready&&n<=25;n++) ready=actual.has(bucket-n*p);
      if(ready) {
        const row=[Math.floor(now),bucket,pair.current.side,null,pair.next.side,null];
        if(context){
          for(const [bar,width] of [[context.m30,1800],[context.h1,3600]]){
            row.push(bar?.available&&bar.end===Math.floor(bucket/width)*width&&side(bar.side)?bar.side:null);
          }
        }
        rows.push(row);
        newLock=row;
        if(rows.length>limit) rows.shift();
        dirty=true;
      }
    }
    if(capture(log,p,quote,bucket,now,quoteTime,newLock))dirty=true;
    if(dirty) save(log);
    return summary(rows);
  }

  // 读出真实锁定值。刷新、重新打开或行情商修订上一根时，不用重算的方向替换原提示。
  function review(p,now,quote){
    if(!supported(p)||!Number.isFinite(now))return null;
    const rows=state(p,quote).rows.filter(r=>r[0]<=now);
    const bucket=Math.floor(now/p)*p;
    const last=rows.at(-1);
    const lock=last?.[1]===bucket?{at:last[0],current:last[2],next:last[4]}:null;
    function tally(j){
      let skipped=0,pending=0,missing=0;
      const results=[],net=[];
      for(const row of rows){
        if(!row[j]){skipped++;continue}
        const close=row[1]+(j===2?1:2)*p;
        if(close>now){pending++;continue}
        if(row[j+1]!=null){
          results.push(row[j+1]);
          const delta=row[j===2?8:9];
          if(Number.isFinite(delta))net.push(delta);
        }
        else if(now-close<15)pending++;
        else missing++;
      }
      const recent=results.slice(-30),prior=results.slice(-60,-30);
      return {skipped,pending,missing,total:results.length,hits:results.filter(Boolean).length,
        priced:net.length,positive:net.filter(v=>v>0).length,mean:net.length?net.reduce((a,b)=>a+b,0)/net.length:null,
        recent:recent.length===30?recent.filter(Boolean).length:null,
        prior:prior.length===30?prior.filter(Boolean).length:null};
    }
    return {lock,cases:rows.length,current:tally(2),next:tally(4)};
  }

  function byContext(p,quote){
    const rows=state(p,quote).rows;
    function split(i){
      const out={same:[0,0],opposite:[0,0],other:[0,0]};
      for(const row of rows){
        if(row.length<8 || !row[i] || row[i+1]===null || row[6]===null || row[7]===null)continue;
        const tally=row[6]!==row[7]||!row[6]?out.other:row[6]===row[i]?out.same:out.opposite;
        tally[1]++;if(row[i+1])tally[0]++;
      }
      return out;
    }
    return {current:split(2),next:split(4)};
  }
  return Object.freeze({record,stats:(p,q)=>summary(state(p,q).rows),byContext,review});
})();
