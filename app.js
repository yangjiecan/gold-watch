'use strict';
const $=id=>document.getElementById(id);
const paths={


 gold:'M3 17l2-5h6l2 5H3Zm10 0 2-5h5l2 5h-9ZM7 10l2-5h6l2 5H7Z',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.3c-1.4 1.1-2 1.1-2 2.7M12 17h.01',
 tune:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M11 6a2 2 0 1 1 4 0 2 2 0 0 1-4 0ZM6 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0Zm8 6a2 2 0 1 1 4 0 2 2 0 0 1-4 0Z',
 radar:'M20 6a10 10 0 1 1-5-3.5M17 10a5.4 5.4 0 1 1-4-3.3M12 12l8-9M11 12a1 1 0 1 1 2 0 1 1 0 1 1-2 0Z',
 sound:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q6 7 0 14',
 layers:'m2 7 10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',
 reset:'M4 9a8.5 8.5 0 1 1-.1 6M4 3v6h6',
 plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 expand:'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
 collapse:'M4 9h5V4m6 0v5h5M9 20v-5H4m16 0h-5v5',
 bell:'M6 9a6 6 0 0 1 12 0v5l2 3H4l2-3V9Zm4 11q2 2 4 0',
 rise:'M5 19 19 5M6 5h13v13',fall:'M5 5l14 14M6 19h13V6'
};
function icon(name,size=17){
 return '<svg aria-hidden="true" viewBox="0 0 24 24" width="'+size+'" height="'+size+'" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
document.querySelectorAll('[data-i]').forEach(el=>el.innerHTML=icon(el.dataset.i,el.classList.contains('icon')||el.dataset.i==='gold'?20:16));
const chart=new GoldChart($('chart'));
const kinds={focus:'收盘前 1 分钟','30m':'30 分钟内','1h':'提前 1 小时','2h':'提前 2 小时'};
const states={pending:'待确认',hit:'已命中',miss:'未命中',unknown:'数据不足'};
const statusText={open:'实时',warming:'预热中',stale:'报价延迟',waiting:'等待接入',closed:'休市',replay:'历史回放',archive:'延迟档案'};
const cfg={sound:false,desktop:false,trade:true,focus:true,'30m':true,'1h':false,'2h':false,feed:'public',bands:true};
try{Object.assign(cfg,JSON.parse(localStorage.getItem('gold-prefs')||'{}'));}catch{}
cfg.feed='public';
function save(){localStorage.setItem('gold-prefs',JSON.stringify(cfg))}
let tab='live',mode=cfg.feed,view=null,at=1796738040,count=72,pageIndex=0,playing=false;
let audioCtx,toastTimer,timer,seq=0,pending=false,received=0,online=true;
const opened=Date.now()/1000;
const minute=60;
const fmt=(v,len=3)=>Number.isFinite(v)?v.toLocaleString('en-US',{minimumFractionDigits:len,maximumFractionDigits:len}):'—';
const pad=n=>String(n).padStart(2,'0');
const stamp=t=>new Date((t+28800)*1000).toISOString().replace('T',' ');
const hm=t=>stamp(t).slice(11,16);
const dateTime=t=>stamp(t).slice(5,19);
const direction=ev=>ev.side>0?'向上突破':ev.side<0?'向下突破':'任一方向';
const windowLabel=ev=>ev.kind==='focus'?hm(ev.end)+' 收盘':hm(ev.start)+' – '+hm(ev.end);
function toast(message){
 $('toast').textContent=message;$('toast').hidden=false;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,4000);
}
function showDialog(title,body){
 $('dialogTitle').textContent=title;$('dialogContent').innerHTML=body;
 if(!$('modal').open)$('modal').showModal();
}
$('dismiss').onclick=()=>$('modal').close();
$('modal').onclick=e=>{if(e.target===$('modal'))$('modal').close()};
const pair=(a,b)=>'<div class="pair"><span>'+a+'</span><b>'+b+'</b></div>';
function inspect(a){
 const history=a.backfill?'启动时按已收盘价格推演':mode==='replay'?'历史回放':'本页监测记录';
 const text=a.kind==='focus'?'收盘前约 60 秒，价格已突破前五根高低点，幅度超过平均波幅的四分之一。收盘仍满足同向条件才记为命中。':
 a.kind==='30m'?'最近 5 根曾触及通道边缘，价格模型估计有反转机会。后续 6 根线中出现同方向的收盘突破才算命中。突破参考价随 K 线滚动。':
 '从提醒时刻起等待'+(a.kind==='1h'?'一':'两')+'小时，随后 60 分钟里出现任一方向的收盘信号即为命中。';
 showDialog(kinds[a.kind],'<p>'+history+' · '+view.source+'</p>'+pair('提醒时间',dateTime(a.t))+pair('观察方向',direction(a))+(a.level?pair('提醒时的突破位',fmt(a.level)):'')+
 pair('目标时间',windowLabel(a))+pair('结果',states[a.state])+(a.resolved?pair('结果时间',dateTime(a.resolved)):'')+'<p>'+text+'</p>');
}
function toggle(key,label,desc){
 return '<label class="opt"><span><b>'+label+'</b>'+(desc?'<small>'+desc+'</small>':'')+'</span><input data-opt="'+key+'" type="checkbox" role="switch" aria-label="'+label+'" '+(cfg[key]?'checked':'')+'></label>';
}
function bind(root){
 root.querySelectorAll('[data-opt]').forEach(el=>el.onchange=async()=>{
    const k=el.dataset.opt;
    if(k==='desktop'&&el.checked){
        if(!('Notification' in window)||await Notification.requestPermission()!=='granted'){
            toast('浏览器尚未允许桌面通知');el.checked=false;
        }
    }
    if(k==='sound'&&el.checked)await chime();
    cfg[k]=el.checked;save();quick();
 });
}
function quick(){
 $('quick').innerHTML=toggle('trade','入场与平仓','入场窗口、接近退出及到价提醒')+toggle('focus','收盘前 1 分钟','接近收盘，检查突破是否成立')+toggle('30m','30 分钟内','留意同方向的突破机会')+toggle('1h','提前 1 小时','提醒准备看盘')+toggle('2h','提前 2 小时','提前安排时间');
 bind($('quick'));
 $('belltext').textContent=(cfg.sound?'声音已开':'声音已关')+' · '+(cfg.desktop?'桌面通知已开':'桌面通知已关');
}
async function chime(){
 try{
    audioCtx??=new AudioContext();
    await audioCtx.resume();
    for(const [d,freq] of [[0,660],[.16,880]]){
        const osc=audioCtx.createOscillator(),gain=audioCtx.createGain(),t=audioCtx.currentTime+d;
        osc.frequency.value=freq;gain.gain.setValueAtTime(.001,t);gain.gain.exponentialRampToValueAtTime(.12,t+.02);
        gain.gain.exponentialRampToValueAtTime(.001,t+.33);osc.connect(gain).connect(audioCtx.destination);
        osc.start(t);osc.stop(t+.35);
    }
 }catch{toast('请检查浏览器的声音权限')}
}
document.addEventListener('pointerdown',()=>{if(cfg.sound&&(!audioCtx||audioCtx.state!=='running')){
 audioCtx??=new AudioContext();audioCtx.resume();
}},{passive:true});
$('testing').onclick=()=>{chime();toast('试听黄金预警提示音')};
$('prefs').onclick=$('more').onclick=()=>{
 showDialog('预警设置',toggle('sound','提示音','点击试听可确认浏览器能否播放')+
 toggle('desktop','浏览器桌面通知','需允许该网站发送通知')+
 '<p>设置只在当前浏览器生效。需要打开本页并允许通知。历史回放里的信号不会触发实时提醒。</p><button id="sample" class="wide">测试浏览器提醒</button>');
 bind($('dialogContent'));
 $('sample').onclick=()=>{if(cfg.sound)chime();desktop('提醒测试','看板已开启，这是一条测试消息。');$('modal').close();toast('浏览器测试已触发')};
};
$('modal').addEventListener('close',()=>$('dialogContent').replaceChildren());
function desktop(title,body){
 if(cfg.desktop&&'Notification' in window&&Notification.permission==='granted'){
    try{new Notification(title,{body})}catch{toast('当前浏览器不支持桌面通知')}
 }
}
function notify(s){
 if(s.status!=='open'||!online)return;
 for(const a of s.alerts){
    if(a.backfill||!cfg[a.kind]||a.state!=='pending'||!a.observed||a.observed<opened-2||s.now-a.t>25)continue;
    const key='sent-'+cfg.feed+'-'+a.kind+'-'+a.side;
    if(Number(localStorage.getItem(key)||0)>=a.t)continue;
    localStorage.setItem(key,String(a.t));
    const body=(mode==='replay'?'实时行情 · ':'')+direction(a)+' · '+windowLabel(a)+'（北京）';
    if(cfg.sound)chime();
    desktop('黄金预警 · '+kinds[a.kind],body);
    toast(kinds[a.kind]+' · '+body);
 }
}
$('feed').onclick=()=>{
 if(mode==='public'){
    showDialog('实时行情来源','<b>Biquote · ScoreCM · XAUUSD</b><p>图表使用买卖报价的中间价，开市时约每 2.5 秒查询一次。预测基于同一来源的 5 分钟行情。</p><a href="https://biquote.io/" target="_blank" rel="noopener noreferrer">查看行情来源</a>');
 }else{
    showDialog('行情来源','<b>Exness · XAUUSDm</b><p>行情核对及历史回放使用官方逐笔卖出价。档案分批发布，页面显示最近一笔的北京时间。</p><a href="https://get.exness.help/hc/en-us/articles/360021547851-Tick-history" target="_blank" rel="noopener noreferrer">查看官方数据说明</a>');
 }
};
$('rules').onclick=$('info').onclick=()=>{
 showDialog('看懂黄金预警','<b>看方向，也看时间</b><p>先看 30 分钟内的方向提示，再看收盘确认。1、2 小时提醒只预测届时是否值得看盘。时间均按北京时间显示。</p>'+
 '<b>通道和信号</b><p>色块按本站 5 分钟规则绘制。通道取 56 根加权均价上下各 2.5 倍平均真实波幅。若前 5 根曾碰下轨，本根收盘站上前 5 根最高价，记为上破。下破反向。相同方向确认后跳过 5 根。</p>'+
 '<b>30 分钟提醒</b><p>用历史黄金走势训练的价格模型，每 5 分钟评分一次。同向至少间隔 30 分钟。为适配单一行情源，此版采用价格模型，命中表现以当前版本记录为准。</p>'+
 '<b>如何核验</b><p>预警记录只统计已到期或已命中的监测记录。标为“回算”的记录来自页面打开前的行情，不计入实时成绩。历史回放使用 Exness 报价。信号命中仅表示突破条件成立，盈亏另计。</p>'+
 '<b>数据状态</b><p>报价超过 10 秒、网络断开或 K 线未预热时暂停提醒。收盘前提醒需有该时点前 5 秒内的报价。休市后等待下一次更新。</p>'+
 '<button class="wide" id="reference">查看本版 历史表现</button>');
 $('reference').onclick=showReference;
};
async function showReference(){
 try{
    const stats=await GoldCloud.stats();
    const cells=Object.entries(kinds).map(([k,name])=>{
       const t=stats[k];
       return pair(name,t.hit+' / '+t.total+' · '+(t.hit*100/t.total).toFixed(1)+'%');
    }).join('');
    showDialog('本版历史表现','<p>Exness 黄金报价 · 2026/09/16 至 12/08<br>60 个交易日，以下为命中次数 / 提醒次数。</p>'+cells+
       '<p>收盘前提醒看收盘时信号是否保留。30 分钟内看是否出现同向信号。1、2 小时提醒只看目标时段内是否出现任一方向信号。</p>'+
       '<p>97.3% 反映信号保留率，覆盖了当期 402 个信号中的 178 个。历史报价与实时行情源可能不同，未测算交易收益。</p>');
 }catch{toast('历史结果暂时无法读取')}
}
function renderRows(){
 if(!view)return;
 const full=tab==='log', arr=view.alerts.filter(a=>(!$('filterKind').value||a.kind===$('filterKind').value)&&(!$('filterState').value||a.state===$('filterState').value));
 const len=full?14:5;
 const pages=Math.max(1,Math.ceil(arr.length/len));pageIndex=Math.min(pageIndex,pages-1);
 const list=arr.slice(pageIndex*len,(pageIndex+1)*len);
 $('empty').hidden=!!list.length;
 $('tbody').innerHTML=list.map(a=>'<tr tabindex="0"><td>'+dateTime(a.t).slice(0,11)+(a.backfill?'<span class="tag">回算</span>':'')+'</td><td>'+kinds[a.kind]+'</td><td><span class="dir '+(a.side>0?'up':a.side<0?'down':'')+'">'+(a.side?icon(a.side>0?'rise':'fall',15):'')+direction(a)+'</span></td><td>'+fmt(a.level)+'</td><td>'+windowLabel(a)+'</td><td><span class="result '+a.state+'">'+states[a.state]+'</span></td><td>'+icon('right',15)+'</td></tr>').join('');
 Array.from($('tbody').rows).forEach((row,i)=>{row.onclick=()=>inspect(list[i]);row.onkeydown=e=>{if(e.key==='Enter')inspect(list[i])}});
 $('page').textContent=arr.length+' 条 · '+(pageIndex+1)+' / '+pages;
 $('prev').disabled=pageIndex===0;$('next').disabled=pageIndex+1===pages;
 $('pager').hidden=!full||pages===1;
 $('statcards').innerHTML=Object.entries(kinds).map(([k,name])=>{
    const q=view.stats[k];
    return '<div class="metric card"><span>'+name+' · 命中率</span><b>'+(q.total?(q.hit*100/q.total).toFixed(1)+'%':'—')+'</b><span>命中 '+q.hit+' / 已核验 '+q.total+'</span></div>';
 }).join('');
 $('lognote').textContent=mode==='replay'?'历史回放 · 统计到 '+dateTime(view.now):view.source+' · 只统计此页面打开期间的已核验提醒';
}
const signalGuide=[
 ['等待突破','暂时没有方向预警，等价格接近通道边缘。'],
 ['靠近上轨','金价高于上轨，留意回落。做空还未确认。'],
 ['靠近下轨','金价低于下轨，留意反弹。做多还未确认。'],
 ['准备看盘','提前 1 或 2 小时提醒，方向未定。'],
 ['向上突破观察','留意做多。收盘确认上破后，图上会出现红色 ↑ 色块。'],
 ['向下突破观察','留意做空。收盘确认下破后，图上会出现绿色 ↓ 色块。'],
 ['最近确认','显示上一次突破的时间和方向，只供回看。']
];
$('signalHelp').onclick=()=>{
 const current=$('mainState').dataset.guide;
 const latest=view?.bars.at(-1),last=view?.signals?.at(-1);
 let details='';
 if((view?.status==='open'||view?.status==='replay')&&Number.isFinite(view.price)&&latest?.upper>latest?.lower){
    const loc=(view.price-latest.lower)/(latest.upper-latest.lower);
    const label=loc<0?'低于下轨':loc>1?'高于上轨':'通道内 '+Math.round(100*loc)+'%';
    const left=Math.min(100,Math.max(0,loc*100));
    details='<div class="labels"><span>下轨</span><span>'+label+'</span><span>上轨</span></div>'+
      '<div class="track"><div id="pointer" style="left:'+left+'%"></div></div>';
 }
 if(last)details+=pair('最近确认',dateTime(last[0]).slice(0,11)+(last[1]===1?' · 上破':' · 下破'));
 const rows=signalGuide.map(([title,desc])=>'<div'+(title===current?' class="isCurrent"':'')+'><dt>'+title+'</dt><dd>'+desc+'</dd></div>').join('');
 showDialog('预警状态说明','<div class="signalGuide">'+
   '<h3>什么时间考虑入场？</h3><p>先等 5 分钟突破。之后最多看两根 1 分钟线，回调碰到观察价，再等多头收涨或空头收跌。碰回原区间、报价缺失或错过 15 秒窗口就跳过。回调距离取此前 14 根平均真实波幅的四分之一和突破幅度一半中的较小值。</p>'+
   '<h3>盈利占比怎么算？</h3><p>用 Exness 历史双边报价统计独立机会，按多空、平均真实波幅是否达到 2 美元和确认分钟分组。每组至少 60 笔、盈利过半且平均净收益为正，当前预测没有反向，点差和偏离各不超过止损距离的 10%，才提示可考虑入场。历史占比不能保证这笔盈利。</p>'+
   '<h3>什么时候准备平仓？</h3><p>第一次收到合格报价即固定信号价，多头按买价入、卖价出，空头相反。止盈止损等距，按波动和点差估算。距目标或止损还剩 15% 以内、或距离 60 分钟上限不足 3 分钟时提醒。参考跟踪以页面收到的 ScoreCM 报价为准，实际订单请在交易终端核对。关页、断网或休眠可能漏过触价。</p>'+
   details+'<dl>'+rows+'</dl>'+
   '<h3>怎样才算确认？</h3><p>看前 5 根已收盘的 5 分钟 K 线。<br>上破　曾碰下轨，本根收盘高于前 5 根最高价。<br>下破　曾碰上轨，本根收盘低于前 5 根最低价。<br>同方向确认后跳过 5 根。</p>'+
   '<h3>预警记录</h3><p>金色三角表示方向待确认。观察期内满足预警条件记为「已命中」，到期未满足记为「未命中」。行情缺失时可能显示「数据不足」。命中不代表交易盈利。</p>'+
   '<h3>行情状态</h3><p>「实时」按最新报价监测，「历史回放」只展示过去的行情。「正在连接」「等待接入」表示还没有报价，「预热中」表示正在补齐 K 线。休市、报价延迟或连接中断时，页面暂停更新信号。</p></div>');
};
function renderSignal(s){
 const latest=s.bars[s.bars.length-1], live=s.status==='open'||s.status==='replay';
 const active=live?s.alerts.filter(x=>x.state==='pending'&&s.now<x.end+1):[];
 const recent=active.find(a=>a.kind==='focus'||a.kind==='30m');
 let title='先不下单',text='暂无明确方向，等下一条提醒。',guide='等待突破';
 if(!live){
    const status=online?s.status:'offline';
    title=status==='offline'?'连接中断':statusText[status];
    guide=title;
    text=({
       closed:'开市后自动恢复提醒。',
       waiting:'请检查行情源是否已连接。',
       warming:'正在补齐行情，稍等片刻。',
       stale:'报价已过期，请等行情恢复。',
       offline:'行情暂不可用，请检查网络。'
    })[status]||'请等行情恢复。';
 }else if(recent){
    const up=recent.side>0,side=up?'做多':'做空';
    guide=direction(recent)+'观察';
    if(recent.kind==='focus'){
       title='等收盘';
       text=Number.isFinite(recent.level)
          ?side+'待确认，看收盘价是否'+(up?'高于':'低于')+' '+fmt(recent.level)+'。'
          :side+'还未确认，先不下单。';
    }else{
       title='准备看盘';
       text='留意'+side+'机会，先不下单。';
    }
 }else if(Number.isFinite(latest?.upper)&&s.price>latest.upper){
    guide='靠近上轨';text='已触及上轨，做空还未确认。';
 }else if(Number.isFinite(latest?.lower)&&s.price<latest.lower){
    guide='靠近下轨';text='已触及下轨，做多还未确认。';
 }else if(active.length){
    title=guide='准备看盘';text='到下方时段再看，方向还未确定。';
 }
 $('mainState').textContent=title;
 $('mainState').dataset.guide=guide;
 $('explain').textContent=text;
 const list=$('active');
 list.hidden=!active.length;
 list.innerHTML=active.slice(0,3).map(a=>'<button><span>'+kinds[a.kind]+'</span><b>'+windowLabel(a)+'</b></button>').join('');
 Array.from(list.children).forEach((b,i)=>{b.onclick=()=>inspect(active[i])});
}
const rangeButtons=Array.from(document.querySelectorAll('[data-len]'));
function markChartRange(){
 const preset=chart.span===chart.count;
 rangeButtons.forEach((button,i)=>{
    const selected=preset&&i===rangeIndex;
    button.classList.toggle('active',selected);
    if(button.getAttribute('aria-pressed')!==String(selected))button.setAttribute('aria-pressed',String(selected));
 });
}
chart.onViewport=viewport=>{
 markChartRange();
 const box=$('chartWindow');
 box.hidden=!viewport;
 const scale=$('chartScale');
 scale.hidden=!viewport?.channelExtendsScale;
 const scaleLabel=chart.fitChannel?'放大蜡烛':'看完整通道';
 if(scale.textContent!==scaleLabel)scale.textContent=scaleLabel;
 const last=viewport?.last;
 for(const k of ['upper','mid','lower']){
    const value=fmt(last?.[k],2);
    if($(k).textContent!==value)$(k).textContent=value;
 }
 $('countdown').hidden=!!viewport?.historical;
 if(!viewport)return;
 const left=dateTime(viewport.start).slice(0,11);
 const right=dateTime(viewport.end).slice(0,11);
 const range=left+'–'+(left.slice(0,5)===right.slice(0,5)?hm(viewport.end):right);
 const text=(viewport.historical?'查看历史':'图中 K 线')+' · 北京 '+range+
   (viewport.historical&&Number.isFinite(last?.upper)?' · 下方轨值取图中最后一根':'');
 if($('visibleTime').textContent!==text)$('visibleTime').textContent=text;
 const empty=viewport.visibleZoneCount===0;
 $('zoneStatus').hidden=!empty;
 $('zoneStatus').textContent=previewSelected?'本段暂无候选色块':'本段暂无历史色块';
 $('lastZone').hidden=!empty||!Number.isFinite(viewport.latestZoneTime);
 if(!$('lastZone').hidden)$('lastZone').title='定位到北京 '+dateTime(viewport.latestZoneTime).slice(0,11)+' 的 5 分钟色块';
 box.classList.toggle('panned',viewport.historical);
 $('followQuote').hidden=!viewport.historical;
 $('followQuote').textContent=mode==='replay'?'回到回放时刻':view?.status==='archive'?'回到档案末尾':'回到最新';
};
$('followQuote').onclick=()=>chart.followLatest();
$('chartScale').onclick=()=>{chart.fitChannel=!chart.fitChannel;chart.draw();};
$('lastZone').onclick=()=>{
 if(chart.focusLatestZone()||chartSeconds!==60)return;
 document.querySelector('[data-seconds="300"]').click();
 chart.focusLatestZone();
};
function linkedPreviewPeriod(){
 if(location.hash==='#mt4-preview-1m')return 60;
 if(location.hash==='#mt4-preview')return 300;
 return null;
}
let previewSelected=linkedPreviewPeriod()!==null;
let previewInput=null, previewResult=null;

