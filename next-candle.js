// 只用已收盘 M5 推算当前或下一根 K 线。报价和 K 线由同一行情源的调用方传入。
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

  return Object.freeze({estimate,current});
})();
