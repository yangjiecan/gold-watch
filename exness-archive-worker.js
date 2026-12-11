// 只在页面向这个 Worker 发消息时读取 Exness 官方日档。时间为 UTC。
(() => {
  'use strict';
  const DAY = 86400000;
  const MAX_ZIP = 64 * 1024 * 1024;
  const MAX_CSV = 320 * 1024 * 1024;
  const days = new Map();
  const requests = new Map();
  let retryAt = 0;
  const crcTable = Uint32Array.from({length: 256}, (_, i) => {
    let r = i;
    for (let bit = 0; bit < 8; bit++) r = (r >>> 1) ^ ((r & 1) ? 0xedb88320 : 0);
    return r >>> 0;
  });

  function requireValid(condition, message) {
    if (!condition) throw new Error(message);
  }

  function csvMember(bytes, date) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = at => v.getUint16(at, true);
    const u32 = at => v.getUint32(at, true);
    const expected = 'Exness_XAUUSDm_' + date.replace(/-/g, '_') + '.csv';
    const matchesName = at => {
      for (let i = 0; i < expected.length; i++) {
        if (bytes[at + i] !== expected.charCodeAt(i)) return false;
      }
      return true;
    };
    let end = bytes.length - 22;
    const floor = Math.max(0, end - 65535);
    for (; end >= floor; end--) {
      if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    }
    requireValid(end >= floor && u16(end + 4) === 0 && u16(end + 6) === 0 &&
      u16(end + 8) === 1 && u16(end + 10) === 1, '日档 ZIP 目录不完整或条目数异常');
    const cd = u32(end + 16);
    requireValid(cd + 46 <= end && cd + u32(end + 12) === end && u32(cd) === 0x02014b50 &&
      u16(cd + 34) === 0, '日档 ZIP 中央目录校验失败');
    const flags = u16(cd + 8), packed = u32(cd + 20), size = u32(cd + 24), crc = u32(cd + 16);
    requireValid(u16(cd + 28) === expected.length && matchesName(cd + 46) &&
      cd + 46 + expected.length + u16(cd + 30) + u16(cd + 32) === end, '日档 CSV 文件名或目录长度异常');
    requireValid(u16(cd + 10) === 8 && (flags & ~0x80e) === 0 && packed > 0 &&
      size > 0 && size <= MAX_CSV, '日档压缩方式或 CSV 大小异常');
    const local = u32(cd + 42);
    requireValid(local === 0 && local + 30 <= cd && u32(local) === 0x04034b50 &&
      u16(local + 6) === flags && u16(local + 8) === 8 && u16(local + 26) === expected.length &&
      matchesName(local + 30), '日档本地文件头不匹配');
    const start = local + 30 + expected.length + u16(local + 28);
    const stop = start + packed;
    requireValid(stop <= cd, '日档压缩内容不完整');
    if (flags & 8) {
      requireValid((!u32(local + 14) || u32(local + 14) === crc) &&
        (!u32(local + 18) || u32(local + 18) === packed) &&
        (!u32(local + 22) || u32(local + 22) === size), '日档本地校验码或长度不一致');
      const desc = cd - stop === 16 && u32(stop) === 0x08074b50 ? stop + 4 : stop;
      requireValid(cd - desc === 12 && u32(desc) === crc && u32(desc + 4) === packed &&
        u32(desc + 8) === size, '日档数据描述符校验失败');
    } else {
      requireValid(stop === cd && u32(local + 14) === crc && u32(local + 18) === packed &&
        u32(local + 22) === size, '日档长度或校验码不一致');
    }
    return { compressed: bytes.subarray(start, stop), size, crc };
  }

  function milliPrice(token) {
    const dot = token.indexOf('.');
    const whole = dot < 0 ? token : token.slice(0, dot);
    const fraction = dot < 0 ? '' : token.slice(dot + 1);
    const value = Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
    requireValid(Number.isSafeInteger(value) && value > 0, '日档包含无效金价');
    return value;
  }

  function append(bars, sec, period, bid) {
    const t = sec - sec % period;
    const last = bars[bars.length - 1];
    if (!last || last[0] !== t) {
      bars.push([t, bid, bid, bid, bid, 1]);
    } else {
      last[2] = Math.max(last[2], bid);
      last[3] = Math.min(last[3], bid);
      last[4] = bid;
      last[5]++;
    }
  }

  const tickPattern = /^"exness","XAUUSDm","(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2}):(\d{2})\.(\d{3})Z",(\d+(?:\.\d{1,3})?),(\d+(?:\.\d{1,3})?)$/;
  async function aggregate(zip, date, cutoff) {
    const member = csvMember(zip, date);
    let inflater;
    try { inflater = new DecompressionStream('deflate-raw'); }
    catch { throw new Error('当前浏览器不支持 Exness 日档解压'); }
    const reader = new Blob([member.compressed]).stream().pipeThrough(inflater).getReader();
    const decode = new TextDecoder('utf-8', {fatal: true});
    const midnight = Date.parse(date + 'T00:00:00.000Z');
    const result = { bars: [], minutes: [], last: 0, bid: 0, ask: 0 };
    let previous = -1, lines = 0, size = 0, crc = 0xffffffff, tail = '';
    function row(text) {
      if (text.endsWith('\r')) text = text.slice(0, -1);
      if (lines++ === 0) {
        requireValid(text === '"Exness","Symbol","Timestamp","Bid","Ask"', '日档 CSV 表头异常');
        return;
      }
      const m = tickPattern.exec(text);
      requireValid(m && m[1] === date && +m[2] < 24 && +m[3] < 60 && +m[4] < 60,
        '日档来源、品种、日期、毫秒时间或报价格式异常');
      const ms = midnight + ((+m[2] * 60 + +m[3]) * 60 + +m[4]) * 1000 + +m[5];
      const bid = milliPrice(m[6]), ask = milliPrice(m[7]);
      requireValid(ms >= previous && bid <= ask, '日档报价倒序或买卖价异常');
      previous = ms;
      if (ms > cutoff) return;
      const sec = Math.floor(ms / 1000);
      append(result.minutes, sec, 60, bid);
      append(result.bars, sec, 300, bid);
      result.last = ms; result.bid = bid; result.ask = ask;
    }
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        requireValid(size <= member.size, '日档 CSV 超出声明大小');
        for (let i = 0; i < part.value.length; i++) crc = crcTable[(crc ^ part.value[i]) & 255] ^ (crc >>> 8);
        const chunk = tail + decode.decode(part.value, {stream:true});
        let i = 0, newline;
        while ((newline = chunk.indexOf('\n', i)) >= 0) {
          row(chunk.slice(i, newline));
          i = newline + 1;
        }
        tail = chunk.slice(i);
        requireValid(tail.length <= 256, '日档 CSV 行长度异常');
      }
      tail += decode.decode();
      if (tail.length) row(tail);
      requireValid(lines > 0 && size === member.size && ((crc ^ 0xffffffff) >>> 0) === member.crc,
        '日档 CSV 长度或 CRC 校验失败');
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    return { result, cutoff, lastInFile: previous };
  }

  async function readLimited(response) {
    const stated = Number(response.headers.get('Content-Length'));
    requireValid(stated <= MAX_ZIP, '日档 ZIP 超出大小上限');
    const reader = response.body.getReader(), pieces = [];
    let size = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        size += part.value.length;
        requireValid(size <= MAX_ZIP, '日档 ZIP 超出大小上限');
        pieces.push(part.value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
    requireValid(size > 0 && (!stated || response.headers.get('Content-Encoding') || size === stated),
      '日档 ZIP 未下载完整');
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const piece of pieces) { bytes.set(piece, offset); offset += piece.length; }
    return bytes;
  }

  async function fetchArchive(date, old) {
    const url = 'https://ticks.ex2archive.com/ticks/XAUUSDm/' + date.replace(/-/g, '/') +
      '/Exness_XAUUSDm_' + date.replace(/-/g, '_') + '.zip';
    const since = Date.now() - Date.parse(date + 'T00:00:00Z');
    const ttl = since < DAY + 4*3600000 ? 120000 : DAY;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    async function access(method) {
      const response = await fetch(url, {method, signal: controller.signal, credentials: 'omit', redirect:'error', cache: 'no-cache'});
      if (response.status === 429) {
        const raw = response.headers.get('Retry-After');
        const delta = raw && /^\d+$/.test(raw) ? Number(raw)*1000 : Date.parse(raw) - Date.now();
        retryAt = Math.max(retryAt, Date.now()+(Number.isFinite(delta) ? Math.max(1000, delta) : 60000));
        throw new Error('Exness 日档请求受限，请稍后再试');
      }
      if (response.status !== 404 && !response.ok) throw new Error('Exness 日档请求失败（HTTP ' + response.status + '）');
      return response;
    }
    try {
      if (old && old.zip && (old.modified || old.etag)) {
        const head = await access('HEAD');
        const etag = head.headers.get('ETag'), modified = head.headers.get('Last-Modified');
        if (head.ok && (etag ? etag === old.etag : modified && modified === old.modified)) {
          old.next = Date.now() + ttl;
          return old;
        }
      }
      const res = await access('GET');
      if (res.status === 404) return { zip:null, next:Date.now()+ttl };
      const zip = await readLimited(res);
      return { zip, next: Date.now()+ttl, modified:res.headers.get('Last-Modified'), etag:res.headers.get('ETag') };
    } finally {
      controller.abort();
      clearTimeout(timer);
    }
  }

  async function dayData(date, cutoff) {
    let item = days.get(date);
    if (!item || item.next <= Date.now()) {
      requireValid(Date.now() >= retryAt, 'Exness 日档请求受限，请稍后再试');
      if (!requests.has(date)) {
        const task = fetchArchive(date, item).then(value => {
          days.delete(date);
          days.set(date,value);
          while (days.size>16) days.delete(days.keys().next().value);
          return value;
        }).finally(()=>requests.delete(date));
        requests.set(date,task);
      }
      item = await requests.get(date);
    }
    if (!item.zip) return null;
    const slot = Math.min(cutoff, Date.parse(date + 'T00:00:00Z') + DAY - 1);
    const full = item.loaded;
    if (full && (slot === full.cutoff || (full.result.last === full.lastInFile && slot >= full.lastInFile))) {
      return full.result;
    }
    // 同一个 Worker 上的重复轮询共用已聚合日档，相同观测时点的并发解压也仅执行一次。
    if (!item.parsing || item.parsing.slot !== slot) {
      item.parsing = { slot, task:aggregate(item.zip,date,slot) };
    }
    const parsing = item.parsing;
    try {
      const loaded = await parsing.task;
      if (item.parsing === parsing) item.loaded = loaded;
      return loaded.result;
    } finally {
      if (item.parsing === parsing) item.parsing = null;
    }
  }

  function toPrices(bar) {
    return [bar[0], bar[1]/1000, bar[2]/1000, bar[3]/1000, bar[4]/1000, bar[5]];
  }

  async function snapshot(now) {
    requireValid(typeof now === 'number' && Number.isFinite(now) && now >= 946684800 &&
      now <= Date.now()/1000+10, '请提供有效 UTC 观测时间');
    const cutoff = Math.floor(now*1000);
    const midnight = Math.floor(cutoff/DAY)*DAY;
    const history = [], unavailableDates = [];
    for (let back=0; back<14 && history.length<3; back++) {
      const date = new Date(midnight-back*DAY).toISOString().slice(0,10);
      const day = await dayData(date,cutoff);
      if (day && day.last) history.unshift({date, day});
      else unavailableDates.push(date);
    }
    requireValid(history.length > 0, '近期官方档案中没有该时点前的黄金报价');
    const last = history[history.length-1].day;
    const closed = (key,period) => history.flatMap(x => x.day[key])
      .filter(bar => (bar[0]+period)*1000 <= last.last).map(toPrices);
    return {symbol:'XAUUSDm',source:'Exness',quoteTime:last.last/1000,
      bid:last.bid/1000,ask:last.ask/1000,
      bars:closed('bars',300),minutes:closed('minutes',60),
      archives:history.map(x=>x.date),unavailableDates,asOf:now};
  }

  self.addEventListener('message', async ({data}) => {
    const id=data?.id;
    try {
      const value=await snapshot(data?.now ?? Date.now()/1000);
      self.postMessage({id,ok:true,data:value});
    } catch (error) {
      const msg=error && String(error.message);
      self.postMessage({id,ok:false,error:msg && /[\u4e00-\u9fa5]/.test(msg) ? msg : 'Exness 官方日档连接、解压或读取失败，请稍后重试'});
    }
  });
})();