function previewFor(s){
 if(previewInput===s&&previewResult)return previewResult;
 const replay=mode==='replay';
 const asOf=replay?s.now:s.time;
 if(!Number.isFinite(asOf)||!s.bars.length)return {bars:[],signals:[]};
 const last=s.bars.at(-1);
 const forming=!replay&&last.t<=asOf&&asOf<last.t+300?{...last,observedAt:asOf}:undefined;
 const result=GoldMt4Preview.compute(s.bars,asOf,forming);
 previewInput=s;previewResult=result;
 return result;
}

function minuteChartBars(replay, showBands, preview){
 // 回放多取 120 根预热数据，让最左侧可见分钟也能使用更早的行情。
 const rows=view.referenceMinutes?view.referenceMinutes.slice(showBands?-421:-301):
   replay?currentReplayMinutes(view.now,showBands?421:301):liveMinutes;
 if(!showBands||!rows.length)return rows;
 if(!preview)return GoldMinuteData.withBands(rows).slice(-301);
 const asOf=replay?view.now:view.time;
 if(!Number.isFinite(asOf))return [];
 const latest=rows.at(-1);
 const forming=!replay&&latest.t<=asOf&&asOf<latest.t+60?{...latest,observedAt:asOf}:undefined;
 return GoldMt4Preview.compute(rows,asOf,forming,60).bars.slice(-301);
}

