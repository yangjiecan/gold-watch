// Exness 官方档案。先显示带截止时间的随站快照，后台检查官方日档更新。
window.GoldReference=(()=>{
  let snapshot=null, initial=null, refreshJob=null, checkedAt=0, lastError='', worker=null;
  const nyHour=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',hourCycle:'h23'});

  // 与五分钟模型相同的收盘确认规则。仅使用当前柱和此前已有的通道、价格。
  function historicalSignals(bars){
    const signals=[];
    let hour=-1, day=null, runStart=0, lastUp=-6, lastDown=-6;
    for(let i=0;i<bars.length;i++){
      const b=bars[i], utcHour=Math.floor(b.t/3600);
      if(utcHour!==hour){
        hour=utcHour;
        const west=((hour%24)-Number(nyHour.format(hour*3600000))+24)%24;
        const currentDay=Math.floor((hour-west+6)/24); // 纽约时间 18:00 换日
        if(currentDay!==day){day=currentDay;runStart=i}
      }
      if(i && b.t-bars[i-1].t!==300)runStart=i;
      if(i===runStart){lastUp=lastDown=-6}
      if(i<106 || i-runStart<5)continue;
      const previous=bars.slice(i-5,i);
      if(i-lastUp>5 && previous.some(p=>p.l<=p.lower) && previous.every(p=>b.c>p.h)){
        signals.push([b.t+300,1]);lastUp=i;
      }
      if(i-lastDown>5 && previous.some(p=>p.h>=p.upper) && previous.every(p=>b.c<p.l)){
        signals.push([b.t+300,-1]);lastDown=i;
      }
    }
    return signals;
  }

  function receive(data){
    if(data.symbol!=='XAUUSDm'||data.source!=='Exness'||!Number.isFinite(data.quoteTime)||
       !(data.ask>=data.bid&&data.bid>0)||!data.bars?.length||!data.minutes?.length){
      throw Error('官方档案格式异常');
    }
    // 失败或迟到的下载都不能覆盖较新的有效档案。
    if(snapshot&&data.quoteTime<snapshot.raw.quoteTime)return;
    const candles=(rows,period)=>rows.map(([t,o,h,l,c,n],i)=>{
      if(!Number.isSafeInteger(t)||t%period||t+period>data.quoteTime||
        (i>0&&t<=rows[i-1][0])||![o,h,l,c].every(Number.isFinite)||
        !(l>0&&l<=Math.min(o,c)&&h>=Math.max(o,c))||!Number.isSafeInteger(n)||n<1){
        throw Error('档案 K 线校验失败');
      }
      return {t,o,h,l,c};
    });
    const bars=GoldMinuteData.withBands(candles(data.bars,300));
    const minutes=candles(data.minutes,60);
    snapshot={raw:data,bars,minutes,signals:historicalSignals(bars)};
  }
  function update(){
    if(refreshJob)return refreshJob;
    checkedAt=Date.now();
    refreshJob=new Promise((resolve,reject)=>{
      let timer;
      const finish=(error,data)=>{
        clearTimeout(timer);
        if(error){worker?.terminate();worker=null}
        if(error)reject(error);else resolve(data);
      };
      worker??=new Worker('./exness-archive-worker.js');
      worker.onmessage=({data})=>data?.ok?finish(null,data.data):finish(Error(data?.error||'读取官方日档失败'));
      worker.onerror=()=>finish(Error('无法连接档案读取程序'));
      timer=setTimeout(()=>finish(Error('读取官方日档超时')),120000);
      worker.postMessage({id:1,now:Math.floor(Date.now()/1000)});
    }).then(data=>{receive(data);lastError=''}).catch(e=>{lastError=e.message||'读取官方日档失败'})
      .finally(()=>{refreshJob=null});
    return refreshJob;
  }
  async function state(){
    if(!snapshot){
      if(!initial)initial=fetch('./exness-reference.json',{cache:'no-cache',signal:AbortSignal.timeout(12000)})
        .then(r=>{if(!r.ok)throw Error('未取得参考快照');return r.json()})
        .then(receive).catch(async()=>{await update()}).finally(()=>{initial=null});
      await initial;
    }
    if(!snapshot)throw Error(lastError||'Exness 参考行情暂不可用');
    // 官方日档分批更新；网页打开期间每 15 分钟检查一次。
    if(Date.now()-checkedAt>900000)void update();
    const {raw,bars,minutes,signals}=snapshot;
    return {status:'archive',now:Math.floor(Date.now()/1000),time:raw.quoteTime,
      source:'Exness · 官方档案',symbol:raw.symbol,price:raw.bid,bid:raw.bid,ask:raw.ask,
      bars,referenceMinutes:minutes,referenceData:raw,refreshIssue:lastError,
      alerts:[],signals,stats:Object.fromEntries(['focus','30m','1h','2h'].map(k=>[k,{hit:0,total:0}]))};
  }
  return Object.freeze({state});
})();
