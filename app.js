'use strict';
const $=id=>document.getElementById(id);
const paths={


 gold:'M3 17l2-5h6l2 5H3Zm10 0 2-5h5l2 5h-9ZM7 10l2-5h6l2 5H7Z',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 5 2.3c-1.4 1.1-2 1.1-2 2.7M12 17h.01',
 tune:'M4 6h7m4 0h5M4 12h2m4 0h10M4 18h10m4 0h2M11 6a2 2 0 1 1 4 0 2 2 0 0 1-4 0ZM6 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0Zm8 6a2 2 0 1 1 4 0 2 2 0 0 1-4 0Z',
 radar:'M20 6a10 10 0 1 1-5-3.5M17 10a5.4 5.4 0 1 1-4-3.3M12 12l8-9M11 12a1 1 0 1 1 2 0 1 1 0 1 1-2 0Z',
 sound:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8m3-11q6 7 0 14',
 layers:'m2 7 10-5 10 5-10 5L2 7Zm0 5 10 5 10-5M2 17l10 5 10-5',
 dGuard:'M12 2 3.5 5.5V11c0 5.3 3.6 8.9 8.5 11 4.9-2.1 8.5-5.7 8.5-11V5.5L12 2ZM8 12h8',
 dSteps:'M2 20v-5h6v-5h6V4h7v16H2ZM8 15v5M14 10v10',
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
const cfg={sound:false,desktop:false,trade:true,focus:true,'30m':true,'1h':false,'2h':false,feed:'public',bands:true,higherBands:true,higherZones:true};
try{Object.assign(cfg,JSON.parse(localStorage.getItem('gold-prefs')||'{}'));}catch{}
cfg.feed='public';
function save(){localStorage.setItem('gold-prefs',JSON.stringify(cfg))}
let tab='live',mode=cfg.feed,view=null,at=1796738040,count=72,pageIndex=0,playing=false;
// 仅展示一分钟 D，行情图周期独立切换。
const onlyD=true;
let audioCtx,toastTimer,timer,seq=0,pending=false,received=0,online=true;
let practicePlayback=false;
const marketClock=()=>window.GoldCloud?.clock?.()??Date.now();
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
    if(GoldCloud.exness){
       showDialog('实时行情来源','<b>Exness · 黄金实时行情</b><p>主图使用卖出价，约每 2.5 秒更新。手动和云端模拟均按双边价成交。报价可能与其他 MT4 账户有差异，盘中影线以接入后已收到的报价绘制，收盘后按官方 K 线核对。</p>');
       return;
    }
    showDialog('实时行情来源','<b>Biquote · ScoreCM · XAUUSD</b><p>图表使用买卖报价的中间价，开市时约每 2.5 秒查询一次。两个周期各自使用同一来源的已收盘行情。</p><a href="https://biquote.io/" target="_blank" rel="noopener noreferrer">查看行情来源</a>');
 }else{
    showDialog('行情来源','<b>Exness · XAUUSDm</b><p>行情核对及历史回放使用官方逐笔卖出价。档案分批发布，页面显示最近一笔的北京时间。</p><a href="https://get.exness.help/hc/en-us/articles/360021547851-Tick-history" target="_blank" rel="noopener noreferrer">查看官方数据说明</a>');
 }
};
$('rules').onclick=$('info').onclick=()=>{
 showDialog('看懂黄金预警','<b>看方向，也看时间</b><p>先看 30 分钟内的方向提示，再看收盘确认。1、2 小时提醒只预测届时是否值得看盘。时间均按北京时间显示。</p>'+
 '<b>通道和色块</b><p>1 分钟和 5 分钟各自计算。通道取 56 根加权均价上下各 2.5 倍平均真实波幅。前 5 根碰过下轨，第 6 根收盘站上前 5 根最高价，记为上破。下破反向。同方向随后跳过 5 根。实框表示回踩后收回，不表示已下单。</p>'+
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
   '<h3>色块怎么看？</h3><p>红色上破，绿色下破。两个周期各自取前 5 根，等第 6 根收盘再标观察框。下一或第二根完整分钟线触及回踩价、未退回原区间且顺向收盘，才转实框。灰框表示条件未通过。顺势标签分别参考已收盘的 5 分钟、30 分钟走势。</p>'+
   '<h3>什么时候提示入场？</h3><p>1 分钟只用于观察。5 分钟只看首分钟收回，沿用原波动筛选及反向近邻否决。首个合格报价在收回后 3 至 13 秒内核对，过期、回到区间或成本过高均跳过。偏涨或偏跌是区间边缘的回摆预测，不能单独触发入场。</p>'+
   '<h3>什么时候核对平仓？</h3><p>按多头买入价入、卖出价出，空头相反。参考价固定后，1 分钟观察 15 分钟，5 分钟最长 60 分钟。有利变动达到初始止损距离的 75% 后，若从最高浮盈回撤初始距离的 50%，额外提示保护。跟踪 5 分钟信号时，入场后新收盘的 30 分钟走势逆向也会提醒，两者先到者优先。提醒不改变原止损，不代表已成交。断线后请核对终端。</p>'+
   '<h3>核验口径</h3><p>历史统计使用 Exness XAUUSDm 卖出价 K 线，约 2.5 秒一次双边报价，已计点差，不含佣金、滑点和隔夜费。历史分组使用过这段数据，结果可能偏乐观。实时看板取价以行情栏标注为准，策略不读取实际持仓。时段按北京时间显示。</p>'+
   details+'<dl>'+rows+'</dl>'+
   '<h3>原 5 分钟预警记录</h3><p>看前 5 根已收盘的 5 分钟 K 线。<br>上破　曾碰下轨，本根收盘高于前 5 根最高价。<br>下破　曾碰上轨，本根收盘低于前 5 根最低价。<br>同方向确认后跳过 5 根。</p>'+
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
function showHigherValues(viewport){
 const b=viewport?.last;
 $('higherLevels').hidden=$('higherStatus').hidden=!b;
 if(!b)return;
 const state=b.forming?'形成中'+(mode==='replay'?' · 已合成至 '+hm(b.observedAt):''):'末根 '+hm(b.observedAt)+' 已收盘';
 const hint=mode==='archive'||mode==='mt4'?'走势参考':'走势参考 · 提示按 '+periodText(chartSeconds);
 $('higherStatus').textContent=state+' · '+hint;
 $('higherCloseLabel').textContent=b.forming?'最新':'收';
 for(const [field,k] of [['Open','o'],['High','h'],['Low','l'],['Close','c']]){
    $('higher'+field).textContent=fmt(b[k]);
 }
 $('higherClose').className=b.c>b.o?'up':b.c<b.o?'down':'';
 const ma=b.forming?chart.bars.at(-2)?.ma20:b.ma20;
 $('higherMean').hidden=!showMA;
 $('higherAverage').textContent=Number.isFinite(ma)?fmt(ma,2)+(b.forming?'（上根）':''):'不足 20 根';
}
chart.onViewport=viewport=>{
 markChartRange();
 $('positionStrip').hidden=!viewport?.last||viewport.historical||chart.preview||!$('positionPick').options.length;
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
 const higher=viewport?.period>=1800;
 if(higher||!viewport)showHigherValues(viewport);
 $('countdown').hidden=!!viewport?.historical||!!(higher&&!last?.forming&&view?.status==='open');
 if(!viewport)return;
 const left=dateTime(viewport.start).slice(0,11);
 const right=dateTime(viewport.end).slice(0,11);
 const range=left+'–'+(left.slice(0,5)===right.slice(0,5)?hm(viewport.end):right);
 const text=(viewport.historical?'查看历史':'图中 K 线')+' · 北京 '+range+
   (viewport.historical&&Number.isFinite(last?.upper)?' · 下方轨值取图中最后一根':'');
 if($('visibleTime').textContent!==text)$('visibleTime').textContent=text;
 const empty=viewport.visibleZoneCount===0&&(!higher||cfg.higherZones);
 const issue=higher&&(cfg.higherBands||cfg.higherZones)?higherIssue:'';
 $('zoneStatus').hidden=!empty&&!issue;
 $('zoneStatus').textContent=issue||(previewSelected?'本段暂无候选色块':higher?'本段暂无突破色块':'本段暂无历史色块');
 $('lastZone').hidden=!empty||!Number.isFinite(viewport.latestZoneTime);
 if(!$('lastZone').hidden)$('lastZone').title='定位到北京 '+dateTime(viewport.latestZoneTime).slice(0,11)+' 的 '+periodText(previewSelected?300:viewport.period)+'色块';
 box.classList.toggle('panned',viewport.historical);
 $('followQuote').hidden=!viewport.historical;
 $('followQuote').textContent=mode==='replay'?'回到回放时刻':view?.status==='archive'?'回到档案末尾':'回到最新';
};
$('followQuote').onclick=()=>chart.followLatest();
$('chartScale').onclick=()=>{chart.fitChannel=!chart.fitChannel;chart.draw();};
$('lastZone').onclick=()=>{
 if(chart.focusLatestZone()||displayPeriod()!==60)return;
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

const exnessChart=s=>s?.source==='Exness · WebSocket'&&s.mode==='live';
const chartFeedName=s=>exnessChart(s)?'Exness':'ScoreCM';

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

// 同一批 M5 同时供 1/5 分钟图使用，按观察当时的 UTC 收盘边界取值。
const macroCache=new WeakMap();
function macroAt(s,at){
 if(!Array.isArray(s?.bars)||!Number.isFinite(at))return null;
 let series=macroCache.get(s.bars);
 if(!series){series=GoldContext.series(s.bars);macroCache.set(s.bars,series)}
 return series.at(at);
}
const macroSide=b=>!b?.available?'待核验':b.side>0?'偏多':b.side<0?'偏空':'中性';
function renderMacroTile(id,bar,empty){
 const box=$(id),available=bar?.available;
 const title=available?macroSide(bar):empty;
 const key=available?[bar.end,bar.close,bar.mean,bar.atr,bar.side,bar.steady].join(':'):title;
 if(box.dataset.state===key)return;
 box.dataset.state=key;
 box.dataset.side=available?bar.side:0;
 box.querySelector('b').textContent=title;
 box.querySelector('small').textContent=available?'北京 '+hm(bar.end)+' 收盘':bar?.reason||'暂无收盘信号';
 const svg=box.querySelector('svg');
 svg.replaceChildren();
 if(!available)return;
 const min=Math.min(...bar.closes),max=Math.max(...bar.closes);
 const y=v=>max===min?13:23-(v-min)*20/(max-min);
 const line=(points,ref)=>{
   const el=document.createElementNS('http://www.w3.org/2000/svg','polyline');
   el.setAttribute('points',points);el.setAttribute('fill','none');
   el.setAttribute('stroke',ref?'#b5bfc7':'currentColor');
   el.setAttribute('stroke-width',ref?'1':'1.8');
   if(ref)el.setAttribute('stroke-dasharray','3 3');
   svg.append(el);
 };
 line('0,'+y(bar.mean)+' 132,'+y(bar.mean),true);
 line(bar.closes.map((c,i)=>(1+i*130/19)+','+y(c)).join(' '),false);
}
let displayedContext=null;
function renderMacro(s,t,fresh,replay,direction){
 const matching=fresh&&Math.floor(marketClock()/300000)===Math.floor(t/300);
 const ctx=replay||matching?macroAt(s,t):null;
 displayedContext=ctx;
 const empty=s?.status==='closed'?'休市':'待更新';
 renderMacroTile('context30',ctx?.m30,empty);
 renderMacroTile('context60',ctx?.h1,empty);
 const p=!replay&&guideBook.get(chartSeconds)?.p;
 const following=p&&!p.finished&&!p.gap;
 const side=following?p.side:direction;
 const relation=ctx?GoldContext.classify(ctx,side):'missing';
 const object=following?'跟踪方向':'本根预测';
 const note={
   missing:s?.status==='closed'?'休市期间暂停更新，可切换到历史回放查看。':'等完整的 30 分钟和 1 小时收盘线。',
   neutral:'至少一个周期接近均线，方向不明确。',
   mixed:'两个周期方向不一，仍以小周期收盘为准。',
   aligned:'两个周期同向，等待短线确认。',
   with:'两个周期与'+object+'一致，不额外加分。',
   against:'两个周期都与'+object+'相反，留意反向波动。'
 };
 $('contextHint').textContent=(replay?'回放 · ':'')+note[relation];
}
$('contextHelp').onclick=()=>{
 const c=displayedContext;
 function explain(label,b){
   if(!b?.available)return '<h3>'+label+'</h3><p>没有可核验的完整行情。</p>';
   return '<h3>'+label+' · '+macroSide(b)+' · 北京 '+dateTime(b.end).slice(0,11)+'</h3>'+
     pair('开盘 / 收盘',fmt(b.open,2)+' / '+fmt(b.close,2))+
     pair('最高 / 最低',fmt(b.high,2)+' / '+fmt(b.low,2))+
     pair('20 根均价 / 14 根平均波幅',fmt(b.mean,2)+' / '+fmt(b.atr,2))+
     pair('10 根走势效率',fmt(b.efficiency*100,0)+'% · '+(b.steady?'相对连贯':'方向或路径不够连贯'));
 }
 showDialog('大周期怎么看','<div class="signalGuide"><p>点击 30 分钟或 1 小时卡片，在主图查看对应 K 线。每根由同源的 6 或 12 根 5 分钟线合成，缺失时跳过。虚线边框表示形成中，不计入均线和方向。金线是最近 20 根已收盘 K 线的移动平均价。</p>'+
 '<h3>价格通道和色块</h3><p>蓝灰通道按当前周期单独计算。中线取 56 根典型价格的加权均值，上下轨各相距 2.5 倍最近 100 根的平均真实波幅。至少需要 101 根数据。实时图会向前补充同源历史，重合蜡烛的开高低收须全部相符。</p>'+
 '<p>连续五根内触及下轨，第六根收盘超过前五根最高价，标红色上破。触及上轨后收盘低于前五根最低价，标绿色下破。框选前五根，标签标在第六根。同向随后五根不重复。大周期色块仅供看走势，不触发入场或平仓提醒。</p><p>小图展示最近 20 根收盘价，虚线是均价。价格高于或低于均价至少 0.25 倍平均真实波幅才标偏多或偏空。效率越高，过去 10 根的来回波动越少。</p>'+
 explain('30 分钟',c?.m30)+explain('1 小时',c?.h1)+
 '<h3>怎样用于入场和退出？</h3><p>方向不一致也不直接排除。5 分钟信号跟踪期间，入场后新收盘的 30 分钟方向与跟踪相反时提示核对。1 小时只作背景。它们不会下单或改动止损。</p>'+
 '<h3>样本限制</h3><p>Exness 历史测试中，要求两个周期都顺势只留下 8 / 126 笔。30 分钟逆向或浮盈保护先到即退出的回测回撤较低，但还不能确认稳定改善。历史用卖出价 K 线，实时图使用'+(exnessChart(view)?'Exness 卖出价':'ScoreCM 中间价')+'。两个周期都不代表未来一定上涨或下跌。</p></div>');
};

function nativeZones(s,seconds){
 if(!s||previewSelected||mode==='mt4')return undefined;
 const t=mode==='replay'?s.now:s.time;
 const mm=s.referenceMinutes||(mode==='replay'?currentReplayMinutes(t,1900):verifiedMinutes);
 const rows=seconds===60?mm.slice(-421):s.bars;
 return GoldTrade.evaluate(rows,mm,seconds,t).map(z=>{
   const m=macroAt(s,z.time);
   if(!m)return z;
   return {...z,trendAligned:seconds===300?m.m30.available&&m.m30.side===z.side:z.trendAligned,
       macro:macroSide(m.m30)+' / '+macroSide(m.h1)};
 });
}

// 仅在查看大周期时补历史。用同一批已收盘数据预热通道，不改写 1 / 5 分钟行情或交易状态。
const higherCache=new Map();
let higherIssue='';
async function loadHigherHistory(period,asOf){
 if(exnessChart(view))return GoldCloud.higher(period,asOf);
 const interval=period===1800?'30m':'1h';
 for(const host of ['api.biquote.io','biquote.io']){
    if(window.GoldCloud?.exness)break;
    try{
       const response=await fetch('https://'+host+'/api/XAUUSD/ohlc?interval='+interval+'&limit=300',
          {signal:AbortSignal.timeout(6500),redirect:'error',cache:'no-store'});
       if(response.status===429)break;
       if(!response.ok)continue;
       const rows=GoldContext.providerBars(await response.json(),period);
       if(rows.length)return rows;
    }catch{}
 }
 throw Error('大周期历史暂不可用');
}
function higherHistory(period,asOf){
 const live=mode==='public'&&view.symbol==='XAUUSD'&&
   (exnessChart(view)||view.source==='Biquote · ScoreCM'&&!window.GoldCloud?.exness);
 const exness=(mode==='replay'||mode==='archive')&&view.symbol==='XAUUSDm';
 if(!Number.isFinite(asOf)||!live&&!exness)return {};
 const key=live?view.source+period:'exness';
 const bucket=live?Math.floor(asOf/period):0;
 let item=higherCache.get(key);
 if(!item||!item.loading&&(item.bucket!==bucket||item.retryAt&&Date.now()>=item.retryAt)){
    item={bucket,loading:true,rows:item?.rows};
    higherCache.set(key,item);
    const task=live?loadHigherHistory(period,asOf):loadReplayMinutes();
    task.then(rows=>{if(live)item.rows=rows;}).catch(()=>{item.retryAt=Date.now()+60000;}).finally(()=>{
       item.loading=false;
       if(view&&referencePeriod&&tab!=='log'&&
          (live?mode==='public'&&period===referencePeriod:mode==='replay'||mode==='archive'))drawChart();
    });
 }
 if(exness&&replayMinuteFile){
    // 取当前历史游标之前的分钟线，休市或缺失的时段不插值。
    const end=replayMinuteIndex(asOf);
    if(item.end!==end||item.period!==period){
       item.end=end;item.period=period;
       item.rows=GoldContext.fromMinutes(currentReplayMinutes(asOf,period/60*300),period,asOf);
    }
 }
 return item;
}
function higherLayers(current,period,asOf){
 const history=higherHistory(period,asOf);
 const extended=GoldContext.extend(current,history.rows,period,asOf);
 const bars=GoldMinuteData.withBands(extended);
 const closed=bars.length-Number(!!bars.at(-1)?.forming);
 higherIssue='';
 if(closed<101){
    higherIssue=history.loading?'正在补充同源历史…':history.retryAt?'大周期历史暂不可用，将自动重试':
       history.rows?.length&&extended===current&&history.rows[0].t<current[0]?.t?'历史行情未通过重合核对，暂不拼接':
       '通道需 101 根完整 K 线，已有 '+closed+' 根';
 }else if(cfg.higherZones&&closed<106)higherIssue='色块需 106 根完整 K 线，已有 '+closed+' 根';
 const zones=cfg.higherZones?GoldContext.breakouts(bars,period,asOf):undefined;
 // 先在全部已核验历史上计算，再裁去仅作预热的前缀，保留原本可查看的全部蜡烛。
 const visible=Math.max(current.length,Math.min(72,bars.length-100));
 return {bars:bars.slice(-visible),zones};
}
// 由单一 DOM 状态层负责加载与失败信息，行情到达时连同重试入口一起隐藏。
function chartMessage(message='',retry=false){
 const panel=$('chartEmpty');
 panel.hidden=$('blank').hidden=!message;
 panel.dataset.loading=String(!!message&&!retry);
 if($('blank').textContent!==message)$('blank').textContent=message;
 $('retryChart').hidden=!message||!retry;
}
$('retryChart').onclick=()=>{
 if(pending||minuteFlight&&displayPeriod()===60)return;
 chartMessage('正在重新加载行情…');
 if(view&&displayPeriod()===60&&mode!=='archive'&&minuteProblem){
    minuteRetryAt=0;
    requestMinuteChart();
 }else refresh(true);
};
function drawHigher(asOf,span){
 const replay=mode==='replay',last=view.bars.at(-1);
 const fresh=online&&view.status==='open'&&!view.waitingForBar&&Math.abs(marketClock()/1000-asOf)<=10;
 const liveBar=fresh&&last?.t===Math.floor(asOf/300)*300?{...last,observedAt:asOf}:null;
 const current=GoldContext.candles(view.bars,referencePeriod,asOf,{liveBar,replay});
 const {bars,zones}=higherLayers(current,referencePeriod,asOf);
 if(replay){
    showReplayQuote(view.bars,last?.c,last?.t+300,300);
    $('step').disabled=!nextReplayTime(view);
 }
 chart.setData(bars,[],span||bars.length,{periodSeconds:referencePeriod,reference:true,
   showBands:cfg.higherBands,higherZones:zones,showMA,asOf,fitAll:span===0});
 chartMessage(bars.length?'':'等待连续的 5 分钟行情合成 '+periodText(referencePeriod)+' K 线',!bars.length);
}

let chartFeed='';
function drawChart(){
 if(mode==='public'&&view){
    if(chartFeed!==view.source){
       chartFeed=view.source;
       resetMinuteView();
       higherCache.clear();
       forecastCache.clear();
    }
    if(exnessChart(view))verifiedMinutes=view.m1;
 }
 const period=displayPeriod(),minute=period===60,higher=period>=1800;
 const preview=!higher&&previewSelected;
 const asOf=mode==='replay'?view?.now:view?.time;
 const showBands=higher?cfg.higherBands:preview||cfg.bands;
 const ranges=higher?higherRanges(period):minute?minuteRanges:fiveMinuteRanges;
 rangeButtons.forEach((b,i)=>{
    b.textContent=ranges[i][0];
 });
 document.querySelectorAll('[data-seconds]').forEach(b=>{
    b.setAttribute('aria-pressed',String(Number(b.dataset.seconds)===period));
    b.disabled=mode==='mt4'&&b.dataset.seconds==='60';
    if(b.dataset.seconds==='60')b.title=b.disabled?'当前 MT4 接入只提供 5 分钟 K 线':'每根 K 线代表 1 分钟';
 });
 document.querySelectorAll('[data-context-period]').forEach(b=>{
    b.setAttribute('aria-pressed',String(Number(b.dataset.contextPeriod)===period));
 });
 $('bands').hidden=preview;
 $('bands').parentElement.classList.toggle('higherView',higher);
 $('higherZones').hidden=!higher;
 $('higherZones').setAttribute('aria-pressed',String(cfg.higherZones));
 $('mt4Preview').hidden=higher;
 $('higherMA').hidden=!higher;
 $('higherMA').setAttribute('aria-pressed',String(showMA));
 $('chartLevels').classList.toggle('higherView',higher);
 if(!higher)showHigherValues(null);
 $('mt4Preview').setAttribute('aria-pressed',String(preview));
 $('mt4Note').hidden=!preview;
 if(preview)$('mt4Note').textContent=minute?
   '分钟红蓝轨沿用 5 分钟拟合参数，最近约 64 根分钟线可能回算。色块来自已收盘的 5 分钟候选突破。':
   '红蓝轨为截图拟合，最近约 64 根可能回算。色块按前 5 根突破估算，可能提前出现。仅供图形对照。';
 $('chartLevels').classList.toggle('previewView',preview);
 $('chartLevels').classList.toggle('withBands',!!showBands);
 $('bands').setAttribute('aria-pressed',String(higher?cfg.higherBands:cfg.bands));
 $('chartLevels').classList.toggle('minuteView',minute);
 $('minuteNote').hidden=!minute;
 $('chart').setAttribute('aria-label',higher?'黄金 '+periodText(period)+' 参考蜡烛图':minute?(preview?'黄金一分钟 MT4 拟合对照图':'黄金一分钟蜡烛图'):preview?'黄金五分钟 MT4 拟合对照图':'黄金五分钟蜡烛图');
 if(!view)return;
 if(higher){drawHigher(asOf,ranges[rangeIndex][1]);return}
 if(!minute){
    if(mode==='replay')showReplayQuote(view.bars,view.price,view.time,300);
    if(preview){
       const fitted=previewFor(view);
       chart.setData(fitted.bars,[],count,{showBands:true,signals:fitted.signals,asOf,periodSeconds:300,preview:true,reference:view.status==='archive'});
    }else{
       chart.setData(view.bars,view.alerts,count,{showBands:cfg.bands,signals:view.signals,asOf,periodSeconds:300,nativeZones:nativeZones(view,300),reference:view.status==='archive'});
    }
    const empty=preview?!chart.bars.length:!view.bars.length;
    chartMessage(empty?(mode==='mt4'?'等待本机 MT4 报价':'暂无完整的 5 分钟行情，正在重试'):'',empty);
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
   zoneBars:view.bars,signals:fiveMinuteSignals,asOf,nativeZones:nativeZones(view,60),reference:view.status==='archive'});
 chartMessage(last?'':minuteProblem||'正在读取 1 分钟行情…',!!minuteProblem);
 if(view.status==='archive'){
    $('minuteNote').textContent='Exness 卖出价 · 已收盘分钟线';
    return;
 }
 const note=preview?'拟合对照 · 不用于交易提示':showBands&&last&&!Number.isFinite(last.upper)?
   '轨道预热中':'1 分钟独立色块 · 仅观察';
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
let chartSeconds=mode==='mt4'?300:linkedPreviewPeriod()??60,rangeIndex=1,minuteVersion=0,liveMinutes=[],minuteProblem='',minuteFlight=null;
// 大周期只切换主图，保留原有 1 / 5 分钟预测和已在跟踪的信号。
let referencePeriod=0,showMA=true;
const displayPeriod=()=>referencePeriod||chartSeconds;
const rangeMemory=new Map();
const higherRanges=p=>[['6小时',21600/p],['12小时',43200/p],['18小时',64800/p],['全部',0]];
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
 if(practicePlayback&&replayMinuteFile){
    const next=replayMinuteFile[replayMinuteIndex(s.now)];
    return next&&next[0]+60<=s.limit?next[0]+60:null;
 }
 if(referencePeriod&&s.next)return Math.min(s.limit,Math.ceil(s.next/referencePeriod)*referencePeriod);
 if(referencePeriod||chartSeconds!==60)return s.next;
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
 const replay=mode==='replay';
 if(replay&&replayMinuteFile)return;
 if(!replay&&(exnessChart(view)||window.GoldCloud?.exness||!Number.isFinite(view.time)||mode!=='public'))return;
 const version=minuteVersion;
 const requested=view.time;
 const requiredClose=Math.floor(requested/60)*60;
 const watch=!!(!replay&&view.status==='open'&&requested-requiredClose<15);
 // 两个周期都依赖已收盘 M1；行情页未打开时不会后台补发历史信号。
 if(!replay&&displayPeriod()!==60&&verifiedMinutes.at(-1)?.t===requiredClose-60)return;
 minuteFlight=(async()=>{
    try{
       const rows=replay?await loadReplayMinutes():await GoldMinuteData.load(requested,watch?requiredClose:null);
       if(version!==minuteVersion)return;
       if(!replay){
          if(!rows.length)throw Error('行情源暂缺分钟线');
          // 只采信请求当时已由行情源收完的分钟，当前蜡烛的抽样报价只用于画图。
          const receivedRows=rows.filter(b=>b.t+60<=requested&&!b.sampledOnly&&!b.partialStart);
          const boundary=rows[0].t;
          verifiedMinutes=verifiedMinutes.filter(b=>b.t<boundary).concat(receivedRows).slice(-1900);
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
          if(view&&!referencePeriod&&tab!=='log')drawChart();
          if(tab!=='log')renderTradeGuide();
          paper.paint();
       }
    }
 })();
}
function referenceLayout(){
 const isUs30=tab==='us30';
 $('autoHoldings').hidden=$('autoCloud').hidden=isUs30||mode!=='public'||tab!=='live';
 const ref=!isUs30&&mode==='archive';
 $('referenceCard').hidden=!ref;
 $('signalCard').hidden=ref;
 $('nextCandleCard').hidden=!(mode==='public'&&tab==='live'||mode==='replay'&&tab==='replay');
 document.querySelector('.tracker').hidden=ref;
 document.querySelector('.records').hidden=isUs30||ref;
 $('prefs').hidden=ref;
 $('log').textContent='预警记录';
 $('source').textContent=isUs30?'Exness · WebSocket':ref?'Exness · 官方档案':mode==='replay'?'历史回放':mode==='mt4'?'MT4 本地行情':
    exnessChart(view)||window.GoldCloud?.exness?'Exness · WebSocket':'Biquote · ScoreCM';
}

// 只比较本周期已收盘线。两个周期独立锁定，切换图表不产生重复提醒。
const forecastCache=new Map();
const periods=[60,300];
const periodText=p=>p===3600?'1 小时':p/60+' 分钟';
const sideText=side=>side>0?'上破':'下破';
const pct=(wins,n)=>n?(100*wins/n).toFixed(1)+'%':'—';
const rangeOf=r=>'北京 '+hm(r.targetOpen)+'–'+hm(r.targetClose);

function computeDirection(s,p,t,now,replay){
   const rows=p===300?s.bars:replay?currentReplayMinutes(t,300):verifiedMinutes;
   const bucket=Math.floor(t/p)*p;
   const key=(replay?'replay':s.source)+p;
   let pair=forecastCache.get(key);
   if(!rows.some(b=>b.t===bucket-p&&!b.sampledOnly&&!b.partialStart))return GoldNextCandle.analyze(rows,t,now,p);
   if(!pair||pair.current.asOf!==bucket||!pair.current.available||!pair.next.available){
      pair=GoldNextCandle.analyze(rows,t,now,p);
      if(pair.current.available&&pair.next.available)forecastCache.set(key,pair);
   }
   if(!replay)GoldForecastLog.record(p,rows,pair,t,now,macroAt(s,bucket),s);
   return pair;
}

function renderNextCandle(s,now,fresh){
 const p=chartSeconds,replay=mode==='replay'&&tab==='replay';
 if(!replay&&!(tab==='live'&&mode==='public'))return;
 const t=replay?s?.now:s?.time;
 let pair;
 if(s&&(replay||fresh)){
    for(const seconds of periods){
       const inBucket=replay||Math.floor(t/seconds)===Math.floor(now/seconds);
       if(!inBucket)continue;
       const value=computeDirection(s,seconds,t,replay?t:now,replay);
       if(seconds===p)pair=value;
    }
 }
 const review=replay?null:GoldForecastLog.review(p,now,s);
 const locked=fresh&&pair?.current.available&&review?.lock;
 if(locked){
    const original=(name,r)=>r.side===locked[name]?r:{...r,side:locked[name],
       reason:'上根行情有修订，沿用首次记录'};
    pair={current:original('current',pair.current),next:original('next',pair.next)};
 }
 renderMacro(s,t,fresh,replay,pair?.current.side||0);
 $('forecastTitle').textContent=periodText(p)+'方向';
 $('forecastSource').textContent=replay?'历史回放':chartFeedName(s)+' 实验';
 $('forecastStamp').textContent=replay?'按回放时刻计算，不计现场成绩':!pair?.current.available?'':locked?
   '北京 '+dateTime(locked.at).slice(-8)+' 已锁定 · 收盘后核验':'本时段补看 · 不计入现场成绩';
 const label=r=>r?.available?(r.side>0?'偏涨':r.side<0?'偏跌':'观望'):(s?.status==='closed'?'休市':'等待数据');
 for(const [id,r] of [['currentForecast',pair?.current],['nextDirection',pair?.next]]){
    $(id).textContent=label(r);
    $(id).dataset.side=r?.side||0;
 }
 $('currentEvidence').textContent=pair?.current.available?rangeOf(pair.current)+' · '+pair.current.reason:
    (pair?.current.reason||(s?.status==='closed'?'开市后恢复核验':'等待新鲜且对齐的行情'));
 $('nextTarget').textContent=pair?.next.available?rangeOf(pair.next):'';
 $('nextEvidence').textContent=pair?.next.available?pair.next.reason:'';
 $('forecastReview').hidden=replay;
 if(replay)return;
 const aligned=GoldForecastLog.byContext(p,s);
 const summarize=r=>r[1]?r[0]+'/'+r[1]:'暂无';
 const byDirection=(name,row)=>name+' · 双顺 '+summarize(row.same)+'，双逆 '+summarize(row.opposite);
 $('contextEvidence').textContent='按当时大周期分组（命中 / 给方向）\n'+byDirection('本根',aligned.current)+'\n'+byDirection('下根',aligned.next)+'\n只计两周期都明确且方向一致的已核验提示。';
 const score=r=>!r.total?'等待核验':r.hits+'/'+r.total+' 命中'+(r.total>=30?'（'+pct(r.hits,r.total)+'）':'');
 $('forecastReview').querySelector('summary').textContent='现场核验 · 本根 '+score(review.current);
 const roll=(name,r)=>name+'有方向 '+r.validationTotal+'/'+r.validationCases+' 次，命中 '+r.validationHits+' 次，同期多数方向命中 '+r.baselineHits+' 次';
 $('rollEvidence').textContent=pair?.current.available?'历史回看 · 按最新完整数据重算\n'+roll('本根',pair.current)+'\n'+roll('下根',pair.next):'';
 const line=(name,r)=>name+' '+score(r)+'\n观望 '+r.skipped+' · 待核 '+r.pending+' · 缺失 '+r.missing;
 $('forwardEvidence').textContent='本浏览器最近 '+review.cases+' 个锁定时段\n'+line('本根',review.current)+'\n'+line('下根',review.next);
 const netLine=(name,r)=>name+(r.priced?'报价差为正 '+r.positive+'/'+r.priced+' 次，平均 '+(r.mean>0?'+':'')+fmt(r.mean)+' 美元/盎司':'等待两端报价');
 $('netEvidence').textContent='扣点差后 · 仅核对有完整报价的预测\n'+netLine('本根',review.current)+'\n'+netLine('下根',review.next);
 const change=(name,r)=>r.recent==null?'':name+'最近 30 次命中 '+r.recent+' 次'+(r.prior==null?'':'，此前 30 次命中 '+r.prior+' 次');
 $('reviewChange').textContent=[change('本根',review.current),change('下根',review.next)].filter(Boolean).join('\n')||
    '每项累积 30 次有方向且已核验的记录后，展示近期表现。';
}

const guideScoreSource='Biquote · ScoreCM',guideExnessSource='Exness · WebSocket';
let guideSource=null,guideKey='gold-dual-37-v1';
const guideBook=new Map();
function selectGuideSource(s){
 if(mode!=='public'||s?.symbol!=='XAUUSD'||s.source===guideSource||
    !(s.source===guideScoreSource||s.source===guideExnessSource&&s.mode==='live'))return;
 guideSource=s.source;
 guideKey=guideSource===guideExnessSource?'gold-dual-37-v1-exness':'gold-dual-37-v1';
 liveBooks.clear();
 outcomeMemory.clear();
 for(const period of periods)guideBook.set(period,loadBook(period));
}
// 单独保存看板实际见到的色块和已锁定的参考价。旧退出记录不含触价原因，保留在原对照里。
const liveBooks=new Map();
const liveResultLabel={skipped:'已跳过',pending:'待确认',unknown:'未核验',take:'止盈',stop:'止损',time:'到时',gap:'中断',open:'跟踪中'};
function liveBook(period){
 let book=liveBooks.get(period);
 if(!book){
    book={key:guideKey+'-forward-v1-'+period,local:true,raw:null,rows:[]};
    liveBooks.set(period,book);
 }
 if(book.local){
    try{
       const raw=localStorage.getItem(book.key);
       if(raw!==book.raw){
          book.raw=raw;
          let data;
          try{data=JSON.parse(raw)}catch{}
          const seen=new Set();
          book.rows=Array.isArray(data)?data.slice(-120).filter(r=>{
             if(!r||!Number.isSafeInteger(r.t)||r.t<=0||r.t%period||seen.has(r.t)||![1,-1].includes(r.side))return false;
             if(r.start!=null){
                if(![r.entry,r.start,r.stop,r.take,r.end,r.last].every(Number.isFinite)||
                   r.start<r.t||r.end!==r.start+GoldTrade.config(period).minutes*60||r.last<r.start||
                   r.side*(r.entry-r.stop)<=0||r.side*(r.take-r.entry)<=0)return false;
                if(r.result!=null&&(!['take','stop','time'].includes(r.result)||!Number.isFinite(r.exit)||!Number.isFinite(r.finished)))return false;
             }
             seen.add(r.t);return true;
          }):[];
       }
    }catch{book.local=false}
 }
 return book;
}
function saveLiveBook(book){
 if(!book.local)return;
 try{
    book.raw=JSON.stringify(book.rows);
    localStorage.setItem(book.key,book.raw);
 }catch{book.local=false}
}
function registerLiveZone(period,z,now,checked=false){
 const book=liveBook(period);
 let row=book.rows.find(r=>r.t===z.time);
 if(row)return row;
 // 刚收盘时看到的色块，或确实在确认窗口做过筛选的信号。禁止翻看旧图时补录。
 const atClose=now>=z.time&&now-z.time<15;
 const atCheck=checked&&z.minute===1&&z.confirmedAt===z.time+60&&now>=z.confirmedAt&&now-z.confirmedAt<=13;
 if(z.period!==period||!Number.isSafeInteger(z.time)||z.time%period||!atClose&&!atCheck)return null;
 row={t:z.time,side:z.side,seenAt:now};
 book.rows.push(row);
 if(book.rows.length>120)book.rows.shift();
 saveLiveBook(book);
 return row;
}
function skipZone(period,z,reason){
 const book=liveBook(period);
 const row=book.rows.find(r=>r.t===z.time);
 if(!row||row.start!=null||row.skip||!reason)return;
 row.skip=reason;
 saveLiveBook(book);
}
function endInterrupted(period,p,now){
 p.gap=true;
 p.finished=now;
 p.reason='报价中断，本次不计盈亏';
 delete p.exit;
 reviewPlan(period,p);
}
function reviewPlan(period,p,q){
 const book=liveBook(period);
 const row=book.rows.find(r=>r.t===p.zone.time);
 if(!row||row.side!==p.side||row.result)return;
 const first=row.start==null;
 if(first){
    delete row.skip;
    Object.assign(row,{start:p.start,end:p.end,entry:p.entry,stop:p.stop,take:p.take,last:p.last});
    if(q?.time===p.start)row.spread=+(q.ask-q.bid).toFixed(5);
 }else if(row.start!==p.start||row.entry!==p.entry||row.stop!==p.stop||row.take!==p.take)return;
 // 从第一笔买卖价起，逐次观察可退出一侧。老记录缺少起点报价时不倒推。
 if(!p.gap&&q&&q.time===p.last&&Number.isFinite(row.spread)){
    const delta=+(((p.side===1?q.bid:q.ask)-p.entry)*p.side).toFixed(5);
    row.best=Math.max(row.best??0,delta);
    row.worst=Math.min(row.worst??0,delta);
 }
 if(p.gap||p.finished&&!Number.isFinite(p.exit)){
    if(row.broken)return;
    row.broken=true;
 }else if(p.finished){
    const result={'触及参考止盈':'take','触及参考止损':'stop','到达跟踪时限':'time'}[p.reason];
    if(!result)row.broken=true;
    else Object.assign(row,{result,exit:p.exit,finished:p.finished,last:p.last,broken:false,
       protectedExit:p.pullbackPrice??p.exit,combinedExit:period===300?GoldContext.firstExit(p):null});
 }else{
    if(!first&&p.last<=row.last)return;
    row.last=p.last;
 }
 saveLiveBook(book);
}
const signed=v=>(v>0?'+':'')+fmt(v,3);
function liveSummary(period,now){
 const book=liveBook(period);
 const counts={take:0,stop:0,time:0,gap:0,open:0};
 const signals=book.rows.map(row=>{
    if(row.start==null){
       const skip=typeof row.skip==='string'&&row.skip;
       const result=skip?'skipped':row.seenAt&&now<row.t+135?'pending':'unknown';
       return {row,result,change:null};
    }
    const result=row.result||(row.broken||now-row.last>10?'gap':'open');
    counts[result]++;
    const change=row.result?Math.round((row.exit-row.entry)*row.side*10000):null;
    return {row,result,change};
 }).sort((a,b)=>b.row.t-a.row.t);
 const entries=signals.filter(x=>x.row.start!=null);
 const settled=entries.filter(x=>x.change!=null).sort((a,b)=>a.row.finished-b.row.finished||a.row.t-b.row.t);
 const skipped=signals.filter(x=>x.result==='skipped');
 // 从零开始，按真实结束顺序累计；未退出和中断的结果不能按保本处理。
 let wins=0,net=0,peak=0,dd=0,peakAt=0,dropFrom=0,dropTo=0;
 for(const [index,x] of settled.entries()){
    net+=x.change;
    if(x.change>0)wins++;
    if(net>=peak){peak=net;peakAt=index+1}
    if(peak-net>dd){dd=peak-net;dropFrom=peakAt;dropTo=index+1}
    x.cumulative=net/10000;
 }
 return {local:book.local,zones:signals.length,entries:entries.length,counts,total:settled.length,wins,
    net:net/10000,average:settled.length?net/10000/settled.length:null,drawdown:dd/10000,dropFrom,dropTo,signals,settled,skipped};
}

let curveKey='',curveSamples=[],ledgerPeriod=0,ledgerLimit=5,ledgerKey='';
function markCurve(){
 const n=Number($('liveScrub').value),item=curveSamples[n];
 if(!item)return;
 $('curvePoint').style.left=item.x/6+'%';
 $('curvePoint').style.top=item.y/88*100+'%';
 const caption=n?dateTime(item.row.finished)+' · 第 '+n+' 笔 '+signed(item.change/10000)+' · 累计 '+signed(item.cumulative):
   '起点 · 累计 0.000';
 $('curveCaption').textContent=caption;
 $('liveScrub').setAttribute('aria-valuetext',caption);
}
$('liveScrub').oninput=markCurve;
$('drawdownJump').onclick=()=>{
 $('liveScrub').value=$('drawdownJump').dataset.to;
 markCurve();
 $('liveScrub').focus({preventScroll:true});
};
function paintCurve(period,summary){
 const {settled,total,net,average,drawdown,dropFrom,dropTo}=summary;
 $('liveCurve').hidden=!total;
 if(!total){curveKey='';curveSamples=[];return}
 const key=period+'|'+settled.map(x=>x.row.finished+':'+x.change).join(',');
 if(curveKey===key)return;
 curveKey=key;
 $('liveAverage').textContent=signed(average);
 $('liveDrawdown').textContent=fmt(drawdown,3);
 $('curveDrop').setAttribute('x',dropFrom*600/total);
 $('curveDrop').setAttribute('width',(dropTo-dropFrom)*600/total);
 const jump=$('drawdownJump');
 jump.hidden=drawdown<=0;jump.dataset.to=dropTo;
 if(drawdown>0)jump.textContent='定位回撤 · '+(dropFrom?'第 '+dropFrom+' 笔':'起点')+' 至第 '+dropTo+' 笔';
 $('liveCurve').dataset.loss=String(net<0);
 const points=[{cumulative:0},...settled];
 const lo=Math.min(...points.map(x=>x.cumulative)),hi=Math.max(...points.map(x=>x.cumulative));
 const y=v=>hi===lo?44:80-72*(v-lo)/(hi-lo);
 curveSamples=points.map((item,i)=>({...item,x:i*600/total,y:y(item.cumulative)}));
 $('curvePath').setAttribute('points',curveSamples.map(item=>item.x+','+item.y).join(' '));
 for(const attr of ['y1','y2'])$('curveZero').setAttribute(attr,y(0));
 $('liveScrub').max=String(total);
 $('liveScrub').value=String(total);
 markCurve();
}

function renderLedger(period,summary){
 const list=$('liveRecent'),filter=$('ledgerFilter').value;
 const rows=summary.signals.filter(x=>filter==='all'||(filter==='tracked'?x.row.start!=null:
    filter==='skipped'?x.result==='skipped':x.row.start==null&&x.result!=='skipped'));
 const visible=rows.slice(0,ledgerLimit);
 $('ledgerMore').hidden=rows.length<=ledgerLimit;
 const key=JSON.stringify([period,filter,visible.map(x=>[x.row.t,x.result,x.change,x.row.skip,x.row.best,x.row.worst])]);
 if(ledgerKey===key)return;
 ledgerKey=key;
 list.replaceChildren();
 if(!visible.length)list.textContent=filter==='all'?'暂无现场跟踪记录。':'该分类暂无记录。';
 for(const {row:r,result,change} of visible){
    const item=document.createElement('div'),title=document.createElement('b'),status=document.createElement('b');
    const line=text=>{const el=document.createElement('small');el.textContent=text;item.append(el)};
    title.textContent=dateTime(r.t).slice(0,11)+' · '+sideText(r.side);
    status.textContent=liveResultLabel[result]+(change==null?'':' · '+signed(change/10000));
    status.className=change>0?'up':change<0?'down':'';
    item.append(title,status);
    if(r.start==null){
       line(result==='skipped'?r.skip:result==='pending'?'等回踩和完整分钟线确认':'未记录完整的筛选过程，不推断原因。');
    }else{
       line((period===60?'观察 ':'参考 ')+dateTime(r.start).slice(-8)+'　'+fmt(r.entry)+
          (Number.isFinite(r.spread)?'　点差 '+fmt(r.spread):'')+'　止盈 '+fmt(r.take)+'　止损 '+fmt(r.stop));
       if(r.result)line('退出 '+dateTime(r.finished).slice(-8)+'　'+fmt(r.exit));
       if(result!=='gap'&&Number.isFinite(r.best)&&Number.isFinite(r.worst)){
          line('观察到的最大浮盈 '+signed(r.best)+'　最大浮亏 '+signed(r.worst));
       }
    }
    list.append(item);
 }
}
$('ledgerFilter').onchange=()=>{
 ledgerLimit=5;
 renderLedger(chartSeconds,liveSummary(chartSeconds,marketClock()/1000));
};
$('ledgerMore').onclick=()=>{
 ledgerLimit+=10;
 renderLedger(chartSeconds,liveSummary(chartSeconds,marketClock()/1000));
};
function paintLiveReview(period,s,fresh){
 const short=period===60;
 const summary=liveSummary(period,Math.floor(marketClock()/1000));
 const {local,zones,entries,counts,total,wins,net,skipped}=summary;
 if(ledgerPeriod!==period){
    ledgerPeriod=period;ledgerLimit=5;$('ledgerFilter').value='all';
 }
 const collecting=fresh&&!previewSelected;
 const set=(id,value)=>{if($(id).textContent!==String(value))$(id).textContent=value};
 set('liveReviewTitle',periodText(period)+(short?'观察验证':'入场验证')+' · '+chartFeedName(s));
 set('liveEntryLabel',short?'观察跟踪':'入场参考');
 set('reviewState',previewSelected?'对照预览 · 暂停新增':collecting?'实时记录中':s?.status==='closed'?'休市 · 等待开市':'等待有效报价');
 $('reviewState').dataset.active=String(collecting);
 set('liveZones',zones);set('liveEntries',entries);
 set('liveRatio',total?wins+' / '+total:'—');
 set('liveNet',total?(net>0?'+':'')+fmt(net,3):'—');
 $('liveNet').className=net>0?'up':net<0?'down':'';
 set('liveTakes',counts.take);set('liveStops',counts.stop);set('liveTimeouts',counts.time);
 set('liveActive',counts.open);set('liveGaps',counts.gap);
 paintCurve(period,summary);
 $('zoneDecision').hidden=!skipped.length;
 if(skipped.length){
    const latest=skipped[0].row;
    set('zoneDecision','已跳过 '+skipped.length+' 个 · 最近 '+dateTime(latest.t).slice(0,11)+' '+sideText(latest.side)+'，'+latest.skip);
 }
 const note=!zones?'等待新色块，历史信号不补录。':!entries?'暂未启动跟踪。':
    !total?counts.open?'等触及止盈、止损或到时后统计。':'暂无完整结果，中断不计盈亏。':
    (total>=30?'盈利占比 '+pct(wins,total)+'。':'样本较少，仅展示笔数。')+'中断不计盈亏。';
 set('liveExplanation',note+'按看板买卖价计算，已含点差，单位为美元/盎司。'+(local?'仅在本页打开时采样。':'浏览器存储不可用，仅本页有效。'));
 if(!$('tradeReview').open)return;
 renderLedger(period,summary);
 set('liveMethod','本浏览器最近 120 个现场色块。收盘后 15 秒内看到或在确认窗口核对过才登记。多头买价进、卖价出，空头相反。每笔结束时更新累计净价差，最大回撤按累计值从高点到随后低点的最大跌幅计算，不含持仓中浮亏。报价约每 2.5 秒采样，可能错过瞬间触价。未计滑点和佣金，未连接实际持仓。');
 outcomeSummary(period,summary.settled);
}
const outcomeMemory=new Map();
function tradeOutcomes(period,finished){
 const key=guideKey+'-outcomes-'+period;
 let rows=outcomeMemory.get(period)||[];
 try {
    const raw=JSON.parse(localStorage.getItem(key)||'[]');
    if(Array.isArray(raw)&&raw.length)rows=raw.filter(r=>Array.isArray(r)&&(r.length===3||r.length===4)&&
      Number.isSafeInteger(r[0])&&r[0]%period===0&&r.slice(1).every(v=>v===null||Number.isFinite(v))).slice(-120);
 }catch{}
 const previous=finished?rows.findIndex(r=>r[0]===finished.zone.time):-1;
 if(finished&&(previous<0||rows[previous][1]===null&&!finished.gap&&Number.isFinite(finished.exit))){
    const change=mark=>finished.gap||!Number.isFinite(mark)?null:
      +((mark-finished.entry)*finished.side).toFixed(4);
    const result=[finished.zone.time,change(finished.exit),change(finished.pullbackPrice??finished.exit)];
    if(period===300&&finished.contextEnabled)result.push(change(GoldContext.firstExit(finished)));
    if(previous<0)rows.push(result);else rows[previous]=result;
    rows=rows.slice(-120);
    try{localStorage.setItem(key,JSON.stringify(rows))}catch{}
 }
 outcomeMemory.set(period,rows);
 return rows;
}
function outcomeSummary(period,settled){
 // 只按主卡中已结束的色块配对。旧记录须同时匹配色块时间与常规退出结果。
 const previous=new Map(tradeOutcomes(period).map(r=>[r[0],r]));
 const rows=[];
 for(const {row,change} of settled){
    const old=previous.get(row.t);
    const compatible=Number.isFinite(old?.[1])&&Math.round(old[1]*10000)===change;
    const amount=(price,index)=>price===null?null:Number.isFinite(price)?Math.round((price-row.entry)*row.side*10000):
       compatible&&Number.isFinite(old[index])?Math.round(old[index]*10000):null;
    const values=[change,amount(row.protectedExit,2)];
    if(period===300)values.push(amount(row.combinedExit,3));
    if(values.every(Number.isFinite))rows.push(values);
 }
 const show=i=>rows.filter(r=>r[i]>0).length+' 胜 · '+signed(rows.reduce((sum,r)=>sum+r[i],0)/10000);
 $('exitCounts').textContent=rows.length?'同批 '+rows.length+' 笔 · 常规 '+show(0)+' ｜ 保护 '+show(1):'暂无可完整配对的退出结果。';
 $('contextExits').hidden=period!==300||!rows.length;
 if(period===300&&rows.length)$('contextExits').textContent='同批 '+rows.length+' 笔 · 保护或 30 分钟逆向先到 '+show(2);
 $('exitDetails').textContent='已结束 '+settled.length+' 笔，缺少对照 '+(settled.length-rows.length)+' 笔。'+(period===60?'1 分钟只作观察。':'');
}
function loadBook(period){
 let record={p:null,seen:0,rejected:''};
 if(!guideSource)return record;
 try{
   const saved=JSON.parse(sessionStorage.getItem(guideKey+'-'+period));
   const p=saved?.p,now=marketClock()/1000;
   if(Number.isSafeInteger(saved?.seen)&&saved.seen<=now&&now-saved.seen<7200){
      record.seen=saved.seen;
      if(typeof saved.rejected==='string')record.rejected=saved.rejected;
      if(p?.period===period&&p.zone?.time===record.seen&&p.side===p.zone?.side&&Math.abs(p.side)===1&&
         [p.start,p.end,p.entry,p.risk,p.stop,p.take,p.last,p.guard?.stop,p.guard?.best].every(Number.isFinite)&&
         p.start<=now+2&&p.end===p.start+GoldTrade.config(period).minutes*60&&now-p.end<300&&
         p.risk>0&&p.side*(p.entry-p.stop)>0&&p.side*(p.take-p.entry)>0&&Array.isArray(p.alerts))record.p=p;
   }
 }catch{}
 return record;
}
for(const p of periods)guideBook.set(p,loadBook(p));
function persistBook(seconds){
 try{sessionStorage.setItem(guideKey+'-'+seconds,JSON.stringify(guideBook.get(seconds)))}catch{}
}
function countdownText(seconds){
 const n=Math.max(0,Math.ceil(seconds));
 return pad(Math.floor(n/60))+':'+pad(n%60);
}
function guideAlert(plan,event,title,detail){
 if(onlyD||!cfg.trade||plan.alerts.includes(event))return;
 plan.alerts.push(event);
 const subject=periodText(plan.period)+' · '+title;
 if(cfg.sound)chime();
 desktop('黄金 · '+subject,detail);
 toast(subject+' · '+detail);
}
function zoneAt(s,p,now){
 const candidates=nativeZones(s,p)||[];
 // 同一分钟可能刚出现新框、旧框刚失效。分别记录，不允许旧框在之后的刷新中变成入场。
 for(const item of candidates){
    if(now-item.time>150||now<item.time)continue;
    if(item.quality==='invalid'&&item.invalidAt<=s.time)skipZone(p,item,item.reason);
    else if(item.quality==='confirmed'&&item.minute!==1)skipZone(p,item,'首分钟未收回，仅作观察');
 }
 const z=candidates.at(-1);
 if(!z||now-z.time>2*p+120)return null;
 return z;
}
function enterCheck(record,z,q,now){
 if(!z||z.quality!=='confirmed'||z.time<=record.seen||record.p&&!record.p.finished)return;
 const age=q.time-z.confirmedAt;
 if(age<3||age>13||now-z.confirmedAt>13)return;
 record.seen=z.time;
 const row=registerLiveZone(z.period,z,now,true);
 if(row?.start!=null||row?.skip||row&&row.side!==z.side){
    record.rejected=row?.skip||'本浏览器已登记这次信号，请查看色块明细';
    return;
 }
 const prior=z.period===300?GoldNextCandle.current(q.bars,q.time,now):null;
 record.rejected=GoldTrade.gate(z,q,prior);
 if(record.rejected)skipZone(z.period,z,record.rejected);
 else{
    record.p=GoldTrade.launch(z,q);
    if(z.period===300)record.p.contextEnabled=true;
    reviewPlan(z.period,record.p,q);
    if(z.period===300)guideAlert(record.p,'entry','入场条件满足 · '+(z.side===1?'多头':'空头'),'参考 '+fmt(record.p.entry)+'，请核对终端报价');
 }
}

function exitNote(p,q,now){
 const remaining=p.end-now;
 if(p.gap)return '期间报价中断，需核对终端，无法确认触价';
 if(!q)return '正在等待最新报价';
 const mark=p.side===1?q.bid:q.ask;
 if(p.halfHourAt&&(!p.pullbackAt||p.halfHourAt<=p.pullbackAt))return hm(p.halfHourAt)+' 收盘的 30 分钟走势与跟踪方向相反，核对持仓';
 if(p.pullbackAt)return hm(p.pullbackAt)+' 浮盈回落至保护线，核对平仓';
 if(remaining<=(p.period===60?60:180))return '接近跟踪时限';
 if(Math.abs(mark-p.stop)<=p.risk*.15)return '接近参考止损';
 if(Math.abs(mark-p.take)<=p.risk*.15)return '接近参考止盈';
 return '';
}
function updatePlans(s,now,fresh){
 const current={};
 for(const seconds of periods){
    const record=guideBook.get(seconds),p=record.p;
    const z=fresh&&!previewSelected&&tab==='live'?zoneAt(s,seconds,now):null;
    current[seconds]=z;
    if(z)registerLiveZone(seconds,z,now);
    if(p&&!p.finished){
       GoldTrade.advance(p,s,now,fresh);
       if(seconds===300&&fresh)GoldContext.checkExit(p,s,macroAt(s,s.time));
       if(p.gap)endInterrupted(seconds,p,now);
       else reviewPlan(seconds,p,fresh?s:null);
       const note=exitNote(p,fresh?s:null,now);
       if(p.finished){
          tradeOutcomes(seconds,p);
          if(now<=p.end+10)guideAlert(p,'exit',p.gap?'跟踪中断':seconds===60?'分钟观察结束':'平仓参考',p.reason+'，请核对终端');
       }
       else if(note&&fresh&&!p.gap&&now<p.end){
          const early=p.pullbackAt||p.halfHourAt;
          guideAlert(p,early?'early-exit':'prepare',seconds===60?'短线风险':'准备平仓',note);
       }
    }
    if(p?.finished&&(now-p.finished>=180||z&&z.time>p.finished))record.p=null;
    if(fresh&&!previewSelected&&tab==='live'&&Math.floor(now/60)===Math.floor(s.time/60)){
       if(p&&z?.quality==='confirmed'&&z.time!==p.zone.time&&z.minute===1&&
          (!p.finished||z.confirmedAt<p.finished)&&s.time-z.confirmedAt>=3&&now-z.confirmedAt<=13){
          registerLiveZone(seconds,z,now,true);
          skipZone(seconds,z,'同周期已有跟踪，未重复入场');
       }else if(!p?.finished||z?.confirmedAt>=p.finished)enterCheck(record,z,s,now);
    }
    if(p||record.seen===z?.time)persistBook(seconds);
 }
 return current;
}
function advice(p,z,s,now,fresh,record){
 if(p?.finished)return ['exit',p.gap?'跟踪中断':p.period===60?'分钟观察结束':'平仓参考',p.reason+'，请核对终端。','跟踪已结束'];
 if(p){
   const left='余 '+countdownText(p.end-now);
   if(!fresh||p.gap)return ['wait','暂停跟踪','报价中断，请核对终端是否已触价。',left];
   if(now>=p.end)return ['wait','核对到期报价','等待到期后的首笔有效报价。',left];
   const note=exitNote(p,fresh?s:null,now);
   if(note)return ['exit',p.period===60?'短线风险 · 核对持仓':'准备平仓',note+'。',left];
   if(previewSelected)return ['wait','拟合预览','原信号继续跟踪，预览图不提供入场依据。',left];
   if(p.period===60)return ['observe','短线观察 · '+sideText(p.side),'1 分钟独立入场复核亏损，只跟踪风险。',left];
   if(!p.noEntry&&now<p.zone.confirmedAt+15)return ['ready',p.side>0?'多头入场参考':'空头入场参考',
    '参考 '+fmt(p.entry)+'，请核对终端买卖价。','窗口 '+countdownText(p.zone.confirmedAt+15-now)];
   return ['track','跟踪'+(p.side===1?'多头':'空头'),'入场窗口已过，留意退出条件。',left];
 }
 if(!fresh)return ['idle',s?.status==='closed'?'休市':'暂停提示','等待最新报价和完整 K 线。',''];
 if(previewSelected)return ['idle','拟合预览','拟合轨道可能回算，请退出预览后查看信号。',''];
 if(chartSeconds===60&&verifiedMinutes.at(-1)?.t!==Math.floor(s.time/60)*60-60)return ['wait','核对分钟线','等待数据源确认上一根收盘。',''];
 if(!z)return ['idle',chartSeconds===60?'仅观察':'暂不入场','等 '+periodText(chartSeconds)+' K 线收盘突破。',''];
 if(z.quality==='invalid')return ['idle','暂不入场',z.reason+'，等新色块。','已失效'];
 if(z.quality==='watch'){
   if(z.missing)return ['wait','核对分钟线','收盘数据不完整，暂不判定。',''];
   if(z.side*(s.price-z.edge)<=0)return ['wait','警惕假突破','价格已回到区间，等待收盘核对。',''];
   return ['wait',z.touched?'等待收盘':'等回踩 · '+sideText(z.side),
     '观察价 '+fmt(z.level)+'，等完整分钟线确认。',countdownText(z.nextClose-now)];
 }
 if(z.minute!==1)return ['idle','二次收回 · 观察','未在首分钟确认，不追入。',''];
 if(record.seen===z.time&&record.rejected)return ['idle','已跳过',record.rejected+'。',''];
 if(now-z.confirmedAt<=13&&record.seen<z.time)return ['wait','核对报价','回踩已收回，正在核对价格和点差。',''];
 return ['idle','暂不入场','已过确认窗口，等下次机会。',''];
}
function showGuideMessage([tone,title,detail,clock]){
 $('signalCard').dataset.tone=$('tradeStrip').dataset.tone=tone;
 $('mainState').textContent=title;
 $('stripAction').textContent=(referencePeriod?periodText(chartSeconds)+' · ':'')+title;
 $('mainState').dataset.guide=title;
 $('explain').textContent=$('stripTip').textContent=detail;
 $('stripClock').textContent=clock;
 $('signalCountdown').hidden=!clock;
 $('signalCountdown').textContent=clock;
}
function showGuideNumbers(s,z,p,active){
 const short=chartSeconds===60;
 $('checkTitle').textContent=periodText(chartSeconds)+(short?' · 短线观察与退出风险':' · 入场与平仓参考');
 $('zoneLabel').textContent=periodText(chartSeconds)+'突破';
 $('checkStamp').textContent=chartFeedName(s)+' · '+(s?.time?'北京 '+dateTime(s.time):'等待报价');
 const closed=s?.status==='closed'&&Number.isFinite(s.ask)&&s.ask>=s.bid&&s.bid>0;
 $('costCheck').hidden=!active&&!closed;
 $('spreadLabel').textContent=closed?'休市前最后点差':'当前点差';
 $('quoteSpread').textContent=active||closed?fmt(s.ask-s.bid)+' 美元/盎司':'';
 $('spreadNote').textContent=closed?'休市期间不作为可成交报价。':!active?'':p&&!p.gap?'跟踪价差已含买卖点差，无需重复扣除。':
   '按看板买卖报价计算，实际成本以 MT4 为准。';
 $('zoneValue').dataset.side=z?.side||'';
 $('zoneValue').textContent=z?hm(z.time)+' '+sideText(z.side)+(z.trendAligned?' · 顺势':''):'等待色块';
 $('pullValue').textContent=z?.quality==='invalid'?'已失效':fmt(z?.level);
 $('turnValue').textContent=z?.confirmedAt?hm(z.confirmedAt)+' 收回':z?.missing?'待核对':z?.quality==='invalid'?'已跳过':z?'待收盘':'—';
 $('zoneStep').className=z?'doneStep':'';
 $('pullStep').className=z?.touched||z?.confirmedAt?'doneStep':z?.quality==='watch'?'activeStep':'';
 $('turnStep').className=z?.confirmedAt?'doneStep':z?.touched?'activeStep':'';
 $('guidePrices').hidden=!p;
 $('trackedMove').hidden=$('guardStatus').hidden=$('contextWarning').hidden=true;
 if(p){
    $('guideEntryLabel').textContent=hm(p.start)+(short?' 观察价':p.side>0?' 多头参考':' 空头参考');
    $('guideEntry').textContent=fmt(p.entry);
    $('guideStop').textContent=fmt(p.stop);
    $('guideTake').textContent=fmt(p.take);
    $('guideExitLabel').textContent=p.finished?'结束时报价':p.side>0?'平仓侧 · 卖价':'平仓侧 · 买价';
    const mark=p.gap?null:p.finished?p.exit:active?(p.side===1?s.bid:s.ask):null;
    $('guideExit').textContent=fmt(mark);
    if(Number.isFinite(mark)&&!p.gap){
       const move=(mark-p.entry)*p.side;
       $('trackedMove').hidden=false;
       const timeLabel=p.finished?'结束于 '+dateTime(p.finished).slice(-8):'跟踪至 '+hm(p.end);
       $('trackedMove').textContent='参考价差 '+(move>0?'+':'')+fmt(move)+' 美元/盎司 · '+timeLabel+' 北京时间';
    }
    if(p.halfHourAt&&!p.gap){
       $('contextWarning').hidden=false;
       $('contextWarning').textContent='30 分钟逆向提醒 · 北京 '+hm(p.halfHourAt)+'，平仓侧报价 '+fmt(p.halfHourPrice)+'。仅提示复核，未自动平仓。';
    }
    if(p.guard.protected&&!p.gap){
       $('guardStatus').hidden=false;
       $('guardStatus').textContent=p.pullbackAt?'保护提醒 · '+hm(p.pullbackAt)+' 报价 '+fmt(p.pullbackPrice)+'，核对终端。原参考止损不变。':
         '浮盈保护观察线 '+fmt(p.guard.stop)+' · 随有利方向移动，触及时提醒。';
    }
 }
 $('signalOdds').hidden=true;
 $('sampleLabel').textContent=periodText(chartSeconds)+'色块筛选后 · 常规退出';
 $('sampleRate').textContent=short?'314 / 634 笔盈利':'74 / 126 笔盈利';
 $('sampleDetail').textContent=short?'两年合计每盎司 −193.98 美元，1 分钟只作观察。':
    '两年合计每盎司 +120.94 美元，含持仓浮动的最大回撤 76.35 美元。';
 $('guideNote').textContent='Exness 历史样本 · 2025 年初至 2026-12-10 · 平均入场点差 '+
    (short?'0.208':'0.200')+' 美元/盎司。已计历史买卖价差，未计佣金和滑点。历史比例不能预测本笔盈利。';
 $('historyCheck').textContent=short?
    '历史入场点差范围 0.160–0.500 美元/盎司。634 笔中有 7 笔报价中断超过 10 秒。其余 627 笔中 309 笔盈利。2026 年单独复核 155 / 332 笔盈利，合计每盎司 −228.46 美元。':
    '历史入场点差范围 0.160–0.360 美元/盎司。126 笔中只有 4 笔为 0.200，2026 年 52 笔平均为 0.257。7 笔报价中断超过 10 秒，其余 119 笔中 71 笔盈利。全样本改用保护退出为 80 / 126 笔盈利，保护或半小时逆向先到为 77 / 126 笔盈利。';
 paintLiveReview(chartSeconds,s,active);
 const other=guideBook.get(short?300:60)?.p;
 $('otherGuide').hidden=!other||!!other.finished;
 if(other)$('otherGuide').textContent='查看 '+periodText(other.period)+(other.gap?'断线核对':other.halfHourAt?'大周期风险':other.pullbackAt?'保护提醒':'跟踪')+' ↗';
}
$('otherGuide').onclick=()=>document.querySelector('[data-seconds="'+(chartSeconds===60?300:60)+'"]').click();
$('tradeReview').ontoggle=()=>{
 if($('tradeReview').open){
   paintLiveReview(chartSeconds,view,online&&GoldTrade.fresh(view,Math.floor(marketClock()/1000)));
 }
};

// 只归纳当前确认与已锁定的跟踪状态。云端候选实验不参与看板的交易提示。
function renderDecision(p,z,fresh,record,s){
 const trend=displayedContext;
 const update=(k,v)=>{if($(k).textContent!==v)$(k).textContent=v};
 const ready=fresh&&!previewSelected;
 const side=p&&!p.finished&&!p.gap?p.side:!p&&z&&z.quality!=='invalid'&&!z.missing?z.side:0;
 const against=!!(ready&&trend&&side&&GoldContext.classify(trend,side)==='against');
 $('decisionConflict').hidden=!against;
 $('signalCard').dataset.against=String(against);
 if(against)update('decisionConflict',(side>0?'短线上破':'短线下破')+'与两个大周期相反，方向有分歧。');
 update('decisionTrend',!ready?(s?.status==='closed'?'休市，等待开市':'等待有效行情'):
    '30 分 '+macroSide(trend?.m30)+' · 1 小时 '+macroSide(trend?.h1));
 let setup=ready?'等待收盘突破':'暂停判断';
 if(ready&&z){
    const state=z.quality==='invalid'?'已失效':z.missing?'分钟线待核验':
       z.quality==='watch'?(z.touched?'已回踩，等收盘':'等回踩'):
       z.minute===2?'第二分钟收回，仅观察':record?.seen===z.time&&record.rejected?'筛选未通过':'首分钟已收回';
    setup=sideText(z.side)+' · '+state;
 }
 update('decisionZone',setup);
 let exit='暂无跟踪';
 if(p?.gap)exit='报价中断，请核对终端';
 else if(p?.finished)exit=p.reason;
 else if(p&&!fresh)exit='等待报价恢复';
 else if(p){
    if(p.halfHourAt&&(!p.pullbackAt||p.halfHourAt<=p.pullbackAt))exit='半小时逆向，核对持仓';
    else if(p.pullbackAt)exit='已触及浮盈保护线';
    else if(p.guard?.protected)exit='浮盈保护线 '+fmt(p.guard.stop);
    else exit='止损 '+fmt(p.stop)+' · 止盈 '+fmt(p.take);
 }
 update('decisionExit',exit);
}
function renderTradeGuide(){
 const visible=tab==='live'&&mode==='public';
 $('orderCheck').hidden=$('tradeStrip').hidden=$('decisionContext').hidden=!visible;
 $('signalTitle').textContent=visible?periodText(chartSeconds)+(chartSeconds===60?'观察':'交易提示'):'当前预警';
 const s=view,now=Math.floor(marketClock()/1000);
 const fresh=mode==='public'&&online&&GoldTrade.fresh(s,now);
 const state=mode==='public'?updatePlans(s,now,fresh):{};
 renderNextCandle(s,now,fresh);
 if(!visible){
    $('signalOdds').hidden=true;
    $('signalCountdown').hidden=true;
    $('signalCard').dataset.tone='';
    $('signalCard').dataset.against='';
    $('decisionConflict').hidden=true;
    chart.setGuides(null,null);
    return;
 }
 const record=guideBook.get(chartSeconds);
 const p=record.p;
 const z=p?.zone||state[chartSeconds];
 const mark=z?.quality==='watch'&&Number.isFinite(z.level)&&!z.missing?
    {...z,zoneTime:z.time,stage:z.touched?'touched':'watch',deadline:z.time+120}:null;
 if(!referencePeriod)chart.setGuides(!onlyD&&fresh?mark:null,null,s?.time);
 showGuideMessage(advice(p,z,s,now,fresh,record));
 renderDecision(p,z,fresh,record,s);
 showGuideNumbers(s,z,p,fresh);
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
 $('refPeriod').value=String(referencePeriod?300:chartSeconds);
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
 const ref=last&&bars.find(b=>b.t===last.t-3600)?.c;
 const delta=s.price-ref;
 $('delta').textContent=ref?(delta>=0?'+':'')+delta.toFixed(2)+'  ('+(delta>=0?'+':'')+(delta/ref*100).toFixed(2)+'%) · 近 1 小时':'';
 $('delta').className=ref?(delta>=0?'up':'down'):'';
 $('quotedetail').textContent=replay?'历史卖出报价 · 美元 / 盎司':s.bid?(archive||mode==='mt4'||exnessChart(s)?'卖出价图':'中间价图')+' · 卖出 '+fmt(s.bid)+'　买入 '+fmt(s.ask)+'　点差 '+fmt(s.ask-s.bid):'美元 / 盎司';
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
 positionLayer.render();
 renderTradeGuide();
 paper.paint();
 autoCloud.tick();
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
 const period=displayPeriod();
 const wait=period-((view.status==='open'?Math.max(n,view.time):n)%period);
 const label=period===300?'收盘 ':periodText(period)+'收盘 ';
 $('countdown').textContent=['open','replay'].includes(view.status)?label+pad(Math.floor(wait/60))+':'+pad(wait%60):'已暂停';
}
function pause(){
 playing=false;practicePlayback=false;clearTimeout(timer);$('play').textContent='播放';
 $('paperAuto').setAttribute('aria-pressed','false');
 $('paperAuto').textContent='连续播放';
}
async function loadPlatformState(mode,at,jump){
 return GoldCloud.state(mode,at,jump);
}
async function refresh(force=false,jump=false){
 if(pending&&!force)return;
 const n=++seq; pending=true;
 try{
    if(mode==='replay')at=paper.cursor(at);
    let s=mode==='archive'?await GoldReference.state():await loadPlatformState(mode,at,jump);
    if(n!==seq)return;
    if(mode==='replay'&&paper.replayOpen()){
       const bounded=paper.cursor(s.now);
       if(s.now!==bounded)s=await loadPlatformState('replay',bounded,false);
       if(n!==seq)return;
    }
    online=true;received=Date.now();view=s;
    selectGuideSource(s);
    if(mode==='replay')at=s.now;
    draw(s);
    const next=playing?nextReplayTime(s):null;
    if(next){
        clearTimeout(timer);
        timer=setTimeout(()=>{at=next;refresh(true)},practicePlayback?Number($('paperSpeed').value):1250);
    }
 }catch(err){
    if(n!==seq)return;
    console.error(err);online=false;pause();
    if(mode==='archive'){
       $('status').textContent='档案暂不可用';$('status').className='pill stale';
       $('warning').hidden=false;$('warning').textContent='读取 Exness 档案失败，稍后自动重试。';
       if(!chart.bars.length)chartMessage('暂时无法读取 Exness 档案',true);
       return;
    }
    if(view)view.status='stale';
    if(view&&referencePeriod)drawChart();
    renderSignal(view||{status:'stale',bars:[],alerts:[]});
    renderTradeGuide();
    if(!chart.bars.length)chartMessage(mode==='replay'?'历史回放加载失败，正在重试':'行情暂时无法连接，正在自动重试',true);
    $('status').textContent=mode==='replay'?'回放中断':'连接中断';$('status').className='pill stale';
    $('warning').hidden=false;$('warning').textContent='行情加载失败，正在重试。可先查看历史回放。';
 }finally{if(n===seq){pending=false;paper.paint()}}
}
function switchPage(next){
 if(next!=='log'&&next!=='us30'||mode==='archive'){
    const feed=next==='replay'?'replay':next==='archive'?'archive':cfg.feed;
    if(feed!==mode){
       // 切到回放或其他来源时停止实时取价。这段空白无法用档案报价补记。
       if(mode==='public')for(const period of periods){
          const p=guideBook.get(period).p;
          if(!p||p.finished)continue;
          endInterrupted(period,p,Math.floor(marketClock()/1000));
          persistBook(period);
       }
       if(feed==='replay'&&paper.replayOpen())at=paper.replayOpen().last;
       view=null;mode=feed;online=false;resetMinuteView();forecastCache.clear();
       if(mode==='mt4')chartSeconds=300;
       chart.setData([],[],count);$('tbody').replaceChildren();$('active').replaceChildren();
       $('price').textContent='—';$('symbol').textContent=feed==='archive'?'XAUUSDm':'—';
       $('status').textContent='加载中';$('status').className='pill waiting';document.querySelector('.dot').className='dot waiting';
       for(const key of ['stamp','delta','quotedetail','foot','countdown','minuteNote','warning'])$(key).textContent='';
       $('warning').hidden=true;chartMessage('正在加载行情…');
       $('mainState').textContent='正在连接';$('explain').textContent='正在获取所选来源的报价。';
    }
    $('filterKind').value='';$('filterState').value='';
 }
 tab=next;pause();pageIndex=0;
 referenceLayout();
 positionLayer.render();
 paper.paint();
 renderTradeGuide();
 for(const name of ['live','us30','archive','log','replay'])$(name).classList.toggle('active',name===tab);
 const isUs30=tab==='us30';
 $('us30Page').hidden=!isUs30;
 $('logTitle').hidden=$('statcards').hidden=tab!=='log';
 $('board').hidden=isUs30||tab==='log';
 $('all').hidden=isUs30||tab==='log';
 $('player').hidden=tab!=='replay';
 $('tableTitle').textContent=tab==='log'?'记录明细':'最近预警';
 $('referenceLink').hidden=tab!=='log';
 if(next==='archive')history.replaceState(null,'',location.pathname+location.search+'#archive');
 else if(next==='us30')history.replaceState(null,'',location.pathname+location.search+'#us30');
 else if(location.hash==='#archive'||location.hash==='#us30')history.replaceState(null,'',location.pathname+location.search);
 if(isUs30){
    autoCloud.enterUs30();
    autoCloud.tick();
 }else refresh(true);
 window.scrollTo({top:0});
}
for(const name of ['live','us30','archive','log','replay'])$(name).onclick=()=>switchPage(name);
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
$('bands').onclick=()=>{
 const key=referencePeriod?'higherBands':'bands';
 cfg[key]=!cfg[key];save();drawChart();
};
$('higherZones').onclick=()=>{cfg.higherZones=!cfg.higherZones;save();drawChart()};
$('mt4Preview').onclick=()=>{
 previewSelected=!previewSelected;
 if(!previewSelected&&linkedPreviewPeriod())history.replaceState(null,'',location.pathname+location.search);
 drawChart();renderTradeGuide();
};
window.addEventListener('hashchange',()=>{
 const target=linkedPreviewPeriod();
 if(target){
    previewSelected=true;
    if(displayPeriod()!==target&&mode!=='mt4')document.querySelector('[data-seconds="'+target+'"]').click();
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
    // 全屏时只有图表卡内的元素可见。
    const banner=$('entryBanner'),local=$('toast');
    if(expanded&&banner.parentNode!==card)card.append(banner,local);
    if(!expanded&&banner.parentNode===card){
       $('modal').before(banner);
       $('modal').after(local);
    }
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
$('higherMA').onclick=()=>{showMA=!showMA;drawChart()};
document.querySelectorAll('[data-context-period]').forEach(b=>b.onclick=()=>{
 document.querySelector('[data-seconds="'+b.dataset.contextPeriod+'"]').click();
 $('chartCard').scrollIntoView({block:'nearest'});
});
document.querySelectorAll('[data-seconds]').forEach(b=>b.onclick=()=>{
 const period=Number(b.dataset.seconds);
 if(displayPeriod()===period||b.disabled)return;
 rangeMemory.set(displayPeriod(),rangeIndex);
 referencePeriod=period>=1800?period:0;
 if(!referencePeriod)chartSeconds=period;
 if(referencePeriod&&previewSelected){
    previewSelected=false;
    if(linkedPreviewPeriod())history.replaceState(null,'',location.pathname+location.search);
 }
 rangeIndex=rangeMemory.get(period)??(referencePeriod?3:1);
 if(period===300)count=fiveMinuteRanges[rangeIndex][1];
 if(mode==='replay'){
    pause();
    $('play').disabled=false;
    $('step').disabled=!view||!nextReplayTime(view);
 }
 drawChart();requestMinuteChart();clock();
});
rangeButtons.forEach((b,i)=>b.onclick=()=>{
 rangeIndex=i;
 if(displayPeriod()===300)count=fiveMinuteRanges[i][1];
 drawChart();
 if(chart.span!==chart.count||chart.offset)chart.reset();
});
$('filterKind').onchange=$('filterState').onchange=()=>{pageIndex=0;renderRows()};
$('prev').onclick=()=>{pageIndex--;renderRows()};$('next').onclick=()=>{pageIndex++;renderRows()};
// 登录订单页主动打开的专属图只显示选中的 MT4 账户。私有快照仅保留在内存。
const positionLayer=(()=>{
 const strip=$('positionStrip'),pick=$('positionPick'),toggle=$('positionToggle');
 let chosen='',optionsKey='',enabled=true;
 let linked=false,positions=[],port=null,linkTimer=0,lastSync=0;
 const status=$('accountStatus');
 function clearPrivate(note){
    positions=[];chosen='';lastSync=0;
    status.textContent=note;
    pick.removeAttribute('title');
    for(const id of ['positionEntry','positionStop','positionTake'])$(id).textContent='';
    render();
 }
 function unlink(){
    clearInterval(linkTimer);
    if(port){port.postMessage({type:'disconnect'});port.close();port=null}
    clearPrivate('联动已停止。重新查看请从订单页打开。');
    $('unlinkAccount').hidden=true;
 }
 function connect(){
    const token=/^#mt4positions-([a-f0-9]{32})$/.exec(location.hash);
    if(!token)return;
    history.replaceState(null,'',location.pathname+location.search);
    linked=true;
    status.textContent='正在核对订单页的登录与账户…';
    $('unlinkAccount').onclick=unlink;
    if(!window.opener||location.origin!=='https://yangjiecan.github.io'||location.pathname!=='/gold-watch/'){
       unlink();return;
    }
    const channel=new MessageChannel();
    port=channel.port1;
    window.opener.postMessage({type:'gold-chart-ready',nonce:token[1]},
       'https://gold-orders.gold-watch-3e72c8b84.workers.dev',[channel.port2]);
    window.opener=null;
    const valid=p=>p&&/^\d{4}$/.test(p.ticket)&&/^XAUUSD[mrz]?$/i.test(p.symbol)&&
       [1,-1].includes(p.side)&&Number.isSafeInteger(p.start)&&p.start>0&&
       [p.entry,p.lots].every(n=>Number.isFinite(n)&&n>0)&&
       [p.stop,p.take].every(n=>n===null||(Number.isFinite(n)&&n>0));
    const stale=()=>clearPrivate('持仓更新中断，已隐藏点位，等待订单页恢复。');
    port.onmessage=({data:d})=>{
       if(!port||d?.type==='disconnect'){unlink();return}
       if(d?.type!=='positions'||!Array.isArray(d.orders)||d.orders.length>1000||
          !Number.isSafeInteger(d.asOf)||!Number.isSafeInteger(d.updatedAt)||d.updatedAt<=0||
          Math.abs(Date.now()/1000-d.asOf)>30||!d.orders.every(valid)){stale();return}
       if(lastSync>d.asOf)return;
       lastSync=d.asOf;
       positions=d.orders.map((p,i)=>{
          const side=p.side===1?'做多':'做空',tag='MT4 #'+p.ticket;
          return {p,tag,key:[p.ticket,p.side,p.start,p.entry,i].join('/'),
             title:p.symbol+' · '+side+' '+p.lots+' 手 · 尾号 '+p.ticket+' · '+dateTime(p.start).slice(-8),
             short:side+' '+p.lots+' 手 #'+p.ticket};
       });
       status.textContent=(positions.length?'黄金持仓 '+positions.length+' 笔':'当前账户暂无黄金持仓')+
          ' · 订单变动 北京 '+dateTime(d.updatedAt)+' · 核对 '+dateTime(d.asOf).slice(-8);
       render();
    };
    port.onmessageerror=unlink;
    const openedAt=Date.now();
    function check(){
       if(!port)return;
       if(lastSync?Date.now()/1000-lastSync>30:Date.now()-openedAt>30000)stale();
       port.postMessage({type:'ping'});
    }
    linkTimer=setInterval(check,5000);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('pagehide',unlink,{once:true});
 }
 function render(){
    const here=tab==='live'&&mode==='public';
    $('accountLink').hidden=!here||!linked;
    $('accountGuide').hidden=!here||linked&&!!port;
    const list=linked&&here&&view&&lastSync&&Date.now()/1000-lastSync<=30?positions:[];
    const compact=window.innerWidth<=550;
    const key=(compact?'窄':'宽')+list.map(x=>x.key).join('|');
    if(optionsKey!==key){
       optionsKey=key;
       pick.replaceChildren(...list.map(x=>new Option(compact?x.short:x.title,x.key)));
       $('positionCount').textContent=list.length;
    }
    strip.hidden=!list.length||!chart.bars.length||!!chart.offset||chart.preview;
    const active=list.find(x=>x.key===chosen)||list[0];
    if(!active){
       pick.removeAttribute('title');
       for(const id of ['positionEntry','positionTake','positionStop'])$(id).textContent='';
       chart.setPositions([],linked&&here);return;
    }
    if(pick.value!==active.key)pick.value=active.key;
    pick.title=active.title+' 北京时间 · 开仓 '+fmt(active.p.entry);
    for(const [id,field] of [['positionEntry','entry'],['positionTake','take'],['positionStop','stop']]){
       const value=active.p[field],price=value>0?fmt(value):'未设';
       if($(id).textContent!==price)$(id).textContent=price;
    }
    toggle.setAttribute('aria-pressed',String(enabled));
    const action=enabled?'隐藏点位':'显示点位';
    if(toggle.textContent!==action)toggle.textContent=action;
    const ordered=[active,...list.filter(x=>x!==active)];
    chart.setPositions(enabled?ordered.map(({tag,p})=>({tag,start:p.start,side:p.side,entry:p.entry,
       stop:p.stop,take:p.take})):[],linked);
 }
 function select(key){
    chosen=key;enabled=true;render();
 }
 pick.onchange=()=>select(pick.value);
 toggle.onclick=()=>{enabled=!enabled;render()};
 connect();
 return {render};
})();
// 两种练习账户独立使用浏览器存储。只读看板当前报价；不调用真实订单、预警或复盘写入接口。
const paper=(()=>{
 const engine=window.GoldPaper;
 const initial=10000,books=new Map();
 const type=()=>mode==='replay'?'replay':mode==='public'&&guideSource?'live':null;
 const money=v=>Number.isFinite(v)?(v>0?'+':'')+fmt(v,3):'—';
 const sideName=n=>n===1?'做多':'做空';
 const price=x=>Math.round(x*1000)/1000;
 let openPanel=false,chosen=0,formKey='',lastHistory='',activeKey='';
 function set(id,value){
    const node=$(id);
    if(node.textContent!==String(value))node.textContent=value;
 }
 function message(text='',bad=false){
    $('paperFeedback').hidden=!text;
    $('paperFeedback').dataset.error=String(bad);
    set('paperFeedback',text);
 }
 function empty(){return {balance:initial,position:null,order:null,history:[],count:0,wins:0}}
 function restoreTrade(row){
    const p=engine.restore(row);
    if(p?.mode==='live'&&Number.isFinite(row.requested)&&row.requested>0)p.requested=row.requested;
    return p;
 }
 function read(kind){
    const exness=kind==='live'&&guideSource===guideExnessSource;
    const key=exness?'gold-paper-1-live-exness':'gold-paper-1-'+kind;
    if(!books.has(key))books.set(key,{key,local:true,raw:undefined,data:empty()});
    const book=books.get(key);
    if(!book.local)return book;
    let raw,legacy;
    try{
       raw=localStorage.getItem(key);
       if(book.raw===raw)return book;
       // 首次切换只带入已结算的余额与成交记录。原账户原样保留，避免旧仓、挂单跨源成交。
       if(exness&&raw===null)legacy=localStorage.getItem('gold-paper-1-live');
    }catch{book.local=false;return book}
    book.raw=raw;book.invalid=false;
    if(raw===null&&legacy==null){book.data=empty();return book}
    try{
       const state=JSON.parse(legacy??raw);
       if(!Number.isFinite(state.balance)||!Number.isSafeInteger(state.count)||state.count<0||
          !Number.isSafeInteger(state.wins)||state.wins<0||state.wins>state.count||
          !Array.isArray(state.history)||state.history.length!==Math.min(100,state.count))throw Error();
       const isolated=legacy!=null?!!(state.position||state.order):state.isolated===true;
       if(legacy!=null)state.position=state.order=null;
       const position=restoreTrade(state.position);
       if(state.position!=null&&(!position||position.finished||position.mode!==kind||
          kind==='live'&&position.source!==(exness?guideExnessSource:guideScoreSource)))throw Error();
       const order=state.order??null;
       if(order!==null){
          if(position||kind!=='live'||state.balance<=0)throw Error();
          checkOrder(order);
       }
       const history=state.history.map(restoreTrade);
       if(history.some(p=>!p?.finished||p.mode!==kind))throw Error();
       book.data={position,order,history,balance:state.balance,count:state.count,wins:state.wins};
       if(exness&&isolated)book.data.isolated=true;
    }catch{book.invalid=true;book.data=empty()}
    if(legacy!=null&&!book.invalid)write(book);
    return book;
 }
 function write(book){
    if(!book.local)return;
    try{
       if(localStorage.getItem(book.key)!==book.raw){
          book.raw=undefined;
          throw Error('其他标签页更新了模拟账户，已取消本次操作。');
       }
       const raw=JSON.stringify(book.data);
       localStorage.setItem(book.key,raw);book.raw=raw;
    }catch(e){
       if(book.raw===undefined)throw e;
       book.local=false;
    }
 }
 function number(id,optional=false){
    const input=$(id);
    if(input.validity.badInput||!input.validity.valid)throw Error('请检查'+input.parentElement.textContent.trim()+'，数值或精度不正确。');
    if(optional&&!input.value)return null;
    if(!Number.isFinite(input.valueAsNumber))throw Error('请输入有效数值。');
    return input.valueAsNumber;
 }
 function limits(){return {stop:number('paperStop',true),take:number('paperTake',true)}}
 function requestedPrice(){
    const s=$('paperPrice').value.trim();
    if(!s)return null;
    // 允许直接粘贴看板上带千分位的价格。输入有误时绝不回退为市价单。
    const value=Number(s.replaceAll(',',''));
    if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,3})?$/.test(s)||!(value>0)||!Number.isSafeInteger(Math.round(value*1000)))
       throw Error('下单价请填正数，最多保留 3 位小数。');
    return value;
 }
 function checkOrder(o){
    if((o.source??guideScoreSource)!==(guideSource??guideScoreSource))throw Error('挂单与行情来源不一致。');
    if(o.mode!=='live'||![60,300,1800,3600].includes(o.period)||![1,-1].includes(o.side)||
       !Number.isSafeInteger(o.placed)||o.placed<=0||o.placed>=1e11||
       (o.after!=null&&(!Number.isFinite(o.after)||o.after<o.placed||o.after>o.placed+10))||
       !Number.isFinite(o.lots)||o.lots<.01||o.lots>1||Math.abs(o.lots*100-Math.round(o.lots*100))>1e-9||
       ![o.target,o.reference].every(x=>Number.isFinite(x)&&x>0)||price(o.target)!==o.target||
       ![o.stop,o.take].every(x=>x===null||Number.isFinite(x)&&x>0))throw Error('请检查模拟挂单的方向、手数和价格。');
    if(o.target===o.reference)throw Error('下单价与当前报价相同，立即成交请将下单价留空。');
    if(o.stop!==null&&o.side*(o.target-o.stop)<=0)throw Error(o.side===1?'做多止损需低于下单价。':'做空止损需高于下单价。');
    if(o.take!==null&&o.side*(o.take-o.target)<=0)throw Error(o.side===1?'做多止盈需高于下单价。':'做空止盈需低于下单价。');
 }
 const entryQuote=(side,q)=>side===1?q.ask:q.bid;
 const orderRule=o=>(o.side===1?'买入价':'卖出价')+(o.target>o.reference?' ≥ ':' ≤ ')+fmt(o.target);
 function makeOrder(q,now,target){
    const o={...ticket('live'),source:q.source,target,placed:now,after:Math.max(now,view.time),reference:entryQuote(chosen,q)};
    checkOrder(o);
    if(o.stop!==null&&price(o.side*(target-o.stop))<=price(q.ask-q.bid))throw Error('止损与下单价的距离需大于当前点差。');
    return o;
 }
 // 行情时间偶尔领先设备数秒。按原时间保留短队列，到时再交给原有报价校验。
 const quotes=[];
 function liveQuote(now){
    const {time,status,source,symbol,price,bid,ask}=view;
    if(quotes.length&&quotes.at(-1).source!==source)quotes.length=0;
    const tail=quotes.at(-1);
    if(status!=='open'||view.waitingForBar||view.replay||view.archive||view.mode==='replay'||
       view.delayed||view.historical||source!==guideSource||source===guideExnessSource&&view.mode!=='live'||
       symbol!=='XAUUSD'||![time,bid,ask,price].every(Number.isFinite)||
       time>now+10||time<now-10||bid<=0||price<bid||price>ask||time<tail?.time){
       quotes.length=0;return;
    }
    if(time!==tail?.time)quotes.push({time,status,source,symbol,price,bid,ask,mode:view.mode,seen:now});
    else Object.assign(tail,{price,bid,ask});
    while(quotes.length>1&&(quotes[1].time<=now||quotes.length>12))quotes.shift();
    const first=quotes[0];
    if(now-first.seen<=10&&engine.valid('live',first,now))return first;
 }
 function source(kind,p){
    const now=kind==='live'?Math.floor(marketClock()/1000):view?.now;
    if(!view||!online||kind!=='live')quotes.length=0;
    if(!view||!online)return {now};
    if(kind==='live')return {q:liveQuote(now),now};
    if(!replayMinuteFile||view.status!=='replay')return {now};
    const row=replayMinuteFile[replayMinuteIndex(now)-1];
    if(!row)return {now};
    const bid=row[4]/1000;
    const spread=p?.spread??($('paperSpread').validity.valid?$('paperSpread').valueAsNumber:NaN);
    return {now,q:{time:row[0]+60,bid,ask:price(bid+spread),status:'replay',source:'Exness'}};
 }
 function settle(book){
    const a=book.data,p=a.position;
    a.balance=price(a.balance+p.net);
    a.count++;
    if(p.net>0)a.wins++;
    a.history.unshift(p);
    a.history.length=Math.min(a.history.length,100);
    a.position=null;
    write(book);
    const msg='模拟'+p.reason+' · '+fmt(p.exit)+' · '+money(p.net)+' 美元'+
       (p.ambiguous?' · 同分钟双触，按止损优先':'')+(p.gap?' · 期间有报价缺口':'');
    message(msg);
    if(p.mode==='replay')pause();
    if(p.mode==='live'){
       const reason=p.reason==='手动平仓'?'':' · '+p.reason;
       toast('手动模拟已平仓 · '+sideName(p.side)+' '+p.lots.toFixed(2)+' 手'+reason+
          ' · 开仓 '+fmt(p.entry)+' → 平仓 '+fmt(p.exit)+' · 盈亏 '+money(p.net)+' 美元'+(p.gap?' · 期间有报价缺口':''));
    }else if(!openPanel)toast(msg);
 }
 function sync(kind,book,q,now){
    const o=book.data.order;
    if(o){
       // 挂单只看确认后新收到的实时双边报价，不用历史高低价推断触发。
       if(kind!=='live'||!engine.valid(kind,q,now)||(o.source??guideScoreSource)!==q.source||q.time<=(o.after??o.placed))return;
       const value=entryQuote(o.side,q);
       if(o.target>o.reference?value<o.target:value>o.target)return;
       let filled;
       try{
          if(o.take!==null&&o.side*(o.take-value)<=0)throw Error();
          filled=engine.open(o,q,now);
          filled.requested=o.target;
       }catch{
          // 跳价穿过保护价时不伪造一个已不可能的开仓价。
          filled=null;
       }
       book.data.order=null;book.data.position=filled;
       write(book);
       const msg=filled?'模拟挂单已成交 · '+sideName(o.side)+' '+o.lots.toFixed(2)+' 手 · 成交价 '+fmt(filled.entry):
          '已撤销模拟挂单，触发时的报价已越过止盈或止损，未开仓。';
       message(msg,!filled);
       if(!openPanel||tab!=='live')toast(msg);
       return;
    }
    const p=book.data.position;
    if(!p||!engine.valid(kind,q,now)||q.time<p.last)return;
    const last=p.last,oldMark=p.trace?.at(-1)?.[1];
    let bars=[];
    if(kind==='replay'&&q.time>last){
       const i=replayMinuteIndex(last),end=replayMinuteIndex(q.time);
       bars=replayMinuteFile.slice(i,end).map(([t,o,h,l,c])=>({t,o:o/1000,h:h/1000,l:l/1000,c:c/1000}));
    }
    engine.update(p,q,now,bars);
    if(p.finished)settle(book);
    else if(last!==p.last||oldMark!==p.trace?.at(-1)?.[1])write(book);
 }
 function ticket(kind){
    return {mode:kind,period:displayPeriod(),lots:number('paperLots'),side:chosen,...limits()};
 }
 function direction(n){
    chosen=n;
    $('paperBuy').setAttribute('aria-pressed',String(n===1));
    $('paperSell').setAttribute('aria-pressed',String(n===-1));
    set('paperSubmit',n?'确认模拟'+sideName(n):'确认模拟下单');
 }
 function fillInputs(kind,p,order){
    const key=kind+'-'+(order?'order-'+JSON.stringify(order):(p?.start??'empty'));
    if(formKey===key)return;
    if(!formKey.startsWith(kind+'-')){
       hideInspect();message();$('paperConfirm').hidden=true;
       $('paperReview').open=false;
       $('paperSpread').value='0.200';
       $('paperLots').value='0.01';
    }
    formKey=key;
    direction(0);
    $('paperPrice').value='';
    if(p){
       $('paperLots').value=p.lots.toFixed(2);
       if(kind==='replay')$('paperSpread').value=p.spread.toFixed(3);
    }
    $('paperStop').value=p?.stop?.toFixed(3)??'';
    $('paperTake').value=p?.take?.toFixed(3)??'';
 }
 // 复盘只读价格轨迹。三笔教学数据不进入账户、行情、信号或任何真实交易路径。
 function example(index){
    const [side,reason,marks]=[
       [1,'止盈',[99.8,99.55,99.48,99.31,99.65,99.94,100.18,100.65,100.42,100.77,101.12,101.55,102]],
       [-1,'止损',[100.2,100.05,99.84,99.58,99.40,99.92,100.10,100.48,100.42,100.79,101]],
       [1,'手动平仓',[99.8,99.77,99.98,100.42,100.64,100.73,100.62,100.34,100.41,100.25,100.15,99.94]]
    ][index];
    const trace=marks.map((x,i)=>[i*3,price(x+3600)]);
    const p={mode:'example',side,reason,entry:3700,stop:3700-side,take:3700+side*2,lots:.01,
       spread:.2,trace,exit:trace.at(-1)[1]};
    p.net=engine.pnl(p,p.exit);
    return p;
 }
 let inspecting=null,inspectTimer=null,plotCache='';
 function series(p){
    const pts=(p.trace||[]).map(([t,v])=>({t,v,n:engine.pnl(p,v)}));
    if(!pts.length)return [];
    const lower=Math.min(0,...pts.map(x=>x.n)),upper=Math.max(0,...pts.map(x=>x.n));
    const scale=n=>upper===lower?44:80-72*(n-lower)/(upper-lower);
    pts.forEach((x,i)=>{x.y=scale(x.n);x.x=pts.length>1?600*i/(pts.length-1):300});
    return {pts,zero:scale(0),peak:upper,trough:lower};
 }
 function moveDot(id,d){
    const marker=$(id).querySelector('i');
    marker.style.left=d.x/6+'%';marker.style.top=d.y/88*100+'%';
 }
 function showPlot(id,p,trace){
    const root=$(id),plot=root.querySelector('.pnlPlot');
    const {pts,zero,peak,trough}=trace;
    plot.hidden=!pts;
    if(!pts)return;
    plot.dataset.negative=String(pts.at(-1).n<0);
    for(const k of ['y1','y2'])plot.querySelector('line').setAttribute(k,zero);
    plot.querySelector('polyline').setAttribute('points',pts.map(d=>d.x+','+d.y).join(' '));
    moveDot(id,pts.at(-1));
    const parts=['最大浮盈 '+money(peak),'最大浮亏 '+money(trough)];
    if(p.compressed)parts.push('长记录已抽样');
    if(p.gap)parts.push('含报价缺口');
    set(id==='paperTrack'?'trackRange':'inspectRange',parts.join('　'));
 }
 function track(p,good,now,net){
    $('paperTrack').hidden=!p;
    if(!p){plotCache='';return}
    const key=[p.mode,p.start,p.last,p.trace?.length,net,p.gap].join('/');
    let label=good?'北京 '+dateTime(p.last).slice(-8):'报价暂停';
    if(p.mode==='live'&&good)label+=' · '+Math.max(0,Math.floor(now-p.last))+' 秒前';
    if(p.mode==='replay')label+=' · '+(playing?'历史行情播放中':'回放已暂停');
    set('trackTime',label);
    color('trackValue',net);
    if(plotCache===key)return;
    plotCache=key;
    showPlot('paperTrack',p,series(p));
 }
 function stopInspect(){
    clearTimeout(inspectTimer);
    inspectTimer=null;set('playInspect','播放复盘');
 }
 function hideInspect(){
    stopInspect();inspecting=null;$('paperInspect').hidden=true;
 }
 function scrubInspect(){
    if(!inspecting)return;
    const {p,trace}=inspecting,i=Number($('inspectSlider').value);
    const dot=trace.pts?.[i];
    if(!dot)return;
    moveDot('paperInspect',dot);
    const t=p.mode==='example'?'第 '+dot.t+' 秒':dateTime(dot.t);
    const caption=t+' · 平仓侧 '+fmt(dot.v)+' · '+(i+1)+'/'+trace.pts.length;
    set('inspectTime',caption);
    color('inspectValue',dot.n);
    $('inspectSlider').setAttribute('aria-valuetext',caption+'，盈亏 '+money(dot.n)+' 美元');
 }
 function inspectTrade(p,scroll=true){
    if(mode==='replay')pause();
    stopInspect();
    const demo=p.mode==='example',trace=series(p);
    inspecting={p,trace};
    $('paperInspect').hidden=false;
    $('examplePicker').hidden=!demo;
    set('inspectTitle',demo?'教学示例 · 不计成绩':(p.mode==='replay'?'回放':'实时')+'模拟 · 单笔复盘');
    set('inspectInfo',sideName(p.side)+' '+p.lots.toFixed(2)+' 手'+(p.requested?' · 下单价 '+fmt(p.requested):'')+' · 开仓 '+fmt(p.entry)+' · 点差 '+fmt(p.spread)+
       ' · '+p.reason+' '+fmt(p.exit)+' · '+money(p.net)+' 美元');
    showPlot('paperInspect',p,trace);
    const n=trace.pts?.length||0;
    const slider=$('inspectSlider');
    slider.max=String(Math.max(0,n-1));slider.value=slider.max;
    $('playInspect').disabled=n<2;
    set('inspectNote',demo?'虚拟示例，滑动曲线或播放，查看报价和盈亏的变化。':
       !n?'旧单未记录过程，仅展示开仓和平仓价格。':
       (p.ambiguous?'同分钟双触按止损计。':'')+'横轴按采样点排列。'+
       (p.mode==='replay'?'取每分钟收盘或该分钟触发退出的价格。':'按看板实际收到的报价记录。'));
    if(n)scrubInspect();
    else{set('inspectRange','');set('inspectTime','无中间报价');color('inspectValue',p.net)}
    if(scroll)requestAnimationFrame(()=>$('paperInspect').scrollIntoView({block:'nearest'}));
 }
 $('paperExamples').onclick=()=>{
    $('examplePicker').value='0';inspectTrade(example(0));
 };
 $('examplePicker').onchange=()=>inspectTrade(example(Number($('examplePicker').value)),false);
 $('closeInspect').onclick=hideInspect;
 $('inspectSlider').oninput=()=>{stopInspect();scrubInspect()};
 $('playInspect').onclick=()=>{
    if(inspectTimer!==null){stopInspect();return}
    const slider=$('inspectSlider');
    if(!inspecting||!Number(slider.max))return;
    if(slider.value===slider.max)slider.value='0';
    scrubInspect();
    set('playInspect','暂停复盘');
    function advance(){
       if(!inspecting)return;
       slider.stepUp();scrubInspect();
       if(slider.value===slider.max){stopInspect();return}
       queue();
    }
    function queue(){inspectTimer=setTimeout(advance,Math.max(85,Math.min(450,12000/Number(slider.max))))}
    queue();
 };
 function history(kind,a){
    set('paperSummary','模拟成交记录 · '+a.count+' 笔已平仓');
    const key=kind+'|'+a.count+'|'+a.balance+'|'+a.history[0]?.finished;
    if(key===lastHistory)return;
    lastHistory=key;
    const box=$('paperHistory');
    box.replaceChildren();
    const gaps=a.history.filter(p=>p.gap).length;
    let sum=0,peak=0,drawdown=0;
    for(const p of [...a.history].reverse()){
       sum=price(sum+p.net);peak=Math.max(peak,sum);drawdown=Math.max(drawdown,peak-sum);
    }
    set('paperResults',a.count?'盈利 '+a.wins+' / '+a.count+' 笔 · 累计 '+money(a.balance-initial)+' 美元。最近 '+a.history.length+
       ' 笔平均每笔 '+money(sum/a.history.length)+' 美元，按平仓顺序最大回撤 '+fmt(drawdown)+' 美元。'+
       (gaps?'其中 '+gaps+' 笔有报价缺口。':''):'这个模拟账户还没有平仓记录。');
    for(const p of a.history){
       const row=document.createElement('div'),name=document.createElement('b'),net=document.createElement('b');
       const line=text=>{const node=document.createElement('small');node.textContent=text;row.append(node)};
       name.textContent=sideName(p.side)+' '+p.lots.toFixed(2)+' 手 · '+p.reason;
       net.textContent=money(p.net)+' 美元';net.className=p.net>0?'up':p.net<0?'down':'';
       row.append(name,net);
       line((p.requested?'挂单价 '+fmt(p.requested)+'　':'')+'开 '+dateTime(p.start)+'　'+fmt(p.entry)+'　平 '+dateTime(p.finished)+'　'+fmt(p.exit));
       const origin=kind==='live'?(p.source===guideExnessSource?'Exness · ':'ScoreCM · '):'';
       line(origin+periodText(p.period)+'图 · 入场点差 '+fmt(p.spread)+' · 止损 '+fmt(p.stop)+' · 止盈 '+fmt(p.take)+
           (p.ambiguous?' · 同分钟双触按止损':'')+(p.gap?' · 报价有缺口':''));
       const replay=document.createElement('button');
       replay.type='button';replay.textContent='复盘';
       replay.setAttribute('aria-label','复盘 '+dateTime(p.start)+' 的模拟交易');
       replay.onclick=()=>inspectTrade(p);
       row.append(replay);
       box.append(row);
    }
 }
 function prefillPlan(){
    const p=guideBook.get(300)?.p;
    if(!p||p.gap||p.finished||p.noEntry||previewSelected||chartSeconds!==300||referencePeriod||
       marketClock()/1000>=p.zone.confirmedAt+15)return null;
    return p;
 }
 function estimate(kind,p,q,now){
    try{
       const lots=number('paperLots');
       const target=kind==='live'&&!p?requestedPrice():null;
       const order=target!==null&&chosen?makeOrder(q,now,target):null;
       const calc=p?{...p,trace:p.trace.slice()}:order?{...order,entry:target}:chosen?engine.open(ticket(kind),q,now):null;
       if(p)engine.amend(calc,limits(),q,now);
       if(order)set('paperTrigger',orderRule(order)+' 时模拟'+sideName(order.side)+'，按触发时的报价成交，可能与下单价不同。');
       const cost=price(lots*100*(q.ask-q.bid));
       const parts=[Math.round(lots*100)+' 盎司', (p||order?'当前':'开仓')+'点差成本 '+fmt(cost)+' 美元'];
       if(order&&(calc.stop!==null||calc.take!==null))parts.push('按下单价估算');
       if(calc){
          for(const [name,v] of [['止损',calc.stop],['止盈',calc.take]]){
             if(v!=null)parts.push('按'+name+'价 '+money(engine.pnl(calc,v))+' 美元');
          }
       }
       set('paperEstimate',parts.join(' · '));
       return !!calc;
    }catch(e){
       if(!$('paperTrigger').hidden&&$('paperPrice').value.trim()){
          $('paperTrigger').dataset.error='true';set('paperTrigger',e.message);set('paperEstimate','');
       }else set('paperEstimate',e.message);
       return false;
    }
 }
 function color(id,x){
    const node=$(id),previous=Number(node.dataset.last);
    if(['trackValue','paperFloat','paperMiniNet','paperPreviewAmount','paperLongNet','paperShortNet'].includes(id)&&Number.isFinite(previous)&&Number.isFinite(x)&&previous!==x){
       node.removeAttribute('data-flash');
       void node.offsetWidth;
       node.dataset.flash=x>previous?'rise':'fall';
    }
    if(x==null)delete node.dataset.last;else if(previous!==x)node.dataset.last=String(x);
    set(id,x==null?'—':money(x));
    $(id).className=x>0?'up':x<0?'down':'';
 }
 // 试算只读取草稿或挂单，按持仓平仓侧的报价计价，不扣第二次点差。
 function previewPrice(live,order,q){
    if(!live)return null;
    let entry,lots;
    try{
       entry=order?.target??requestedPrice();
       if(entry===null)return null;
       lots=order?.lots??number('paperLots');
    }catch{return null}
    const side=order?.side??chosen;
    const buy=engine.pnl({entry,lots,side:1},q?.bid);
    const sell=engine.pnl({entry,lots,side:-1},q?.ask);
    return {entry,lots,side,buy,sell,net:side===1?buy:side===-1?sell:null};
 }
 function drawPreview(preview,q,waiting){
    const selected=!!preview?.side;
    $('paperFloatStat').hidden=selected;
    $('paperPreviewStat').hidden=!selected;
    color('paperPreviewAmount',preview?.net??null);
    $('paperPreview').hidden=!preview;
    if(!preview)return;
    const {entry,lots,side,buy,sell}=preview;
    set('paperPreviewBase','假设开仓 '+fmt(entry)+' · '+lots.toFixed(2)+' 手');
    set('paperPreviewTime',q?'北京 '+dateTime(q.time).slice(-8):'等待有效报价');
    $('paperPreviewLong').hidden=side===-1;
    $('paperPreviewShort').hidden=side===1;
    set('paperLongMark','当前卖出价 '+fmt(q?.bid));
    set('paperShortMark','当前买入价 '+fmt(q?.ask));
    color('paperLongNet',buy);color('paperShortNet',sell);
    set('paperPreviewNote',(waiting?'挂单尚未成交。':'无需下单即可试算。')+'盈亏已含点差，不计入余额和净值。');
 }
 function availableTime(){
    return replayMinuteFile?.at(-1)?.[0]+60;
 }
 function drawPaper(){
    const kind=type(),replay=kind==='replay';
    const visible=!!kind&&tab!=='log';
    $('paperToggle').hidden=$('paperDock').hidden=!visible;
    if(!visible)hideInspect();
    if(!kind)return;
    const book=read(kind),a=book.data;
    if(activeKey!==book.key){
       activeKey=book.key;
       formKey=lastHistory=plotCache='';
       quotes.length=0;
    }
    fillInputs(kind,a.position,a.order);
    const {q,now}=source(kind,a.position);
    if(!book.invalid)sync(kind,book,q,now);
    const p=a.position,o=a.order;
    fillInputs(kind,p,o);
    if(!visible)return;
    const good=!book.invalid&&engine.valid(kind,q,now)&&(!p||q.time>=p.last);
    const canAct=good&&(!replay||!pending)&&(!p||p.last===q.time);
    const mark=p&&good?(p.side===1?q.bid:q.ask):null;
    $('paperMini').hidden=openPanel;
    const floating=p?engine.pnl(p,mark):0;
    const preview=previewPrice(!replay&&!p&&!book.invalid,o,good?q:null);
    drawPreview(preview,good?q:null,!!o);
    const end=replay&&now>=availableTime();
    set('paperName',replay?'回放模拟':'手动模拟');
    set('paperMode','虚拟美元');
    set('paperCompact',p?sideName(p.side)+' '+p.lots.toFixed(2)+' 手 · 浮盈亏':
       preview?.side?sideName(preview.side)+(o?'挂单':'')+' '+preview.lots.toFixed(2)+' 手 · '+
          (o?orderRule(o):fmt(preview.entry))+' · 试算盈亏'+(good?'':' · 待报价'):'余额 '+fmt(a.balance,3));
    color('paperMiniNet',p?floating:preview?.net??null);
    $('paperMiniNet').hidden=!p&&!preview?.side;
    $('paperPractice').hidden=replay||!!p||!!o;
    set('paperToggleText',p?'模拟持仓':o?'模拟挂单':'模拟下单');
    set('paperManage',openPanel?'收起':p?'管理持仓':o?'管理挂单':'展开模拟');
    for(const id of ['paperToggle','paperManage'])$(id).setAttribute('aria-expanded',String(openPanel));
    $('paperPanel').hidden=!openPanel;
    if(!openPanel)return;
    set('paperBalance',fmt(a.balance,3));
    set('paperEquity',floating==null?'—':fmt(price(a.balance+floating),3));
    color('paperRealized',price(a.balance-initial));
    color('paperFloat',floating);
    let sourceNote;
    if(book.invalid)sourceNote='本地模拟记录无法核对，已暂停操作。可以重置这个模拟账户。';
    else if(replay){
       sourceNote=good?'Exness · 北京 '+dateTime(q.time)+' · 1 分钟收盘卖价 '+fmt(q.bid)+'，买价按假设点差计算。':
         !replayMinuteFile?'正在读取回放分钟线…':'请检查假设点差，或前进到有完整行情的分钟。';
       if(good&&displayPeriod()>60)sourceNote+='图上末根与模拟报价的收盘时间可能不同。';
       if(end)sourceNote+='已到回放末尾。';
    }else sourceNote=good?(q.source===guideExnessSource?'Exness':'ScoreCM')+' · 北京 '+dateTime(q.time)+' · 点差 '+fmt(q.ask-q.bid)+' 美元/盎司。':
       view?.status==='closed'?'休市，实时模拟暂停。可去历史回放练习。':
       p||o?'等待最新有效报价，已暂停模拟成交。':'暂时没有有效报价。可以先填下单价，报价恢复后再确认。';
    if(!replay&&!book.invalid&&quotes.length&&view.time>now){
       sourceNote=good?sourceNote+' 模拟报价比图表晚 '+(view.time-q.time)+' 秒，以本面板为准。':
          '行情时间领先本机，等待报价生效。'+(p||o?'模拟成交暂停。':'可先填写下单价。');
    }
    if(a.isolated)sourceNote+=' 已沿用结算余额与历史记录，ScoreCM 旧持仓和挂单未迁移。';
    if(p?.gap)sourceNote+=' 报价有缺口，期间是否触价无法核对。';
    if(!book.local)sourceNote+=' 浏览器存储不可用，关闭后记录将丢失。';
    if(!replay&&read('replay').data.position)sourceNote+=' 回放另有模拟持仓。';
    if(replay&&guideSource&&read('live').data.position)sourceNote+=' 实时模拟持仓已暂停跟踪。';
    if(replay&&guideSource&&read('live').data.order)sourceNote+=' 实时挂单暂停，回到实时看板后继续。';
    if(chart.offset>0)sourceNote+='下单按面板报价，图表已移到历史时段。';
    set('paperSource',sourceNote);
    $('paperSides').hidden=!!p||!!o;
    $('paperPending').hidden=!o;
    $('paperFields').hidden=!!o;
    if(o){
       set('paperPendingSide',(good?'等待到价':'等待报价')+' · '+sideName(o.side)+' '+o.lots.toFixed(2)+' 手');
       set('paperPendingPrice',orderRule(o)+(good?' · 当前 '+fmt(entryQuote(o.side,q)):''));
       set('paperPendingInfo','北京 '+dateTime(o.placed)+' 挂单 · 止损 '+fmt(o.stop)+' · 止盈 '+fmt(o.take)+'。仅在实时看板收到有效报价时触发。');
    }
    const custom=!replay&&!p&&!o&&!!$('paperPrice').value.trim();
    $('paperPriceBox').hidden=$('paperTrigger').hidden=replay||!!p||!!o;
    if(!replay&&!p&&!o){
       $('paperTrigger').dataset.order=String(custom);
       $('paperTrigger').dataset.error='false';
       set('paperTrigger',!custom?'填下单价即可实时试算盈亏，留空按市价成交。':
          !chosen?'请选择做多或做空，核对触发条件后再挂单。':'等待有效报价后显示挂单条件。');
       set('paperSubmit',custom?'确认模拟挂单':chosen?'确认模拟'+sideName(chosen):'确认模拟下单');
    }
    $('paperPosition').hidden=!p;
    $('paperLots').disabled=$('paperSpread').disabled=!!p;
    $('paperSpreadBox').hidden=!replay;
    $('paperPrefill').hidden=!!p||!!o||custom||replay||!canAct||!prefillPlan();
    track(p,good,now,floating);
    $('paperTransport').hidden=!replay;
    $('autoStartLabel').hidden=!!p;
    $('paperStep').disabled=!replayMinuteFile||!view||pending||end;
    $('paperAuto').disabled=!playing&&$('paperStep').disabled;
    $('paperAuto').setAttribute('aria-pressed',String(playing));
    set('paperAuto',playing?'暂停播放':'连续播放');
    if(replay&&view&&replayMinuteFile){
       const next=replayMinuteFile[replayMinuteIndex(view.now)];
       set('paperStep',next&&next[0]>view.now?'下一有效分钟':'前进 1 分钟');
    }
    $('paperSubmit').hidden=!!p||!!o;
    $('paperClose').hidden=$('paperAmend').hidden=!p;
    $('paperClose').disabled=!p||!canAct;
    set('paperAsk',good?fmt(q.ask):'—');set('paperBid',good?fmt(q.bid):'—');
    if(p){
       set('paperSide',sideName(p.side)+' '+p.lots.toFixed(2)+' 手');
       set('paperEntry',(p.requested?'挂单价 '+fmt(p.requested)+' · ':'')+'开仓 '+fmt(p.entry)+' · '+dateTime(p.start));
       set('paperMark','平仓侧 '+fmt(mark));
    }
    const allowed=canAct&&!o&&estimate(kind,p,q,now);
    if(!canAct||o)set('paperEstimate','');
    if(!p&&a.balance<=0)set('paperEstimate','虚拟余额不足，可重置模拟账户。');
    $('paperSubmit').disabled=!allowed||!!p||end||a.balance<=0;
    $('paperAmend').disabled=!allowed||!p;
    history(kind,a);
    const method=replay?'回放点差开仓后固定。逐分钟检查触价，同分钟双触先计止损，跳空按开盘报价。':
        '止盈止损按收到的买卖价触发，断线、离开实时行情或关闭页面会漏掉期间行情。';
    set('paperRules','仅本浏览器练习，不发送真实订单。初始 10,000 美元，每手 100 盎司，手数 0.01–1.00，一次一笔。'+method+
       '不计保证金、佣金、隔夜费和额外滑点。');
 }
 function paint(){
    try{drawPaper()}catch(e){
       for(const id of ['paperSubmit','paperClose','paperAmend'])$(id).disabled=true;
       message('模拟账户已暂停，请重新加载或检查报价。',true);
       console.error(e);
    }
 }
 function expand(show){
    openPanel=show;
    if(mode==='replay'&&(show||practicePlayback))pause();
    if(!show)hideInspect();
    $('paperConfirm').hidden=true;
    paint();
    if(show)requestAnimationFrame(()=>$('paperDock').scrollIntoView({block:'nearest'}));
 }
 function transact(action){
    const kind=type();
    if(!kind||tab==='log'||kind==='replay'&&pending)return;
    if(kind==='replay')pause();
    try{
       const book=read(kind),a=book.data;
       if(book.invalid)throw Error('请检查模拟记录。');
       if(a.order||action==='open'&&formKey!==kind+'-empty')throw Error('模拟订单已变化，请重新核对。');
       const old=a.position;
       const {q,now}=source(kind,old);
       if(!engine.valid(kind,q,now))throw Error('请等待有效报价。');
       sync(kind,book,q,now);
       if(old?.finished){paint();return}
       if(action==='open'){
          if(old||a.balance<=0||kind==='replay'&&now>=availableTime())throw Error('当前无法新开模拟仓位。');
          const target=kind==='live'?requestedPrice():null;
          if(target!==null)a.order=makeOrder(q,now,target);
          else a.position=engine.open(ticket(kind),q,now);
          hideInspect();
          write(book);
          if(kind==='replay'&&$('paperAutoStart').checked)runPractice(true);
          if(a.order)message();
          else message('已模拟'+sideName(a.position.side)+' '+a.position.lots.toFixed(2)+' 手，开仓价 '+fmt(a.position.entry)+'。');
       }else{
          if(!old||formKey!==kind+'-'+old.start)throw Error('模拟持仓已变化，请重新核对。');
          if(action==='close')engine.close(old,q,now);
          else engine.amend(old,limits(),q,now);
          if(old.finished)settle(book);
          else{write(book);message('已更新这笔模拟持仓的止盈止损。')}
       }
    }catch(e){message(e.message,true)}
    $('paperConfirm').hidden=true;
    paint();
 }
 for(const id of ['paperToggle','paperManage'])$(id).onclick=()=>expand(!openPanel);
 $('paperPractice').onclick=()=>{
    switchPage('replay');
    document.querySelector('[data-seconds="60"]').click();
    expand(true);
 };
 for(const [id,n] of [['paperBuy',1],['paperSell',-1]])$(id).onclick=()=>{
    if(mode==='replay')pause();
    direction(n);message();paint();
 };
 for(const id of ['paperPrice','paperStop','paperTake','paperLots','paperSpread']){
    $(id).onfocus=()=>{if(mode==='replay')pause()};
    $(id).oninput=()=>{message();paint()};
 }
 $('paperPrefill').onclick=()=>{
    const p=prefillPlan();
    if(type()!=='live'||!p)return;
    direction(p.side);$('paperStop').value=p.stop;$('paperTake').value=p.take;
    message('已带入信号价位。模拟开仓按确认时的最新报价。');paint();
 };
 $('paperSubmit').onclick=()=>transact('open');
 $('paperWithdraw').onclick=()=>{
    if(type()!=='live')return;
    try{
       const book=read('live'),o=book.data.order;
       if(book.invalid||!o||formKey!=='live-order-'+JSON.stringify(o))throw Error('挂单已变化，请核对最新状态。');
       book.data.order=null;
       write(book);message('已撤销模拟挂单。');
    }catch(e){message(e.message,true)}
    $('paperConfirm').hidden=true;paint();
 };
 $('paperClose').onclick=()=>transact('close');
 $('paperAmend').onclick=()=>transact('amend');
 function runPractice(delayed){
    if(mode!=='replay'||!view||!replayMinuteFile||pending)return;
    hideInspect();
    practicePlayback=true;
    const next=nextReplayTime(view);
    if(!next){pause();return}
    playing=true;$('play').textContent='暂停';
    const step=()=>{at=next;refresh(true)};
    if(delayed)timer=setTimeout(step,Number($('paperSpeed').value));else step();
 }
 $('paperAuto').onclick=()=>{
    if(playing){pause();paint();return}
    runPractice(false);
 };
 $('paperStep').onclick=()=>{
    if(mode!=='replay'||!view||!replayMinuteFile||pending)return;
    pause();
    const next=replayMinuteFile[replayMinuteIndex(view.now)];
    if(next){at=next[0]+60;refresh(true)}
 };
 $('paperReset').onclick=()=>{
    if(mode==='replay')pause();
    $('paperConfirm').hidden=false;
    set('paperResetNote','清空'+(type()==='replay'?'回放模拟持仓与记录':'实时模拟挂单、持仓与记录')+'，并恢复 10,000 虚拟美元？');
 };
 $('paperCancel').onclick=()=>{$('paperConfirm').hidden=true};
 $('paperResetYes').onclick=()=>{
    const kind=type();
    if(!kind||$('paperConfirm').hidden)return;
    const book=read(kind);book.data=empty();book.invalid=false;
    try{write(book);formKey='';paint();message('本模拟账户已重置。')}
    catch(e){message(e.message,true)}
    $('paperConfirm').hidden=true;
 };
 function cursor(requested){
    const p=read('replay').data.position;
    if(!p)return requested;
    if(requested<p.last){
       pause();toast('有模拟持仓，平仓后可回到更早时间。');
       return p.last;
    }
    if(requested>availableTime()){pause();return availableTime()}
    return requested;
 }
 const replayOpen=()=>read('replay').data.position;
 return {paint,cursor,replayOpen};
})();

// 只读云端公共模拟摘要。此处不读写用户账户、模拟下单或浏览器现场核验账本。
const autoCloud=(()=>{
 const endpoint='https://gold-paper-forward.gold-watch-3e72c8b84.workers.dev/summary';
 const name={full:'常规退出',guard:'浮盈保护',first:'保护与逆向先到'};
 const selected=60;
 let data=null,loading=false,error=false,updated=0,lastRender='',page=null;
 const text=(id,s)=>{if($(id).textContent!==s)$(id).textContent=s};
 function line(parent,tag,value,css=''){
    const node=document.createElement(tag);node.textContent=value;node.className=css;parent.append(node);
    return node;
 }
 const tone=x=>x>0?'up':x<0?'down':'';
 const quoteTime=t=>t>0?dateTime(t):'—';
 // 这组历史汇总来自 strategy-check/results.json，从不写入云端模拟状态。
 const pastResults={"2025":{"60":[[153,289,59.065,66.729,6],[121,231,45.635,49.937,5],[36,69,8.558,39.335,0],[162,289,23.379,75.159,5],[211,401,83.567,61.308,6]],"300":[[40,65,40.689,63.092,6],[26,43,30.973,50.73,4],[6,8,25.871,12.696,0],[43,65,13.928,64.767,6],[75,136,49.294,102.73,11]]},"2026":{"60":[[155,327,-207.16,335.827,1],[111,243,-186.861,255.802,1],[36,77,6.062,96.574,0],[168,327,-143.44,296.868,1],[210,443,-282.216,366.905,1]],"300":[[29,50,77.418,52.393,1],[12,22,31.049,33.427,0],[0,0,0,0,0],[31,50,79.7,51.012,1],[60,120,42.066,148.743,2]]},"all":{"60":[[308,616,-148.095,335.827,7],[232,474,-141.226,255.802,6],[72,146,14.62,96.574,0],[330,616,-120.061,296.868,6],[421,844,-198.649,366.905,7]],"300":[[69,115,118.107,63.092,7],[38,65,62.022,50.73,4],[6,8,25.871,12.696,0],[74,115,93.628,64.767,7],[135,256,91.36,148.743,13]]}};
 const labels={A:'原规则',B:'突破过滤',C:'周期同向',D:'动态退出',E:'放宽确认'};
 const rules={A:'首分钟收回并通过原筛选，常规止盈、止损或到时退出。',
   B:'在 A 基础上，要求突破幅度及收盘位置同时达标。',
   C:'在 A 基础上，30 分钟与 1 小时走势都须同向。',
   D:'入场条件与 A 一致，浮盈达标后抬高目标，并跟随有利价格收紧止损。',
   E:'允许第二分钟才收回的信号，其余准入条件保留。'};
 const ids=Object.keys(labels);
 const liveNames={A:'直接突破',B:'趋势跟随',C:'回踩确认',D:'动态退出',E:'假突破反转'};
 const labTabs=[...document.querySelectorAll('[data-lab]')];
 // 同一组实时报价和历史明细使用相同的策略版本。
 let chosenLab=0;
 const labBase=(period=selected)=>data?.books?.[period]?.comparison;
 const liveLab=c=>onlyD?c?.optimized:c?.optimized??c?.independent;
 const liveVersion=c=>c?.optimized?4:c?.independent?3:1;
 const labVersion=()=>onlyD?4:chosenLab===1?1:chosenLab===3&&labBase()?.independent?3:liveVersion(labBase());
 const activeLab=()=>{const c=labBase(),v=labVersion();return v===4?c?.optimized:v===3?c?.independent:c};
 const independentMode=()=>labVersion()>=3;
 const labTitle=id=>id+' '+(independentMode()?liveNames:labels)[id];
 for(const btn of labTabs)btn.onclick=()=>{
    chosenLab=Number(btn.dataset.lab);clearVariant();comparisonKey='';lastRender='';paint();
 };
 // 跟单仅取 V4。V7 只取同期逐笔账本，不能用 V4 估算它的持仓。
 const activeD=()=>liveLab(labBase())?.strategies.find(g=>g.id==='D');
 const activeSeven=()=>data?.challenge?.dVersions?.sinceV7?.v7;
 const sameEntry=(a,b)=>!!a&&!!b&&a.start===b.start&&a.entry===b.entry&&a.side===b.side;
 const durationText=seconds=>(seconds>=60?Math.floor(seconds/60)+' 分 ':'')+seconds%60+' 秒';
 const versionName=v=>v==='Z1'?'日内噪声带':v==='S6'?'伦敦 ORB':v==='N2'?'美盘 ORB':v==='A1'?'亚盘高胜率':
    v==='U1'?'美盘开盘突破':v==='U2'?'道指标普回归':v==='U3'?'欧盘回调低吸':v==='U4'?'开盘阶梯突破':v==='U4-MF'?'多因子顺势阶梯':v===7?'分段锁盈':'动态止损';
 function versionTag(parent,v,caption=versionName(v)){
    const tag=line(parent,'span','','versionTag');
    tag.dataset.dv=v;
    const code=line(tag,'span','','versionCode');
    if(['Z1','S6','N2','A1','U1','U2','U3','U4','U4-MF'].includes(v))code.append(v);
    else{
       code.innerHTML=icon(v===7?'dSteps':'dGuard',22);
       code.append('V'+v);
    }
    tag.append(' '+caption);
    return tag;
 }
 const cloudLive=()=>!$('autoCloud').hidden||tab==='us30';
 for(const version of ['Z1','S6','N2','A1','U1','U2','U3','U4','U4-MF'])versionTag($('dReminder'),version);
 line($('dReminder'),'span','V4 / V7 已静默（仅云端记账）','idTag');
 let holdings=[],holdingKey='';
 const checks=[],composite=null;
 const hasPositions=()=>holdings.length>0;
 function readHoldings(){
    holdings=[];
    for(const [version,book] of [[4,activeD()],[7,activeSeven()]]){
       const p=book?.position;
       if(p&&positionOK(p))holdings.push({version,period:selected,p,id:'D',label:'V'+version});
    }
 }
 // 仅接收管理员从订单页主动打开的窗口通道，不与模拟账本、K 线标注共享账户信息。
 const follow=(()=>{
    const status=$('dfState'),list=$('dfList'),stop=$('dfStop');
    let port=null,ready=false,start=0,asked=0,snapshot=null,signature=null;
    function clear(note){
       snapshot=null;signature=null;
       if(list.childElementCount)list.replaceChildren();
       $('dfData').hidden=true;
       status.removeAttribute('data-live');
       text('dfState',note);
    }
    function disconnect(){
       if(port){port.postMessage({type:'disconnect'});port.close()}
       port=null;ready=false;stop.hidden=true;$('dfLink').hidden=false;
       clear('联动已停止，请从订单后台重新打开。');
    }
    function pause(note='已暂停跟单核对'){
       if(!port)return;
       if(start)port.postMessage({type:'follow',start:0});
       start=asked=0;
       clear(note);
    }
    function valid(row){
       return row&&typeof row.label==='string'&&typeof row.currency==='string'&&
         [row.longCount,row.shortCount].every(v=>Number.isSafeInteger(v)&&v>=0)&&row.longCount+row.shortCount>0&&
         (row.source==='waiting'||(['mt4','estimate'].includes(row.source)&&Number.isFinite(row.amount)&&Number.isSafeInteger(row.asOf)));
    }
    function draw(now){
       const {followers}=snapshot;
       const fresh=followers.map(r=>(r.source==='mt4'||(r.source==='estimate'&&r.quoteSource==='Exness'&&
         ['XAUUSD','XAUUSDm'].includes(r.quoteInstrument)))&&r.asOf<=now+10&&now-r.asOf<(r.source==='mt4'?15:10));
       const key=fresh.join();
       if(signature===key)return;
       signature=key;
       const orders=followers.reduce((n,r)=>n+r.longCount+r.shortCount,0);
       text('dfState',followers.length?'跟单 '+followers.length+' 户 · 黄金持仓 '+orders+' 笔':'当前无跟单 · 已核对授权账户');
       status.dataset.live='';
       const rows=document.createDocumentFragment();
       followers.forEach((r,i)=>{
          const item=line(rows,'li','');
          line(item,'strong',r.label);
          line(item,'b',fresh[i]?signed(r.amount)+' '+r.currency:'待更新',fresh[i]?tone(r.amount):'');
          const sides=[r.longCount?'多 '+r.longCount+' 笔':'',r.shortCount?'空 '+r.shortCount+' 笔':''].filter(Boolean);
          line(item,'small',sides.join(' · '));
          const source=r.source==='mt4'?'MT4 实报':r.quoteSource+' 预估 · '+r.quoteInstrument;
          line(item,'small',fresh[i]?source+' · '+quoteTime(r.asOf).slice(-8):'暂无有效浮盈',
             fresh[i]&&r.source==='estimate'?'dfEstimate':'');
       });
       list.replaceChildren(rows);
       $('dfData').hidden=false;
    }
    function update(){
       if(!port||!ready)return;
       if(document.hidden||$('autoHoldings').hidden)return pause();
       const now=marketClock()/1000,d=activeD();
       if(error||!d||Math.abs(now-data.heartbeat)>55||(d.position&&
          (data.market!=='open'||Math.abs(now-data.quoteTime)>10)))return pause('云端数据待核对，已暂停跟单统计');
       if(!d.position)return pause('V4 当前空仓 · 暂无跟单核对');
       if(start!==d.position.start){
          clear('正在核对已授权的黄金持仓…');
          start=d.position.start;asked=0;
       }
       if(snapshot&&Math.abs(now-snapshot.now)>12)clear('订单数据过期，正在重新核对…');
       if(snapshot)draw(now);
       if(!asked||now-asked>=4){
          if(asked&&!snapshot)clear('等待订单后台更新…');
          asked=now;
          port.postMessage({type:'follow',start});
       }
    }
    const token=/^#dfollow-([a-f0-9]{32})$/.exec(location.hash);
    if(token){
       history.replaceState(null,'',location.pathname+location.search);
       if(window.opener&&location.origin==='https://yangjiecan.github.io'&&location.pathname==='/gold-watch/'){
          const channel=new MessageChannel();
          port=channel.port1;
          port.onmessage=({data:msg})=>{
             if(!port||msg?.type==='disconnect')return disconnect();
             if(msg?.type==='ready'){ready=true;update();return}
             if(msg?.type==='unavailable'){clear('跟单浮盈更新中断，正在重试…');return}
             if(msg?.type!=='followers'||!start||msg.start!==start||document.hidden)return;
             if(!Number.isSafeInteger(msg.now)||Math.abs(Date.now()/1000-msg.now)>12||
                !Array.isArray(msg.followers)||!msg.followers.every(valid))return clear('跟单数据待核对');
             snapshot=msg;signature=null;update();
          };
          port.onmessageerror=disconnect;
          window.opener.postMessage({type:'gold-follow-ready',nonce:token[1]},
            'https://gold-orders.gold-watch-3e72c8b84.workers.dev',[channel.port2]);
          window.opener=null;
          clear('正在连接管理员订单后台…');
          stop.hidden=false;$('dfLink').hidden=true;
          stop.onclick=disconnect;
          setTimeout(()=>{if(port&&!ready)disconnect()},15000);
          window.addEventListener('pagehide',disconnect,{once:true});
          window.addEventListener('offline',()=>pause('网络中断，已暂停跟单统计'));
          document.addEventListener('visibilitychange',update);
       }
    }
    return {update,pause};
 })();
 // 云端公开模拟成交。按成交序号补齐，按成交价、时刻和方向聚合，不接入 MT4 或手动账户。
 const entryAlerts=(()=>{
    const banner=$('entryBanner'),voice=$('entryVoice');
    const canSpeak=!!window.speechSynthesis&&typeof window.SpeechSynthesisUtterance==='function';
    const prefix='gold-alerts-v2-',memory=new Map(),lock=prefix+'deliver';
    const read=key=>{
       if(volatile&&memory.has(key))return memory.get(key);
       try{return localStorage.getItem(prefix+key)}catch{return memory.get(key)}
    };
    function save(key,value){
       memory.set(key,value);
       try{localStorage.setItem(prefix+key,value)}catch{volatile=true}
    }
    let volatile=false,shown=[],speaking=false,utterance=null,timer=0,limit=25,syncing=false;
    let failed=false;
    const eventTime=e=>e.kind==='open'?e.start:e.finished;
    function versionOf(e){
       if(e.id!=='D'||e.period!==selected)return null;
       if(e.source==='optimized'&&(e.version===undefined||e.version===4))return 4;
       if(e.source==='trial'&&e.version===7)return 7;
       return null;
    }
    function intradayOf(e){
       if(e.source!=='intraday')return null;
       if(e.id==='Z1'&&e.period===900)return 'Z1';
       if(e.id==='S6'&&e.period===300)return 'S6';
       if(e.id==='N2'&&e.period===300)return 'N2';
       if(e.id==='A1'&&e.period===300)return 'A1';
       return null;
    }
    function us30Of(e){
       if(e.source!=='us30')return null;
       if(['U1','U2','U3','U4','U4-MF'].includes(e.id))return e.id;
       return null;
    }
    const tagOf=e=>versionOf(e)??intradayOf(e)??us30Of(e);
    // 兼容原 V4 去重键。V7、Z1、S6、N2、A1、U1、U2、U3 各自独立认领，同秒同价也不会合并覆盖。
    const fill=e=>{
       const tag=tagOf(e);
       const p=tag===7?'v7/':typeof tag==='string'?tag.toLowerCase()+'/':'';
       return p+[e.start,e.side,e.entry].join('/');
    };
    const key=e=>e.kind==='open'?fill(e):[fill(e),'close',e.finished,e.net].join('/');
    const labels={main:'主策略',optimized:'现版',independent:'原版',composite:'综合',baseline:'基准',trial:'候选',intraday:'日内',us30:'道指'};
    const title=e=>{
       const id=intradayOf(e)??us30Of(e);
       return id?(us30Of(e)?'US30 '+id+' '+versionName(id):id+' '+versionName(id)):'D V'+versionOf(e)+' '+versionName(versionOf(e));
    };
    // 完整校验服务端序号后再过滤来源；V4 / V7 已静默，弹窗和语音提醒 Z1 / S6 / N2 / A1 及 US30 U1 / U2 / U3。
    const included=e=>intradayOf(e)!==null||us30Of(e)!==null;
    function validEvent(e){
       return !!e&&['open','close'].includes(e.kind)&&[1,-1].includes(e.side)&&
          [60,300,900,3600].includes(e.period)&&Object.hasOwn(labels,e.source)&&
          (e.source==='main'?e.id==='main':e.source==='intraday'?['Z1','S6','N2','A1'].includes(e.id):
             e.source==='us30'?['U1','U2','U3','U4','U4-MF'].includes(e.id):[...ids,'F'].includes(e.id))&&
          Number.isSafeInteger(e.start)&&e.start>0&&Number.isFinite(e.entry)&&e.entry>0&&
          (e.kind==='open'||Number.isSafeInteger(e.finished)&&e.finished>=e.start&&
             Number.isFinite(e.net)&&Number.isFinite(e.exit)&&e.exit>0);
    }
    const viewRow=r=>({...r,events:r.events.filter(included)});
    const note=(message,bad=false)=>{
       text('entryNote',message);$('entryNote').dataset.error=String(bad);
    };
    function controls(){
       voice.disabled=$('entryTest').disabled=!canSpeak;
       voice.setAttribute('aria-pressed',String(speaking));
       text('entryVoiceText',speaking?'语音已开':'开启语音');
       note(!canSpeak?'本浏览器不支持语音，开平仓仍会弹窗。':speaking?
          '开平仓弹窗和语音已开。请点「试听」确认声音，切回实时看板可查看补报。':
          '开平仓弹窗已开，语音已关。离开时的成交可在返回后查看。');
    }
    function preferences(){
       speaking=canSpeak&&read('voice')!=='0';
       controls();
    }
    const speechQueue=[];
    function stopVoice(){
       clearTimeout(timer);
       speechQueue.length=0;
       if(utterance){utterance=null;window.speechSynthesis.cancel()}
    }
    function speak(message,preview=false){
       if(!canSpeak)return;
       if(utterance&&!preview){speechQueue.push(message);return}
       stopVoice();
       const denied=()=>{
          stopVoice();
          note('语音未能播放。请点「试听」允许声音，并检查设备音量。弹窗与记录仍可用。',true);
          chime();
       };
       try{
          const u=new SpeechSynthesisUtterance(message);
          const voices=window.speechSynthesis.getVoices?.()||[];
          const local=voices.find(v=>v.localService&&/^zh[-_]CN/i.test(v.lang));
          if(local)u.voice=local;
          u.lang='zh-CN';u.rate=1.05;utterance=u;
          u.onstart=()=>{
             if(utterance!==u)return;
             clearTimeout(timer);note(preview?'正在试听中文提醒…':'正在播报模拟成交…');
          };
          u.onend=()=>{
             if(utterance!==u)return;
             clearTimeout(timer);utterance=null;
             if(preview)note('浏览器已完成试听。若没有听到，请检查标签页和设备音量。');
             else controls();
             if(speechQueue.length){
                const next=speechQueue.splice(0).join('。');
                speak(next);
             }
          };
          u.onerror=()=>{if(utterance===u)denied()};
          timer=setTimeout(denied,5500);
          window.speechSynthesis.speak(u);
       }catch{denied()}
    }
    function dismiss(){
       shown=[];banner.hidden=true;$('entryNotice').replaceChildren();
    }
    const direction=e=>e.side===1?'做多':'做空';
    function stillOpen(e){
       if(intradayOf(e)||us30Of(e))return '';
       if(e.kind!=='close'||error||data?.market!=='open'||data.quoteTime<e.finished||
          Math.abs(marketClock()/1000-data.quoteTime)>10)return '';
       const other=holdings.find(h=>h.version!==versionOf(e));
       return other?'V'+other.version+(sameEntry(other.p,e)?' 仍在持仓':' 另有独立持仓'):'';
    }
    const fmtPx=(e,v)=>us30Of(e)?fmt(v,1):fmt(v);
    const outcome=e=>{
       if(us30Of(e)==='U4'||us30Of(e)==='U4-MF'){
          const meta=e.fills?'（'+e.fills+'层 '+fmt(e.totalLots??0,2)+'手）':'';
          return (e.net===0?'持平':(e.net>0?'盈利 ':'亏损 ')+fmt(Math.abs(e.net),2)+' 美元')+meta;
       }
       if(us30Of(e)){
          return (e.net===0?'持平':(e.net>0?'盈利 ':'亏损 ')+fmt(Math.abs(e.net),1)+' 点')+
             (Number.isFinite(e.r)?'（'+(e.r>0?'+':'')+e.r.toFixed(2)+'R）':'');
       }
       return e.net===0?'持平':(e.net>0?'盈利 ':'亏损 ')+fmt(Math.abs(e.net))+' 美元'+
          (intradayOf(e)&&Number.isFinite(e.r)?'（'+(e.r>0?'+':'')+e.r.toFixed(2)+'R）':'');
    };
    function versionLine(article,e,late){
       const v=tagOf(e);
       article.dataset.dv=v;
       const label=line(article,'div','','eventVersion');
       versionTag(label,v);
       line(label,'small',(late?'补报 · ':'')+(us30Of(e)?'US30 · ':'')+'北京 '+quoteTime(eventTime(e))+(e.feed==='Exness'?' · Exness':''));
    }
    const summary=r=>{
       const e=r.events[0];
       if(e.kind==='close')return (us30Of(e)==='U4'||us30Of(e)==='U4-MF'?'均价 ':'开仓 ')+fmtPx(e,e.entry)+' → 平仓 '+fmtPx(e,e.exit)+
          (e.reason&&r.events.every(x=>x.reason===e.reason)?' · '+e.reason:'');
       if(us30Of(e)==='U4'){
          const win=e.windowLabel?e.windowLabel+' · ':'';
          const endPart=Number.isSafeInteger(e.end)?' · 强平 '+hm(e.end)+' 北京':'';
          return win+'首层 '+fmt(e.entry,1)+' · 阶梯正金字塔 OCO · 总止损 $'+fmt(e.stop,0)+endPart;
       }
       if(us30Of(e)==='U4-MF'){
          const endPart=Number.isSafeInteger(e.end)?' · 强平 '+hm(e.end)+' 北京':'';
          return '四因子共振 · 首层 '+fmt(e.entry,1)+' · 初始止损 '+fmt(e.stop,1)+' · 顺势 6 层正金字塔'+endPart;
       }
       if(us30Of(e)){
          const takePart=Number.isFinite(e.take)&&e.take>0?'止盈 '+fmt(e.take,1):
             Number.isFinite(e.trailDist)&&e.trailDist>0?'移动跟踪 '+fmt(e.trailDist,1)+' 点':'趋势持有';
          const endPart=Number.isSafeInteger(e.end)?' · 强平 '+hm(e.end)+' 北京':' · 日内零隔夜';
          return '开仓 '+fmt(e.entry,1)+' · '+takePart+' · 止损 '+fmt(e.stop,1)+endPart;
       }
       if(intradayOf(e)){
          const takePart=Number.isFinite(e.take)&&e.take>0?'止盈 '+fmt(e.take):'无固定止盈';
          const closeText=intradayOf(e)==='A1'?'北京 22:00 零隔夜':'北京 04:00 零隔夜';
          return '开仓 '+fmt(e.entry)+' · '+takePart+' · 止损 '+fmt(e.stop)+' · '+closeText;
       }
       return '开仓 '+fmt(e.entry)+(r.events.every(x=>x.take===e.take&&x.stop===e.stop)?
          ' · 止盈 '+fmt(e.take)+' · 止损 '+fmt(e.stop):' · 各组止盈止损不同');
    };
    function display(rows,override=false){
       const now=Date.now();
       const incoming=rows.map(r=>({...r,until:now+35000}));
       const closed=new Set(rows.flatMap(r=>r.events.filter(e=>e.kind==='close').map(e=>[e.source,e.period,e.id,fill(e)].join('/'))));
       const keep=shown.filter(r=>r.until>now&&!rows.some(x=>x.key===r.key)).map(r=>({
          ...r,events:r.events.filter(e=>e.kind!=='open'||!closed.has([e.source,e.period,e.id,fill(e)].join('/')))
       })).filter(r=>r.events.length);
       shown=override?incoming:incoming.concat(keep).slice(0,24);
       render();
    }
    function heading(rows){
       const orders=rows.map(r=>r.events[0]);
       const late=rows.some(x=>x.late);
       const opens=orders.some(e=>e.kind==='open'),closes=orders.some(e=>e.kind==='close');
       if(late)return '模拟成交补报 · '+rows.length+' 条';
       if(opens&&closes)return '模拟开平仓提醒';
       const names=[...new Set(orders.map(e=>us30Of(e)?'US30 '+e.id+' '+versionName(e.id):intradayOf(e)?e.id+' '+versionName(e.id):'D V'+versionOf(e)))].join(' / ');
       return names+' · 模拟'+(opens?'开仓':'平仓');
    }
    function render(){
       if(!shown.length){dismiss();return}
       const notice=$('entryNotice');
       notice.replaceChildren();
       line(notice,'strong',heading(shown));
       banner.dataset.event=shown[0].events[0].kind;
       $('entryLocate').hidden=!shown.some(r=>!r.late&&r.events.some(e=>e.kind==='open'&&(
          holdings.some(h=>h.version===versionOf(e)&&h.p.start===e.start)||
          intradayOf(e)&&data?.intraday?.[e.id.toLowerCase()]?.position?.start===e.start||
          us30Of(e)==='U4'&&data?.us30Ladder?.u4?.active?.firstFillAt===e.start||
          us30Of(e)&&us30Of(e)!=='U4'&&data?.us30?.[e.id.toLowerCase()]?.position?.start===e.start)));
       for(const r of shown.slice(0,6)){
          const e=r.events[0],article=line(notice,'article',''),close=e.kind==='close',group=r.events.length>1;
          article.dataset.late=String(!!r.late);
          versionLine(article,e,r.late);
          const unit=us30Of(e)==='U4'?'US30 阶梯':us30Of(e)?'US30 1 手':'0.01 手';
          const what=direction(e)+(group?' 各 ':' ')+unit;
          if(close){
             const other=r.late?'':stillOpen(e);
             line(article,'div',what+' · 已平仓'+(other?'，'+other:''));
             line(article,'b',(group?'每笔':'')+outcome(e)).dataset.result=e.net>0?'win':e.net<0?'loss':'flat';
          }else line(article,'b',what+(r.late?' · 历史开仓':' · 已开仓')).dataset.side=String(e.side);
          line(article,'div',summary(r));
          if(!close&&versionOf(e)===7&&e.caution)line(article,'small','缩短止盈 · '+e.caution);
       }
       line(notice,'p',(shown.length>6?'其余成交请查看记录。':'')+'黄金日内与 US30 指数策略独立开平仓（US30 仅浏览器弹窗，U4 / U4-MF 收盘推钉钉汇总）。仅为模拟，持仓以最新状态为准。');
       banner.hidden=false;
    }
    function announce(rows){
       const label=heading(rows);
       const first=rows[0].events[0],second=rows[1]?.events[0];
       const paired=rows.length===2&&first.kind==='open'&&second.kind==='open'&&sameEntry(first,second)&&
          versionOf(first)&&versionOf(second)&&versionOf(first)!==versionOf(second);
       const body=paired?'V4 和 V7 共用同一入场信号，模拟'+direction(first)+'，开仓价 '+first.entry.toFixed(3)+'。'+
          rows.map(r=>r.events[0]).filter(e=>Number.isFinite(e.take)).map(e=>'V'+versionOf(e)+' 止盈 '+e.take.toFixed(3)).join('，'):
          rows.length>3?
          '开仓 '+rows.filter(r=>r.events[0].kind==='open').length+' 条，平仓 '+rows.filter(r=>r.events[0].kind==='close').length+' 条。请查看提醒记录。':
          rows.map(r=>{
             const e=r.events[0],times=periods.filter(t=>r.events.some(x=>x.period===t)).map(periodText).join('和');
             const who=r.events.length>1?times+'多组模拟':title(e);
             const px=v=>us30Of(e)?v.toFixed(1):v.toFixed(3);
             return who+' '+direction(e)+(e.kind==='open'?'，开仓价 '+px(e.entry):
                '，已平仓，平仓价 '+px(e.exit)+'，'+(r.events.length>1?'每笔':'')+outcome(e)+
                  (!r.late&&stillOpen(e)?'。'+stillOpen(e):''));
          }).join('。');
       if(speaking)speak(label+'。'+body);
       else if(cfg.sound)chime();
       desktop(label,body);
    }
    const storeKey='inbox';
    const empty=()=>({since:0,after:0,rows:[],firstVisit:Math.floor(opened)});
    function loadBox(){
       try{
          const box=JSON.parse(read(storeKey));
          if(box&&Number.isSafeInteger(box.after)&&Array.isArray(box.rows)){
             box.rows=box.rows.filter(r=>r.at>Date.now()/1000-7*86400&&Array.isArray(r.events)&&r.events.every(validEvent));
             return box;
          }
       }catch{}
       return empty();
    }
    let inbox=loadBox();
    function status(){
       const msg=failed?'成交流水暂时不可用，正在重试。':
          volatile?'浏览器未允许保存提醒记录，刷新后可能无法补报。':
          inbox.gap?'离开期间部分旧成交已超出保留范围，已补齐仍可读取的记录。':'';
       $('noticeStatus').hidden=!msg;text('noticeStatus',msg);
    }
    function history(){
       const rows=inbox.rows.map(viewRow).filter(r=>r.events.length);
       const waiting=rows.filter(r=>r.pending).length;
       text('noticeCount',' · '+rows.length+' 条'+(waiting?' · 待查看 '+waiting+' 条':''));
       if(!$('noticeHistory').open)return;
       const list=$('noticeList');
       list.replaceChildren();
       for(const r of rows.slice(0,limit)){
          const article=line(list,'article',''),e=r.events[0],close=e.kind==='close';
          versionLine(article,e,r.late);
          line(article,'b',direction(e)+(close?'平仓':'开仓')+
               (close?' · '+(r.events.length>1?'每笔':'')+outcome(e):''));
          line(article,'div',summary(r));
       }
       if(!rows.length)line(list,'p','当前范围暂无模拟成交。');
       $('noticeMore').hidden=rows.length<=limit;
    }
    // 无流水的旧服务只做迁移兼容。仅使用确实出现的持仓和完成的结算。
    function snapshotEvents(d){
       const events=[];
       const add=(source,id,period,p,close,version)=>{
          if(!p)return;
          const e={source,id,period,kind:close?'close':'open',side:p.side,start:p.start,entry:p.entry,stop:p.stop,take:p.take};
          if(version)e.version=version;
          if(d.source==='Exness'&&p.start>=d.sourceSince)e.feed='Exness';
          if(close)Object.assign(e,{finished:p.finished,net:p.net,reason:p.reason,exit:p.exit??p.entry+p.side*p.net});
          if(validEvent(e))events.push(e);
       };
       for(const period of periods){
          const b=d.books[period];
          add('main','main',period,b.position);
          for(const p of b.details)add('main','main',period,p,true);
          for(const source of ['optimized','independent']){
             for(const g of b.comparison?.[source]?.strategies||[]){
                add(source,g.id,period,g.position);
                add(source,g.id,period,g.lastExit,true);
             }
          }
       }
       const collect=(source,id,period,g)=>{
          add(source,id,period,g?.position);
          for(const p of g?.details||[])add(source,id,period,p,true);
       };
       collect('composite','F',300,d.composite);
       for(const g of d.challenge?.groups||[]){
          for(const source of ['baseline','trial'])collect(source,g.id,g.period,g[source]);
       }
       const seven=d.challenge?.dVersions?.sinceV7?.v7;
       add('trial','D',60,seven?.position,false,7);
       for(const p of seven?.details??[])add('trial','D',60,p,true,7);
       for(const [k,id,period] of [['z1','Z1',900],['s6','S6',300],['n2','N2',300],['a1','A1',300]]){
          const b=d.intraday?.[k];
          add('intraday',id,period,b?.position,false,11);
          for(const p of b?.details??[])add('intraday',id,period,p,true,11);
       }
       return events;
    }
    function ingest(box,events,now){
       const byKey=new Map(box.rows.map(r=>[r.key,r]));
       for(const e of events){
          if(!included(e))continue;
          const at=eventTime(e),k=key(e);
          let row=byKey.get(k);
          if(!row||!row.events.some(included)){
             const pending=at>=box.firstVisit;
             row={key:k,at,events:[],pending,played:!pending,late:pending&&(document.hidden||now-at>20)};
             byKey.set(k,row);
          }
          if(!row.events.some(x=>tagOf(x)===tagOf(e)))row.events.push(e);
       }
       box.rows=Array.from(byKey.values()).filter(r=>r.at>now-7*86400).sort((a,b)=>b.at-a.at).slice(0,1000);
    }
    function deliver(page,source){
       const box=loadBox(),now=marketClock()/1000;
       if(page){
          if(box.since>page.since)return;
          if(box.since!==page.since){
             box.since=page.since;box.after=0;box.gap=false;
          }
          if(box.after&&box.after+1<page.first)box.gap=true;
          const delta=page.events.filter(e=>e.seq>box.after);
          ingest(box,delta,now);
          box.after=Math.max(box.after,page.last);
       }else if(source){
          if(box.since)return;
          ingest(box,snapshotEvents(source),now);
          if(!box.loaded){
             for(const r of box.rows)r.pending=false;
             box.loaded=true;
          }
       }
       const visible=!document.hidden&&cloudLive();
       const popup=[],voiceRows=[];
       let changed=!!page||!!source;
       for(const r of box.rows){
          if(!r.pending)continue;
          if(now-r.at>20||!visible)r.late=true;
          const item=viewRow(r);
          if(!item.events.length){r.pending=false;changed=true;continue}
          if(!r.played&&(visible||speaking||cfg.desktop)){
             voiceRows.push(item);r.played=true;changed=true;
          }
          if(visible){popup.push(item);r.pending=false;changed=true}
       }
       inbox=box;
       if(changed)save(storeKey,JSON.stringify(box));
       if(changed){history();status()}
       if(popup.length)display(popup);
       if(voiceRows.length)announce(voiceRows);
    }
    // 标签页共用同一个游标。只在持锁后复读记录并认领未显示、未播报的事件。
    function commit(page=null,source=null){
       const act=()=>deliver(page,source);
       return navigator.locks?.request?navigator.locks.request(lock,act):Promise.resolve().then(act);
    }
    function checkPage(page,meta,after){
       if(page?.since!==meta.since||!Number.isSafeInteger(page.first)||page.first<1||
          !Number.isSafeInteger(page.last)||page.last<meta.last||page.first>page.last+1||
          !Array.isArray(page.events)||page.events.length>1000)return false;
       const begin=Math.max(after+1,page.first);
       return page.events.length===Math.max(0,page.last-begin+1)&&
          page.events.every((e,i)=>validEvent(e)&&e.seq===begin+i);
    }
    async function sample(){
       if(!cloudLive()||!data?.heartbeat||syncing)return;
       const source=data,m=source.notices;
       syncing=true;
       try{
          if(!m?.since){
             if(source.market==='open'&&Math.abs(marketClock()/1000-source.quoteTime)<=10)await commit(null,source);
             return;
          }
          const after=inbox.since===m.since?inbox.after:0;
          if(m.last>after){
             const url=new URL('events',endpoint);
             url.searchParams.set('after',String(after));
             const res=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
             if(!res.ok)throw Error();
             const page=await res.json();
             if(!checkPage(page,m,after))throw Error();
             await commit(page);
          }else if(!inbox.since){
             await commit({...m,events:[]});
          }else if(!document.hidden&&inbox.rows.some(r=>r.pending))await commit();
          failed=false;
       }catch{failed=true}
       finally{syncing=false;status()}
    }
    function expire(){
       if(!shown.length)return;
       const prior=shown.length;
       shown=shown.filter(r=>Date.now()<r.until);
       if(shown.length!==prior)render();
    }
    function reset(){if(shown.length){dismiss();stopVoice()}}
    preferences();history();
    voice.onclick=()=>{
       speaking=!speaking;save('voice',speaking?'1':'0');controls();
       if(speaking)speak('模拟成交语音提醒已开启。');else stopVoice();
    };
    $('entryTest').onclick=()=>speak('这是模拟开平仓提醒试听。没有新订单。',true);
    $('noticeHistory').ontoggle=history;
    $('noticeMore').onclick=()=>{limit+=25;history()};
    $('entryDismiss').onclick=()=>{dismiss();stopVoice()};
    $('entryLocate').onclick=()=>{
       const hasUs30=shown.some(r=>r.events.some(e=>us30Of(e)));
       dismiss();
       if($('chartCard').classList.contains('chartExpanded'))$('chartFull').click();
       if(hasUs30){
          if(tab!=='us30')switchPage('us30');
          requestAnimationFrame(()=>$('us30Cards').scrollIntoView({block:'start'}));
          return;
       }
       if(tab!=='live')switchPage('live');
       const box=$('autoHoldings');
       requestAnimationFrame(()=>{box.focus({preventScroll:true});box.scrollIntoView({block:'start'})});
    };
    $('noticeOpen').onclick=()=>{
       dismiss();
       if(tab!=='live')switchPage('live');
       $('noticeHistory').open=true;history();
       if($('chartCard').classList.contains('chartExpanded'))$('chartFull').click();
       requestAnimationFrame(()=>$('noticeHistory').scrollIntoView({block:'center'}));
    };
    window.addEventListener('storage',ev=>{
       if(ev.key===prefix+storeKey){
          inbox=loadBox();history();status();
          if(!document.hidden&&cloudLive()&&inbox.rows.some(r=>r.pending))commit().catch(()=>{failed=true;status()});
       }
       if(ev.key===prefix+'voice'){
          preferences();if(!speaking)stopVoice();
       }
    });
    function resume(){
       if(document.hidden||!cloudLive())return;
       commit().catch(()=>{failed=true;status()});
       request();
    }
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('pageshow',e=>{if(e.persisted)resume()});
    return {sample,expire,reset,background:()=>speaking||cfg.desktop};
 })();
 // 新版返回各自实时平仓侧报价。旧版缺失时只借用同一采样、同一方向的主仓报价。
 function holdingQuote(p,quoteOK){
    if(!quoteOK||p.start>data.quoteTime)return {};
    if(Number.isFinite(p.mark))return p;
    if(p===activeSeven()?.position)return {};
    const mark=holdings.find(h=>h.version===4&&h.p.side===p.side&&Number.isFinite(h.p.mark))?.p.mark;
    if(!Number.isFinite(mark))return {};
    return {mark,floating:Math.round((mark-p.entry)*p.side*10000)/10000};
 }
 function profitFields(parent,p,showCurrent){
    const wrap=line(parent,'div','','profitFields');
    const ready=Number.isFinite(p.floating);
    const fields=[['最高浮盈',p.peakProfit]];
    if(showCurrent)fields.push(['当前浮盈',p.floating]);
    fields.push(['已回吐金额',p.giveback],['当前保护利润',p.protectedProfit]);
    for(const [label,value] of fields){
       const item=line(wrap,'div','');
       line(item,'span',label);
       const inactive=label==='当前保护利润'&&p.protected===false;
       const giveback=label==='已回吐金额';
       const shown=ready&&Number.isFinite(value)&&!inactive;
       line(item,'b',shown?(giveback?fmt(value):signed(value)):ready&&inactive?'未启动':'—',
          shown?(giveback&&value>0?'down':tone(value)):'');
    }
 }
 function holdingRow(list,holding,quoteOK,other){
    const {period,p,label}=holding;
    const row=document.createElement('article'),head=document.createElement('div');
    row.className='holdingRow';head.className='holdingIdentity';
    const long=p.side===1,featured=!!holding.version;
    if(!featured)line(head,'strong',periodText(period)+(label?' · '+label:''));
    line(head,'b',long?'↗ 做多':'↘ 做空','holdingSide'+(long?'':' short'));
    line(head,'strong','0.01 手');
    if(p.protected)line(head,'b','浮盈保护中','holdingGuard');
    line(head,'span',(featured?'北京 ':'')+quoteTime(p.start)+' 开仓');
    row.append(head);
    const {mark,floating}=holdingQuote(p,quoteOK);
    for(const [title,value,field] of [['开仓价',p.entry],[long?'现价 · 卖出':'现价 · 买入',mark],['止盈价',p.take,'take'],['止损价',p.stop,'stop']]){
       const cell=document.createElement('div');cell.className='holdingPrice';
       const differs=field&&sameEntry(p,other)&&Number.isFinite(other[field])&&other[field]!==value;
       if(differs)cell.classList.add('diffPrice');
       line(cell,'span',differs?title+' · 不同':title);line(cell,'b',fmt(value));
       const initial=title==='止损价'?p.initialStop:title==='止盈价'?p.initialTake:null;
       if(Number.isFinite(initial)&&initial!==value)line(cell,'span','初始 '+fmt(initial),'holdingInitial');
       row.append(cell);
    }
    const pnl=document.createElement('div');pnl.className='holdingPnl';
    line(pnl,'span',featured?'浮动盈亏 · 美元':'浮盈亏 / 美元');
    line(pnl,'b',Number.isFinite(floating)?signed(floating):'待报价',tone(floating));
    row.append(pnl);list.append(row);
    if(featured)profitFields(list,{...p,floating},false);
 }
 function showPair(list,quoteOK){
    const pair=line(list,'div','','livePair');
    const seven=activeSeven(),base=activeD(),v4=base?.position,v7=seven?.position;
    const paired4=data.challenge?.dVersions?.sinceV7?.baseline?.details?.[0];
    const last4=sameEntry(paired4,base?.lastExit)?paired4:base?.lastExit,last7=seven?.details?.[0];
    for(const [version,book,last,other] of [[4,base,last4,v7],[7,seven,last7,v4]]){
       const tile=line(pair,'section','','liveVersion');
       tile.dataset.dv=version;
       tile.setAttribute('aria-label','D V'+version+' '+versionName(version));
       const head=line(tile,'div','','liveVersionHead');
       versionTag(head,version);
       const h=holdings.find(r=>r.version===version);
       if(!book||!positionOK(book.position)){
          line(head,'span','等待核对');continue;
       }
       if(h){
          const stage=h.p.stage;
          line(head,'span','持仓中','liveVersionState');
          holdingRow(tile,h,quoteOK,other);
          if(version===7&&(book.checkAt||book.caution||stage)){
             const notes=book.checkAt?['快速止盈 30%','满 5 分钟检查一次，未盈利则退出']:
                [stage?'第 '+stage+' 档保护':'',book.caution?'缩短止盈 · '+book.caution:''];
             line(tile,'div',notes.filter(Boolean).join('　'),'liveRuleNote');
          }
       }else{
          const matched=sameEntry(last,other);
          line(head,'span',matched?'已平仓':'空仓','liveVersionState');
          if(last&&Number.isFinite(last.net)&&Number.isSafeInteger(last.finished)){
             const details=line(tile,'div','','liveLast');
             line(details,'span',(matched?'本单':'上笔')+' · '+quoteTime(last.finished)+' 平仓');
             line(details,'b',signed(last.net)+' 美元',tone(last.net));
             if(matched){
                const closed=line(tile,'div','','liveSettled');
                for(const [key,value] of [['开仓价',fmt(last.entry)],['平仓价',fmt(last.exit)],
                   ['平仓原因',last.reason||'—'],['持仓时长',durationText(last.finished-last.start)]]){
                   const field=line(closed,'div','');
                   line(field,'span',key);line(field,'b',value);
                }
             }
          }
       }
    }
    let note='';
    if(sameEntry(v4,v7)){
       const gaps=[['止盈','take'],['止损','stop']].filter(([,k])=>v4[k]!==v7[k])
          .map(([title,k])=>title+'价相差 '+fmt(Math.abs(v4[k]-v7[k])));
       note='同一入场信号，两版分别平仓。'+(gaps.length?gaps.join('，')+' 美元/盎司。':'');
    }
    else if(v4&&v7)note='两版来自不同信号，V4 '+(v4.side===1?'做多':'做空')+'，V7 '+(v7.side===1?'做多':'做空')+'。请分别核对止盈止损。';
    else if(sameEntry(v4,last7))note='V7 已平仓，V4 仍在持仓。';
    else if(sameEntry(v7,last4))note='V4 已平仓，V7 仍在持仓。';
    else if(!v4&&!v7&&sameEntry(last4,last7)){
       const seconds=last4.finished-last7.finished;
       const diff=Math.round((last7.net-last4.net)*1000)/1000;
       note='上笔同一信号 · V7 '+(seconds?'比 V4 '+(seconds>0?'早 ':'晚 ')+durationText(Math.abs(seconds))+'平仓':'与 V4 同时平仓')+
         ' · '+(diff?'盈亏比 V4 '+(diff>0?'高 ':'低 ')+fmt(Math.abs(diff))+' 美元':'两版盈亏相同');
    }
    if(note)line(list,'p',note,'pairNote');
    if(v4||v7)line(list,'p','按云端采样计算。保护利润为止损线估值，实际成交可能更低。','profitHint');
 }
 // 同期对照单独显示。两版都来自本轮空仓起跑的账本，不接入持仓图层或提醒。
 const challenge=$('challenge'),challengeTabs=$('challengeTabs');
 const comparisons=[[60,'B'],[300,'B'],[300,'D'],[300,'E'],[300,'F']];
 // challenge-replay.mjs 2026 的固定复核。每组依次为已平仓、盈利笔数、净额、已平仓回撤。
 const challengePast={
    '60B':[[1421,692,-1224.711,1249.283],[199,77,-434.600,441.665],
       '等待一分钟减少了开仓次数，但平均每笔亏损扩大，暂不替代现版。'],
    '300B':[[674,364,-8.702,154.284],[445,243,-3.990,135.037],
       '半小时同向核对略微减少亏损。额外延迟 4 秒后优势消失。'],
    '300D':[[2257,1238,-1321.979,1376.609],[2321,1279,-1331.758,1406.522],
       '放宽后额外通过并平仓 68 笔，42 笔盈利，合计仍亏 36.855 美元。'],
    '300E':[[118,47,-131.967,175.557],[154,64,-133.039,194.466],
       '放宽后额外通过并平仓 36 笔，17 笔盈利，合计亏 1.072 美元。'],
    '300F':[[14,8,23.823,22.612],[21,11,5.971,35.184],
       '放宽后额外通过并平仓 7 笔，3 笔盈利，合计亏 17.852 美元。样本较少。']
 };
 let pairIndex=0,comparisonStamp='';
 const pairButtons=comparisons.map(([period,id],i)=>{
    const btn=line(challengeTabs,'button','');
    btn.type='button';btn.setAttribute('aria-controls','challengeBody');
    line(btn,'b',id);line(btn,'span',periodText(period));
    btn.onclick=()=>{pairIndex=i;paint()};
    return btn;
 });
 challenge.ontoggle=()=>{if(challenge.open)paint()};
 function showChallenge(missing,lag,quoteOK){
    if(onlyD){challenge.hidden=true;return}
    const c=data?.challenge;
    const ready=s=>s&&[s.n,s.wins,s.filtered,s.busy,s.interrupted].every(n=>Number.isSafeInteger(n)&&n>=0)&&
       s.wins<=s.n&&[s.net,s.drawdown].every(Number.isFinite)&&(!s.n||Number.isFinite(s.mean))&&positionOK(s.position)&&
       (!s.lastFilter||Number.isFinite(s.lastFilter.at)&&typeof s.lastFilter.reason==='string')&&
       (!s.recent||[s.recent.through,s.recent.wins,s.recent.net].every(Number.isFinite))&&
       Array.isArray(s.details)&&s.details.every(d=>d&&[1,-1].includes(d.side)&&[d.start,d.finished,d.net,d.entry,d.exit].every(Number.isFinite));
    const pairs=Array.isArray(c?.groups)?comparisons.map(([period,id])=>c.groups.find(g=>g?.period===period&&g.id===id)):[];
    challenge.hidden=missing||error||!Number.isFinite(c?.startedAt)||!pairs.length||
       !pairs.every(g=>typeof g?.rule==='string'&&ready(g.baseline)&&ready(g.trial));
    if(challenge.hidden)return;
    const stale=lag||!['open','closed'].includes(data.market)||data.market==='open'&&!quoteOK;
    const held=pairs.filter(g=>g.trial.position).length;
    const closed=pairs.reduce((n,g)=>n+g.trial.n,0);
    text('challengeSummary',(stale?'上次记录 · ':'')+pairs.length+' 组 · 候选持仓 '+held+' 笔 · 已平仓 '+closed+' 笔');
    if(!challenge.open)return;
    pairButtons.forEach((btn,i)=>{
       btn.setAttribute('aria-pressed',String(i===pairIndex));
       btn.dataset.held=String(!!pairs[i].trial.position);
       btn.title=pairs[i].trial.position?'候选有持仓':'候选空仓';
       btn.setAttribute('aria-label',periodText(pairs[i].period)+' '+pairs[i].id+'，'+btn.title);
    });
    const pair=pairs[pairIndex],stamp=JSON.stringify([c.startedAt,pair,stale,quoteOK]);
    if(comparisonStamp===stamp)return;
    comparisonStamp=stamp;
    const versions=[pair.baseline,pair.trial],names=['基准','候选'];
    const title=pair.id==='F'?'5 分钟（1 分钟确认）F 综合筛选':periodText(pair.period)+' '+pair.id+' '+liveNames[pair.id];
    text('challengeRule',title+' · '+pair.rule);
    const past=challengePast[pair.period+pair.id],historyBox=$('challengePastRows');
    historyBox.replaceChildren();
    for(const [i,label] of names.entries()){
       const [n,wins,net,drawdown]=past[i];
       const row=line(historyBox,'div','','studyLine');
       line(row,'b',label+' · '+wins+' / '+n+' 笔盈利');
       line(row,'b','胜率 '+rate(wins,n));
       line(row,'small','每笔 '+signed(net/n)+' · 净额 '+signed(net)+' · 回撤 '+fmt(drawdown));
    }
    text('challengeFinding',past[2]);
    const table=$('challengeMetrics');
    table.replaceChildren();
    const metric=(title,format,highlight=false)=>{
       const tr=line(table,'tr','');
       line(tr,'th',title).scope='row';
       for(const s of versions){
          const cell=line(tr,'td','');
          for(const [i,value] of format(s).entries())line(cell,i?'small':'span',value,highlight&&s.n?tone(s.net):'');
       }
    };
    metric('已平仓',s=>[s.n+' 笔'+(s.n?' · '+s.wins+' 胜':'')]);
    metric('胜率',s=>[rate(s.wins,s.n)]);
    metric('每笔净额',s=>[s.n?signed(s.mean):'—'],true);
    metric('累计净额',s=>[s.n?signed(s.net):'—'],true);
    metric('最大回撤',s=>[s.n?fmt(s.drawdown):'—']);
    metric('分组复盘',s=>['下一组 '+s.n%5+'/5',...(s.recent?['第 '+(s.recent.through-4)+'–'+s.recent.through+' 笔',
       s.recent.wins+' 胜 · '+signed(s.recent.net)]:[])]);
    metric(stale?'上次持仓':'持仓',({position:p})=>p?[(p.side===1?'做多':'做空')+' · '+quoteTime(p.start).slice(-8),
       '开仓 '+fmt(p.entry),quoteOK&&Number.isFinite(p.floating)?'浮盈亏 '+signed(p.floating):'待报价',
       '止盈 '+fmt(p.take),'止损 '+fmt(p.stop)]:['空仓']);
    metric('跳过信号',s=>['过滤 '+s.filtered+' · 占仓 '+s.busy,...(s.lastFilter?[
       quoteTime(s.lastFilter.at),s.lastFilter.reason]:[])]);
    metric('报价中断',s=>[s.interrupted+' 笔']);
    const effects=pair.effects;
    if(effects){
       const {paired,blocked,added}=effects;
       if(paired?.n>0)metric('同一信号',s=>[paired.n+' 笔','净额 '+signed(s===pair.baseline?paired.baseline:paired.trial)]);
       const result=x=>[x.n+' 笔 · '+x.wins+' 胜','净额 '+signed(x.net)];
       if(blocked?.n>0)metric('候选筛掉',s=>s===pair.baseline?result(blocked):['未入场']);
       if(added?.n>0)metric('候选新增',s=>s===pair.trial?result(added):['未入场']);
    }
    text('challengeHint',(versions.some(s=>s.n<5)?'样本不足，等待两版各自满 5 笔。':'每 5 笔做一次阶段复盘。')+
       '按原信号时间配对，筛掉与新增只统计一边过滤、另一边已平仓的信号。占仓和中断不计入配对。');
    const ledger=$('challengeLedger');
    ledger.replaceChildren();
    const trades=versions.flatMap((s,i)=>s.details.slice(0,5).map(d=>({...d,version:names[i]})));
    if(!trades.length)line(ledger,'p','暂无完整平仓记录。');
    for(const x of trades.sort((a,b)=>b.finished-a.finished)){
       const row=line(ledger,'article','','studyLine');
       line(row,'b',x.version+' · '+(x.side===1?'做多':'做空')+' · '+x.reason);
       line(row,'b',signed(x.net),tone(x.net));
       line(row,'small',quoteTime(x.start)+' 开仓 '+fmt(x.entry)+' → '+quoteTime(x.finished)+' 平仓 '+fmt(x.exit));
    }
    text('challengeSince','北京 '+quoteTime(c.startedAt)+' 起，两版从空仓独立模拟。金点表示候选有持仓。1 分钟 D 保持原样，候选按提醒范围通知。每笔 0.01 手，金额为美元，已计点差，未计佣金、隔夜费和额外滑点。');
 }
 // 同类历史由模型分组；云端新成交另计，不能把历史占比当成下一笔的概率。
 function showComposite(stale,quoteOK){
    const f=composite,card=$('composite');
    card.hidden=!f;
    if(!f)return;
    const {decision:d,position:p,details}=f,score=d?.score;
    const finished=details[0],late=d&&!p&&data.heartbeat-d.at>313;
    const state=stale?'数据待更新':data.market==='closed'?'休市':p?'模拟持仓':
       !d||late?'等待核对':d.accepted?'当前空仓':d.side?'已跳过':'暂不入场';
    card.dataset.held=String(!!p&&quoteOK);
    text('compositeState',state);
    text('compositeMarket',d?.regime||'');
    text('compositeTime',d?(p?'入场核对':'上次核对')+' · 北京 '+quoteTime(d.at):'');
    let reason=d?.reason||'等待 5 分钟收盘后，用首根 1 分钟线确认回踩。';
    if(!p&&d?.accepted)reason=finished?.start>=d.at?'上笔已平仓 · '+finished.reason+'，净额 '+signed(finished.net)+' 美元':'上次跟踪已结束，等待新信号。';
    if(late)reason='上次核对已过期，等待新的完整行情。';
    if(stale)reason='以下为上次记录，等待云端更新。';
    text('compositeReason',reason);
    const pos=$('compositePosition');
    pos.replaceChildren();
    if(p)holdingRow(pos,{p,period:300,label:stale?'上次记录':'F 综合筛选'},quoteOK&&Number.isFinite(p.mark));
    const frames=$('compositeFrames');
    frames.replaceChildren();frames.hidden=!d;
    if(d){
       for(const [title,value,flat] of [['1 小时',d.h1,'中性'],['30 分钟',d.m30,'中性'],['5 分钟',d.m5,'未突破'],['1 分钟',d.m1,'平盘']]){
          const cell=line(frames,'div','');
          line(cell,'span',title);
          const words=title==='5 分钟'?['上破','下破']:title==='1 分钟'?['收涨','收跌']:['偏多','偏空'];
          const signal=line(cell,'b',value===1?words[0]:value===-1?words[1]:value===0?flat:'待核');
          signal.dataset.side=String(value);
       }
    }
    $('compositeScore').hidden=!score?.n||late;
    if(score?.n)text('compositeScore','Exness 2022–2025 年相似样本 · '+score.n+' 笔，盈利占比 '+rate(score.wins,score.n)+
       '，每笔净额 '+signed(score.mean)+' 美元，平均盈亏比 '+fmt(score.ratio,2)+'。已计点差，仅供复盘。');
    const key=[f.startedAt,f.n,f.checks,f.skipped,f.interrupted,f.reference?.n,f.reference?.interrupted,finished?.finished].join('/');
    if(card.dataset.record===key)return;
    card.dataset.record=key;
    text('compositeSummary','F 组复盘 · 平仓 '+f.n+' 笔'+(f.n?' · '+signed(f.net)+' 美元':''));
    text('compositeSince','北京 '+quoteTime(f.startedAt)+' 起 · 云端模拟，每笔 0.01 手，最多持有 60 分钟。金额为美元，已计点差，未计佣金、隔夜费和额外滑点。');
    const stats=$('compositeStats');stats.replaceChildren();
    for(const [title,value,css] of [['胜率',rate(f.wins,f.n)],['累计净额',signed(f.net),tone(f.net)],
       ['平均每笔',signed(f.mean),tone(f.mean)],['最大回撤',fmt(f.drawdown)]]){
       line(line(stats,'div',title),'b',f.n?value:'—',css);
    }
    text('compositeStreak','当前连亏 '+f.lossStreak+' 笔 · 最长连亏 '+f.maxLossStreak+' 笔 · 已核对 '+(f.checks??0)+' 次 · 筛掉 '+f.skipped+' 次突破 · 报价中断 '+f.interrupted+' 笔不计胜负');
    const batches=$('compositeBatches'),markets=$('compositeMarkets');
    batches.replaceChildren();markets.replaceChildren();
    const summary=(container,title,x)=>{
       const row=line(container,'div','','studyLine');
       line(row,'b',title);
       line(row,'span','盈利 '+x.wins+' / '+x.n+'　净额 '+signed(x.net)+'　回撤 '+fmt(x.drawdown));
    };
    const ref=$('compositeReference'),skips=$('compositeSkips');
    ref.replaceChildren();skips.replaceChildren();
    if(f.reference){
       line(ref,'strong','同期对照 · 仅计 F 启用后新开的完整模拟单');
       for(const [label,group] of [['F 综合筛选',f],['C 回踩确认 · 5 分钟',f.reference]]){
          const row=line(ref,'div','','studyLine');
          line(row,'b',label);
          line(row,'span',group.n?'胜率 '+rate(group.wins,group.n)+' · '+group.n+' 笔 · 每笔 '+signed(group.mean)+' · 回撤 '+fmt(group.drawdown):'暂无完整成交');
       }
    }
    if(f.skips?.length){
       line(skips,'strong','最近跳过的突破 · 北京时间');
       for(const x of f.skips){
          const row=line(skips,'div','','studyLine');
          line(row,'b',quoteTime(x.at)+' · '+(x.side===1?'上破':'下破'));
          line(row,'span',x.regime+' · '+x.reason);
       }
    }
    line(batches,'strong','每 5 笔复盘 · 下一组 '+f.n%5+'/5');
    for(const b of f.batches)summary(batches,'第 '+(b.through-4)+'–'+b.through+' 笔 · '+quoteTime(b.at),b);
    if(f.regimes.length)line(markets,'strong','按开仓时的行情分组');
    for(const g of f.regimes)summary(markets,g.regime,g);
    const ledger=$('compositeLedger');ledger.replaceChildren();
    ledger.parentElement.hidden=!details.length;
    text('compositeTrades','最近 '+details.length+' 笔模拟成交 · 北京时间');
    for(const x of details){
       const row=line(ledger,'article','','studyLine');
       line(row,'b',quoteTime(x.finished)+' · '+(x.side===1?'多头':'空头')+' · '+x.reason);
       line(row,'b',signed(x.net),tone(x.net));
       line(row,'small',x.regime+' · '+quoteTime(x.start)+' 开仓 '+fmt(x.entry)+' → 平仓 '+fmt(x.exit)+'　止盈 '+fmt(x.take)+'　止损 '+fmt(x.stop));
    }
 }
 // 一个格子对应一个周期下的一套策略，点击只查看该组，不改变云端的运行状态。
 const groupCells=[];
 for(const id of ['D']){
    const row=document.createElement('div');row.className='groupLine';
    const title=line(row,'strong','');
    line(title,'i',id);title.append(liveNames[id]);
    for(const period of [selected]){
       const btn=line(row,'button','');btn.type='button';
       btn.setAttribute('aria-controls','variantHistory');
       btn.setAttribute('aria-expanded','false');
       const status=line(btn,'span',''),result=line(btn,'b','');
       groupCells.push({period,id,btn,status,result});
       btn.onclick=()=>{
          if(!liveLab(labBase(period))||error)return;
          clearVariant();chosenLab=0;comparisonKey='';lastRender='';
          if($('autoPanel').hidden)$('autoToggle').click();
          else paint();
          selectStrategy(id);
          $('variantHistory').focus({preventScroll:true});
          $('variantHistory').scrollIntoView({block:'start'});
       };
    }
    $('groupGrid').append(row);
 }
 function showGroups(stale,quoteOK){
    const section=$('autoGroups');
    section.hidden=error||!data?.heartbeat||!activeD();
    if(section.hidden)return;
    let entered=0,held=0;
    for(const {period,id,btn,status,result} of groupCells){
       const group=liveLab(labBase(period))?.strategies.find(g=>g.id===id);
       btn.disabled=!group;
       if(!group){status.textContent='待接入';result.textContent='';btn.dataset.held='false';btn.removeAttribute('aria-label');continue}
       const p=group.position,count=group.entries??(group.n+group.interrupted+Number(!!p));
       entered+=count;held+=Number(!!p);
       const {floating}=p?holdingQuote(p,quoteOK):{};
       const last=group.lastFilter?.at>=(group.lastBusy?.at??0)?group.lastFilter:group.lastBusy;
       const waiting=(group.shadow?.filter.waiting||0)+(group.shadow?.busy.waiting||0);
       const skipped=group.filtered+group.busy;
       btn.dataset.held=String(!!p);
       const state=p?(stale?'上次':'')+(p.side===1?'做多':'做空')+' · '+quoteTime(p.start).slice(-8)+(p.protected?' · 浮盈保护中':''):
          group.n?'平仓 '+group.n+' 笔':group.interrupted?'中断 '+group.interrupted+' 笔':
          skipped?'跳过 '+skipped+' 次':stale?'待更新':data.market==='closed'?'休市':'等待信号';
       const note=p?(Number.isFinite(floating)?'浮盈亏 '+signed(floating):'待报价'):
          group.n?'净额 '+signed(group.net):waiting?waiting+' 笔对照中':last?.reason||'查看复盘 ›';
       if(status.textContent!==state)status.textContent=state;
       if(result.textContent!==note)result.textContent=note;
       result.className=tone(p?floating:group.net);
       btn.setAttribute('aria-label',id+' '+liveNames[id]+' '+periodText(period)+'，'+state+'，'+note+'，查看复盘');
    }
    text('groupActivity',(stale?'上次记录 · ':'')+'累计开仓 '+entered+' 笔 · 持仓 '+held+' 笔');
 }
 function showHoldings(missing,lag,quoteOK){
    const card=$('autoHoldings'),list=$('autoPosition'),extra=$('holdingChecks'),rows=$('holdingCheckList');
    const key=[updated,missing,lag,quoteOK,error,missing&&loading].join('|');
    if(holdingKey===key)return;
    holdingKey=key;
    list.replaceChildren();rows.replaceChildren();
    extra.hidden=error||missing||!checks.length;
    if(error||missing){
       text('holdingSource','1 分钟 · 云端模拟');
       $('autoGroups').hidden=true;
       $('composite').hidden=true;
       card.dataset.state=error?'wait':'loading';
       text('holdingCount',error?'待核对':loading?'连接中':'等待采样');
       text('holdingTime',error?'云端连接失败，请刷新重试':'');
       return;
    }
    const feed=data.source==='Exness'?'Exness':data.switching?'ScoreCM · 等待旧仓结算':'ScoreCM';
    text('holdingSource','1 分钟 · 云端模拟 · '+feed);
    const active=hasPositions();
    const stale=lag||!['open','closed'].includes(data.market)||(active&&!quoteOK);
    showComposite(stale,quoteOK);
    showGroups(stale,quoteOK);
    const quoted=active&&quoteOK;
    text('holdingTime',(quoted?'报价':'更新')+' · 北京 '+quoteTime(quoted?data.quoteTime:data.heartbeat));
    if(stale||!activeD()){
       card.dataset.state='wait';
       text('holdingCount','待核对');
       text('autoPosition',active&&!quoteOK?'等待最新报价，暂时无法确认持仓。':'等待云端更新，暂时无法确认持仓。');
    }else{
       card.dataset.state=active?'active':'flat';
       text('holdingCount',active?holdings.map(h=>'V'+h.version).join('、')+' 持仓中':
          activeSeven()?'V4、V7 空仓':'V4 空仓');
       showPair(list,quoteOK);
    }
    if(!extra.hidden){
       const prior=checks.filter(x=>!x.current).length;
       text('holdingCheckTitle','验证策略持仓 · '+checks.length+' 笔（'+(prior?'含切换前 '+prior+' 笔，':'')+'不计入主仓）');
       for(const h of checks)holdingRow(rows,h,quoteOK);
    }
 }
 let year='all',experiment=null,comparisonKey='';
 const rate=(wins,n)=>n?(wins*100/n).toFixed(1)+'%':'—';
 // 同期对照不受分时筛选影响。
 let compared='';
 function showDVersions(unavailable,quoteOK){
    const comparison=data?.challenge?.dVersions;
    const section=$('dVersions');
    section.hidden=comparison===undefined&&!unavailable;
    if(section.hidden)return;
    const four=comparison?.sinceV7,three=comparison?.sinceV6;
    const joint=four??three;
    const v=joint??comparison;
    const rows=joint?[v.baseline,v.trial,v.v6]:[v?.baseline,v?.trial];
    if(four)rows.push(four.v7);
    const validStats=r=>Number.isSafeInteger(r?.n)&&r.n>=0&&Number.isSafeInteger(r.wins)&&
       r.wins>=0&&r.wins<=r.n&&Number.isFinite(r.net)&&Number.isFinite(r.drawdown);
    // V8 的云端账本与 dVersions 同级，仅供对照，不能混入持仓提醒或跟单。
    const eight=data?.challenge?.sinceV8;
    const hasEight=!!four&&eight?.version===8&&eight.id==='D'&&eight.period===60&&eight.silent===true&&
       Number.isSafeInteger(eight.startedAt)&&eight.startedAt>0&&eight.startedAt<=data.heartbeat&&
       validStats(eight.v8);
    if(hasEight)rows.push(eight.v8);
    const valid=comparison?.period===60&&comparison.id==='D'&&Number.isSafeInteger(comparison.startedAt)&&
       Number.isSafeInteger(v.startedAt)&&Number.isSafeInteger(comparison.currentVersion)&&Number.isSafeInteger(comparison.candidateVersion)&&
       rows.every(validStats);
    const wait=unavailable||!valid;
    $('dvDetail').hidden=$('dvRates').hidden=wait;
    $('dvSilentCount').hidden=wait;
    $('dvStatus').hidden=!wait;
    if(wait){
       text('dvStatus',!unavailable&&comparison===null?'等待正式版空仓后开始对照':'等待云端更新');
       return;
    }
    const labels=['V4 提醒','V'+comparison.candidateVersion+' 静默','V6 静默','V7 提醒','V8 静默'];
    const entries=r=>r.entries??(r.n+r.interrupted+Number(!!r.position));
    const quickSince=four?.v7.quickExitSince;
    // 静默仓只在对照区读各自的持仓快照，不能据开平仓笔数推断，也不参与提醒。
    const stateLabel={flat:'空仓',waiting:'待核对',long:'持仓 · 做多',short:'持仓 · 做空'};
    const isHeld=state=>state==='long'||state==='short';
    const exp=data?.challenge?.sinceV9;
    const silentState=rows.concat(exp?.silent?[exp.v9,exp.v10].filter(validStats):[]).map(({position:p},i)=>{
       if(i===0||i===3)return null;
       if(p===null&&(quoteOK||data.market==='closed'))return 'flat';
       if(!quoteOK||!p||!positionOK(p)||p.start>data.quoteTime)return 'waiting';
       return p.side===1?'long':'short';
    });
    const key=[v.startedAt,rows.length,quoteOK,quickSince,hasEight&&eight.startedAt,...silentState,...rows.flatMap(r=>
       [r.n,r.wins,r.net,r.drawdown,r.interrupted,r.position?.start,r.position?.entry,r.position?.floating,r.position?.peakProfit,
        r.position?.protectedProfit,r.position?.stage,r.filtered,r.recent?.through,r.recent?.wins,r.recent?.net,r.shortened,r.caution,r.entries])].join('/');
    if(key===compared)return;
    compared=key;
    const silentRows=silentState.filter(Boolean);
    const held=silentRows.filter(isHeld).length;
    const pending=silentRows.includes('waiting');
    text('dvSilentCount','静默持仓 '+(pending?'—':held)+' / '+silentRows.length);
    $('dvSilentCount').dataset.held=String(held>0);
    section.classList.toggle('dvThree',!!three&&!four);
    section.classList.toggle('dvFour',!!four&&!hasEight);
    section.classList.toggle('dvFive',hasEight);
    text('dvSince',(four?'V4–V7 同期':three?'三版同期':'V4 / V5 同期')+' · 北京 '+stamp(v.startedAt).slice(0,19)+' 起'+
       (hasEight?'　V8 单独统计 · 北京 '+stamp(eight.startedAt).slice(0,19)+' 起':'')+' · 美元 · 不受下方日期筛选影响'+
       (quickSince?'。V7 新规则自北京 '+stamp(quickSince).slice(0,19)+' 起用于新仓，累计统计含旧单。':''));
    $('dvVolume').hidden=!four;
    $('dvSeven').hidden=!four;
    $('dvEight').hidden=!hasEight;
    $('dvEarlier').hidden=!four||!three;
    if(four){
       const count=entries(v.baseline),actual=entries(v.v7);
       const volume=$('dvVolume');
       volume.replaceChildren();
       line(volume,'strong','V4 开仓 '+count+' 笔　V7 开仓 '+actual+' 笔');
       line(volume,'span',count===actual?(count?'开仓数一致':'等待首笔开仓'):'两版独立开仓，笔数可以不同');
       if(v.baseline.n&&v.baseline.n===v.v7.n){
          const diff=Math.round((v.v7.net-v.baseline.net)*1000)/1000;
          line(volume,'strong','同期已平仓盈亏差（V7 − V4） '+signed(diff)+' 美元',tone(diff));
       }else if(v.baseline.n!==v.v7.n){
          line(volume,'strong','已平仓笔数不同，暂不比较累计盈亏');
       }
    }
    $('dvPrevious').hidden=!joint;
    $('dvSix').hidden=!joint;
    if(joint){
       const previous=r=>r.wins+' 胜 / '+r.n+' 笔（'+rate(r.wins,r.n)+'）';
       text('dvPrevious','原两版累计 · 北京 '+quoteTime(comparison.startedAt)+' 起　V4 '+previous(comparison.baseline)+'　V5 '+previous(comparison.trial));
       if(four&&three)text('dvEarlier','原三版累计 · 北京 '+quoteTime(three.startedAt)+' 起　V4 '+previous(three.baseline)+'　V5 '+previous(three.trial)+'　V6 '+previous(three.v6));
    }
    const rates=$('dvRates'),cards=$('dvCards');
    rates.replaceChildren();cards.replaceChildren();
    // 有成交提醒的版本并排靠前，后面是静默版。
    const order=hasEight?[0,3,1,2,4]:four?[0,3,1,2]:rows.map((_,index)=>index);
    for(const i of order){
       const r=rows[i],version=i+4;
       const label=labels[i];
       const group=line(rates,'span','','dvScore');
       group.dataset.dv=version;
       const head=line(group,'span','','dvTop');
       const marked=stateLabel[silentState[i]],open=isHeld(silentState[i]);
       if(marked){
          line(head,'span',label,'dvLabel');
          line(head,'span',marked,'dvPosition');
          group.dataset.held=String(open);
       }else versionTag(head,version,'提醒').classList.add('dvLabel');
       line(group,'b',rate(r.wins,r.n));
       line(group,'small',r.wins+' 胜 / '+r.n+' 笔'+(version===8?' · 另计':''));
       if(version===8)group.title='V8 单独统计 · 北京 '+stamp(eight.startedAt).slice(0,19)+' 起';
       const card=line(cards,'article','');
       card.dataset.dv=version;
       if(marked)card.dataset.held=String(open);
       const title=line(card,'div','','dvRow dvHeading');
       if(i===0||i===3)versionTag(title,version);
       else line(title,'strong',label);
       const stage=r.position?.stage;
       const state=marked||(r.position?(quoteOK?(stage?'第 '+stage+' 档保护':'模拟持仓中'):'报价待更新'):'空仓');
       line(title,'span',state+' · 中断 '+r.interrupted+' 笔');
       if(open){
          const p=r.position;
          line(card,'p','北京 '+quoteTime(p.start)+' 开仓 · '+fmt(p.entry)+
             (stage?' · 第 '+stage+' 档保护':''),'dvEntry');
       }
       line(card,'p','开仓 '+entries(r)+' 笔 · 已平 '+r.n+' 笔 · 赢 '+r.wins+' 笔');
       const money=line(card,'div','','dvRow');
       const net=line(money,'span','已平仓盈亏 ');
       line(net,'b',r.n?signed(r.net):'—',tone(r.net));
       const dd=line(money,'span','最大回撤 ');
       line(dd,'b',r.n?fmt(r.drawdown):'—');
       if(r.position&&quoteOK&&(!marked||open))profitFields(card,r.position,true);
       if(i===2&&r.filters)line(card,'p','额外过滤 · 震荡 '+r.filters.chop+' 次 · 突破不足 '+r.filters.weak+' 次 · 缺数据 '+r.filters.data+' 次');
       if(i===3){
          const legacy=r.position&&!r.checkAt;
          line(card,'p',legacy?'本单沿用开仓时的退出规则':'初始风险的 20% 启动保护 · 30% 止盈');
       }
       if(version===8)line(card,'p','单独起算 · 北京 '+quoteTime(eight.startedAt));
       const batch=r.recent;
       const last=batch?'第 '+(batch.through-4)+'–'+batch.through+' 笔 · '+batch.wins+' 胜 · '+signed(batch.net)+' 美元':'等待首组复盘';
       line(card,'p',last+'　'+(batch?'下一组':'本组')+' '+r.n%5+'/5');
    }
    text('dvRule',comparison.rule+(!joint?' V6 等待共同空仓。':!four?' V7 等待共同空仓后开始对照。':''));
 }
 // 按版本分开汇总 1 分钟 D，按北京开仓自然日筛选。同一时段跨天合并。
 // 仅在展开时取云端汇总。新策略的状态直接读快照，与正式提醒和跟单完全隔离。
 const strategyCompare=(()=>{
    const section=$('strategyCompare'),body=$('scRows'),tools=$('scRange');
    let result=null,range='all',busy=false,nextPoll=0,stale=true,quoted=false,trialKey='',revision='';
    const date=t=>Number.isSafeInteger(t)&&t>0?stamp(t).slice(5,16):'—';
    const rate=m=>m?.n?(100*m.wins/m.n).toFixed(1)+'%':'—';
    const duration=s=>Number.isFinite(s)?durationText(s):'—';
    const intradayPosOK=p=>p===null||p&&[1,-1].includes(p.side)&&Number.isSafeInteger(p.start)&&p.start>0&&p.start<1e11&&
       [p.entry,p.stop].every(x=>Number.isFinite(x)&&x>0)&&(p.take===null||(Number.isFinite(p.take)&&p.take>0));
    function trialState(b,allowNoTake=false){
       if(stale||!b)return '待核对';
       if(!b.position&&(quoted||data?.market==='closed'))return '空仓';
       if(b.position===null&&!quoted)return '上次空仓 · 等待报价';
       const ok=allowNoTake?intradayPosOK(b.position):positionOK(b.position);
       if(!quoted||!b.position||!ok||b.position.start>data.quoteTime)return '待核对';
       return '持仓 · '+(b.position.side===1?'做多':'做空')+' '+fmt(b.position.entry);
    }
    function trials(){
       const group=data?.challenge?.sinceV9,id=data?.intraday;
       const books=[
          ...(id?[{name:'Z1 噪声带',b:id.z1,noTake:true},{name:'S6 伦敦ORB',b:id.s6,noTake:false}]:[]),
          ...(id?.n2?[{name:'N2 美盘ORB',b:id.n2,noTake:false}]:[]),
          ...(id?.a1?[{name:'A1 亚盘高胜率',b:id.a1,noTake:false}]:[]),
          ...(id?.z1ny?[{name:'Z1-NY 对照',b:id.z1ny,noTake:true}]:[]),
          ...(id?.s6ny?[{name:'S6-NY 对照',b:id.s6ny,noTake:false}]:[]),
          ...(id?.z1mf?[{name:'Z1-MF 多因子',b:id.z1mf,noTake:true}]:[]),
          ...(id?.s6mf?[{name:'S6-MF 多因子',b:id.s6mf,noTake:false}]:[]),
          ...(id?.n2mf?[{name:'N2-MF 多因子',b:id.n2mf,noTake:false}]:[]),
          ...(id?.r1?[{name:'R1 震荡回归',b:id.r1,noTake:false}]:[]),
          {name:'V9 静默',b:group?.v9,noTake:false},{name:'V10 静默',b:group?.v10,noTake:false}
       ];
       const key=books.flatMap(({name,b,noTake})=>[name,trialState(b,noTake),b?.n,b?.wins,b?.net,b?.netR]).join('/');
       if(key===trialKey)return;
       trialKey=key;
       const list=$('scTrials');
       list.replaceChildren();
       for(const {name,b,noTake} of books){
          const item=line(list,'span','');
          line(item,'b',name);
          line(item,'span',trialState(b,noTake),!stale&&quoted&&b?.position?'up':'');
          if(b?.n){
             line(item,'span',rate(b)+' · '+b.wins+'/'+b.n);
             line(item,'strong',signed(b.net)+' 美元'+(Number.isFinite(b.netR)?' ('+signed(b.netR,2)+'R)':''),tone(b.net));
          }
       }
    }
    const focus=['intraday-900-Z1','intraday-900-Z1-MF','intraday-900-Z1-NY','intraday-300-S6','intraday-300-S6-MF','intraday-300-S6-NY',
       'intraday-300-N2','intraday-300-N2-MF','intraday-300-A1','intraday-300-R1','4-60-D','7-60-D','9-60-D','10-60-D','8-60-D','6-60-D','5-60-D','3-60-D',
       '4-60-B','4-300-A','4-300-B','3-300-B','4-300-D'];
    function visible(r,group){
       if(group==='focus')return focus.includes(r.key);
       if(group==='intraday')return r.version===11;
       if(group==='d')return r.id==='D'&&r.period===60&&r.version>=3;
       return group==='all'||String(r.period)===group;
    }
    function render(){
       if(!result)return;
       const group=$('scGroup').value,order=$('scSort').value;
       const rows=result.rows.filter(r=>visible(r,group));
       const rank=r=>{
          const m=r.windows[range];
          if(!m?.n)return Infinity;
          return ({net:-m.net,win:-m.wins/m.n,dd:m.drawdown,time:m.meanSeconds??Infinity,n:-m.n})[order];
       };
       const standard=(a,b)=>group==='focus'?focus.indexOf(a.key)-focus.indexOf(b.key):
          a.period-b.period||a.id.localeCompare(b.id)||a.version-b.version;
       rows.sort((a,b)=>order==='default'?standard(a,b):rank(a)-rank(b)||standard(a,b));
       const start=range==='same'?result.experimentSince:range==='exness'?result.sourceSince:null;
       const title=range==='all'?'各自累计，起始时间不同':range==='last30'?'各自最近 30 笔，未满时按已有笔数':
          start?date(start)+' 起':tools.querySelector('[aria-pressed=true]').textContent;
       const caption=rows.length+' 组 · '+title+' · 北京 '+stamp(result.asOf).slice(0,19)+' 更新';
       text('scInfo',caption);
       const frag=document.createDocumentFragment();
       for(const r of rows){
          const m=r.windows[range],tr=line(frag,'tr','');
          const head=line(tr,'th','');
          head.scope='row';
          const badge=line(head,'b',r.label);
          if(r.id==='D'&&r.period===60&&[4,7].includes(r.version))badge.dataset.dv=r.version;
          else if(r.version===11)badge.dataset.dv=11;
          head.append(' '+r.period/60+' 分钟'+(r.id==='主'?'':' '+r.id));
          if(m?.n&&m.n<30)line(head,'small','小样本');
          const cell=(s,css='')=>line(tr,'td',s,css);
          if(!m||!m.n){
             const pending=!m?'缺档':r.since>result.asOf?'等待首个完整分钟':'暂无已平仓订单';
             cell(pending,'scEmpty').colSpan=10;
          }else{
             cell(m.wins+' / '+m.n);
             cell(rate(m),'scRate');
             cell(signed(m.net),'scNet '+tone(m.net));
             cell(fmt(m.drawdown));
             cell(signed(m.net/m.n),tone(m.net));
             const detail=value=>{
                const td=cell(value);
                if(m.coverage<m.n&&m.coverage>0)line(td,'small','仅近 '+m.coverage+' 笔');
             };
             detail(duration(m.meanSeconds));
             detail(duration(m.maxSeconds));
             detail(fmt(m.profitFactor,2));
             detail(m.lossStreak===null?'—':m.lossStreak+' 笔');
             cell(m.coverage===m.n?'完整':m.coverage+' / '+m.n,m.coverage===m.n?'':'scPartial');
          }
          cell(date(r.since));
       }
       body.replaceChildren(frag);
       const notes=[];
       if(result.experimentSince){
          const skipped=result.rows.filter(r=>r.version>=9&&Number.isSafeInteger(r.extraFiltered))
             .map(r=>r.label+' '+r.extraFiltered+' 次');
          notes.push('新版同期从北京 '+date(result.experimentSince)+' 开始。');
          if(skipped.length)notes.push('启动后额外跳过信号（含缺少行情） '+skipped.join('、')+'。');
       }
       if(result.quickExitSince)notes.push('V7 于 '+date(result.quickExitSince)+' 调整平仓规则，累计包含旧单。');
       if(result.sourceSince&&range==='all')notes.push('切换行情前的成交也计入累计。');
       text('scNotes',notes.join(''));
       $('scPanel').hidden=false;
    }
    async function refresh(){
       if(busy||!section.open||document.hidden)return;
       busy=true;
       text('scStatus',result?'':'正在读取云端已平仓记录…');
       try{
          const response=await fetch(new URL('/comparison',endpoint),{credentials:'omit',cache:'no-store',
             redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
          if(!response.ok)throw Error();
          const next=await response.json();
          if(!Number.isSafeInteger(next?.asOf)||!next.asOf||!Array.isArray(next.rows)||!next.rows.length||
             !next.rows.every(r=>r?.windows?.all&&[60,300,900].includes(r.period)))throw Error();
          if(!result||next.asOf>=result.asOf)result=next;
          render();
          text('scStatus','');
          nextPoll=Date.now()+30000;
       }catch{
          text('scStatus','策略对比暂时无法更新。'+(result?'保留上次数据，':'')+'稍后自动重试。');
          nextPoll=Date.now()+12000;
       }finally{busy=false}
    }
    tools.onclick=e=>{
       const btn=e.target.closest('button[data-range]');
       if(!btn)return;
       range=btn.dataset.range;
       for(const item of tools.querySelectorAll('button'))item.setAttribute('aria-pressed',String(item===btn));
       render();
    };
    $('scGroup').onchange=$('scSort').onchange=render;
    section.ontoggle=()=>{if(section.open)show(stale,quoted)};
    function show(unavailable,quoteOK){
       stale=unavailable;quoted=quoteOK;
       trials();
       if(!section.open||busy||document.hidden)return;
       const c=data?.challenge,d=c?.dVersions;
       const key=[activeD(),activeSeven(),d?.trial,d?.sinceV6?.v6,c?.sinceV8?.v8,c?.sinceV9?.v9,c?.sinceV9?.v10,
          data?.intraday?.z1,data?.intraday?.s6,data?.intraday?.n2,data?.intraday?.a1,
          data?.intraday?.z1ny,data?.intraday?.s6ny,data?.intraday?.z1mf,data?.intraday?.s6mf,data?.intraday?.n2mf,data?.intraday?.r1].map(b=>b?.n).join('/');
       if(revision!==key||Date.now()>=nextPoll){revision=key;refresh()}
    }
    return {show,refresh};
 })();
 let riskGuardKey='';
 function showRiskGuard(unavailable){
    const box=$('riskLight');
    if(!box)return;
    const rg=data?.riskGuard;
    if(!rg||!['green','yellow','red'].includes(rg.level)){box.hidden=true;riskGuardKey='';return}
    box.hidden=false;
    const next=rg.upcoming?.[0]??null,news=rg.recentNews?.[0]??null;
    const key=[unavailable,rg.level,rg.spread,rg.sourcesReady,rg.reasons?.map(r=>r.text).join('|'),next?.at,next?.title,news?.at,news?.title].join('/');
    if(key===riskGuardKey)return;
    riskGuardKey=key;
    box.dataset.level=rg.level;
    text('rlBadge',rg.emoji+' '+rg.label);
    const spText=Number.isFinite(rg.spread)?'点差 $'+rg.spread.toFixed(2):'';
    const topReason=rg.reasons?.length?rg.reasons.slice(0,2).map(r=>r.text).join('；'):rg.advice;
    text('rlMain',[topReason,spText].filter(Boolean).join(' · '));
    const nextParts=[];
    if(next)nextParts.push('下场：'+next.title+'（北京 '+stamp(next.at).slice(5,16)+'）');
    else nextParts.push('未来 7 日暂未排期高危数据');
    if(news)nextParts.push('快讯：'+news.title);
    text('rlNext',nextParts.join(' · '));
    text('rlMeta','观察模式 · 不拦截模拟 · '+(rg.sourcesReady??0)+'/'+(rg.sourcesTotal??6)+' 官方源'+(unavailable?' · 待更新':''));
 }
 let mfKey='';
 function showMultiFactor(unavailable){
    const box=$('mfBar');
    if(!box)return;
    const mf=data?.multiFactor;
    if(!mf){box.hidden=true;mfKey='';return}
    box.hidden=false;
    const fx=mf.fx??{},ag=mf.silver??{},h4=mf.h4??{},ker=mf.ker??{};
    const key=[unavailable,mf.ready,mf.bias,mf.longScore,mf.shortScore,mf.deadSession,
       fx.available,fx.dir,fx.eurBars,fx.jpyBars,ag.available,ag.dir,ag.bars,h4.available,h4.dir,ker.available,ker.ker10,ker.regime].join('/');
    if(key===mfKey)return;
    mfKey=key;
    const isChop=ker.available&&ker.regime==='chop';
    const isTrend=ker.available&&ker.regime==='trend';
    const toneKey=!mf.ready?'warming':isChop?'chop':mf.bias==='bull'?'bull':mf.bias==='bear'?'bear':'neutral';
    box.dataset.tone=toneKey;
    const badgeText=!mf.ready?'🧭 多因子预热中':
       isChop?'🌊 震荡市 · 适合 R1 回归':
       mf.bias==='bull'?(isTrend?'📈 趋势市 · 偏多共振':'📈 偏多共振'):
       mf.bias==='bear'?(isTrend?'📉 趋势市 · 偏空共振':'📉 偏空共振'):
       (isTrend?'🧭 趋势市 · 宏观分歧':'🧭 过渡市 · 宏观中性');
    text('mfBadge',badgeText);
    const fxTxt=fx.available?(fx.dir===1?'美元弱(+1 利多)':fx.dir===-1?'美元强(-1 利空)':'美元中性(0)'):
       '美元预热('+(fx.eurBars??0)+'/'+(fx.jpyBars??0)+')';
    const agTxt=ag.available?(ag.dir===1?'白银多(+1)':ag.dir===-1?'白银空(-1)':'白银中性(0)'):
       '白银预热('+(ag.bars??0)+'/55)';
    const h4Txt=h4.available?(h4.dir===1?'H4多(+1)':h4.dir===-1?'H4空(-1)':'H4中性(0)'):'H4预热';
    const kerTxt=ker.available?('KER10 '+ker.ker10.toFixed(2)+(ker.regime==='trend'?' 趋势':ker.regime==='chop'?' 震荡':' 过渡')):'KER预热';
    const deadTxt=mf.deadSession?' · ⏸ 02–06 死市':'';
    text('mfFactors',[fxTxt,agTxt,h4Txt,kerTxt].join(' · ')+deadTxt);
    const fmtS=v=>(v>0?'+':'')+v+'/3';
    text('mfScore',mf.ready?('多头 '+fmtS(mf.longScore)+' · 空头 '+fmtS(mf.shortScore)):'等待 3 品种闭合 H1');
    text('mfMeta','Exness 原生 H1 · 观察+A/B验证'+(unavailable?' · 待更新':''));
 }
 let intradayKey='';
 function showIntraday(unavailable,quoteOK){
    const section=$('intradayLab');
    if(!section)return;
    const id=data?.intraday;
    if(!id||!id.z1||!id.s6){section.hidden=true;intradayKey='';return}
    section.hidden=false;
    const ctx=id.context??{},h1=ctx.h1??{},h4=ctx.h4??{};
    const books=[id.z1,id.s6,...(id.n2?[id.n2]:[]),...(id.a1?[id.a1]:[]),
       ...(id.z1mf?[id.z1mf]:[]),...(id.s6mf?[id.s6mf]:[]),...(id.n2mf?[id.n2mf]:[]),...(id.r1?[id.r1]:[]),
       ...(id.z1ny?[id.z1ny]:[]),...(id.s6ny?[id.s6ny]:[])];
    const key=[id.startedAt,id.nyStartedAt,id.n2StartedAt,id.a1StartedAt,id.mfStartedAt,unavailable,quoteOK,ctx.readyDays,ctx.anchor,ctx.upper,ctx.lower,h1.available,h1.dir,h1.bars,h4.available,h4.dir,h4.bars,
       ...books.flatMap(b=>[b.n,b.wins,b.net,b.netR,b.drawdownR,b.filtered,b.interrupted,
          b.position?.start,b.position?.stop,b.position?.nyProtected,b.position?.protected,b.position?.mfScore,b.position?.floating,b.position?.floatingR,b.lastDecision?.at,b.lastDecision?.reason])].join('/');
    if(key===intradayKey)return;
    intradayKey=key;
    const h1Text=!h1.available?'预热中 ('+(h1.bars??0)+'/55)':h1.dir===1?'偏多':h1.dir===-1?'偏空':'中性';
    const h4Text=!h4.available?'预热中 ('+(h4.bars??0)+'/55)':h4.dir===1?'偏多':h4.dir===-1?'偏空':'中性';
    const posLabel=b=>{
       if(unavailable)return '待核对';
       if(!b.position)return quoteOK||data?.market==='closed'?'空仓':'待更新';
       return (b.position.side===1?'做多 ':'做空 ')+fmt(b.position.entry);
    };
    const sumEl=$('idSummary');
    sumEl.replaceChildren();
    for(const b of books){
       const chip=line(sumEl,'span','');
       line(chip,'b',b.id+' '+b.label);
       line(chip,'span',posLabel(b),b.position&&quoteOK?'up':'');
       if(b.n){
          line(chip,'span',b.wins+'/'+b.n+' ('+(100*b.wins/b.n).toFixed(1)+'%)');
          line(chip,'strong',signed(b.net)+' 美元 · '+signed(b.netR,2)+'R',tone(b.net));
       }
    }
    const bandText=ctx.anchor&&ctx.upper&&ctx.lower?
       '今日 00UTC 锚价 '+fmt(ctx.anchor)+' · 噪声带 ['+fmt(ctx.lower)+' , '+fmt(ctx.upper)+']':
       '噪声带预热 '+(ctx.readyDays??0)+'/'+(ctx.minDays??15)+' 个完整交易日';
    text('idContext','100% 日内零隔夜（北京 04:00 强制平仓 · 点差/风险 ≤ 2.5%） · '+bandText+' · H1：'+h1Text+' · H4：'+h4Text);
    const cards=$('idCards');
    cards.replaceChildren();
    for(const b of books){
       const card=line(cards,'article','','idCard');
       const head=line(card,'div','','idHead');
       const left=line(head,'div','');
       const isMF=b.id.endsWith('-MF'),isR1=b.id==='R1';
       const badgeCls='idBadge'+(b.id==='A1'?' a1':isMF?' mf':isR1?' r1':b.silent?' ab':b.id==='N2'?' n2':'');
       line(left,'span',b.id+' · '+(b.period/60)+'m',badgeCls);
       line(left,'strong',b.label);
       if(b.silent)line(left,'span',isMF?'多因子 A/B':isR1?'震荡互补 A/B':'静默 A/B','idTag');
       line(head,'span',posLabel(b),b.position&&quoteOK?'up':'');
       const stats=line(card,'div','','idStats');
       const addStat=(k,v,cls='')=>{const s=line(stats,'span',k);line(s,'b',v,cls)};
       addStat('已平',b.wins+'/'+b.n+(b.n?' ('+(100*b.wins/b.n).toFixed(1)+'%)':''));
       addStat('累计净额',b.n?signed(b.net)+' $':'—',b.n?tone(b.net):'');
       addStat('等风险净R',b.n?signed(b.netR,2)+'R':'—',b.n?tone(b.netR):'');
       addStat('最大回撤R',b.n?fmt(b.drawdownR,2)+'R':'—');
       addStat('过滤/中断',b.filtered+' / '+b.interrupted);
       if(b.position){
          const p=b.position;
          const box=line(card,'div','','idPos');
          const floatText=p.floating!==null?signed(p.floating)+' $ ('+signed(p.floatingR,2)+'R)':'等待报价';
          line(box,'div','持仓：'+(p.side===1?'做多':'做空')+' @ '+fmt(p.entry)+' · 浮盈 '+floatText,p.floating!==null?tone(p.floating):'');
          const stopText=p.nyProtected?'美盘保本 '+fmt(p.stop)+'（原 '+fmt(p.origStop)+'）':
             p.protected?'浮盈保护 '+fmt(p.stop):'止损 '+fmt(p.stop);
          const mfTag=Number.isFinite(p.mfScore)?' · 共振 '+(p.mfScore>0?'+':'')+p.mfScore+'/3':
             Number.isFinite(p.mfKer)?' · KER '+p.mfKer.toFixed(2):'';
          line(box,'div',stopText+' (R=$'+fmt(p.risk,2)+', sp/R='+(p.spRatio*100).toFixed(1)+'%'+mfTag+') · '+
             (p.take?'止盈 '+fmt(p.take):'无止盈上限')+' · 截止北京 '+stamp(p.end).slice(5,16));
       }else if(b.lastDecision?.reason){
          line(card,'p','最近判定（北京 '+stamp(b.lastDecision.at).slice(5,16)+'）：'+b.lastDecision.reason,'idMeta');
       }
       if(b.details?.length){
          const ul=line(card,'ul','','idDetails');
          for(const d of b.details.slice(0,5)){
             const li=line(ul,'li','');
             line(li,'span',stamp(d.start).slice(5,16)+' '+(d.side===1?'多':'空')+' · '+d.reason);
             line(li,'strong',signed(d.net)+' $ ('+signed(d.r,2)+'R)',tone(d.net));
          }
       }
    }
    const nyNote=id.nyStartedAt?' · NY 美盘保本对照自北京 '+stamp(id.nyStartedAt).slice(5,16)+' 起静默并跑':'';
    const mfNote=id.mfStartedAt?' · MF 多因子 & R1 震荡互补自北京 '+stamp(id.mfStartedAt).slice(5,16)+' 起静默并跑':'';
    const n2Note=id.n2StartedAt?' · N2 美盘 ORB 自北京 '+stamp(id.n2StartedAt).slice(5,16)+' 起运行':'';
    const a1Note=id.a1StartedAt?' · A1 亚盘高胜率自北京 '+stamp(id.a1StartedAt).slice(5,16)+' 起运行':'';
    text('idSince','日内零隔夜独立账本自北京 '+stamp(id.startedAt).slice(0,19)+' 起运行'+n2Note+a1Note+nyNote+mfNote+'。');
 }
 let indexHedgeKey='';
 function showIndexHedge(unavailable){
    const section=$('indexHedgeLab');
    if(!section)return;
    const ih=data?.indexHedge;
    if(!ih){section.hidden=true;indexHedgeKey='';return}
    section.hidden=false;
    const pos=ih.positions??[],live=ih.live??{},sess=ih.session??{},td=ih.today??{},ft=ih.firstTrade??{};
    const key=[unavailable,ih.available,ih.n,ih.wins,ih.net,ih.drawdown,ih.maxConcurrent,
       sess.active,sess.dayKey,live.fresh,live.us30?.bid,live.us500?.bid,live.comboSpread,
       td.n,td.wins,td.net,pos.map(p=>[p.daySeq,p.floating].join(':')).join(',')].join('/');
    if(key===indexHedgeKey)return;
    indexHedgeKey=key;
    const sumEl=$('ihSummary');
    sumEl.replaceChildren();
    const chip1=line(sumEl,'span','');
    line(chip1,'b','I1 道指1:标普7（并发不限）');
    const stateText=!ih.available?'账户暂未检测到 US30/US500':
       pos.length?('并发持仓 '+pos.length+' 单'):
       sess.active?'美股开盘监控中':'休窗待命（'+(sess.dst?'北京 21:30':'北京 22:30')+'）';
    line(chip1,'span',stateText,pos.length?'up':'');
    if(live.comboSpread!==null&&live.comboSpread!==undefined){
       line(chip1,'span','组合点差 $'+Number(live.comboSpread).toFixed(2));
    }
    if(ih.n){
       const chip2=line(sumEl,'span','');
       line(chip2,'span','累计 '+ih.wins+'/'+ih.n+' ('+(100*ih.wins/ih.n).toFixed(1)+'%)');
       line(chip2,'strong',signed(ih.net)+' 美元',tone(ih.net));
    }
    const quotePart=live.us30&&live.us500?
       '最新报价：US30m '+live.us30.bid.toFixed(1)+'/'+live.us30.ask.toFixed(1)+
       ' · US500m '+live.us500.bid.toFixed(2)+'/'+live.us500.ask.toFixed(2)+
       (live.comboSpread!==null?' · 1:7 组合点差 $'+Number(live.comboSpread).toFixed(2):''):
       (ih.available?'已接入 '+(ih.instruments??[]).join(' / ')+'，等待报价推送':'当前 Exness 账户未返回 US30/US500 品种');
    text('ihContext','美股开盘前 10 分钟（'+(sess.dst?'夏令 北京 21:30–21:40':'冬令 北京 22:30–22:40')+'）· 3 秒回走确认 · 不限总单数 · 防同向叠仓（允许反向并发） · 仅 '+(sess.dst?'21:40':'22:40')+' 钉钉汇总战报 · '+quotePart);
    const posEl=$('ihPositions');
    posEl.replaceChildren();
    for(const p of pos){
       const card=line(posEl,'div','','ihPosCard');
       const dir=p.side===1?'多道指 / 空标普':'空道指 / 多标普';
       line(card,'div','#'+p.daySeq+' '+dir+' · 浮盈 '+signed(p.floating??0)+' $',tone(p.floating??0));
       line(card,'div','入场 US30 '+p.entry30.toFixed(1)+' / US500 '+p.entry50.toFixed(2)+' · 目标/止损 ±$'+p.remD.toFixed(1)+' · 截止 '+stamp(p.maxExit).slice(11,19));
    }
    const stEl=$('ihStats');
    stEl.replaceChildren();
    const add=(k,v,cls='')=>{const s=line(stEl,'span',k);line(s,'b',v,cls)};
    add('今晚已平',td.n?(td.wins+'/'+td.n+' · '+signed(td.net)+' $'):'0 单',td.n?tone(td.net):'');
    add('历史全部',ih.n?(ih.wins+'/'+ih.n+' ('+(100*ih.wins/ih.n).toFixed(1)+'%) · '+signed(ih.net)+' $'):'暂无',ih.n?tone(ih.net):'');
    add('首笔对照',ft.n?(ft.wins+'/'+ft.n+' ('+(100*ft.wins/ft.n).toFixed(1)+'%) · '+signed(ft.net)+' $'):'暂无',ft.n?tone(ft.net):'');
    add('最大回撤',ih.n?'$'+Number(ih.drawdown??0).toFixed(2):'—');
    add('峰值并发',String(ih.maxConcurrent??0)+' 单');
    if(ih.blockedSameDir)add('已拦同向叠仓',String(ih.blockedSameDir)+' 次');
    const ul=$('ihDetails');
    ul.replaceChildren();
    for(const d of (ih.details??[]).slice(0,10)){
       const li=line(ul,'li','');
       const dir=d.side===1?'多道空标':'空道多标';
       line(li,'span',stamp(d.start).slice(5,19)+' #'+d.daySeq+' '+dir+' · '+d.reason+'（'+(d.finished-d.start)+'s）');
       line(li,'strong',signed(d.net)+' $',tone(d.net));
    }
    text('ihSince','10 点半指数对冲模拟账本自北京 '+stamp(ih.startedAt).slice(0,19)+' 起运行（按 Exness 实时双边买卖价结算）。');
 }
 const hourlyD=(()=>{
    const day=86400;
    const date=t=>stamp(t).slice(0,10);
    const hour=t=>Math.floor((t+28800)/3600)%24;
    const empty=()=>({n:0,wins:0,losses:0,netUnits:0});
    const sum=rows=>rows.reduce((out,r)=>{
       for(const k of Object.keys(out))out[k]+=r[k];
       return out;
    },empty());
    const presets=$('dhPeriod'),days=$('dhDays'),picked=$('dhDate'),versions=$('dhVersion');
    const books=new Map();
    let version=4,span=1,fixed=null,flight=null,retryAt=0,rendered='';
    function reset(){
       flight=null;retryAt=0;rendered='';
       paint();
    }
    for(const button of versions.children){
       const value=Number(button.dataset.version);
       versionTag(button,value);
       button.onclick=()=>{
          if(version===value)return;
          version=value;
          for(const b of versions.children)b.setAttribute('aria-pressed',String(b===button));
          $('dHours').dataset.dv=String(version);
          text('dhSource','V'+version);
          reset();
       };
    }
    function select(n,at=null){
       span=n;fixed=at;
       for(const b of presets.children)b.setAttribute('aria-pressed',String(at===null&&Number(b.dataset.dhDays)===span));
       if(at===null)picked.value='';
       if(at!==null||[1,-1,7,30].includes(n))days.value='';
       const title=at!==null?date(at):n===1?'今日':n===-1?'昨日':'近 '+n+' 天';
       text('dhTitleText',title+'分时统计');
       reset();
    }
    presets.onclick=e=>{
       const b=e.target.closest('[data-dh-days]');
       if(b)select(Number(b.dataset.dhDays));
    };
    days.onchange=()=>{
       if(days.reportValidity())select(days.valueAsNumber||1);
    };
    picked.onchange=()=>{
       if(picked.reportValidity())select(1,picked.value?picked.valueAsNumber/1000-28800:null);
    };
    async function collect(range,d,previous){
       const {since,from,until,version:requested}=range;
       const rows=previous?previous.rows.map(r=>({...r})):Array.from({length:24},empty);
       const known=previous?.through??0;
       // before 是排他的成交序号，固定本次摘要的上界，翻页时有新成交也不会重复。
       let end=d.n,latest=Infinity;
       pages:while(end>known&&until>since-13){
          const url=new URL('history',endpoint);
          url.search=new URLSearchParams({period:'60',strategy:'D',version:String(requested),before:String(end+1)});
          const res=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
          if(!res.ok)throw Error();
          const page=await res.json();
          if(flight!==range)return;
          if(page.period!==60||page.strategy!=='D'||page.version!==requested||
             (requested===7&&(page.since!==since||page.first!==1))||!Array.isArray(page.details)||
             page.details.length!==Math.min(30,end)||page.before!==(end>30?end-29:null))throw Error();
          for(const r of page.details){
             if(end===known)break;
             if(!Number.isSafeInteger(r.start)||r.start<since-13||r.start>=latest||
                !Number.isSafeInteger(r.finished)||r.finished<r.start||!Number.isFinite(r.net))throw Error();
             latest=r.start;
             end--;
             if(r.start<from)break pages;
             if(r.start>=until)continue;
             const h=rows[hour(r.start)],net=Math.round(r.net*10000);
             if(![1,-1].includes(r.side)||!Number.isFinite(r.entry)||!Number.isFinite(r.exit)||
                Math.abs((r.exit-r.entry)*r.side*10000-net)>.501)throw Error();
             h.n++;
             h.netUnits+=net;
             if(net>0)h.wins++;
             if(net<0)h.losses++;
          }
       }
       if(flight===range)books.set(requested,{...range,through:d.n,rows,total:sum(rows)});
    }
    function netAmount(el,r){
       el.textContent=r.n?signed(r.netUnits/10000):'—';
       el.className=tone(r.netUnits);
    }
    function hourCard(list,i,r,count){
       const card=line(list,'li','',count?'dhCard':'dhCard dhQuiet');
       const head=line(card,'div','','dhHead');
       line(head,'strong',pad(i)+':00–'+pad(i)+':59');
       const flat=r.n-r.wins-r.losses;
       const outcome=!count?'暂无下单':!r.n?'待平仓':r.losses+' 负'+(flat?' '+flat+' 平':'')+(count>r.n?' · 持仓中':'');
       line(head,'span',outcome,'dhOutcome');
       const stats=line(card,'div','','dhStats');
       for(const [label,value,cls] of [['下单',count,'dhQty'],['赢了',r.wins,'dhWon']]){
          const item=line(stats,'span',label+' ',cls);
          line(item,'b',String(value));
          item.append(' 笔');
       }
       const result=line(card,'div','','dhRate');
       const track=line(result,'div','','dhTrack');
       track.setAttribute('aria-hidden','true');
       line(track,'i','').style.width=(r.n?r.wins/r.n*100:0)+'%';
       result.append('胜率 ');
       line(result,'b',rate(r.wins,r.n));
       const pnl=line(card,'div','已平仓盈亏','dhPnl');
       netAmount(line(pnl,'b',''),r);
    }
    function render(book,d){
       const {from,until}=book,start=d.position?.start;
       const open=start>=from&&start<until?hour(start):-1;
       const all=$('dhAll').checked;
       const key=[version,book.since,from,until,book.through,open,all,d.interrupted].join('/');
       if(rendered===key)return;
       rendered=key;
       const label='V'+version+' '+versionName(version);
       text('dhRange',label+' · '+date(from)+(until-from>day?' 至 '+date(until-day):'')+
         ' · 北京时间 · 云端模拟（美元）'+(from<book.since?' · 本版从 '+quoteTime(book.since)+' 开始统计':''));
       $('dhRows').setAttribute('aria-label',label+' 分时下单、胜率和已平仓盈亏');
       const t=book.total,counts=book.rows.map((r,i)=>r.n+Number(i===open)),max=Math.max(1,...counts);
       text('dhCount',(t.n+Number(open>=0))+' 笔');
       text('dhWins',t.wins+' 笔');
       text('dhWinRate',rate(t.wins,t.n));
       netAmount($('dhNet'),t);
       const bars=$('dhBars'),body=$('dhRows');
       bars.replaceChildren();body.replaceChildren();
       book.rows.forEach((r,i)=>{
          const count=counts[i],size=count/max*100+'%';
          const bar=line(bars,'i','',count?'':'dhZero');
          bar.style.height=size;bar.title=pad(i)+' 时 · '+count+' 笔';
          if(count||all)hourCard(body,i,r,count);
       });
       if(!body.childElementCount)line(body,'li',until<=book.since?'所选日期早于 V'+version+' 启用时间':'所选日期暂无模拟下单','dhEmpty');
       text('dhNote','按开仓时间分组。已平仓 '+t.n+' 笔，胜率按盈利笔数 ÷ 已平仓笔数计算。'+
          (open>=0?' '+pad(open)+' 时有 1 笔持仓，仅计下单数。':'')+
          (d.interrupted?' 中断记录缺少开仓时间，不计入统计。':''));
    }
    function status(message){
       $('dhStatus').hidden=!message;
       $('dhTotals').hidden=$('dhDetail').hidden=$('dhBars').hidden=!!message;
       text('dhStatus',message);
    }
    function show(unavailable){
       const series=version===7?data?.challenge?.dVersions?.sinceV7:labBase()?.optimized;
       const since=series?.startedAt,d=version===7?series?.v7:activeD();
       if(unavailable||!Number.isSafeInteger(since)||!Number.isSafeInteger(d?.n)||d.n<0||
          !Number.isSafeInteger(d.wins)||!Number.isFinite(d.net)||!positionOK(d.position)){
          flight=null;
          status('等待 V'+version+' 云端数据更新');return;
       }
       const today=Math.floor((data.heartbeat+28800)/day)*day-28800;
       if(picked.max!==date(today)){
          picked.max=date(today);
          days.max=String((today+28800)/day+1);
       }
       const until=fixed!==null?fixed+day:span===-1?today:today+day;
       const from=until-Math.abs(span)*day;
       const book=books.get(version);
       const previous=book?.since===since&&book.from===from&&book.until===until&&book.through<=d.n?book:null;
       if(flight&&(flight.version!==version||flight.since!==since||flight.from!==from||flight.until!==until))flight=null;
       if(previous?.through===d.n){
          status('');render(previous,d);return;
       }
       if(Date.now()<retryAt){status('明细暂未核对完成，稍后自动重试');return}
       status('正在同步模拟成交…');
       if(flight||document.hidden||$('autoHoldings').hidden)return;
       const range=flight={version,since,from,until};
       collect(range,d,previous).catch(()=>{if(flight===range)retryAt=Date.now()+15000}).finally(()=>{
          if(flight!==range)return;
          flight=null;rendered='';
          if(!$('autoHoldings').hidden)paint();
       });
    }
    $('dhAll').onchange=paint;
    return {show,retry(){retryAt=0}};
 })();
 const brief=m=>m?.n?m.wins+' / '+m.n+' 笔盈利，净额 '+signed(m.net):'暂无完整样本';
 // independent-replay.mjs compare 2026 的固定回放，只供展示。先原版后优化版。
 // 各列依次为完整平仓、盈利笔数、净额、已平仓最大回撤、中断、未平仓。
 const replay2026={
    60:{"A":[[2480,1141,-1597.884,1607.54,16,0],[1598,743,-1021.349,1048.285,5,0]],"B":[[4789,2220,-2312.032,2375.326,17,0],[1402,686,-1084.744,1105.304,5,0]],"C":[[327,155,-207.16,335.827,1,0],[215,106,-47.989,170.601,0,0]],"D":[[8499,4399,-3293.712,3818.45,44,0],[4306,2320,-2023.367,2029.05,10,0]],"E":[[1062,492,-622.076,661.814,9,0],[717,326,-611.557,637.052,4,0]]},
    300:{"A":[[1200,591,-91.598,365.446,12,0],[792,395,-91.293,339.114,7,0]],"B":[[2886,1357,-1211.979,1233.516,30,0],[666,358,-28.609,152.316,3,0]],"C":[[50,29,77.418,52.393,1,0],[49,28,72.28,52.393,1,0]],"D":[[5358,2817,-2682.181,2691.67,64,0],[2239,1223,-1366.934,1470.396,22,0]],"E":[[359,176,92.135,151.486,1,0],[117,47,-126.316,169.906,0,0]]}
 };
 function showOptimizedReplay(){
    const read=([n,wins,net,drawdown])=>({n,wins,net,drawdown});
    const rows=ids.map(id=>{
       const [base,trial]=replay2026[selected][id];
       return {id,...read(trial),baseline:read(base)};
    });
    const gaps=i=>ids.reduce((sum,id)=>sum+replay2026[selected][id][i][4],0);
    text('optimizedGaps','报价中断未计入胜负和盈亏，优化版 '+gaps(1)+' 笔，原版 '+gaps(0)+' 笔。');
    strategyTable($('optimizedPastRows'),rows,true,true);
 }
 function strategyMetrics(row,x,paired=false){
    line(row,'span',rate(x.wins,x.n),'variantRate');
    line(row,'span',x.wins+' / '+x.n,'variantCount');
    const net=line(row,'span',x.n?signed(x.net):'—','variantNet '+tone(x.net));
    if(paired&&x.n)line(net,'small','每笔 '+signed(x.net/x.n));
    line(row,'span',x.n?fmt(x.drawdown):'—','variantDD');
 }
 function strategyTable(node,results,history=false,paired=false){
    node.replaceChildren();
    const heading=document.createElement('div');
    heading.className='variantRow variantHead';
    for(const [cls,label] of [['',paired?'优化策略':'策略'],['variantRate','胜率'],['variantCount','盈利 / 已平仓'],['variantNet','净收益'],['variantDD','最大回撤']]){
       line(heading,'span',label,cls);
    }
    node.append(heading);
    for(const x of results){
       const row=document.createElement('div');
       row.className='variantRow';
       if(x.version)row.dataset.version=x.version;
       const title=x.version?reportLabels[x.version]:history&&!paired?x.id+' '+labels[x.id]:labTitle(x.id);
       if(history)line(row,'span',title);
       else{
          row.dataset.strategy=x.id;
          const btn=document.createElement('button');
          btn.type='button';btn.className='variantView';btn.textContent=title;
          btn.setAttribute('aria-controls','variantHistory');
          btn.setAttribute('aria-expanded',String(experiment?.id===x.id));
          btn.onclick=()=>selectStrategy(x.id);
          row.append(btn);
       }
       strategyMetrics(row,x,paired);
       if(paired){
          const ref=line(row,'div','','variantBaseline');
          line(ref,'span',history?'原版':'同期原版');
          if([x.baseline?.n,x.baseline?.wins,x.baseline?.net,x.baseline?.drawdown].every(Number.isFinite)){
             strategyMetrics(ref,x.baseline,true);
          }else{
             line(ref,'span','等待对照','variantRate');
          }
       }
       node.append(row);
    }
 }
 function pastTable(){
    const results=pastResults[year][selected].map(([wins,n,net,drawdown,gaps],i)=>({id:ids[i],wins,n,net,drawdown,gaps}));
    strategyTable($('variantPastRows'),results,true);
    const note=year==='all'?(selected===300?'D 比 A 多赢 5 笔，净收益少 24.479 美元。C 只有 8 笔，全部来自 2025 年。':
        'C 组再加每笔 0.10 美元成本后，累计仅剩 0.020 美元。'):'';
    text('variantPastNote',note+'各组中断笔数 · '+results.map(x=>x.id+' '+x.gaps).join('，')+'。');
 }
 const years=[...document.querySelectorAll('[data-test-year]')];
 years.forEach(btn=>btn.onclick=()=>{
    year=btn.dataset.testYear;
    years.forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
    pastTable();
 });
 function clearVariant(){
    experiment=null;$('variantHistory').hidden=true;$('variantLedger').replaceChildren();
    $('variantRows').querySelectorAll('button').forEach(b=>b.setAttribute('aria-expanded','false'));
    for(const {btn} of groupCells)btn.setAttribute('aria-expanded','false');
 }
 let studyKey='';
 function drawStudy(row){
    const {shadow,study}=row;
    const since=activeLab().reviewSince;
    const key=JSON.stringify([selected,labVersion(),row.id,since,shadow,study]);
    if(key===studyKey)return;
    studyKey=key;
    const totals=$('skippedTotals'),recent=$('skippedRows'),positions=$('studyPositions');
    totals.replaceChildren();recent.replaceChildren();positions.replaceChildren();
    text('studyStart',since?'北京 '+quoteTime(since)+' 起':'等待新复盘开始');
    if(shadow){
       for(const [name,stats] of [['条件未通过',shadow.filter],['本组有仓',shadow.busy]]){
          const box=line(totals,'div','');
          line(box,'b',name+' · 完成 '+stats.n+' 笔');
          line(box,'span',stats.n?'假设盈利 '+stats.wins+' 笔，亏损 '+stats.losses+' 笔，保本 '+(stats.n-stats.wins-stats.losses)+' 笔':'暂无完整结果');
          if(stats.n)line(box,'b','假设净额 '+signed(stats.net)+' 美元',tone(stats.net));
          line(box,'span','跟踪中 '+stats.waiting+' · 中断 '+stats.interrupted);
       }
       line(recent,'p','最近 '+shadow.recent.length+' 条 · 仅作对照，可能同时发生，不能当作账户收益。');
       for(const x of shadow.recent){
          const item=line(recent,'article','');
          line(item,'b',quoteTime(x.start)+' · '+(x.side===1?'多':'空')+' · '+x.reason);
          line(item,'b',x.outcome+(Number.isFinite(x.net)?'　'+signed(x.net)+' 美元':''),tone(x.net));
          line(item,'small','假设入场 '+fmt(x.entry)+(Number.isFinite(x.exit)?
             ' → '+fmt(x.exit)+' · '+quoteTime(x.finished)+' 结束':x.outcome==='中断'?' · 缺连续报价，不计盈亏':' · 等待退出条件'));
       }
    }else line(recent,'p','暂无可核对的跳过信号。启用前的记录不补算。');
    if(!study){
       line(positions,'p','等待本组启用复盘后新开的模拟单完成平仓。');
       return;
    }
    line(positions,'p','本组 '+study.n+' 笔完整模拟成交，平均最大浮盈 '+signed(study.high)+' 美元，平均最大浮亏 '+signed(study.low)+' 美元。');
    line(positions,'strong','同笔订单晚入场 · 净额对比（美元）');
    for(const {minutes,immediate,delayed} of study.timing){
       const r=line(positions,'div','','studyLine');
       line(r,'span','等 '+minutes+' 分钟 · '+immediate.n+' 笔可比');
       if(!immediate.n){line(r,'span','样本不足');continue}
       line(r,'span','原入场 '+signed(immediate.net)+' → 晚入场 '+signed(delayed.net));
       const diff=Math.round((delayed.net-immediate.net)*10000)/10000;
       line(r,'b','差额 '+signed(diff),tone(diff));
    }
    line(positions,'p','只比较届时尚未平仓且有报价的订单，按同一平仓价核算，不重算止盈止损。各行样本可能不同。');
    line(positions,'strong','按开仓时段 · 北京时间 · 最近 '+study.n+' 笔已平仓');
    const grid=line(positions,'div','','studyHours');
    for(const h of study.hours){
       const cell=line(grid,'div','');
       line(cell,'span',pad(h.hour)+' 时 · '+h.n+' 笔');
       line(cell,'b',signed(h.net)+' 美元',tone(h.net));
       line(cell,'span','胜率 '+rate(h.wins,h.n));
    }
    line(positions,'p','仅列出有完整样本的小时。浮盈浮亏按采样报价计算，不代表逐笔最高和最低价。');
 }
 function showVariant(quoteOK){
    if(!experiment)return;
    const row=activeLab()?.strategies.find(x=>x.id===experiment.id);
    if(!row)return;
    const p=row.position;
    const stats=(independentMode()?'累计开仓 '+(row.entries??(row.n+row.interrupted+Number(!!p)))+' · ':'')+
       '已平仓 '+row.n+' · 报价中断 '+row.interrupted+(independentMode()?'':' · 在仓跳过 '+row.busy);
    const excluded=row.excluded?.n?' A 组已结束且本组条件未通过的信号中，'+brief(row.excluded)+'。':'';
    const label=labVersion()===4?' · 优化版':independentMode()&&labBase().optimized?' · 原版':'';
    text('variantName',labTitle(row.id)+' · '+periodText(selected)+label);
    const last=row.lastFilter?.at>=(row.lastBusy?.at??0)?row.lastFilter:row.lastBusy;
    text('variantRule',independentMode()?'累计跳过 '+(row.filtered+row.busy)+' 次（筛选 '+row.filtered+' 次，在仓 '+row.busy+' 次）'+
       (last?' · 最近 '+quoteTime(last.at)+' '+last.reason:''):rules[row.id]+excluded);
    text('variantPosition',stats+(p?'。'+checkPosition(p,quoteOK):'。当前无持仓。'));
    $('groupStudy').hidden=$('groupLedgerTitle').hidden=!independentMode();
    if(independentMode())drawStudy(row);
 }
 function checkPosition(p,quoteOK){
    const {floating}=holdingQuote(p,quoteOK);
    return (p.side===1?'模拟多头':'模拟空头')+' · 0.01 手 · 北京 '+quoteTime(p.start)+' 开仓 '+fmt(p.entry)+'，止损 '+fmt(p.stop)+'，止盈 '+fmt(p.take)+
       (p.protected?'，浮盈保护中'+(Number.isFinite(p.initialStop)?'（初始止损 '+fmt(p.initialStop)+'）':''):'')+
       (Number.isFinite(floating)?'，浮盈亏 '+signed(floating)+' 美元':'，等待同侧有效报价');
 }
 async function loadStrategyPage(){
    const batch=experiment;
    if(!batch||batch.loading)return;
    batch.loading=true;
    $('variantMore').hidden=true;
    text('variantPageHint','正在读取模拟明细…');
    try{
       const url=new URL('history',endpoint);
       url.searchParams.set('period',String(batch.period));
       url.searchParams.set('strategy',batch.id);
       if(batch.version>=3)url.searchParams.set('version',String(batch.version));
       if(batch.before)url.searchParams.set('before',String(batch.before));
       const response=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
       if(!response.ok)throw Error();
       const page=await response.json();
       if(experiment!==batch||batch.period!==selected)return;
       if(page.period!==selected||page.strategy!==batch.id||(page.version??1)!==batch.version||!Array.isArray(page.details)||page.details.length>30||
          !page.details.every(r=>r&&[r.start,r.finished,r.entry,r.exit,r.net].every(Number.isFinite))||
          page.before!==null&&(!Number.isSafeInteger(page.before)||page.before<=1||
             batch.before&&page.before!==batch.before-page.details.length))throw Error();
       const list=$('variantLedger');
       for(const item of page.details){
          const el=document.createElement('div');
          line(el,'b',quoteTime(item.finished)+' · '+(item.side===1?'多头':'空头')+' · '+item.reason);
          line(el,'b',signed(item.net),tone(item.net));
          line(el,'small',(item.minute?'第 '+item.minute+' 分钟确认':'收盘直接核价')+' · 开仓 '+quoteTime(item.start)+'　'+fmt(item.entry)+' → '+fmt(item.exit)+
            '　止损 '+fmt(item.stop)+'　止盈 '+fmt(item.take));
          list.append(el);
       }
       batch.before=page.before;
       $('variantMore').hidden=!page.before;
       text('variantMore','查看更早成交');
       text('variantPageHint',list.childElementCount?'已显示 '+list.childElementCount+' 笔':'尚无已平仓的模拟单。');
    }catch{
       if(experiment===batch){
          text('variantPageHint','读取失败。');text('variantMore','重试');$('variantMore').hidden=false;
       }
    }finally{batch.loading=false}
 }
 $('variantClose').onclick=clearVariant;
 $('variantMore').onclick=loadStrategyPage;
 function selectStrategy(id){
    const close=experiment?.id===id;
    clearVariant();if(close)return;
    const item=activeLab().strategies.find(x=>x.id===id);
    experiment={period:selected,id,before:null,n:item.n,version:labVersion()};
    for(const cell of groupCells)cell.btn.setAttribute('aria-expanded',String(experiment.version===liveVersion(labBase())&&cell.period===selected&&cell.id===id));
    $('variantHistory').hidden=false;
    $('variantRows').querySelector('[data-strategy="'+id+'"] button').setAttribute('aria-expanded','true');
    paint();
    loadStrategyPage();
 }
 // 两版的云端对照均从候选启动时计算。历史汇总单独显示，不参与现场判定。
 const trialPast={"60":{"B":[284,563,-102.357,272.951,6],"C":[103,218,-89.005,150.853,0],"D":[330,617,-159.262,321.189,6],"E":[408,814,-170.333,352.042,7]},"300":{"B":[42,74,48.035,50.73,5],"C":[19,32,14.348,39.216,2],"D":[74,115,125.895,67.303,7],"E":[135,256,91.36,148.743,13]}};
 const trialRules={
    B:'原版要求突破幅度够大、收盘靠近高点或低点。候选版也接受收盘在突破方向的半区，且回踩后收回幅度达到平均真实波幅四分之一的信号。',
    C:'原版要求半小时、小时都同向。候选版看 5 分钟和 1 小时的 20 周期指数均线、30 分钟超级趋势，三项至少两项同向。缺数据则跳过。',
    D:'两版入场及移动止损规则相同。原版延长止盈目标，候选版保留初始止盈价。',
    E:'两版都允许第二分钟才确认。候选版只在第二分钟确认时，额外要求 1 分钟收价与指数均线方向一致。'
 };
 const reportLabels={old:'原版',new:'候选'};
 let trialSelection=null,trialKey='';
 function trialRows(id,old,current){
    strategyTable($(id),[{...old,version:'old'},{...current,version:'new'}],true);
 }
 function drawTrial(trial){
    const id=$('trialCode').value;
    const group=Array.isArray(trial?.strategies)&&trial.strategies.find(g=>g.id===id);
    const ready=group&&[group,group.baseline].every(x=>x&&[x.n,x.wins,x.net,x.drawdown].every(Number.isFinite));
    $('trialPanel').hidden=!ready;
    if(!ready){trialSelection=null;trialKey='';$('trialLedger').replaceChildren();return}
    const key=[selected,id,trial.startedAt,group.n].join('/');
    if(key!==trialKey){
       trialSelection={period:selected,id,before:null,group};
       trialKey=key;
       $('trialLedger').replaceChildren();
       text('trialHint','');
       text('trialLoad','查看候选版成交');
       $('trialLoad').hidden=false;$('trialLoad').disabled=false;
    }
    trialSelection.group=group;
    text('trialRule',trialRules[id]);
    text('trialSince',periodText(selected)+' · 北京 '+quoteTime(trial.startedAt).slice(0,11)+' 起');
    trialRows('trialLiveRows',group.baseline,group);
    const batch=group.recent,prev=group.previous;
    const latest=batch?.n===5&&group.batchEnd>0?
      '第 '+(group.batchEnd-4)+'–'+group.batchEnd+' 笔，'+brief(batch)+(prev?.n===5?'。此前 5 笔，'+brief(prev):'')+'。':'';
    text('trialRecap','候选每 5 笔复盘。'+latest+'下一组 '+(group.n%5)+'/5。中断单不计胜率。');
    const aggregate=([wins,n,net,drawdown])=>({wins,n,net,drawdown});
    const old=aggregate(pastResults.all[selected][ids.indexOf(id)]);
    const candidate=aggregate(trialPast[selected][id]);
    trialRows('trialPastRows',old,candidate);
    const delta=(v,unit)=>v===0?'持平':(v>0?'增加 ':'减少 ')+fmt(Math.abs(v)/1000)+' '+unit;
    const summary=selected===300&&id==='E'?'这段历史中，两版结束的成交完全相同。':
       '候选版净收益'+delta(Math.round((candidate.net-old.net)*1000),'美元')+'，回撤'+
       delta(Math.round((candidate.drawdown-old.drawdown)*1000),'美元')+'。';
    const caveat=selected===60?'两年合计仍亏损。':id==='C'?'原版只有 8 笔，样本很少。':
      id==='D'?'同一批 115 笔，盈利笔数不变，收益改善还需新行情验证。':'';
    text('trialPastNote',summary+caveat);
 }
 function trialPosition(quoteOK){
    const g=trialSelection?.group;
    if(!g)return;
    const p=g.position;
    text('trialPosition',p?'候选'+checkPosition(p,quoteOK):
       '候选暂无持仓 · 同期中断　原版 '+g.baseline.interrupted+' 笔 / 候选 '+g.interrupted+' 笔');
 }
 $('trialCode').onchange=()=>{drawTrial(data?.books?.[selected]?.comparison?.trial);paint()};
 $('trialLoad').onclick=async()=>{
    const batch=trialSelection;
    if(!batch||$('trialLoad').disabled)return;
    $('trialLoad').disabled=true;
    text('trialHint','正在读取候选成交…');
    try{
       const url=new URL('history',endpoint);
       url.searchParams.set('period',String(batch.period));
       url.searchParams.set('strategy',batch.id);
       url.searchParams.set('version','2');
       if(batch.before)url.searchParams.set('before',String(batch.before));
       const res=await fetch(url,{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(12000)});
       if(!res.ok)throw Error();
       const result=await res.json();
       if(trialSelection!==batch||selected!==batch.period)return;
       if(result.strategy!==batch.id||result.version!==2||result.period!==batch.period||
          !Array.isArray(result.details)||result.details.length>30||
          !result.details.every(x=>x&&[x.finished,x.net,x.entry,x.exit,x.start].every(Number.isFinite))||
          result.before!==null&&(!Number.isSafeInteger(result.before)||result.before<2||
            (batch.before&&result.before!==batch.before-result.details.length)))throw Error();
       const list=$('trialLedger');
       for(const x of result.details){
          const row=document.createElement('div');
          line(row,'b',quoteTime(x.finished)+' · '+(x.side===1?'多头':'空头')+' · '+x.reason);
          line(row,'b',signed(x.net),tone(x.net));
          line(row,'small','第 '+x.minute+' 分钟确认 · '+quoteTime(x.start)+'　'+fmt(x.entry)+' → '+fmt(x.exit)+
            '　止损 '+fmt(x.stop)+'　止盈 '+fmt(x.take));
          list.append(row);
       }
       batch.before=result.before;
       $('trialLoad').hidden=!batch.before;
       text('trialLoad','更早的候选成交');
       text('trialHint',list.childElementCount?'已显示 '+list.childElementCount+' 笔':'候选版尚无已平仓的模拟单。');
    }catch{
       if(batch===trialSelection){text('trialHint','明细暂时无法读取。');text('trialLoad','重试')}
    }finally{if(batch===trialSelection)$('trialLoad').disabled=false}
 };
 function compareVariants(base){
    const version=labVersion(),current=version>=3,tuned=version===4,c=activeLab();
    $('strategySwitch').hidden=onlyD||!liveLab(base);
    for(const btn of labTabs){
       const id=Number(btn.dataset.lab);
       btn.hidden=id===4?!base?.optimized:id===3&&!base?.independent;
       if(id===3)btn.textContent=base?.optimized?'原版累计':'独立验证';
       btn.setAttribute('aria-pressed',String(id===version));
    }
    $('independentRules').hidden=version!==3;
    $('optimizedRules').hidden=$('optimizedReplay').hidden=onlyD||!tuned;
    $('variantSample').hidden=!tuned;
    $('variantPast').hidden=$('variantRules').hidden=$('autoExtra').hidden=current;
    const ready=c&&Array.isArray(c.strategies)&&c.strategies.length===ids.length&&
      ids.every(id=>c.strategies.some(x=>x?.id===id&&[x.n,x.wins,x.net,x.drawdown].every(Number.isFinite)));
    $('autoStrategies').hidden=!ready;
    drawTrial(ready?c.trial:null);
    if(!ready){clearVariant();comparisonKey='';return}
    if(experiment&&(experiment.version!==version||experiment.period!==selected||experiment.start!==undefined&&experiment.start!==c.startedAt))clearVariant();
    const variants=(onlyD?['D']:ids).map(id=>c.strategies.find(x=>x.id===id));
    if(experiment){
       const current=variants.find(x=>x.id===experiment.id);
       if(current.n!==experiment.n){
          experiment={period:selected,id:current.id,before:null,n:current.n,version:experiment.version};
          $('variantLedger').replaceChildren();loadStrategyPage();
       }
       experiment.start=c.startedAt;
    }
    const key=selected+'|'+version+'|'+c.startedAt+'|'+JSON.stringify(variants.map(x=>[x.wins,x.n,x.net,x.drawdown,x.batchEnd,x.recent,x.previous,x.baseline]));
    if(key===comparisonKey)return;
    comparisonKey=key;
    const title=onlyD?'D V4 · 动态止损':tuned?'优化版与同期原版':current?(base.optimized?'原版累计':'五套独立策略'):liveLab(base)?'旧版记录':'五套策略验证';
    text('variantTitle',periodText(selected)+' · '+title);
    text('variantStart','北京 '+quoteTime(c.startedAt)+' 起');
    const hint=onlyD?'每笔模拟 0.01 手，金额为美元。':tuned?'上行为优化版，下行为同期原版。两版分别模拟，只统计启用后新开并完整平仓的订单。净收益和回撤以美元计。':
       current?(base.optimized?'含优化版上线前的成交。原版继续模拟，仅作对照。':'每组独立开仓，成绩与主策略分开。'):
       liveLab(base)?'旧版仅结算已有持仓。':'';
    text('variantHint',hint+'点策略名称看明细。只计报价连续的模拟单，已扣点差。');
    if(onlyD){
       text('variantSample','仅统计 D V4，不含 V7、手动模拟和 MT4 订单。每 5 笔复盘一次，短期成绩不代表未来表现。');
    }else if(tuned){
       showOptimizedReplay();
       const incomplete=variants.filter(x=>x.n<5||!(x.baseline?.n>=5));
       const risk=selected===60?'历史回测中，优化版五组扣点差后均亏损。':
          '历史回测中，仅优化版 C 组净额为正，只有 49 笔。E 组由盈转亏。';
       text('variantSample',risk+'仅作模拟验证，请勿直接跟单。'+
          (incomplete.length?'云端样本不足 · '+incomplete.map(x=>x.id).join('、')+' 尚未在两版各满 5 笔。':'每 5 笔仅作阶段复盘。'));
    }
    strategyTable($('variantRows'),variants,false,tuned&&!onlyD);
    const box=$('autoRecap');box.replaceChildren();
    const batchSize=5;
    const summary=m=>m.wins+' / '+batchSize+' 笔盈利（'+rate(m.wins,batchSize)+'） · 净额 '+signed(m.net);
    const complete=variants.filter(x=>x.recent?.n===batchSize&&x.batchEnd>0);
    const partial=variants.filter(x=>x.n%batchSize);
    line(box,'strong','每 5 笔复盘'+(complete.length?' · '+quoteTime(onlyD?complete[0].reviewedAt:c.reviewedAt)+' 更新':''));
    if(!variants.some(x=>x.n)){
       line(box,'div','等待云端首笔完整结果。每组独立累计，满 5 笔出首份总结。');
    }else{
       for(const x of complete){
          const row=document.createElement('div');
          line(row,'span',x.id+' 第 '+(x.batchEnd-batchSize+1)+'–'+x.batchEnd+' 笔　'+summary(x.recent));
          if(x.previous?.n===batchSize)line(row,'span','此前 5 笔　'+summary(x.previous));
          box.append(row);
       }
       if(partial.length)line(box,'div','下一组进度 · '+partial.map(x=>x.id+' '+(x.n%batchSize)+'/5').join('　'));
       line(box,'div','每组独立统计。短期胜率波动大，请同时看累计收益和回撤。');
    }
    if(!current){
       text('autoExtra','E 组第二分钟才确认的交易 · '+brief(variants[4].extra));
       pastTable();
    }
 }
 function renderBook(b){
    compareVariants(b.comparison);
    if(onlyD)return;
    text('autoCount',String(b.count));
    text('autoWins',b.count?b.wins+' / '+b.count+(b.count>=30?' · '+pct(b.wins,b.count):''):'—');
    text('autoNet',b.count?signed(b.net):'—');
    $('autoNet').className=tone(b.net);
    text('autoDD',b.count?fmt(b.drawdown):'—');
    text('autoPolicy',(selected===60?'观察 · ':'当前 · ')+(name[b.policy]||'常规退出'));
    const r=b.review;
    text('autoReview','同批对照 '+r.n+' 笔 · '+r.days+' 个交易日。'+r.reason);
    const table=$('autoCompare');table.replaceChildren();
    if(r.n){
       const add=fields=>{
         const row=document.createElement('div');
         fields.forEach(value=>line(row,'span',value));
         table.append(row);
       };
       add(['退出方式','盈利笔数','累计净额','最大回撤']);
       for(const k of selected===300?['full','guard','first']:['full','guard']){
          const m=r[k];
          add([name[k],m.wins+' / '+m.n,signed(m.net),fmt(m.drawdown)]);
       }
    }
    // 心跳刷新不得清掉用户已展开的历史。换组或有新成交时重新定位到最新一页。
    if(page?.period===selected&&page.count===b.count&&page.startedAt===data.startedAt)return;
    page={period:selected,count:b.count,startedAt:data.startedAt,before:b.before??null};
    $('autoLedger').replaceChildren();
    text('autoTradeTitle','云端模拟成交 · 共 '+b.count+' 笔');
    if(!b.details.length)text('autoLedger','暂无已平仓的云端模拟单。');
    appendTrades(b.details);
 }
 function appendTrades(details){
    const list=$('autoLedger');
    for(const item of details){
       const row=document.createElement('div');
       line(row,'b',quoteTime(item.finished)+' · '+(item.side===1?'多头':'空头')+' · '+item.reason);
       line(row,'b',signed(item.net),tone(item.net));
       line(row,'small','开仓 '+quoteTime(item.start)+'　'+fmt(item.entry)+' → '+fmt(item.exit)+'　入场点差 '+fmt(item.spread)+'　'+(name[item.policy]||''));
       list.append(row);
    }
    $('autoOlder').hidden=page.before==null;
    $('autoOlder').disabled=false;
    text('autoPageHint',page.before!=null?'已显示 '+list.childElementCount+' 笔':'');
 }
 $('autoOlder').onclick=async()=>{
    const batch=page;
    if(!batch?.before||batch.period!==selected||$('autoOlder').disabled)return;
    $('autoOlder').disabled=true;text('autoPageHint','正在读取更早的成交…');
    try{
       const url=new URL('history',endpoint);
       url.searchParams.set('period',String(batch.period));
       url.searchParams.set('before',String(batch.before));
       const response=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
       if(!response.ok)throw Error();
       const earlier=await response.json();
       if(page!==batch||batch.period!==selected)return;
       if(earlier.period!==batch.period||!Array.isArray(earlier.details)||!earlier.details.length||earlier.details.length>30||
          !earlier.details.every(row=>row&&Number.isFinite(row.finished)&&Number.isFinite(row.net))||
          (earlier.before!==null&&(!Number.isSafeInteger(earlier.before)||earlier.before<=1||
             earlier.before!==batch.before-earlier.details.length)))throw Error();
       batch.before=earlier.before;
       appendTrades(earlier.details);
    }catch{
       if(page===batch)text('autoPageHint','读取失败，请重试。');
    }finally{
       if(page===batch)$('autoOlder').disabled=false;
    }
 };
 function paint(){
    const now=marketClock()/1000,b=data?.books?.[selected];
    const missing=!data||!data.heartbeat;
    const closed=data?.market==='closed';
    const lag=!missing&&(now-data.heartbeat>(closed?105:55)||data.heartbeat>now+10);
    const quoteOK=!missing&&!lag&&!error&&!closed&&data.market==='open'&&now-data.quoteTime<=10&&data.quoteTime<=now+10;
    const status=error?'无法连接':missing?(loading?'正在连接':data?'等待首次采样':'只读') :
       lag?'心跳延迟':closed?'休市 · 运行中':data.market==='error'?'行情连接中断':
       data.market!=='open'?'行情延迟':hasPositions()&&!quoteOK?'报价延迟':'运行中';
    text('autoStatus',status);
    $('autoStatus').dataset.tone=error||lag||status.includes('延迟')||status.includes('中断')?'wait':
       status==='运行中'?'on':'';
    $('autoRefresh').disabled=loading;
    entryAlerts.expire();
    showHoldings(missing,lag,quoteOK);
    follow.update();
    showDVersions(error||missing||lag,quoteOK);
    strategyCompare.show(error||missing||lag,quoteOK);
    showIntraday(error||missing||lag,quoteOK);
    showIndexHedge(error||missing||lag);
    showRiskGuard(error||missing||lag);
    showMultiFactor(error||missing||lag);
    us30Board.syncSummary(data?.us30??null,data?.us30Ladder??null,error||missing||lag);
    hourlyD.show(error||missing||lag);
    showChallenge(missing,lag,quoteOK);
    if($('autoPanel').hidden)return;
    $('autoFigures').hidden=!b||missing||error;
    if(error||missing){
       text('autoStamp',error?'暂时读不到云端状态，请稍后刷新。手动模拟仍可使用。':
          loading?'正在读取云端模拟结果…':'等待首次采样，不使用本机记录填充。');
       return;
    }
    const d=onlyD?liveLab(b.comparison)?.strategies.find(s=>s.id==='D'):null;
    const counts=onlyD?(d?'已跳过 '+(d.filtered+d.busy)+' · 中断 '+d.interrupted:'等待 D 策略数据'):
       '已跳过 '+b.skipped+' · 中断 '+b.interrupted;
    const since=data.source==='Exness'?' · 北京 '+quoteTime(data.sourceSince)+' 起切换，保留此前 ScoreCM 成交':'';
    text('autoStamp',data.source+since+' · 北京 '+quoteTime(data.heartbeat)+' 心跳 · '+(lag?'数据待更新 · ':'')+counts);
    $('autoComparing').hidden=onlyD||!b.comparing;
    const key=selected+'|'+updated;
    if(key!==lastRender){renderBook(b);lastRender=key}
    showVariant(quoteOK);
    trialPosition(quoteOK);
 }
 const positionOK=p=>p===null||p&&[1,-1].includes(p.side)&&Number.isSafeInteger(p.start)&&p.start>0&&p.start<1e11&&
    [p.entry,p.stop,p.take].every(x=>Number.isFinite(x)&&x>0);
 function valid(d){
    return d?.version===1&&(d.source==='ScoreCM'||d.source==='Exness'&&
      Number.isSafeInteger(d.sourceSince)&&d.sourceSince>0&&d.sourceSince<=d.heartbeat)&&[d.startedAt,d.heartbeat,d.quoteTime].every(Number.isFinite)&&
      periods.every(p=>{
        const b=d.books?.[p],r=b?.review;
        return b&&[b.count,b.net,b.wins,b.drawdown,b.interrupted,b.skipped,r?.n,r?.days].every(Number.isFinite)&&
          positionOK(b.position)&&[b.comparison,b.comparison?.trial,b.comparison?.independent,b.comparison?.optimized].every(g=>!g||Array.isArray(g.strategies)&&g.strategies.every(s=>s&&positionOK(s.position)))&&
          Array.isArray(b.details)&&b.details.length<=30&&r.full&&r.guard&&r.first;
      });
 }
 async function request(){
    if(loading||!cloudLive()||document.hidden&&!entryAlerts.background())return;
    loading=true;paint();
    try{
       const res=await fetch(endpoint,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000)});
       if(!res.ok)throw Error();
       const next=await res.json();
       if(!valid(next))throw Error();
       if(data&&data.startedAt===next.startedAt&&next.heartbeat<data.heartbeat)throw Error();
       data=next;readHoldings();error=false;lastRender='';holdingKey='';
       entryAlerts.sample();
    }catch{error=true}
    finally{loading=false;updated=Date.now();paint()}
 }
 const us30Board=(()=>{
    const uChart=new GoldChart($('us30Chart'));
    const marketUrl=new URL('index-market',endpoint).href;
    const histUrl=new URL('history',endpoint).href;
    let period=300,len=96,showGuides=true,showEma=true;
    let marketData=null,us30Summary=null,us30Ladder=null,fetching=false,lastFetch=0,staleSummary=false;
    const histCache={U1:null,U2:null,U3:null,U4:null,'U4-RAW':null,'U4-MF':null};
    const simStoreKey='us30-ladder-sim-v1';
    const fmtUsd=(v,signed=false)=>Number.isFinite(v)?(signed&&v>0?'+':v<0?'-':'')+'$'+Math.abs(v).toFixed(2):'—';

    // 24小时可随时「强制开始」的前端阶梯突破实时模拟器（纯浏览器沙盒，使用 Exness 实时买卖价）。
    const ladderSim=(()=>{
       let run=null;
       let hist=[];
       try{
          const saved=JSON.parse(localStorage.getItem(simStoreKey)||'[]');
          if(Array.isArray(saved))hist=saved.slice(0,40);
       }catch{}
       const saveHist=()=>{try{localStorage.setItem(simStoreKey,JSON.stringify(hist.slice(0,40)))}catch{}};
       const readNum=(id,def,min,max)=>{
          const v=Number($(id)?.value);
          return Number.isFinite(v)?Math.min(max,Math.max(min,v)):def;
       };
       function readParams(){
          return {
             firstOff:readNum('simFirst',25,0.2,200),
             step:readNum('simStep',30,0.2,200),
             baseLot:readNum('simLot',0.15,0.01,2),
             lotInc:readNum('simInc',-0.01,-0.2,0.2),
             maxLayers:Math.round(readNum('simMax',6,1,20)),
             slUsd:readNum('simSl',100,10,2000),
             trailStart:readNum('simTrailStart',30,0,1000),
             trailPct:readNum('simTrailPct',30,5,90),
             mins:Math.round(readNum('simMins',10,0,120)),
             oco:!!$('simOco')?.checked
          };
       }
       function applyPreset(p){
          if(run)return toast('请先平仓或取消当前模拟再切换预设');
          $('simFirst').value=p.firstOff;
          $('simStep').value=p.step;
          $('simLot').value=p.baseLot;
          $('simInc').value=p.lotInc;
          $('simMax').value=p.maxLayers;
          $('simSl').value=p.slUsd;
          $('simTrailStart').value=p.trailStart;
          $('simTrailPct').value=p.trailPct;
          $('simMins').value=p.mins;
          $('simOco').checked=p.oco;
          toast('已载入预设：'+p.name);
       }
       function liveQuote(){
          if(Number.isFinite(marketData?.bid)&&Number.isFinite(marketData?.ask))return {bid:marketData.bid,ask:marketData.ask};
          const u=us30Summary?.live?.us30;
          if(Number.isFinite(u?.bid)&&Number.isFinite(u?.ask))return {bid:u.bid,ask:u.ask};
          return null;
       }
       function setInputsDisabled(flag){
          $('us30SimParams').querySelectorAll('input').forEach(el=>el.disabled=flag);
          $('us30PresetOpt').disabled=flag;
          $('us30PresetRaw').disabled=flag;
       }
       function calcPnl(positions,bid,ask){
          let s=0;
          for(const p of positions)s+=p.lot*(p.side===1?(bid-p.entry):(p.entry-ask));
          return Math.round(s*100)/100;
       }
       function finish(reason,q){
          if(!run)return;
          const pos=run.positions;
          const nowSec=Math.floor(marketClock()/1000);
          if(pos.length&&q){
             const net=calcPnl(pos,q.bid,q.ask);
             const bCnt=pos.filter(x=>x.side===1).length,sCnt=pos.length-bCnt;
             const totLots=Math.round(pos.reduce((a,x)=>a+x.lot,0)*100)/100;
             const rec={
                at:nowSec,preset:run.tag,reason,fills:pos.length,buyCount:bCnt,sellCount:sCnt,
                totalLots:totLots,peak:Math.round(run.peak*100)/100,net,
                firstOff:run.cfg.firstOff,step:run.cfg.step,oco:run.cfg.oco
             };
             hist.unshift(rec);
             if(hist.length>40)hist.length=40;
             saveHist();
             toast('阶梯模拟平仓（'+reason+'）：'+fmtUsd(net,true)+'（'+pos.length+'层 '+totLots.toFixed(2)+'手）');
          }else{
             toast('阶梯模拟已停止（'+reason+'）');
          }
          run=null;
          setInputsDisabled(false);
          paintSim();
          drawUs30Chart();
       }
       function start(){
          if(run)return;
          const q=liveQuote();
          if(!q)return toast('正在等待 US30 实时报价，请稍后重试');
          const cfg=readParams();
          const nowSec=Math.floor(marketClock()/1000);
          const buyLevels=Array.from({length:cfg.maxLayers},(_,k)=>Math.round((q.ask+cfg.firstOff+k*cfg.step)*100)/100);
          const sellLevels=Array.from({length:cfg.maxLayers},(_,k)=>Math.round((q.bid-cfg.firstOff-k*cfg.step)*100)/100);
          run={
             cfg,
             tag:'首'+cfg.firstOff+'/层'+cfg.step+(cfg.oco?' OCO':' 双向'),
             startedAt:nowSec,
             endAt:cfg.mins>0?nowSec+cfg.mins*60:null,
             baseBid:q.bid,baseAsk:q.ask,
             buyLevels,sellLevels,nextBuy:0,nextSell:0,
             buyEnabled:true,sellEnabled:true,
             positions:[],peak:0,floating:0,lastBid:q.bid,lastAsk:q.ask
          };
          setInputsDisabled(true);
          toast('已按实时价 '+fmtPt(q.bid)+' / '+fmtPt(q.ask)+' 铺设阶梯突破挂单');
          paintSim();
          drawUs30Chart();
          fetchMarket(true);
       }
       function cancelPending(){
          if(!run)return;
          run.buyEnabled=false;run.sellEnabled=false;
          if(!run.positions.length){
             finish('已撤单',liveQuote());
          }else{
             toast('已撤销剩余未成交挂单，已成交仓位继续实时跟踪');
             paintSim();drawUs30Chart();
          }
       }
       function onQuote(q){
          if(!run||!q)return;
          const nowSec=Math.floor(marketClock()/1000);
          run.lastBid=q.bid;run.lastAsk=q.ask;
          const c=run.cfg;
          while(run.buyEnabled&&run.nextBuy<run.buyLevels.length&&q.ask>=run.buyLevels[run.nextBuy]){
             const lot=Math.round(Math.max(0.01,c.baseLot+run.nextBuy*c.lotInc)*100)/100;
             run.positions.push({layer:run.nextBuy+1,side:1,lot,entry:q.ask,at:nowSec});
             run.nextBuy++;
             if(c.oco)run.sellEnabled=false;
          }
          while(run.sellEnabled&&run.nextSell<run.sellLevels.length&&q.bid<=run.sellLevels[run.nextSell]){
             const lot=Math.round(Math.max(0.01,c.baseLot+run.nextSell*c.lotInc)*100)/100;
             run.positions.push({layer:run.nextSell+1,side:-1,lot,entry:q.bid,at:nowSec});
             run.nextSell++;
             if(c.oco)run.buyEnabled=false;
          }
          if(run.positions.length){
             const pnl=calcPnl(run.positions,q.bid,q.ask);
             run.floating=pnl;
             if(pnl>run.peak)run.peak=pnl;
             if(pnl<=-c.slUsd){finish('总止损',q);return}
             if(c.trailStart>0&&run.peak>=c.trailStart&&pnl<=Math.round(run.peak*(1-c.trailPct/100)*100)/100){
                finish('移动锁利',q);return;
             }
          }
          if(run.endAt&&nowSec>=run.endAt){finish('到时平仓',q);return}
          paintSim();
       }
       function paintSim(){
          const nowSec=Math.floor(marketClock()/1000);
          $('simStartBtn').disabled=!!run;
          $('simCloseBtn').disabled=!run||!run.positions.length;
          $('simCancelBtn').disabled=!run||(!run.buyEnabled&&!run.sellEnabled&&run.positions.length>0);
          if(!run){
             text('simStateText','待机');
             text('simFills','买0 / 卖0');
             text('simLots','0.00');
             text('simPeak','$0.00');
             text('simLock','—');
             const fl=$('simFloat');fl.textContent='$0.00';fl.className='';
             text('simClock','—');
             $('simOrdersWrap').hidden=true;
          }else{
             const bCnt=run.positions.filter(x=>x.side===1).length,sCnt=run.positions.length-bCnt;
             const totLots=run.positions.reduce((a,x)=>a+x.lot,0);
             const stLabel=!run.positions.length?'挂单等待触发':bCnt&&sCnt?'双向对锁持仓':bCnt?'持有多单':'持有空单';
             text('simStateText',stLabel);
             text('simFills','买'+bCnt+' / 卖'+sCnt);
             text('simLots',totLots.toFixed(2));
             text('simPeak',fmtUsd(run.peak));
             const lockVal=run.cfg.trailStart>0&&run.peak>=run.cfg.trailStart?run.peak*(1-run.cfg.trailPct/100):null;
             text('simLock',lockVal!==null?fmtUsd(lockVal):'未激活 (≥$'+run.cfg.trailStart+')');
             const fl=$('simFloat');
             fl.textContent=fmtUsd(run.floating,true);
             fl.className=run.floating>0?'us30PosNum':run.floating<0?'us30NegNum':'';
             if(run.endAt){
                const rem=Math.max(0,run.endAt-nowSec);
                text('simClock',pad(Math.floor(rem/60))+':'+pad(rem%60));
             }else text('simClock','手动平仓');
             const wrap=$('simOrdersWrap'),tbody=$('simOrdersBody');
             wrap.hidden=!run.positions.length;
             if(run.positions.length){
                tbody.replaceChildren();
                for(const p of run.positions){
                   const tr=document.createElement('tr');
                   const mark=p.side===1?run.lastBid:run.lastAsk;
                   const pUsd=p.lot*(p.side===1?(mark-p.entry):(p.entry-mark));
                   const td=(v,cls='')=>{const c=document.createElement('td');c.textContent=v;if(cls)c.className=cls;tr.append(c)};
                   td('#'+p.layer);
                   td(p.side===1?'buy':'sell',p.side===1?'us30PosNum':'us30NegNum');
                   td(p.lot.toFixed(2));
                   td(fmtPt(p.entry));
                   td(fmtPt(mark));
                   td(fmtUsd(pUsd,true),pUsd>0?'us30PosNum':pUsd<0?'us30NegNum':'');
                   tbody.append(tr);
                }
             }
          }
          // 历史试跑记录
          const sumNet=hist.reduce((a,x)=>a+x.net,0);
          const wins=hist.filter(x=>x.net>0).length;
          text('simHistSummary','本机试跑战绩（'+hist.length+' 场'+(hist.length?' · 胜率 '+(100*wins/hist.length).toFixed(0)+'%':'')+' · '+fmtUsd(sumNet,true)+'）');
          const ul=$('simHistList');
          ul.replaceChildren();
          if(!hist.length){
             line(ul,'li','暂无试跑记录——点击上方「强制开始」即可按实时 US30 报价现场测试');
          }else{
             for(const h of hist.slice(0,20)){
                const li=document.createElement('li');
                const l=document.createElement('span');
                l.textContent=quoteTime(h.at).slice(0,11)+' · '+h.preset+' · 买'+h.buyCount+'/卖'+h.sellCount+' ('+h.totalLots.toFixed(2)+'手) · '+h.reason;
                const r=document.createElement('b');
                r.textContent=fmtUsd(h.net,true);
                r.className=h.net>0?'us30PosNum':h.net<0?'us30NegNum':'';
                li.append(l,r);
                ul.append(li);
             }
          }
       }
       $('us30PresetOpt').onclick=()=>applyPreset({name:'改造正金字塔 OCO',firstOff:25,step:30,baseLot:0.15,lotInc:-0.01,maxLayers:6,slUsd:100,trailStart:30,trailPct:30,mins:10,oco:true});
       $('us30PresetRaw').onclick=()=>applyPreset({name:'截图原版 首0.8/层1.2',firstOff:0.8,step:1.2,baseLot:0.10,lotInc:0.01,maxLayers:12,slUsd:100,trailStart:10,trailPct:30,mins:5,oco:false});
       $('simStartBtn').onclick=start;
       $('simCloseBtn').onclick=()=>finish('手动平仓',liveQuote());
       $('simCancelBtn').onclick=cancelPending;
       $('simResetHist').onclick=()=>{hist=[];saveHist();paintSim();toast('已清空本机试跑记录')};
       paintSim();
       return {
          isActive:()=>!!run,
          onQuote,
          tickClock:()=>{if(run)paintSim()},
          overlayLines:()=>{
             if(!run)return [];
             const lines=[];
             if(run.positions.length){
                const wSum=run.positions.reduce((a,p)=>a+p.lot*p.entry,0);
                const lSum=run.positions.reduce((a,p)=>a+p.lot,0);
                if(lSum>0)lines.push({name:'模拟均价',value:wSum/lSum,color:'#d97706'});
             }
             if(run.buyEnabled){
                for(let k=run.nextBuy;k<Math.min(run.buyLevels.length,run.nextBuy+3);k++){
                   lines.push({name:'B'+(k+1),value:run.buyLevels[k],color:'#16a34a'});
                }
             }
             if(run.sellEnabled){
                for(let k=run.nextSell;k<Math.min(run.sellLevels.length,run.nextSell+3);k++){
                   lines.push({name:'S'+(k+1),value:run.sellLevels[k],color:'#dc2626'});
                }
             }
             return lines;
          }
       };
    })();

    function calcEmaMap(bars,span){
       const byT=new Map();
       if(!bars.length)return byT;
       const a=2/(span+1);
       let v=bars[0].c;
       for(let i=0;i<bars.length;i++){
          v=i===0?bars[i].c:a*bars[i].c+(1-a)*v;
          if(i>=Math.min(span-1,bars.length-1))byT.set(bars[i].t,v);
       }
       return byT;
    }
    const fmtPt=(v,signed=false)=>Number.isFinite(v)?(signed&&v>0?'+':'')+v.toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1}):'—';
    function fmtCountdown(sec){
       if(!Number.isFinite(sec)||sec<=0)return '0分';
       const h=Math.floor(sec/3600),m=Math.floor((sec%3600)/60);
       return h>0?h+'小时'+m+'分':m+'分';
    }
    function drawUs30Chart(){
       const empty=$('us30ChartEmpty'),blank=$('us30Blank');
       const closed=Array.isArray(marketData?.bars)?marketData.bars:[];
       const f=marketData?.forming;
       let bars=closed.slice();
       if(f&&Number.isFinite(f.o)&&Number.isFinite(f.c)&&f.t>0&&(!bars.length||f.t>bars.at(-1).t)){
          bars.push({...f,forming:true});
       }
       if(!bars.length){
          empty.hidden=false;
          blank.textContent=fetching?'正在加载 US30 实时 K 线…':'等待 Exness US30 历史 K 线就绪…';
          return;
       }
       empty.hidden=true;
       const emaLines=[];
       if(showEma&&bars.length>=25){
          if(bars.length>=50)emaLines.push({label:'EMA50',color:'#D97706',width:1.4,byT:calcEmaMap(bars,50)});
          if(bars.length>=120)emaLines.push({label:'EMA200',color:'#4F46E5',width:1.4,dashed:true,byT:calcEmaMap(bars,200)});
       }
       const lines=[];
       const u=us30Summary;
       if(showGuides){
          const simLines=ladderSim.overlayLines();
          if(simLines.length){
             lines.push(...simLines);
          }else{
             const u4Act=us30Ladder?.u4?.active;
             if(u4Act){
                if(u4Act.positions?.length)lines.push({name:'U4均价',value:u4Act.avgEntry,color:'#d97706'});
                if(u4Act.buyEnabled)for(let k=0;k<Math.min(2,u4Act.buyLevels?.length??0);k++)lines.push({name:'U4买'+(k+1),value:u4Act.buyLevels[k],color:'#16a34a'});
                if(u4Act.sellEnabled)for(let k=0;k<Math.min(2,u4Act.sellLevels?.length??0);k++)lines.push({name:'U4卖'+(k+1),value:u4Act.sellLevels[k],color:'#dc2626'});
             }
             const mfAct=us30Ladder?.u4mf?.active;
             if(mfAct){
                if(mfAct.positions?.length)lines.push({name:'MF均价',value:mfAct.avgEntry,color:'#0d9488'});
                if(Number.isFinite(mfAct.stopPx))lines.push({name:mfAct.trailed?'MF移损':'MF止损',value:mfAct.stopPx,color:'#AC4239'});
                for(let k=0;k<Math.min(2,mfAct.nextLevels?.length??0);k++)lines.push({name:'MF加'+(mfAct.positions.length+k+1),value:mfAct.nextLevels[k],color:mfAct.side===1?'#16a34a':'#dc2626'});
             }
             if(u){
                for(const k of ['u1','u2','u3']){
                   const p=u[k]?.position;
                   if(!p)continue;
                   const id=p.id;
                   lines.push({name:id+(p.side===1?'多':'空'),value:p.entry,color:'#1d4ed8'});
                   if(Number.isFinite(p.stop)&&p.stop>0)lines.push({name:id+(p.trailed?'移损':'止损'),value:p.stop,color:'#AC4239'});
                   if(Number.isFinite(p.take)&&p.take>0)lines.push({name:id+'止盈',value:p.take,color:'#068577'});
                }
                if(!lines.length&&u.box?.available&&u.box?.valid&&period<=900){
                   lines.push({name:'U1箱顶',value:u.box.high,color:'#2563eb'});
                   lines.push({name:'U1箱底',value:u.box.low,color:'#2563eb'});
                }
             }
          }
       }
       const box=showGuides&&u?.box?.available&&period<=900?u.box:null;
       uChart.setData(bars,[],Math.min(len,bars.length),{
          periodSeconds:period,compressed:period>=300,decimals:1,
          us30Overlay:{box,emaLines,lines}
       });
    }
    function renderHeader(){
       const live=marketData?.bid?marketData:us30Summary?.live?.us30;
       const bid=live?.bid,ask=live?.ask,t=live?.time||0;
       const sp=Number.isFinite(bid)&&Number.isFinite(ask)?ask-bid:null;
       text('us30Price',Number.isFinite(bid)?fmtPt(bid):'—');
       const bars=marketData?.bars??[];
       const ref=bars.length>=2?bars[0].o:null;
       const chg=Number.isFinite(bid)&&Number.isFinite(ref)?bid-ref:null;
       const chgPct=chg!==null&&ref>0?chg/ref*100:null;
       const deltaEl=$('us30Delta');
       if(chg!==null){
          deltaEl.textContent=fmtPt(chg,true)+' 点（'+(chgPct>0?'+':'')+chgPct.toFixed(2)+'%）'+(sp!==null?' · 点差 '+sp.toFixed(1)+' 点':'');
          deltaEl.className=chg>0?'up':chg<0?'down':'';
       }else{
          deltaEl.textContent=sp!==null?'买 '+fmtPt(bid)+' / 卖 '+fmtPt(ask)+' · 点差 '+sp.toFixed(1)+' 点':'等待实时报价';
          deltaEl.className='';
       }
       text('us30Symbol',marketData?.instrument||us30Summary?.instruments?.[0]||'US30');
       const st=marketData?.market||(us30Summary?.live?.fresh?'open':'stale');
       const stEl=$('us30Status');
       stEl.textContent=st==='open'?'实时':st==='closed'?'休市':st==='unavailable'?'暂未订阅':'连接中';
       stEl.className='pill '+(st==='open'?'open':st==='closed'?'closed':'waiting');
       text('us30Stamp',t?'北京 '+quoteTime(t)+' · Exness':'');
       const sess=us30Summary?.session;
       const spEl=$('us30SessionPill');
       if(sess){
          const nowSec=Math.floor(marketClock()/1000);
          const dstTag=sess.dst?'夏令':'冬令';
          if(!sess.isWeekday){
             spEl.textContent='周末休市 · '+dstTag;spEl.dataset.tone='';
          }else if(nowSec>=sess.openSec&&nowSec<sess.eodSec){
             spEl.textContent='美股盘中（'+dstTag+'）· 距零隔夜强平 '+fmtCountdown(sess.eodSec-nowSec);
             spEl.dataset.tone='active';
          }else if(nowSec>=sess.lonOpenSec&&nowSec<sess.openSec){
             spEl.textContent='欧盘时段（'+dstTag+'）· 距美股开盘 '+fmtCountdown(sess.openSec-nowSec);
             spEl.dataset.tone='open';
          }else{
             spEl.textContent='盘前 / 盘后（'+dstTag+'）· 日内零隔夜';
             spEl.dataset.tone='';
          }
       }
       // 底部实时指标栏
       const bx=us30Summary?.box,ctx=us30Summary?.context,spx=marketData?.us500||us30Summary?.live?.us500;
       const dstBox=us30Summary?.session?.dst;
       text('us30BoxStat',bx?.available?fmtPt(bx.low)+' ~ '+fmtPt(bx.high)+'（宽 '+fmtPt(bx.width)+' 点）':(bx?.reason||'等待北京 '+(dstBox?'21:30–21:50':'22:30–22:50')+' 箱体'));
       text('us30RelStat',ctx?.readyCross?(ctx.rel3Bp>0?'+':'')+ctx.rel3Bp.toFixed(1)+' bp（±40bp 触发）':'预热中');
       text('us30EmaStat',ctx?.readyH1?'E50 '+fmtPt(ctx.ema50)+' / E200 '+(ctx.ema200?fmtPt(ctx.ema200):'预热 '+(ctx.bars??0)+'/200'):'预热中');
       text('us30AtrStat',ctx?.atr14?fmtPt(ctx.atr14)+' 点':'—');
       text('us30SpxStat',spx?.bid?fmtPt(spx.bid)+'（点差 '+(spx.ask-spx.bid).toFixed(2)+'）':'—');
    }
    async function loadHistory(id,ul,moreBtn){
       try{
          const url=histUrl+'?version=13&strategy='+id;
          const res=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
          if(!res.ok)throw Error();
          const p=await res.json();
          histCache[id]=p?.details??[];
          renderHistList(ul,histCache[id]);
          if(moreBtn)moreBtn.hidden=true;
       }catch{}
    }
    function renderHistList(ul,rows){
       ul.replaceChildren();
       if(!rows||!rows.length){
          line(ul,'li','暂无已平仓模拟记录');
          return;
       }
       for(const d of rows.slice(0,20)){
          const li=document.createElement('li');
          const left=document.createElement('span');
          left.textContent=(d.side===1?'做多':'做空')+' · '+quoteTime(d.finished).slice(0,11)+' · '+fmtPt(d.entry)+' → '+fmtPt(d.exit)+' · '+(d.reason||'平仓');
          const right=document.createElement('b');
          right.textContent=fmtPt(d.net,true)+' 点'+(Number.isFinite(d.r)?' ('+(d.r>0?'+':'')+d.r.toFixed(2)+'R)':'');
          right.className=d.net>0?'us30PosNum':d.net<0?'us30NegNum':'';
          li.append(left,right);
          ul.append(li);
       }
    }
    function renderCards(){
       const u=us30Summary,root=$('us30Cards');
       if(!u){
          root.replaceChildren();
          const card=line(root,'article','','card us30Card');
          line(card,'p',staleSummary?'云端数据暂不可用，正在重试…':'正在连接云端 US30 策略引擎…');
          return;
       }
       const tot=u.totals??{n:0,wins:0,net:0,openCount:0,today:{n:0,wins:0,net:0}};
       text('us30TotalOpen',tot.openCount+' 单');
       text('us30TotalWr',tot.n+' 笔 · '+(tot.n?(100*tot.wins/tot.n).toFixed(1)+'%':'—'));
       const netEl=$('us30TotalNet');
       netEl.textContent=fmtPt(tot.net,true)+' 点（0.1手 ≈ '+(tot.net>=0?'+':'-')+'$'+Math.abs(tot.net*0.1).toFixed(1)+'）';
       netEl.className=tot.net>0?'us30PosNum':tot.net<0?'us30NegNum':'';
       const todayEl=$('us30TodayNet');
       todayEl.textContent=tot.today.n+' 笔 · '+fmtPt(tot.today.net,true)+' 点';
       todayEl.className=tot.today.net>0?'us30PosNum':tot.today.net<0?'us30NegNum':'';

       // 仅保留展开状态，重绘 3 张策略卡片
       const openDetails=new Set([...root.querySelectorAll('details[open]')].map(el=>el.dataset.uid));
       root.replaceChildren();
       const dstU=u.session?.dst;
       const specs=[
          {key:'u1',id:'U1',periodText:'5 分钟 · 趋势突破',desc:'北京 '+(dstU?'21:30–21:50':'22:30–22:50')+' 箱体突破 · 移动止损 · 次日 '+(dstU?'03:50':'04:50')+' 强平'},
          {key:'u2',id:'U2',periodText:'1 小时 · 相对均值回归',desc:'美盘 3h 道指−标普偏离 ≥ ±40bp 反向回归 · 4h/次日 '+(dstU?'03:50':'04:50')+' 强平'},
          {key:'u3',id:'U3',periodText:'1 小时 · 欧盘低吸',desc:'北京 '+(dstU?'15:00':'16:00')+' EMA200 多头回踩 EMA50 · '+(dstU?'21:25':'22:25')+' 强平'}
       ];
       for(const s of specs){
          const b=u[s.key];
          if(!b)continue;
          const card=line(root,'article','','card us30Card');
          const head=line(card,'div','','us30CardHead');
          const tWrap=line(head,'div','','us30CardTitle');
          const badge=line(tWrap,'span',b.id,'us30Badge');badge.dataset.id=b.id;
          const titleBox=document.createElement('div');
          line(titleBox,'strong',b.label);
          line(titleBox,'div',s.periodText,'idMeta');
          tWrap.append(titleBox);
          const p=b.position;
          const st=line(head,'span','','us30State');
          if(p){
             st.textContent=(p.side===1?'持仓做多':'持仓做空')+(Number.isFinite(p.floating)?' · '+fmtPt(p.floating,true)+' 点':'');
             st.dataset.tone=p.side===1?'open-long':'open-short';
          }else{
             st.textContent=b.lastDecision?.reason||'等待触发窗口';
             if(b.id==='U3'&&u.context?.u3TrendOk)st.dataset.tone='ready';
             else if(b.id==='U1'&&u.box?.available&&u.box?.valid)st.dataset.tone='ready';
             else if(b.id==='U2'&&u.context?.readyCross&&Math.abs(u.context.rel3Bp)>=30)st.dataset.tone='ready';
          }

          // 活跃持仓框
          if(p){
             const pb=line(card,'div','','us30PosBox');
             pb.dataset.side=String(p.side);
             const top=line(pb,'div','','us30PosTop');
             line(top,'strong',(p.side===1?'↗ 做多 US30':'↘ 做空 US30')+' · 开仓 '+fmtPt(p.entry));
             const pnl=line(top,'span',Number.isFinite(p.floating)?fmtPt(p.floating,true)+' 点':'—','us30PosPnl');
             if(Number.isFinite(p.floating))pnl.dataset.sign=p.floating>0?'up':p.floating<0?'down':'';
             const grid=line(pb,'div','','us30PosGrid');
             const kv=(k,v)=>{const d=document.createElement('div');d.append(k+' ');line(d,'b',v);grid.append(d)};
             kv(p.trailed?'移动止损(已锁)':'初始止损',fmtPt(p.stop));
             kv('止盈目标',p.take?fmtPt(p.take):(p.trailDist?'移动跟踪 '+fmtPt(p.trailDist)+'点':'定时强平'));
             kv('初始风险 R',fmtPt(p.risk)+' 点');
             kv('强平时间(京)',hm(p.end));
          }

          // 实时信号雷达条
          const gauge=line(card,'div','','us30Gauge');
          if(b.id==='U1'){
             const bx=u.box;
             const row=document.createElement('div');
             if(bx?.available){
                row.innerHTML='今日箱体：上沿 <b>'+fmtPt(bx.high)+'</b> · 下沿 <b>'+fmtPt(bx.low)+'</b> · 宽 <b>'+fmtPt(bx.width)+' 点</b>';
             }else{
                row.textContent='开盘箱体：'+(bx?.reason||'等待北京 '+(u.session?.dst?'21:30–21:50':'22:30–22:50')+' 开盘箱体');
             }
             gauge.append(row);
          }else if(b.id==='U2'){
             const rel=u.context?.readyCross?u.context.rel3Bp:null;
             const row=document.createElement('div');
             row.innerHTML='3h 偏离（US30−US500）：<b>'+(rel!==null?(rel>0?'+':'')+rel.toFixed(1)+' bp':'预热中')+'</b> · 阈值 <b>±40 bp</b>';
             gauge.append(row);
             const track=line(gauge,'div','','us30BarTrack');
             line(track,'div','','us30BarMid');
             if(rel!==null){
                const clamped=Math.max(-60,Math.min(60,rel));
                const fill=line(track,'div','','us30BarFill');
                const pctW=Math.abs(clamped)/60*50;
                fill.style.width=pctW+'%';
                fill.style.left=clamped>=0?'50%':(50-pctW)+'%';
                fill.style.background=Math.abs(rel)>=40?'#D8554E':'#7c3aed';
             }
          }else{
             const ctx=u.context;
             const row=document.createElement('div');
             if(ctx?.readyU3){
                row.innerHTML='结构检测：现收 <b>'+fmtPt(ctx.close)+'</b> · E50 <b>'+fmtPt(ctx.ema50)+'</b> · E200 <b>'+fmtPt(ctx.ema200)+'</b> · <b>'+(ctx.u3TrendOk?'满足低吸条件':'未满足')+'</b>';
             }else{
                row.textContent='H1 均线预热中：已加载 '+(ctx?.bars??0)+' / 200 根闭合柱';
             }
             gauge.append(row);
          }

          // 战绩指标
          const met=line(card,'div','','us30Metrics');
          const mRow=(k,v,cls='')=>{const d=document.createElement('div');d.append(k);const bv=line(d,'b',v,cls);met.append(d);return bv};
          mRow('累计胜 / 笔',b.wins+' / '+b.n+(b.n?' ('+(100*b.wins/b.n).toFixed(1)+'%)':''));
          mRow('累计净点',fmtPt(b.net,true)+' 点',b.net>0?'us30PosNum':b.net<0?'us30NegNum':'');
          mRow('今日已平',b.today.n+' 笔 · '+fmtPt(b.today.net,true),b.today.net>0?'us30PosNum':b.today.net<0?'us30NegNum':'');
          mRow('最大回撤',fmtPt(b.drawdown)+' 点');

          // 展开历史明细
          const det=document.createElement('details');
          det.className='us30Hist';
          det.dataset.uid=b.id;
          if(openDetails.has(b.id))det.open=true;
          line(det,'summary','最近已平仓明细（'+b.n+' 笔）');
          const ul=line(det,'ul','','us30HistList');
          renderHistList(ul,histCache[b.id]??b.details);
          if(b.n>(b.details?.length??0)){
             const btn=line(det,'button','加载更多云端记录','link');btn.type='button';
             btn.onclick=()=>loadHistory(b.id,ul,btn);
          }
          card.append(det);
       }
    }
    function renderLadderCloud(){
       const root=$('us30LadderCloud');
       const l=us30Ladder;
       if(!l){
          root.replaceChildren();
          line(root,'p','正在连接云端 U4 定时阶梯突破引擎…','idMeta');
          return;
       }
       const openDetails=new Set([...root.querySelectorAll('details[open]')].map(el=>el.dataset.lid));
       root.replaceChildren();
       const head=line(root,'div','','us30OverviewHead');
       const left=document.createElement('div');
       const dst=l.session?.dst;
       const w1Txt=dst?'20:30':'21:30',w1End=dst?'20:45':'21:45',w2Txt=dst?'21:30':'22:30',sumTxt=dst?'21:40':'22:40';
       line(left,'h2','U4 · 云端定时阶梯突破（北京 '+w1Txt+' 数据 + '+w2Txt+' 美股开盘 · 1 秒逐笔）');
       line(left,'p','北京时间 '+w1Txt+'–'+w1End+'（数据）与 '+w2Txt+'–'+sumTxt+'（美股开盘）自动铺单，'+sumTxt+' 两场打完自动发钉钉汇总战报；其余震荡时段严格休眠不开单。');
       head.append(left);
       const badgeWrap=line(head,'div','','us30AlertBadge');
       if(l.session?.activeWindow){
          line(badgeWrap,'span','⚡ 窗口运行中 · 1秒采样','us30PillPopup');
       }else{
          line(badgeWrap,'span','⏰ 等待北京 '+w1Txt+' / '+w2Txt,'us30PillMute');
       }
       line(badgeWrap,'span','📨 北京 '+sumTxt+' 钉钉双场汇总','us30PillPopup');
       const grid=line(root,'div','','us30LadderGrid');
       for(const key of ['u4','u4raw']){
          const b=l[key];
          if(!b)continue;
          const pane=line(grid,'article','','us30LadderPane');
          const ph=line(pane,'div','','us30CardHead');
          const tw=line(ph,'div','','us30CardTitle');
          const bd=line(tw,'span',b.id,'us30Badge');bd.dataset.id=b.id;
          const tb=document.createElement('div');
          line(tb,'strong',b.label+(b.silent?'（静默对照）':''));
          line(tb,'div',b.tag+(b.silent?' · 不弹窗仅对比':' · 弹窗 + 北京 '+sumTxt+' 钉钉汇总'),'idMeta');
          tw.append(tb);
          const act=b.active;
          const st=line(ph,'span','','us30State');
          if(act){
             st.textContent=act.positions?.length?(act.windowLabel+' · 买'+act.buyCount+'/卖'+act.sellCount+' · '+fmtUsd(act.floating,true)):(act.windowLabel+' · 挂单等待中');
             st.dataset.tone=act.positions?.length?(act.floating>=0?'open-long':'open-short'):'ready';
          }else{
             st.textContent=b.lastDecision?.reason||'等待北京 '+w1Txt+' / '+w2Txt+' 窗口';
          }
          if(act){
             const pb=line(pane,'div','','us30PosBox');
             pb.dataset.side=String(act.netSide||1);
             const top=line(pb,'div','','us30PosTop');
             line(top,'strong',act.windowLabel+' · 已成交 '+act.positions.length+' 层（'+act.totalLots.toFixed(2)+' 手）');
             const pnl=line(top,'span',fmtUsd(act.floating,true),'us30PosPnl');
             pnl.dataset.sign=act.floating>0?'up':act.floating<0?'down':'';
             const pg=line(pb,'div','','us30PosGrid');
             const kv=(k,v)=>{const d=document.createElement('div');d.append(k+' ');line(d,'b',v);pg.append(d)};
             kv('加权均价',act.avgEntry?fmtPt(act.avgEntry):'—');
             kv('最高利润',fmtUsd(act.peakPnl));
             kv('锁利保护线',act.lockLevel!==null?fmtUsd(act.lockLevel):'未激活 (≥$'+act.trailStart+')');
             kv('强平时间(京)',hm(act.endSec));
          }
          const met=line(pane,'div','','us30Metrics');
          const mr=(k,v,cls='')=>{const d=document.createElement('div');d.append(k);line(d,'b',v,cls);met.append(d)};
          mr('累计胜 / 场',b.wins+' / '+b.n+(b.n?' ('+(100*b.wins/b.n).toFixed(1)+'%)':''));
          mr('累计净盈亏',fmtUsd(b.net,true),b.net>0?'us30PosNum':b.net<0?'us30NegNum':'');
          mr('今日战绩',b.today.n+' 场 · '+fmtUsd(b.today.net,true),b.today.net>0?'us30PosNum':b.today.net<0?'us30NegNum':'');
          mr('最大回撤',fmtUsd(b.drawdown));

          const det=document.createElement('details');
          det.className='us30Hist';det.dataset.lid=b.id;
          if(openDetails.has(b.id))det.open=true;
          line(det,'summary','最近窗口结算记录（'+b.n+' 场）');
          const ul=line(det,'ul','','us30HistList');
          const rows=histCache[b.id]??b.details??[];
          if(!rows.length){
             line(ul,'li','暂无已结算窗口记录');
          }else{
             for(const d of rows.slice(0,15)){
                const li=document.createElement('li');
                const lSpan=document.createElement('span');
                lSpan.textContent=(d.windowLabel||'')+' · '+quoteTime(d.finished).slice(0,11)+' · 买'+d.buyCount+'/卖'+d.sellCount+' ('+(d.totalLots??0).toFixed(2)+'手) · '+d.reason;
                const rBold=document.createElement('b');
                rBold.textContent=fmtUsd(d.net,true);
                rBold.className=d.net>0?'us30PosNum':d.net<0?'us30NegNum':'';
                li.append(lSpan,rBold);ul.append(li);
             }
          }
          pane.append(det);
       }
       // U4-MF 不限固定窗口多因子顺势阶梯副本（独立全宽特性卡片 + 实时四因子雷达）
       const mf=l.u4mf;
       if(mf){
          const fp=line(root,'article','','us30LadderFeatured');
          const fh=line(fp,'div','','us30CardHead');
          const ftw=line(fh,'div','','us30CardTitle');
          const fbd=line(ftw,'span',mf.id,'us30Badge');fbd.dataset.id=mf.id;
          const ftb=document.createElement('div');
          line(ftb,'strong',mf.label+'（不限固定窗口 · 欧美盘全时段）');
          const sessRange=dst?'北京 14:00–次日 03:45（夏令）':'北京 15:00–次日 04:45（冬令）';
          const closeClock=dst?'03:50':'04:50';
          line(ftb,'div',mf.tag+' · '+sessRange+' · 弹窗 + '+sumTxt+'/'+closeClock+' 钉钉汇总','idMeta');
          ftw.append(ftb);
          const mAct=mf.active;
          const fst=line(fh,'span','','us30State');
          if(mAct){
             fst.textContent=(mAct.side===1?'上破持多':'下破持空')+' '+mAct.positions.length+'/6 层 · '+fmtUsd(mAct.floating,true);
             fst.dataset.tone=mAct.side===1?'open-long':'open-short';
          }else{
             fst.textContent=mf.lastDecision?.reason||(mf.inSession?'四因子扫描中':'等待 '+sessRange);
             if(mf.context?.ready&&mf.context.trendDir!==0&&mf.context.pullbackOk)fst.dataset.tone='ready';
          }
          // 实时四因子共振雷达条
          const rad=line(fp,'div','','us30MfRadar');
          const c=mf.context;
          const chip=(txt,ok,dir=0)=>{
             const sp=line(rad,'span',txt,'us30MfChip');
             if(ok)sp.dataset.ok='1';
             else if(dir<0)sp.dataset.dir='-1';
          };
          if(!c||!c.ready){
             const bInfo=c?.bars?('M15 '+c.bars.m15+'/60 · H1 '+c.bars.h1+'/206 · H4 '+c.bars.h4+'/55'):'正在拉取多周期 K 线';
             chip('⏳ 多周期预热中：'+bInfo,false);
          }else{
             const dirTxt=d=>d===1?'多头 ↗':d===-1?'空头 ↘':'震荡';
             chip('① H4 趋势：'+dirTxt(c.h4Dir),c.h4Dir===1,c.h4Dir);
             chip('② H1 趋势+斜率：'+dirTxt(c.h1Dir),c.h1Dir===1,c.h1Dir);
             chip('③ M15 回踩E50：'+(c.trendDir===0?'待共振':c.pullbackOk?'已回踩 ✓':'待回踩'),c.trendDir!==0&&c.pullbackOk);
             chip('④ M15 强实体突破：'+(c.breakoutOk?(c.breakSide===1?'已上破 ✓':'已下破 ✓'):'等待收破'),c.breakoutOk,c.breakSide);
             line(rad,'span','M15 ATR '+fmtPt(c.m15Atr)+' · E50 '+fmtPt(c.m15Ema50),'us30MfMeta');
          }
          if(mAct){
             const pb=line(fp,'div','','us30PosBox');
             pb.dataset.side=String(mAct.side);
             const top=line(pb,'div','','us30PosTop');
             line(top,'strong',(mAct.side===1?'↗ 上破顺势做多':'↘ 下破顺势做空')+' · 已加 '+mAct.positions.length+'/6 层（'+mAct.totalLots.toFixed(2)+' 手）');
             const pnl=line(top,'span',fmtUsd(mAct.floating,true),'us30PosPnl');
             pnl.dataset.sign=mAct.floating>0?'up':mAct.floating<0?'down':'';
             const pg=line(pb,'div','','us30PosGrid');
             const kv=(k,v)=>{const d=document.createElement('div');d.append(k+' ');line(d,'b',v);pg.append(d)};
             kv('加权均价',fmtPt(mAct.avgEntry));
             kv(mAct.trailed?'ATR 移动止损(已锁)':'初始止损',fmtPt(mAct.stopPx));
             kv('下一加仓价',mAct.nextLevels?.length?fmtPt(mAct.nextLevels[0]):'已满 6 层');
             kv('强平时间(京)',hm(mAct.endSec));
          }
          const mMet=line(fp,'div','','us30Metrics');
          const mmr=(k,v,cls='')=>{const d=document.createElement('div');d.append(k);line(d,'b',v,cls);mMet.append(d)};
          mmr('累计胜 / 场',mf.wins+' / '+mf.n+(mf.n?' ('+(100*mf.wins/mf.n).toFixed(1)+'%)':''));
          mmr('累计净盈亏',fmtUsd(mf.net,true),mf.net>0?'us30PosNum':mf.net<0?'us30NegNum':'');
          mmr('今日战绩',mf.today.n+' 场 · '+fmtUsd(mf.today.net,true),mf.today.net>0?'us30PosNum':mf.today.net<0?'us30NegNum':'');
          mmr('最大回撤',fmtUsd(mf.drawdown));

          const mDet=document.createElement('details');
          mDet.className='us30Hist';mDet.dataset.lid='U4-MF';
          if(openDetails.has('U4-MF'))mDet.open=true;
          line(mDet,'summary','最近多因子阶梯结算记录（'+mf.n+' 场）');
          const mUl=line(mDet,'ul','','us30HistList');
          const mRows=histCache['U4-MF']??mf.details??[];
          if(!mRows.length){
             line(mUl,'li','暂无已结算记录（满足 H4+H1+M15 四因子共振即自动开仓）');
          }else{
             for(const d of mRows.slice(0,15)){
                const li=document.createElement('li');
                const ls=document.createElement('span');
                ls.textContent=(d.side===1?'上破做多':'下破做空')+' · '+quoteTime(d.finished).slice(0,11)+' · '+d.fills+'层('+(d.totalLots??0).toFixed(2)+'手) · '+fmtPt(d.entry)+'→'+fmtPt(d.exit)+' · '+d.reason;
                const rb=document.createElement('b');
                rb.textContent=fmtUsd(d.net,true);
                rb.className=d.net>0?'us30PosNum':d.net<0?'us30NegNum':'';
                li.append(ls,rb);mUl.append(li);
             }
          }
          fp.append(mDet);
       }
    }
    async function fetchMarket(force=false){
       if(fetching||tab!=='us30')return;
       const minGap=ladderSim.isActive()?1400:2800;
       if(!force&&Date.now()-lastFetch<minGap)return;
       fetching=true;
       try{
          const res=await fetch(marketUrl+'?period='+period,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
          if(!res.ok)throw Error();
          const next=await res.json();
          if(next?.symbol==='US30'){
             marketData=next;
             if(Number.isFinite(next.bid)&&Number.isFinite(next.ask))ladderSim.onQuote({bid:next.bid,ask:next.ask});
             renderHeader();
             drawUs30Chart();
          }
       }catch{}
       finally{fetching=false;lastFetch=Date.now()}
    }
    document.querySelectorAll('[data-us30-period]').forEach(btn=>btn.onclick=()=>{
       const nextP=Number(btn.dataset.us30Period);
       if(nextP===period)return;
       period=nextP;
       document.querySelectorAll('[data-us30-period]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.us30Period)===period)));
       uChart.reset();
       fetchMarket(true);
    });
    document.querySelectorAll('[data-us30-len]').forEach(btn=>btn.onclick=()=>{
       len=Number(btn.dataset.us30Len);
       document.querySelectorAll('[data-us30-len]').forEach(b=>b.classList.toggle('active',Number(b.dataset.us30Len)===len));
       drawUs30Chart();
       uChart.reset();
    });
    $('us30ShowGuides').onclick=()=>{
       showGuides=!showGuides;
       $('us30ShowGuides').setAttribute('aria-pressed',String(showGuides));
       drawUs30Chart();
    };
    $('us30ShowEma').onclick=()=>{
       showEma=!showEma;
       $('us30ShowEma').setAttribute('aria-pressed',String(showEma));
       drawUs30Chart();
    };
    $('us30ZoomIn').onclick=()=>uChart.zoomBy(0.8);
    $('us30ZoomOut').onclick=()=>uChart.zoomBy(1.25);
    $('us30Reset').onclick=()=>uChart.reset();
    $('us30RefreshBtn').onclick=()=>{fetchMarket(true);request()};
    return {
       enter(){
          requestAnimationFrame(()=>uChart.resize());
          renderHeader();renderLadderCloud();renderCards();drawUs30Chart();
          fetchMarket(true);
       },
       syncSummary(u,ladder,bad){
          us30Summary=u;us30Ladder=ladder;staleSummary=bad;
          if(tab==='us30'){renderHeader();renderLadderCloud();renderCards();drawUs30Chart()}
       },
       tick(){
          if(tab==='us30'&&!document.hidden){
             ladderSim.tickClock();
             fetchMarket(false);
          }
       }
    };
 })();
 function tick(){
    if(!cloudLive()){follow.pause();entryAlerts.reset();return}
    if(document.hidden&&!entryAlerts.background())return;
    paint();
    us30Board.tick();
    const versions=data?.challenge?.dVersions;
    const latest=versions?.sinceV7??versions?.sinceV6??versions;
    const active=hasPositions()||latest?.trial?.position||latest?.v6?.position||latest?.v7?.position||
       data?.challenge?.sinceV8?.v8?.position||data?.challenge?.sinceV9?.v9?.position||data?.challenge?.sinceV9?.v10?.position||
       data?.intraday?.z1?.position||data?.intraday?.s6?.position||data?.intraday?.n2?.position||
       data?.intraday?.a1?.position||data?.intraday?.z1ny?.position||data?.intraday?.s6ny?.position||
       data?.intraday?.z1mf?.position||data?.intraday?.s6mf?.position||data?.intraday?.n2mf?.position||
       data?.intraday?.r1?.position||
       (data?.us30?.totals?.openCount>0)||
       !!data?.us30Ladder?.u4?.active||!!data?.us30Ladder?.u4mf?.active||!!data?.us30Ladder?.session?.activeWindow||
       (data?.indexHedge?.positions?.length>0)||data?.indexHedge?.session?.active;
    // 入场只可能发生在每分钟第 3–13 秒，给设备与云端的时差留出余量。
    const sec=Math.floor(marketClock()/1000)%60;
    const interval=error?10000:data?.market==='closed'?60000:sec<=25||sec>=53?3000:active?5000:12000;
    if(Date.now()-updated>=interval)request();
 }
 document.addEventListener('visibilitychange',tick);
 $('autoToggle').onclick=()=>{
    const panel=$('autoPanel');panel.hidden=!panel.hidden;
    $('autoToggle').setAttribute('aria-expanded',String(!panel.hidden));
    text('autoToggle',panel.hidden?'查看云端复盘':'收起');
    for(const {btn,period,id} of groupCells)btn.setAttribute('aria-expanded',String(!panel.hidden&&experiment?.version===liveVersion(labBase())&&period===selected&&id===experiment.id));
    if(!panel.hidden)tick();
 };
 $('autoRefresh').onclick=()=>{hourlyD.retry();strategyCompare.refresh();request()};
 return {tick,enterUs30:()=>us30Board.enter()};
})();

function background(){
 if(tab==='us30'){autoCloud.tick();return}
 if(mode!=='replay'||!online)refresh();
}
$('referenceLink').onclick=showReference;
quick();switchPage(location.hash==='#archive'?'archive':location.hash==='#us30'?'us30':'live');setInterval(background,2500);setInterval(clock,1000);