function drawChart(){
 const minute=chartSeconds===60;
 const preview=previewSelected;
 const asOf=mode==='replay'?view?.now:view?.time;
 const showBands=preview||cfg.bands;
 const ranges=minute?minuteRanges:fiveMinuteRanges;
 rangeButtons.forEach((b,i)=>{
    b.textContent=ranges[i][0];
 });
 document.querySelectorAll('[data-seconds]').forEach(b=>{
    b.setAttribute('aria-pressed',String(Number(b.dataset.seconds)===chartSeconds));
    b.disabled=mode==='mt4'&&b.dataset.seconds==='60';
    if(b.dataset.seconds==='60')b.title=b.disabled?'当前 MT4 接入只提供 5 分钟 K 线':'每根 K 线代表 1 分钟';
 });
 $('bands').hidden=preview;
 $('mt4Preview').setAttribute('aria-pressed',String(preview));
 $('mt4Note').hidden=!preview;
 if(preview)$('mt4Note').textContent=minute?
   '分钟红蓝轨沿用 5 分钟拟合参数，最近约 64 根分钟线可能回算。色块来自已收盘的 5 分钟候选突破。':
   '红蓝轨为截图拟合，最近约 64 根可能回算。色块按前 5 根突破估算，可能提前出现。仅供图形对照。';
 $('chartLevels').classList.toggle('previewView',preview);
 $('chartLevels').classList.toggle('withBands',!!showBands);
 $('bands').setAttribute('aria-pressed',String(cfg.bands));
 $('chartLevels').classList.toggle('minuteView',minute);
 $('minuteNote').hidden=!minute;
 $('chart').setAttribute('aria-label',minute?(preview?'黄金一分钟 MT4 拟合对照图':'黄金一分钟蜡烛图'):preview?'黄金五分钟 MT4 拟合对照图':'黄金五分钟蜡烛图');
 if(!view)return;
 if(!minute){
    if(mode==='replay')showReplayQuote(view.bars,view.price,view.time,300);
    if(preview){
       const fitted=previewFor(view);
       chart.setData(fitted.bars,[],count,{showBands:true,signals:fitted.signals,asOf,periodSeconds:300,preview:true,reference:view.status==='archive'});
    }else{
       chart.setData(view.bars,view.alerts,count,{showBands:cfg.bands,signals:view.signals,asOf,periodSeconds:300,reference:view.status==='archive'});
    }
    $('blank').hidden=!!view.bars.length;
    if(!view.bars.length)$('blank').textContent='等待最新 5 分钟行情…';
    return;
 }
 if(mode==='public'&&tab!=='log')liveMinutes=GoldMinuteData.applyQuote(liveMinutes,view);
 const bars=minuteChartBars(mode==='replay',showBands,preview);
 const last=bars.at(-1);
 if(mode==='replay'){
    showReplayQuote(bars,last?.c,last?.t+60,60);
    $('play').disabled=!replayMinuteFile;
    $('step').disabled=!nextReplayTime(view);
 }
 const span=ranges[rangeIndex][1];
 const num=span||(last?1+Math.round((last.t-bars[0].t)/60):60);
 const fiveMinuteSignals=preview?previewFor(view).signals:view.signals;
 chart.setData(bars,[],num||60,{showBands:!!showBands,periodSeconds:60,fitAll:span===0,preview,
   zoneBars:view.bars,signals:fiveMinuteSignals,asOf,reference:view.status==='archive'});
 $('blank').hidden=!!last;
 if(!last)$('blank').textContent=minuteProblem||'正在读取 1 分钟行情…';
 if(view.status==='archive'){
    $('minuteNote').textContent='Exness 卖出价 · 已收盘分钟线';
    return;
 }
 const note=showBands&&last&&!Number.isFinite(last.upper)?
   '轨道预热中（需要 '+(preview?121:101)+' 根分钟线） · 预警按 5 分钟确认':'预警按 5 分钟确认';
 if(!last){$('minuteNote').textContent=note;return;}
 const quoteBucket=Math.floor(view.time/60)*60;
 if(mode==='public'&&last.sampledOnly){
    $('minuteNote').textContent='当前分钟按已收到的报价绘制，等待完整 K 线 · '+note;
 }else if(minuteProblem||mode!=='replay'&&last.t<quoteBucket){
    $('minuteNote').textContent='分钟线更新延迟 · 最近一根 '+hm(last.t)+' · '+note;
 }else{
    $('minuteNote').textContent=(mode==='replay'?'已收盘分钟线 · ':'1 分钟行情 · ')+note;
 }
}

