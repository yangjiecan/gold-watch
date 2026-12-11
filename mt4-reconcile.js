// 在当前浏览器内比较 MT4 已收盘报价与行情归档。时间单位为 Unix 秒。
window.GoldReconcile = (() => {
  const symbol = 'XAUUSDm';
  const calibrationHeader = 'record,series,server_s,utc_s,field,v0,v1,v2,v3,v4,v5,v6,v7';
  const fields = ['O','H','L','C'];

  function fail(message) { throw new Error(message); }

  // 导出器会给对象名等字段加引号。正确跳过这些记录也需要识别字段内的换行、逗号和双引号。
  function* records(text, separator) {
    let cells = [], field = '', quoted = false, ended = false, line = 1, first = 1;
    for (let i = 0; i <= text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === undefined) fail('第 '+first+' 行的 CSV 引号未闭合');
        if (ch === '"') {
          if (text[i+1] === '"') { field += '"'; i++; }
          else { quoted = false; ended = true; }
        } else {
          field += ch;
          if (ch === '\n') line++;
        }
        continue;
      }
      if (ch === separator) {
        cells.push(field.trim()); field = ''; ended = false;
      } else if (ch === undefined || ch === '\n' || ch === '\r') {
        cells.push(field.trim());
        if (cells.length > 1 || cells[0]) yield {cells, line:first};
        if (ch === '\r' && text[i+1] === '\n') i++;
        first = ++line;
        cells = []; field = ''; ended = false;
      } else if (ended) {
        if (ch !== ' ' && ch !== '\t') fail('第 '+first+' 行的 CSV 引号后有无效内容');
      } else if (ch === '"') {
        if (field.trim()) fail('第 '+first+' 行的 CSV 引号位置有误');
        field = ''; quoted = true;
      } else {
        field += ch;
      }
    }
  }

  function offset(value) {
    if (!Number.isInteger(value) || value < -720 || value > 840) {
      fail('请填写有效的服务器 UTC 时差（分钟）');
    }
    return value;
  }

  function epoch(value, line) {
    if (!/^\d+$/.test(String(value))) fail('第 '+line+' 行的时间格式无效');
    const t = Number(value);
    if (!Number.isSafeInteger(t) || t <= 0 || t > 8640000000000) fail('第 '+line+' 行的时间超出范围');
    return t;
  }

  function parseDate(date, clock, line) {
    const d = /^(\d{4})([.-])(\d{2})\2(\d{2})$/.exec(date);
    const h = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(clock);
    if (!d || !h) fail('第 '+line+' 行的日期或时间格式无效');
    const [year,month,day,H,M,S] = [d[1],d[3],d[4],h[1],h[2],h[3] || 0].map(Number);
    const ms = Date.UTC(year,month-1,day,H,M,S);
    const actual = new Date(ms);
    if (year < 1970 || actual.getUTCFullYear() !== year || actual.getUTCMonth()+1 !== month ||
        actual.getUTCDate() !== day || H > 23 || M > 59 || S > 59) {
      fail('第 '+line+' 行的日期或时间无效');
    }
    return ms/1000;
  }

  function milli(value, line) {
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!m) fail('第 '+line+' 行有无效价格');
    const fraction = m[2] || '';
    if (/[1-9]/.test(fraction.slice(3))) fail('第 '+line+' 行价格不在 0.001 美元精度上');
    const n = Number(m[1])*1000 + Number(fraction.slice(0,3).padEnd(3,'0'));
    if (!Number.isSafeInteger(n) || n <= 0) fail('第 '+line+' 行有无效价格');
    return n;
  }

  function append(bars, t, prices, period, line) {
    if (t <= 0 || t % period !== 0) fail('第 '+line+' 行的 UTC 开盘时间未对齐所选周期');
    if (bars.length && t <= bars[bars.length-1][0]) {
      fail('第 '+line+' 行时间'+(t === bars[bars.length-1][0] ? '重复' : '乱序'));
    }
    const [o,h,l,c] = prices.map(v => milli(v,line));
    if (l > Math.min(o,c) || h < Math.max(o,c)) fail('第 '+line+' 行的价格不满足高低关系');
    bars.push([t,o,h,l,c]);
  }

  function checkVolume(value, line) {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) fail('第 '+line+' 行的报价次数无效');
  }

  function readCalibration(input, opts) {
    if (opts.periodSeconds !== 300) fail('GoldCalibration 导出对应 M5，请选 5 分钟周期');
    let confirmedSymbol = false, haveOffset = false, savedOffset = null, captured = null;
    let first = true, lastStamp = null;
    const actual = [];
    function utc(s, u, line) {
      const diff = savedOffset ?? opts.offsetMinutes;
      if (diff == null) fail('导出文件时差未知，请手工指定服务器 UTC 时差');
      const stamp = epoch(s,line) - diff*60;
      if (u && epoch(u,line) !== stamp) fail('第 '+line+' 行 UTC 时间与服务器时间/时差冲突');
      return stamp;
    }
    for (const {cells, line} of records(input,',')) {
      if (first) {
        first=false;
        if (cells.join(',') !== calibrationHeader) fail('校准 CSV 表头不完整');
        continue;
      }
      if (cells.length !== 13) fail('第 '+line+' 行校准 CSV 列数无效');
      const [kind,series,s,u,key,v0,v1] = cells;
      if (kind === 'meta' && series === 'chart' && key === 'symbol_period_digits_point') {
        if (confirmedSymbol || v0 !== symbol) fail('校准文件品种不符或品种记录重复');
        if (v1 !== 'M5') fail('校准文件的周期不是 M5');
        confirmedSymbol = true;
        captured = {s,u,line};
      } else if (kind === 'meta' && series === 'chart' && key === 'server_utc_offset_minutes') {
        if (haveOffset || actual.length) fail('服务器 UTC 时差元数据重复或位置不正确');
        haveOffset = true;
        if (v0 !== 'unknown_UTC_left_blank') {
          if (!/^[+-]?\d+$/.test(v0)) fail('文件内服务器 UTC 时差无效');
          savedOffset = offset(Number(v0));
          if (opts.offsetMinutes != null && opts.offsetMinutes !== savedOffset) fail('手工时差与文件内声明冲突');
        }
        if (captured) utc(captured.s,captured.u,captured.line);
      } else if (kind === 'bar') {
        if (!confirmedSymbol || series !== symbol) fail('第 '+line+' 行 K 线品种不符或缺少品种声明');
        if (key !== 'closed_M5_ohlc_tickVolume') fail('第 '+line+' 行不是已收盘的 M5 记录');
        if (!haveOffset) fail('校准文件缺少服务器 UTC 时差声明');
        const t = utc(s,u,line);
        checkVolume(cells[9],line);
        append(actual,t,cells.slice(5,9),300,line);
        lastStamp = t;
      } else if (s && haveOffset && u) {
        utc(s,u,line);
      }
    }
    if (!confirmedSymbol || !captured || !haveOffset) fail('校准文件缺少品种、周期或服务器时差信息');
    const asOf = Math.min(utc(captured.s,captured.u,captured.line), Math.floor(Date.now()/1000));
    if (lastStamp !== null && lastStamp > asOf) fail('K 线开盘时间晚于导出或当前时间，请检查时差');
    const excludedTrailing = actual.length && lastStamp+300 > asOf ? 1 : 0;
    if (excludedTrailing) actual.pop();
    return {actual, excludedTrailing, offsetMinutes:savedOffset ?? opts.offsetMinutes, format:'calibration'};
  }

  function readCenter(input, firstLine, opts) {
    if (opts.symbol !== symbol) fail('历史中心 CSV 不含品种，请明确确认 XAUUSDm');
    if (opts.offsetMinutes == null) fail('历史中心 CSV 不含 UTC 时差，请手工指定');
    const sep = [',',';','\t'].filter(ch => firstLine.includes(ch));
    if (sep.length !== 1) fail('无法识别历史中心 CSV 分隔符');
    const actual = [];
    let first=true;
    for (const {cells,line} of records(input,sep[0])) {
      if (first) {
        first=false;
        const names=cells.map(v=>v.replace(/^<(.+)>$/,'$1').toLowerCase());
        if (names.slice(0,6).join(',')==='date,time,open,high,low,close' &&
            names.length===7 && /^(volume|vol|tickvol|tickvolume)$/.test(names[6])) continue;
      }
      if (cells.length !== 7) fail('第 '+line+' 行须有日期、时间、四价和报价次数七列');
      const t = parseDate(cells[0],cells[1],line) - opts.offsetMinutes*60;
      checkVolume(cells[6],line);
      append(actual,t,cells.slice(2,6),opts.periodSeconds,line);
    }
    if (actual.length < 2) fail('历史中心 CSV 缺少可确认已收盘的记录');
    if (actual[actual.length-1][0] > Date.now()/1000) fail('开盘时间晚于当前时刻，请检查时差');
    actual.pop();
    return {actual, excludedTrailing:1, offsetMinutes:opts.offsetMinutes, format:'history-center'};
  }

  function compare(text, archive, opts = {}) {
    try {
      if (archive?.symbol !== symbol || (opts.symbol != null && opts.symbol !== symbol)) fail('品种必须为 XAUUSDm');
      const period = opts.periodSeconds;
      if (period !== 60 && period !== 300) fail('请选择 1 分钟或 5 分钟周期');
      if (opts.offsetMinutes != null) offset(opts.offsetMinutes);
      if (typeof text !== 'string' || !text.trim()) fail('CSV 内容为空');
      const input=text.trimStart(), firstLine=input.split(/\r|\n/,1)[0];
      const file=/^"?record"?,/i.test(firstLine)
        ? readCalibration(input,opts) : readCenter(input,firstLine,opts);
      const actual=file.actual, raw=period === 60 ? archive.minutes : archive.bars;
      if (!actual.length || !Array.isArray(raw) || !raw.length) fail('所选周期缺少已收盘的 K 线');
      const reference=[];
      for (const r of raw) {
        if (!Array.isArray(r) || r.length < 5 || !Number.isSafeInteger(r[0])) fail('归档行情格式无效');
        append(reference,r[0],r.slice(1,5),period,'归档');
      }
      const rangeStart=Math.max(actual[0][0],reference[0][0]);
      const rangeEnd=Math.min(actual[actual.length-1][0],reference[reference.length-1][0]);
      if (rangeStart > rangeEnd) fail('终端与归档的时间范围没有交集');
      const result={ok:true,format:file.format,symbol,periodSeconds:period,offsetMinutes:file.offsetMinutes,
        rangeStart,rangeEnd,excludedTrailing:file.excludedTrailing,overlap:0,exact:0,ohlcMismatch:0,
        actualOnly:0,referenceOnly:0,closeAbsMax:0,firstMismatch:null};
      let i=0,j=0;
      while (i<actual.length && actual[i][0]<rangeStart) i++;
      while (j<reference.length && reference[j][0]<rangeStart) j++;
      function difference(type, t, a, b, changes) {
        result[type]++;
        if (!result.firstMismatch) {
          result.firstMismatch={t,type,fields:changes,
            actual:a ? a.slice(1).map(n=>n/1000) : null,
            reference:b ? b.slice(1).map(n=>n/1000) : null};
        }
      }
      while (i<actual.length || j<reference.length) {
        const a=actual[i], b=reference[j];
        const ta=a?.[0] ?? Infinity, tb=b?.[0] ?? Infinity;
        if (Math.min(ta,tb)>rangeEnd) break;
        if (ta<tb) { difference('actualOnly',ta,a,null,[]); i++; continue; }
        if (tb<ta) { difference('referenceOnly',tb,null,b,[]); j++; continue; }
        result.overlap++;
        const changes=fields.filter((_,k)=>a[k+1]!==b[k+1]);
        if (changes.length) difference('ohlcMismatch',ta,a,b,changes);
        else result.exact++;
        result.closeAbsMax=Math.max(result.closeAbsMax,Math.abs(a[4]-b[4])/1000);
        i++; j++;
      }
      if (!result.overlap) fail('两个文件的覆盖区间内没有相同的 UTC 开盘时间');
      result.matches=result.firstMismatch===null;
      return result;
    } catch (error) {
      return {ok:false,error:error.message};
    }
  }

  return Object.freeze({compare});
})();