function showReplayQuote(bars,price,time,period){
 const reference=bars.find(b=>b.t===bars.at(-1)?.t-3600)?.c;
 const diff=price-reference;
 $('price').textContent=fmt(price);
 $('delta').textContent=reference?(diff>=0?'+':'')+diff.toFixed(2)+'  ('+(diff>=0?'+':'')+(100*diff/reference).toFixed(2)+'%) · 近 1 小时':'';
 $('delta').className=reference?(diff>=0?'up':'down'):'';
 $('stamp').textContent=Number.isFinite(time)?'北京 '+dateTime(time):'';
 $('quotedetail').textContent=period===60?'1 分钟收盘卖出价 · 美元 / 盎司':'历史卖出报价 · 美元 / 盎司';
}

const fiveMinuteRanges=[['3小时',36],['6小时',72],['12小时',144],['全部',288]];
const minuteRanges=[['30分钟',30],['1小时',60],['3小时',180],['全部',0]];
let chartSeconds=mode==='mt4'?300:linkedPreviewPeriod()??300,rangeIndex=1,minuteVersion=0,liveMinutes=[],minuteProblem='',minuteFlight=null;
let verifiedMinutes=[];
let replayMinuteFile=null,replayMinuteRequest=null,minuteRetryAt=0;

async function loadReplayMinutes(){
 if(replayMinuteFile)return;
 if(!replayMinuteRequest){
    replayMinuteRequest=fetch('./history-1m.json',{signal:AbortSignal.timeout(20000)})
       .then(response=>{if(!response.ok)throw Error('回放分钟线暂不可用');return response.json()})
       .then(data=>{
          if(data.scale!==1000||!Array.isArray(data.bars)||!data.bars.length)throw Error('回放分钟线格式错误');
          replayMinuteFile=data.bars;
       }).finally(()=>{replayMinuteRequest=null});
 }
 await replayMinuteRequest;
}

function replayMinuteIndex(t){
 let low=0,high=replayMinuteFile.length;
 // 文件存储开盘秒。回放只使用游标前已经完整收盘的分钟。
 while(low<high){
    const mid=(low+high)>>>1;
    if(replayMinuteFile[mid][0]+60<=t)low=mid+1;else high=mid;
 }
 return low;
}
function currentReplayMinutes(t,limit=301){
 if(!replayMinuteFile)return [];
 const end=replayMinuteIndex(t);
 return replayMinuteFile.slice(Math.max(0,end-limit),end)
   .map(([t,o,h,l,c])=>({t,o:o/1000,h:h/1000,l:l/1000,c:c/1000}));
}
function nextReplayTime(s){
 if(chartSeconds!==60)return s.next;
 if(!replayMinuteFile)return null;
 const row=replayMinuteFile[replayMinuteIndex(s.now)];
 const next=row&&row[0]+60;
 return next&&next<=s.limit?Math.min(next,s.next??next):s.next;
}

function resetMinuteView(){
 minuteVersion++;
 minuteFlight=null;
 liveMinutes=[];
 verifiedMinutes=[];
 GoldMinuteData.resetQuotes();
 minuteProblem='';
 minuteRetryAt=0;
}

function requestMinuteChart(){
 if(!view||view.status==='archive'||tab==='log'||minuteFlight||Date.now()<minuteRetryAt)return;
 const recent=view.signals?.at(-1)?.[0];
 const watch=tab==='live'&&mode==='public'&&view.status==='open'&&recent<=view.time&&view.time-recent<135;
 if(chartSeconds!==60&&!watch)return;
 const replay=mode==='replay';
 if(replay&&replayMinuteFile)return;
 if(!replay&&(!Number.isFinite(view.time)||mode!=='public'))return;
 const version=minuteVersion;
 const requested=view.time;
 const requiredClose=watch&&requested>=recent+60?recent+(requested>=recent+120?120:60):null;
 minuteFlight=(async()=>{
    try{
       const rows=replay?await loadReplayMinutes():await GoldMinuteData.load(requested,requiredClose);
       if(version!==minuteVersion)return;
       if(!replay){
          if(!rows.length)throw Error('行情源暂缺分钟线');
          // 只采信请求当时已由行情源收完的分钟，当前蜡烛的抽样报价只用于画图。
          verifiedMinutes=rows.filter(b=>b.t+60<=requested&&!b.sampledOnly&&!b.partialStart);
          liveMinutes=GoldMinuteData.applyQuote(rows,view);
       }
       minuteProblem='';
    }catch{
       if(version!==minuteVersion)return;
       minuteProblem=replay?'回放分钟线加载失败，可切回 5 分钟':'分钟线暂时无法更新，稍后自动重试';
       minuteRetryAt=Date.now()+(watch?2500:10000);
    }finally{
       if(version===minuteVersion){
          minuteFlight=null;
          if(chartSeconds===60)drawChart();
          if(tab==='live')renderTradeGuide();
       }
    }
 })();
}
function referenceLayout(){
 const ref=mode==='archive';
 $('referenceCard').hidden=!ref;
 $('signalCard').hidden=ref;
 $('nextCandleCard').hidden=tab!=='live'||mode!=='public';
 document.querySelector('.tracker').hidden=ref;
 document.querySelector('.records').hidden=ref;
 $('prefs').hidden=ref;
 $('log').textContent='预警记录';
 $('source').textContent=ref?'Exness · 官方档案':mode==='replay'?'历史回放':mode==='mt4'?'MT4 本地行情':'Biquote · ScoreCM';
}

// 只用当时能看到的完整 K 线。回测分组与方向预测分别计算。
const TradeRules=(()=>{
 const validity=15;
 const holding=3600;
 // Exness XAUUSDm 2023-01 至 2026-12-10。每组依次为盈利数、有效数、累计美元/盎司。
 // 原始分组按方向、确认前 ATR14 是否达到 2 美元、以及第几根分钟线收回。
 const history={
    long:[[[48,118,-60.670],[59,125,-4.535]],[[96,161,147.085],[88,184,4.701]]],
    short:[[[82,148,28.998],[72,151,-12.939]],[[88,182,-57.802],[74,167,-65.763]]]
 };
 function evidence(timing){
    if(!timing?.minute)return null;
    const groups=timing.side===1?history.long:history.short;
    const [wins,total,net]=groups[Number(timing.atr>=2)][timing.minute-1];
    return {wins,total,net,rate:wins/total};
 }
 function fresh(s,now){
    return s?.source==='Biquote · ScoreCM'&&s.status==='open'&&!s.waitingForBar&&
       Number.isFinite(s.time)&&s.time>0&&Math.abs(now-s.time)<=10&&
       Number.isFinite(s.bid)&&s.bid>0&&Number.isFinite(s.ask)&&s.ask>=s.bid&&
       Number.isFinite(s.price)&&s.price>0;
 }
 function observe(s,zone,closed,now){
    if(!zone||zone.time>s.time||zone.time>now)return null;
    const {side,index,close,time}=zone;
    const edge=side===1?zone.high:zone.low;
    const base={zoneTime:time,deadline:time+120,side,edge,close,trend:zone.trendAligned};
    if(now>=base.deadline+validity)return {...base,stage:'expired'};
    if(index<15||s.bars[index]?.t+300!==time||side*(close-edge)<=0)return {...base,stage:'waiting'};
    let tr=0;
    for(let i=index-14;i<index;i++){
       const bar=s.bars[i],prior=s.bars[i-1].c;
       tr+=Math.max(bar.h,prior)-Math.min(bar.l,prior);
    }
    const atr=Number((tr/14).toFixed(9));
    if(!(atr>0&&Number.isFinite(atr)))return {...base,stage:'waiting'};
    const level=close-side*Math.min(atr/4,Math.abs(close-edge)/2);
    const setup={...base,level,atr};
    const live=s.bars.at(-1);
    // 形成中的 5 分钟线可令观察失效，但绝不能代替已收盘的 1 分钟确认。
    const probe=side===1?live.l:live.h;
    if(side*(s.price-edge)<=0||live.t===time&&side*(probe-edge)<=0)return {...setup,stage:'invalid'};
    let touched=false;
    for(let n=1;n<=2;n++){
       const end=time+n*60;
       if(end>Math.min(now,s.time)){
          if(live.t===time&&side*(probe-level)<=1e-9)touched=true;
          return {...setup,stage:touched?'touched':'watch',nextClose:end};
       }
       const b=closed.find(row=>row.t===end-60);
       if(!b||b.sampledOnly||b.partialStart)return {...setup,stage:'waiting'};
       const extreme=side===1?b.l:b.h;
       if(side*(extreme-edge)<=0)return {...setup,stage:'invalid'};
       if(side*(extreme-level)<=1e-9)touched=true;
       if(touched&&side*(b.c-b.o)>0){
          const expires=end+validity;
          return {...setup,stage:now>=expires?'expired':'ready',minute:n,confirmedAt:end,confirmPrice:b.c,expires};
       }
    }
    return {...setup,stage:'expired'};
 }
 function riskDistance(timing,spread){
    const risk=Math.min(4,Math.max(0.5,timing.atr/2,3*spread));
    return Math.round(Math.round(risk*1000+1e-8)*Math.sqrt(12))/1000;
 }
 function screen(s,timing,forecast){
    const sample=evidence(timing);
    if(!sample||sample.total<60)return '同类样本不足，跳过本次。';
    if(sample.rate<=.5||sample.net<=0)return '同类历史胜率或扣点差收益偏低。';
    if(!forecast?.available||forecast.targetOpen!==timing.zoneTime)return '当前时段预测暂不可用。';
    if(forecast.side===-timing.side)return '当前五分钟预测与突破方向相反。';
    const risk=riskDistance(timing,s.ask-s.bid);
    if(s.ask-s.bid>risk*.1)return '点差超过参考止损距离的 10%。';
    if(Math.abs(s.price-timing.confirmPrice)>risk*.1)return '报价已偏离确认价，跳过本次。';
    return '';
 }
 function start(s,timing){
    const side=timing.side,entry=side===1?s.ask:s.bid;
    const distance=riskDistance(timing,s.ask-s.bid);
    return {source:s.source,symbol:s.symbol,side,entry,stop:+(entry-side*distance).toFixed(3),take:+(entry+side*distance).toFixed(3),
       start:s.time,end:s.time+holding,last:s.time,timing};
 }
 function exitState(signal,s,now){
    const quote=signal.side===1?s.bid:s.ask;
    const stopGap=(quote-signal.stop)*signal.side;
    const takeGap=(signal.take-quote)*signal.side;
    const remaining=signal.end-now;
    if(stopGap<=0)return {stage:'exit',reason:'已触及止损参考价'};
    if(takeGap<=0)return {stage:'exit',reason:'已触及止盈参考价'};
    if(remaining<=0)return {stage:'exit',reason:'已到 60 分钟时限'};
    if(remaining<=180)return {stage:'prepare',reason:'距时间上限不足 3 分钟'};
    const near=Math.abs(signal.entry-signal.stop)*.15;
    if(Math.min(stopGap,takeGap)<=near)return {stage:'prepare',reason:stopGap<takeGap?'接近止损参考价':'接近止盈参考价'};
    return {stage:'track'};
 }
 return {observe,fresh,evidence,screen,start,exitState,validity,holding};
})();

let forecastCache=null;
function renderNextCandle(s){
 if(tab!=='live'||mode!=='public')return null;
 const now=Math.floor(Date.now()/1000);
 if(!online||!TradeRules.fresh(s,now)||Math.floor(now/300)!==Math.floor(s.time/300)){
    const pause=s?.status==='closed'?'休市':'等待报价';
    $('currentForecast').textContent=$('nextDirection').textContent=pause;
    $('currentEvidence').textContent='开市后根据最新的完整 K 线更新。';
    $('nextTarget').textContent=$('nextEvidence').textContent='';
    return null;
 }
 const bucket=Math.floor(s.time/300)*300;
 if(forecastCache?.bucket!==bucket||(forecastCache.bars!==s.bars&&(!forecastCache.current.available||!forecastCache.next.available))){
    forecastCache={bucket,bars:s.bars,current:GoldNextCandle.current(s.bars,s.time,now),next:GoldNextCandle.estimate(s.bars,s.time,now)};
 }
 const {current,next}=forecastCache;
 const directionLabel=r=>!r.available?'等待数据':r.side>0?'偏涨':r.side<0?'偏跌':'方向不明';
 const interval=r=>'北京 '+hm(r.targetOpen)+'–'+hm(r.targetClose);
 $('currentForecast').textContent=directionLabel(current);
 $('nextDirection').textContent=directionLabel(next);
 $('currentEvidence').textContent=interval(current)+' · '+(current.side?
    '开盘前历史方向命中 '+current.validationHits+'/'+current.validationTotal:current.reason);
 $('nextTarget').textContent=interval(next);
 $('nextEvidence').textContent=next.available?'相似样本 '+next.neighbors+' 次，涨 '+Math.round(next.up*next.neighbors)+'、跌 '+Math.round(next.down*next.neighbors)+'。':next.reason;
 return current;
}

const guideKey='gold-reference-scorecm-v1';
let tracked=null,lastRejected=null;
function rememberGuide(signal){
 tracked=signal;
 try{
    if(signal)sessionStorage.setItem(guideKey,JSON.stringify(signal));
    else sessionStorage.removeItem(guideKey);
 }catch{}
}
function restoreGuide(){
 try{
    const now=Math.floor(Date.now()/1000);
    const rejected=JSON.parse(sessionStorage.getItem(guideKey+'-rejected'));
    if(rejected?.time<=now&&now<rejected.time+135&&typeof rejected.reason==='string')lastRejected=rejected;
    const p=JSON.parse(sessionStorage.getItem(guideKey));
    if(p&&p.source==='Biquote · ScoreCM'&&p.symbol==='XAUUSD'&&p.timing?.side===p.side&&
       Math.abs(p.side)===1&&[p.entry,p.stop,p.take,p.start,p.last,p.end,p.timing.confirmedAt].every(Number.isFinite)&&
       p.entry>0&&p.take>0&&p.stop>0&&(p.take-p.entry)*p.side>0&&(p.entry-p.stop)*p.side>0&&
       p.start<=now+10&&p.end===p.start+TradeRules.holding&&
       p.start>=p.timing.confirmedAt&&p.start<p.timing.expires&&
       p.timing.confirmedAt===p.timing.zoneTime+p.timing.minute*60&&
       p.timing.expires===p.timing.confirmedAt+TradeRules.validity&&[1,2].includes(p.timing.minute)&&
       (!p.finished||Number.isFinite(p.finished)&&now<p.finished+300&&typeof p.endReason==='string')){
       tracked=p;
    }
 }catch{}
}
restoreGuide();

function countdownText(seconds){
 const n=Math.max(0,Math.ceil(seconds));
 return pad(Math.floor(n/60))+':'+pad(n%60);
}
function guideMessage(timing,position,s,now,forecast){
 const side=(position||timing)?.side;
 const way=side===1?'多':'空';
 if(position){
    if(position.endReason)return ['exit','平仓提醒 · '+way+'头',position.endReason+'，如已跟随请核对终端。','信号已结束'];
    const exit=TradeRules.exitState(position,s,now);
    const remaining=countdownText(position.end-now);
    if(exit.stage==='prepare')return ['exit','准备平仓 · '+way+'头',exit.reason+'，请核对终端报价。',remaining];
    if(position.gap)return ['wait','核对持仓','行情曾中断，请检查是否已触及止盈止损。',remaining];
    if(!position.entryClosed&&now<position.timing.expires){
       return ['ready','可考虑做'+way,'参考入场 '+fmt(position.entry)+'，先核对交易平台报价。','窗口 '+countdownText(position.timing.expires-now)];
    }
    return ['track','停止追入 · 跟踪'+way+'头','若已跟随，留意止盈、止损和到时提醒。','余 '+remaining];
 }
 if(!timing||timing.stage==='expired'){
    const pending=s.alerts?.find(x=>x.state==='pending'&&x.kind==='focus'&&x.end>now);
    if(pending)return ['wait','暂不入场','关注'+(pending.side>0?'上破':'下破')+'，等 5 分钟收盘。','收盘 '+countdownText(pending.end-now)];
    return ['idle','暂不入场',timing?'上次机会已过，等新色块。':'等待 5 分钟收盘确认突破。',''];
 }
 if(timing.stage==='invalid')return ['idle','暂不入场','价格已回到原区间，突破失效。','已失效'];
 if(timing.stage==='waiting')return ['wait','暂不入场','等完整的分钟报价，缺线时跳过确认。','核对数据'];
 if(timing.stage==='ready'){
    const reason=lastRejected?.time===timing.zoneTime?lastRejected.reason:TradeRules.screen(s,timing,forecast);
    return ['idle','暂不入场',reason||'入场窗口已结束。','已跳过'];
 }
 const left=countdownText(timing.deadline-now);
 if(timing.stage==='touched')return ['wait','等 1 分钟收盘','回调已到位，等分钟线收'+(side===1?'涨':'跌')+'。','观察 '+left];
 return ['wait','等回调 · 看'+way+'头','报价回到 '+fmt(timing.level)+' 附近后，再等 1 分钟收盘。','观察 '+left];
}

function showGuideMessage(message){
 const [tone,title,detail,clock]=message;
 $('signalCard').dataset.tone=$('tradeStrip').dataset.tone=tone;
 $('mainState').textContent=$('stripAction').textContent=title;
 $('mainState').dataset.guide=title;
 $('explain').textContent=$('stripTip').textContent=detail;
 $('stripClock').textContent=clock;
 $('signalCountdown').hidden=!clock;
 $('signalCountdown').textContent=clock;
}
function guideAlert(signal,title,detail){
 const event=signal.finished?'exit':title.startsWith('准备平仓')?'prepare':'entry';
 if(signal.notified===event||!cfg.trade)return;
 signal.notified=event;
 rememberGuide(signal);
 if(cfg.sound)chime();
 desktop('黄金 · '+title,detail);
 toast(title+' · '+detail);
}
function showGuideNumbers(s,timing,position,active){
 const z=position?.timing||timing;
 const dir=z?.side===1?'上破':'下破';
 $('checkStamp').textContent='ScoreCM · '+(Number.isFinite(s?.time)?'北京 '+dateTime(s.time):'等待报价');
 $('zoneValue').dataset.side=z?.side||'';
 $('zoneValue').textContent=z?hm(z.zoneTime)+' '+dir+(z.trend?' · 顺势':''):'等待色块';
 $('pullValue').textContent=z?.stage==='expired'?'已过期':z?.stage==='invalid'?'已失效':fmt(z?.level);
 $('turnValue').textContent=z?.confirmedAt?hm(z.confirmedAt)+' 已确认':z?.stage==='touched'?'等收盘':z?.stage==='waiting'?'待补齐':'—';
 $('zoneStep').className=z?'doneStep':'';
 $('pullStep').className=position||z?.confirmedAt?'doneStep':z?.stage==='watch'||z?.stage==='touched'?'activeStep':'';
 $('turnStep').className=z?.confirmedAt?'doneStep':z?.stage==='touched'?'activeStep':'';
 $('guidePrices').hidden=!position;
 $('trackedMove').hidden=true;
 if(position){
    $('guideEntryLabel').textContent=hm(position.start)+(position.side>0?' 多头':' 空头')+'参考价';
    $('guideEntry').textContent=fmt(position.entry);
    $('guideStop').textContent=fmt(position.stop);
    $('guideTake').textContent=fmt(position.take);
    $('guideExitLabel').textContent=position.endReason?'结束时报价':position.side>0?'可平仓 · 卖价':'可平仓 · 买价';
    const mark=position.endReason?position.exit:active?(position.side>0?s.bid:s.ask):null;
    $('guideExit').textContent=fmt(mark);
    if(Number.isFinite(mark)){
       const move=(mark-position.entry)*position.side;
       const signed=(v,d)=>(v>0?'+':'')+fmt(v,d);
       $('trackedMove').hidden=false;
       $('trackedMove').textContent='信号价差 '+signed(move,3)+' 美元/盎司（'+signed(move/position.entry*100,3)+'%） · 截止 '+hm(position.end)+' 北京时间';
    }
 }
 const sample=TradeRules.evidence(z);
 $('signalOdds').hidden=!sample;
 $('signalOdds').textContent=sample?'同类历史盈利 '+fmt(sample.rate*100,1)+'% · '+sample.wins+'/'+sample.total+'（Exness）':'';
 $('sampleLabel').textContent=sample?'同类历史盈利占比':'全部回调样本盈利占比';
 $('sampleRate').textContent=sample?fmt(sample.rate*100,1)+'%':'49.1%';
 $('sampleDetail').textContent=sample?
    sample.wins+' / '+sample.total+' 笔盈利 · 每盎司平均 '+(sample.net>=0?'+':'')+fmt(sample.net/sample.total,2)+' 美元':
    '607 / 1,236 笔盈利 · 当前暂无匹配信号';
 $('guideNote').textContent='Exness 历史回测（2023 至 2026-12-10），已计点差。当前信号按 ScoreCM 跟踪，实际成交以交易平台为准。';
}

function updateTracked(s,now,fresh){
 if(!tracked||tracked.finished)return;
 const plan=tracked;
 if(!fresh||s.time-plan.last>10||s.time<plan.last){
    plan.gap=true;
    plan.entryClosed=true;
 }
 if(fresh){
    plan.last=Math.max(plan.last,s.time);
    const limit=Math.abs(plan.entry-plan.stop)*.1;
    const current=s.bars.at(-1);
    const extreme=plan.side===1?current?.l:current?.h;
    if(now>=plan.timing.expires||s.ask-s.bid>limit||Math.abs(s.price-plan.timing.confirmPrice)>limit||
       plan.side*(s.price-plan.timing.edge)<=0||
       (current?.t===plan.timing.zoneTime&&plan.side*(extreme-plan.timing.edge)<=0))plan.entryClosed=true;
 }
 const exit=fresh?TradeRules.exitState(plan,s,now):null;
 if(now>=plan.end||exit?.stage==='exit'){
    plan.finished=now;
    plan.endReason=now>=plan.end?'已到 60 分钟时限':exit.reason;
    if(fresh&&now-plan.end<10)plan.exit=plan.side>0?s.bid:s.ask;
 }
 rememberGuide(plan);
}

function renderTradeGuide(){
 const visible=tab==='live'&&mode==='public';
 $('orderCheck').hidden=$('tradeStrip').hidden=!visible;
 $('signalTitle').textContent=visible?'交易提示':'当前预警';
 const s=view,now=Math.floor(Date.now()/1000);
 const fresh=mode==='public'&&online&&TradeRules.fresh(s,now);
 if(tracked?.finished&&now>=tracked.finished+300)rememberGuide(null);
 if(!visible){
    $('signalOdds').hidden=true;
    if(tracked&&!tracked.finished&&mode==='public'){
       updateTracked(s,now,fresh);
       if(fresh){
          const m=guideMessage(null,tracked,s,now,null);
          if(m[0]==='exit')guideAlert(tracked,m[1],m[2]);
       }
    }
    $('signalCountdown').hidden=true;
    $('signalCard').dataset.tone='';
    chart.setGuides(null,null);
    return;
 }
 const current=renderNextCandle(s);
 if(s||(tracked&&now>=tracked.end))updateTracked(s,now,fresh);
 if(!fresh){
    const closed=s?.status==='closed';
    const state=closed?'已休市':!s?'正在连接':s.waitingForBar?'同步行情中':'报价中断';
    if(tracked?.finished){
       showGuideMessage(['exit','平仓提醒',tracked.endReason+'，请在交易终端核对。','信号已结束']);
       guideAlert(tracked,'平仓提醒',tracked.endReason);
    }else if(tracked){
       const left=tracked.end-now;
       const title=left<=180?'准备平仓':'核对持仓';
       showGuideMessage(['exit',title,state+'，请在终端直接核对价格。',countdownText(left)]);
       if(left<=180)guideAlert(tracked,title,state+'，请在终端核对。');
    }else showGuideMessage(['idle','暂不入场',state+'，等新报价。','']);
    showGuideNumbers(s,null,tracked,false);
    chart.setGuides(null,null);
    return;
 }
 const zones=chart.preview?GoldChart.zonesAt(s.bars,s.signals||[],s.time):chart.zones;
 const zone=zones.at(-1);
 const timing=TradeRules.observe(s,zone,verifiedMinutes,now);
 if(tracked?.finished&&zone?.time>tracked.finished)rememberGuide(null);
 if(!tracked&&timing?.stage==='ready'&&lastRejected?.time!==timing.zoneTime){
    const reason=TradeRules.screen(s,timing,current);
    if(reason){
       lastRejected={time:timing.zoneTime,reason};
       try{sessionStorage.setItem(guideKey+'-rejected',JSON.stringify(lastRejected));}catch{}
    }
    else rememberGuide(TradeRules.start(s,timing));
 }
 const visiblePosition=tracked&&!tracked.finished?tracked:null;
 let mark=timing?.stage==='ready'?null:timing;
 if(tracked)mark=visiblePosition&&!tracked.entryClosed?tracked.timing:null;
 chart.setGuides(mark,visiblePosition,s.time);
 const message=guideMessage(timing,tracked,s,now,current);
 showGuideMessage(message);
 showGuideNumbers(s,timing,tracked,true);
 if(tracked&&(message[0]==='ready'||message[0]==='exit'))guideAlert(tracked,message[1],message[2]);
}

$('compareOpen').onclick=()=>{
 const archive=view?.referenceData;
 if(!archive){toast('请等档案加载完成');return}
 showDialog('逐根核对 MT4 行情','<p>选择 MT4 历史中心导出的 CSV，或之前的 GoldCalibration 文件。文件只在当前浏览器内读取。</p>'+
   '<div class="refFields"><label>文件周期<select id="refPeriod"><option value="300">5 分钟</option><option value="60">1 分钟</option></select></label>'+
   '<label>服务器 UTC 时差（分钟）<input id="refOffset" type="number" min="-720" max="840" step="1" placeholder="GMT+0 填 0"></label></div>'+
   '<input id="refFile" type="file" accept=".csv,.txt"><label><input type="checkbox" id="refSymbol"> 文件来自我的 Exness XAUUSDm 图表</label>'+
   '<p>按 UTC 开盘时刻核对已收盘 K 线，价格精确到 0.001 美元。带有 UTC 时间的校准文件可留空时差。</p>'+
   '<button class="primary" id="runCompare">开始核对</button><div id="refReport" role="status"></div>');
 $('refPeriod').value=String(chartSeconds);
 const output=$('refReport'),run=$('runCompare');
 run.onclick=async()=>{
    const f=$('refFile').files[0],offset=$('refOffset').value.trim();
    if(!f||!$('refSymbol').checked){output.textContent='请先选择 CSV，并确认文件品种。';return}
    if(f.size>64*1024*1024){output.textContent='请选择小于 64 MB 的文件，或缩短导出区间。';return}
    const opts={periodSeconds:Number($('refPeriod').value),offsetMinutes:offset===''?null:Number(offset),symbol:'XAUUSDm'};
    run.disabled=true;
    try{
       const bytes=new Uint8Array(await f.arrayBuffer());
       const enc=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
       const result=GoldReconcile.compare(new TextDecoder(enc).decode(bytes),archive,opts);
       if(!result.ok){output.textContent=result.error;return}
       const range=dateTime(result.rangeStart).slice(0,11)+' – '+dateTime(result.rangeEnd).slice(0,11)+'（北京）';
       const summary=range+'，'+(opts.periodSeconds/60)+' 分钟。两边共有 '+result.overlap+' 根，四价相同 '+result.exact+' 根。';
       const mismatch=result.firstMismatch;
       const first=mismatch?'\n首个差异 '+dateTime(mismatch.t).slice(0,11)+'，'+({ohlcMismatch:'价格不同',actualOnly:'仅终端有',referenceOnly:'仅档案有'}[mismatch.type]||'数据不同')+'。':'';
       output.textContent=summary+'\n四价不同 '+result.ohlcMismatch+' 根，仅终端有 '+result.actualOnly+' 根，仅档案有 '+result.referenceOnly+
          ' 根。\n最大收盘价差 '+fmt(result.closeAbsMax)+' 美元。'+first+(result.excludedTrailing?'\n历史中心文件最后一根可能仍在形成，已排除。':'');
       $('compareSummary').textContent='上次文件核对 · '+summary+' 区间内仅一方有 '+(result.actualOnly+result.referenceOnly)+' 根。';
    }catch{output.textContent='文件读取失败，请检查导出格式。'}
    finally{run.disabled=false}
 };
};
function draw(s){
 const replay=mode==='replay';
 const archive=s.status==='archive';
 $('source').textContent=replay?'历史回放':s.source;
 document.querySelector('.dot').className='dot '+s.status;
 $('price').textContent=fmt(s.price);
 $('symbol').textContent=s.symbol;
 $('status').className='pill '+s.status;$('status').textContent=statusText[s.status];
 const bars=s.bars, last=bars[bars.length-1];
 $('blank').hidden=bars.length>0;
 $('blank').textContent='正在获取最新行情…';
 const ref=last&&bars.find(b=>b.t===last.t-3600)?.c;
 const delta=s.price-ref;
 $('delta').textContent=ref?(delta>=0?'+':'')+delta.toFixed(2)+'  ('+(delta>=0?'+':'')+(delta/ref*100).toFixed(2)+'%) · 近 1 小时':'';
 $('delta').className=ref?(delta>=0?'up':'down'):'';
 $('quotedetail').textContent=replay?'历史卖出报价 · 美元 / 盎司':s.bid?(archive||mode==='mt4'?'卖出价图':'中间价图')+' · 卖出 '+fmt(s.bid)+'　买入 '+fmt(s.ask)+'　点差 '+fmt(s.ask-s.bid):'美元 / 盎司';
 $('stamp').textContent=s.time?(archive?'档案最后一笔':replay?'回放报价':'最新报价')+' · 北京 '+dateTime(s.time):'';
 let problem=archive&&s.refreshIssue?'官方档案暂未更新，当前显示上次取得的数据。':s.error||'';
 if(s.status==='stale')problem='报价过期，已暂停新提醒，等待行情恢复。';
 if(s.waitingForBar)problem='已收到新时段报价，正在同步对应的 5 分钟 K 线和预警。';
 if(s.status==='waiting'&&!problem)problem='正在连接黄金行情。也可以打开历史回放查看已记录信号。';
 if(s.status==='warming')problem='正在补齐连续 K 线，预热完成后自动恢复。';
 $('warning').textContent=problem;$('warning').hidden=!problem;
 $('foot').textContent=s.source+' · '+(archive?'按 UTC 分桶，图表显示北京时间 · 终端一致性按导入区间核验':replay?'按历史时间逐步呈现':'历史预警标为回算 · 信号跟踪只在页面运行期间更新');
 if(replay){
    const opts=Object.entries(s.days);
    if(!$('day').options.length)$('day').innerHTML=opts.reverse().map(([k])=>'<option>'+k+'</option>').join('');
    const day=Object.keys(s.days).find(k=>s.days[k][0]<=s.now&&s.now<=s.days[k][1]);
    if(day)$('day').value=day;
    $('scrub').min=s.days[$('day').value][0];$('scrub').max=s.days[$('day').value][1];$('scrub').value=s.now;
    $('replayclock').textContent='北京 '+dateTime(s.now).slice(0,11);
    $('step').disabled=!nextReplayTime(s);
    $('jump').disabled=!s.next;
    if(!nextReplayTime(s))pause();
 }
 drawChart();requestMinuteChart();
 if(!archive){renderSignal(s);renderRows();notify(s)}
 clock();
}
function clock(){
 renderTradeGuide();
 if(!view)return;
 if(view.status==='archive'){
    const age=Math.max(0,Math.floor((Date.now()/1000-view.time)/60));
    $('countdown').textContent=age<60?'数据距今 '+age+' 分钟':'数据距今 '+Math.floor(age/60)+' 小时 '+(age%60)+' 分钟';
    return;
 }
 if(chartSeconds===60&&minuteRetryAt&&Date.now()>=minuteRetryAt)requestMinuteChart();
 const n=view.now+(mode==='replay'?0:Math.floor((Date.now()-received)/1000));
 if(mode!=='replay'&&view.status==='open'&&n-view.time>10){
    view.status='stale';draw(view);return;
 }
 const wait=chartSeconds-((view.status==='open'?Math.max(n,view.time):n)%chartSeconds);
 $('countdown').textContent=['open','replay'].includes(view.status)?(chartSeconds===60?'1 分钟收盘 ':'收盘 ')+pad(Math.floor(wait/60))+':'+pad(wait%60):'已暂停';
}
function pause(){playing=false;clearTimeout(timer);$('play').textContent='播放'}
async function loadPlatformState(mode,at,jump){
 return GoldCloud.state(mode,at,jump);
}
async function refresh(force=false,jump=false){
 if(pending&&!force)return;
 const n=++seq; pending=true;
 try{
    const s=mode==='archive'?await GoldReference.state():await loadPlatformState(mode,at,jump);
    if(n!==seq)return;
    online=true;received=Date.now();view=s;
    if(mode==='replay')at=s.now;
    draw(s);
    const next=playing?nextReplayTime(s):null;
    if(next){
        clearTimeout(timer);
        timer=setTimeout(()=>{at=next;refresh(true)},1250);
    }
 }catch(err){
    if(n!==seq)return;
    console.error(err);online=false;pause();
    if(mode==='archive'){
       $('status').textContent='档案暂不可用';$('status').className='pill stale';
       $('warning').hidden=false;$('warning').textContent='读取 Exness 档案失败，稍后自动重试。';
       $('blank').textContent='等待 Exness 官方档案';return;
    }
    if(view)view.status='stale';
    renderSignal(view||{status:'stale',bars:[],alerts:[]});
    renderTradeGuide();
    if(!view)$('blank').textContent='正在重试，可先查看历史回放';
    $('status').textContent='连接中断';$('status').className='pill stale';
    $('warning').hidden=false;$('warning').textContent='行情加载失败，正在重试。可先查看历史回放。';
 }finally{if(n===seq)pending=false}
}
function switchPage(next){
 if(next!=='log'||mode==='archive'){
    const feed=next==='replay'?'replay':next==='archive'?'archive':cfg.feed;
    if(feed!==mode){
       view=null;mode=feed;online=false;resetMinuteView();forecastCache=null;
       if(mode==='mt4')chartSeconds=300;
       chart.setData([],[],count);$('tbody').replaceChildren();$('active').replaceChildren();
       $('price').textContent='—';$('symbol').textContent=feed==='archive'?'XAUUSDm':'—';
       $('status').textContent='加载中';$('status').className='pill waiting';document.querySelector('.dot').className='dot waiting';
       for(const key of ['stamp','delta','quotedetail','foot','countdown','minuteNote','warning'])$(key).textContent='';
       $('warning').hidden=true;$('blank').hidden=false;$('blank').textContent='正在加载行情…';
       $('mainState').textContent='正在连接';$('explain').textContent='正在获取所选来源的报价。';
    }
    $('filterKind').value='';$('filterState').value='';
 }
 tab=next;pause();pageIndex=0;
 referenceLayout();
 renderTradeGuide();
 for(const name of ['live','archive','log','replay'])$(name).classList.toggle('active',name===tab);
 $('logTitle').hidden=$('statcards').hidden=tab!=='log';
 $('board').hidden=$('all').hidden=tab==='log';
 $('player').hidden=tab!=='replay';
 $('tableTitle').textContent=tab==='log'?'记录明细':'最近预警';
 $('referenceLink').hidden=tab!=='log';
 if(next==='archive')history.replaceState(null,'',location.pathname+location.search+'#archive');
 else if(location.hash==='#archive')history.replaceState(null,'',location.pathname+location.search);
 refresh(true);window.scrollTo({top:0});
}
for(const name of ['live','archive','log','replay'])$(name).onclick=()=>switchPage(name);
$('all').onclick=()=>switchPage('log');$('back').onclick=()=>switchPage(mode==='replay'?'replay':'live');
$('play').onclick=()=>{
 if(!view)return;
 if(playing)return pause();
 playing=true;$('play').textContent='暂停';
 at=nextReplayTime(view)||view.first;refresh(true);
};
$('step').onclick=()=>{pause();const next=view&&nextReplayTime(view);if(next){at=next;refresh(true)}};
$('jump').onclick=()=>{pause();refresh(true,true)};
$('day').onchange=()=>{pause();at=view.days[$('day').value][0];chart.reset();refresh(true)};
$('scrub').onchange=()=>{pause();at=Number($('scrub').value);chart.reset();refresh(true)};
$('scrub').oninput=()=>{pause();$('replayclock').textContent='北京 '+dateTime(Number($('scrub').value)).slice(0,11)};
$('bands').onclick=()=>{cfg.bands=!cfg.bands;save();drawChart()};
$('mt4Preview').onclick=()=>{
 previewSelected=!previewSelected;
 if(!previewSelected&&linkedPreviewPeriod())history.replaceState(null,'',location.pathname+location.search);
 drawChart();
};
window.addEventListener('hashchange',()=>{
 const target=linkedPreviewPeriod();
 if(target){
    previewSelected=true;
    if(chartSeconds!==target&&mode!=='mt4')document.querySelector('[data-seconds="'+target+'"]').click();
    else drawChart();
 }
});
chart.onZoomChange=({canZoomIn,canZoomOut})=>{
 $('zoomIn').disabled=!canZoomIn;
 $('zoomOut').disabled=!canZoomOut;
};
$('zoomIn').onclick=()=>chart.zoomBy(0.8);
$('zoomOut').onclick=()=>chart.zoomBy(1.25);
$('reset').onclick=()=>chart.reset();

function bindChartFullscreen(){
 const card=$('chartCard'),button=$('chartFull');
 let stage=null, position=null, pendingChange=false;
 function sync(){
    const expanded=document.fullscreenElement===card||Boolean(stage?.open);
    card.classList.toggle('chartExpanded',expanded);
    document.body.classList.toggle('chartScreenOpen',expanded);
    button.setAttribute('aria-pressed',String(expanded));
    const label=expanded?'退出全屏':'全屏';
    $('fullText').textContent=label;
    button.title=label;
    $('fullIcon').innerHTML=icon(expanded?'collapse':'expand');
    requestAnimationFrame(()=>chart.resize());
 }
 function openPageView(){
    const previousScroll={x:window.scrollX,y:window.scrollY};
    position=document.createComment('K 线图表位置');
    card.before(position);
    stage=document.createElement('dialog');
    stage.id='chartStage';
    stage.setAttribute('aria-label','全屏 K 线图');
    document.body.append(stage);
    stage.append(card);
    function restore(){
       position.replaceWith(card);
       stage.remove();stage=null;position=null;
       sync();
       window.scrollTo(previousScroll.x,previousScroll.y);
       button.focus({preventScroll:true});
    }
    stage.addEventListener('close',restore,{once:true});
    try{stage.showModal()}catch(error){restore();throw error}
    sync();
    button.focus({preventScroll:true});
 }
 document.addEventListener('fullscreenchange',sync);
 button.onclick=async()=>{
    if(pendingChange)return;
    pendingChange=true;
    try{
       if(stage?.open){stage.close();return}
       if(document.fullscreenElement===card){await document.exitFullscreen();return}
       if(document.fullscreenEnabled&&card.requestFullscreen){
          try{await card.requestFullscreen();sync();return}catch{}
       }
       openPageView();
    }catch{toast('全屏切换失败，请重试')}
    finally{pendingChange=false}
 };
}
bindChartFullscreen();
document.querySelectorAll('[data-seconds]').forEach(b=>b.onclick=()=>{
 const period=Number(b.dataset.seconds);
 if(chartSeconds===period||b.disabled)return;
 if(mode==='replay'){
    pause();
    $('play').disabled=false;
    $('step').disabled=period===300&&!view?.next;
 }
 chartSeconds=period;resetMinuteView();
 drawChart();requestMinuteChart();clock();
});
rangeButtons.forEach((b,i)=>b.onclick=()=>{
 rangeIndex=i;count=fiveMinuteRanges[i][1];drawChart();
 if(chart.span!==chart.count||chart.offset)chart.reset();
});
$('filterKind').onchange=$('filterState').onchange=()=>{pageIndex=0;renderRows()};
$('prev').onclick=()=>{pageIndex--;renderRows()};$('next').onclick=()=>{pageIndex++;renderRows()};
function background(){
 if(mode!=='replay'||!online)refresh();
}
$('referenceLink').onclick=showReference;
quick();switchPage(location.hash==='#archive'?'archive':'live');setInterval(background,2500);setInterval(clock,1000);
