// 图表打开后，由调用方传入本次行情的 Unix 秒。加载脚本时不会发起请求。
window.GoldMinuteData = (() => {
  const sources = ['https://api.biquote.io', 'https://biquote.io'];
  const path = '/api/XAUUSD/ohlc?interval=1m&limit=300';
  let cached = null;
  let pending = null;
  let retryAt = 0;
  const snapshots = new WeakMap();
  const sampled = new Map();
  let lastQuoteTime = 0;

  function limited() {
    const seconds = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
    return new Error(`分钟行情请求受限，请在 ${seconds} 秒后重试`);
  }

  function retryDelay(header) {
    if (!header) return 60000;
    const n = Number(header);
    if (Number.isFinite(n) && n >= 0) return Math.max(1000, n * 1000);
    const date = Date.parse(header);
    return Number.isFinite(date) ? Math.max(1000, date - Date.now()) : 60000;
  }

  function validPrice(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return NaN;
    const price = Number(value);
    return Number.isFinite(price) && price > 0 ? price : NaN;
  }

  function extract(data, bucket) {
    if (data?.symbol !== 'XAUUSD' || data.interval !== '1m' || !Array.isArray(data.bars)) {
      throw new Error('黄金一分钟行情格式异常');
    }
    const byTime = new Map();
    for (const row of data.bars) {
      if (typeof row?.openTime !== 'string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(row.openTime)) continue;
      const t = Date.parse(row.openTime) / 1000;
      if (!Number.isSafeInteger(t) || t <= 0 || t % 60 !== 0 || t > bucket) continue;
      // 本分钟只能展示上游仍在形成的 K 线。其余分钟只展示已收盘的线。
      if (row.isOpen !== (t === bucket)) continue;
      const [o, h, l, c, count] = [row.open, row.high, row.low, row.close, row.tickVolume].map(validPrice);
      if (!Number.isSafeInteger(count) || !(l <= Math.min(o, c) && Math.max(o, c) <= h)) continue;
      if (byTime.has(t) && byTime.get(t).count >= count) continue;
      byTime.set(t, { bar: { t, o, h, l, c }, count });
    }
    const bars = Array.from(byTime.values(), row => row.bar).sort((a, b) => a.t - b.t);
    if (!bars.length) throw new Error('当前报价时间之前没有有效的一分钟 K 线');
    return bars.slice(-301);
  }

  async function request(host, bucket) {
    if (window.GoldCloud?.exness) throw new Error('实时行情已切换');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(host + path, {
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (response.status === 429) {
        retryAt = Math.max(retryAt, Date.now() + retryDelay(response.headers.get('Retry-After')));
        throw limited();
      }
      if (!response.ok) throw new Error(`黄金一分钟行情服务返回 HTTP ${response.status}`);
      return extract(await response.json(), bucket);
    } catch (error) {
      if (error instanceof TypeError || error.name === 'AbortError' || error instanceof SyntaxError) {
        throw new Error('黄金一分钟行情连接失败、超时或数据无法解析');
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async function read(bucket) {
    try {
      return await request(sources[0], bucket);
    } catch (error) {
      if (Date.now() < retryAt) throw limited();
      return request(sources[1], bucket);
    }
  }

  async function load(nowEpochSeconds, requiredClose = null) {
    if (!Number.isFinite(nowEpochSeconds) || nowEpochSeconds < 1) {
      throw new Error('请提供图表当前报价时间（Unix 秒）');
    }
    const bucket = Math.floor(nowEpochSeconds / 60) * 60;
    let snapshot;
    const missingClose = requiredClose != null && requiredClose <= bucket &&
      !cached?.bars.some(b => b.t + 60 === requiredClose);
    if (cached?.bucket === bucket && Date.now() - cached.at < (missingClose ? 2000 : 15000)) {
      snapshot = cached;
    } else {
      if (Date.now() < retryAt) throw limited();
      if (!pending || pending.bucket !== bucket) {
        const job = { bucket, task: null };
        job.task = read(bucket).then(result => {
          const loaded = { bucket, at: Date.now(), asOf: nowEpochSeconds, bars: result };
          if (pending === job) cached = loaded;
          return loaded;
        }).finally(() => {
          if (pending === job) pending = null;
        });
        pending = job;
      }
      snapshot = await pending.task;
    }
    const rows = snapshot.bars.map(bar => ({ ...bar }));
    snapshots.set(rows, snapshot);
    return rows;
  }

  // 只对公开源的实时图调用。切换到回放、档案或 MT4 后清空逐笔覆盖层。
  function resetQuotes() {
    sampled.clear();
    lastQuoteTime = 0;
  }

  function applyQuote(history, quote) {
    const rows = Array.isArray(history) ? history : [];
    if (quote?.source === 'Exness · WebSocket' && quote.mode === 'live') {
      // 云端快照中的分钟收盘线与报价同源，形成柱仅用于绘图。
      const closed = Array.isArray(quote.m1) ? quote.m1.slice(-300) : [];
      const forming = quote.forming1;
      if (forming?.t === Math.floor(quote.time / 60) * 60) {
        closed.push({ ...forming, source:quote.source, sampledOnly:true, partialStart:true });
      }
      return closed;
    }
    if (!quote || quote.status !== 'open' ||
        (quote.source != null && quote.source !== 'Biquote · ScoreCM')) return rows;
    const { time, price } = quote;
    if (!Number.isFinite(time) || Math.abs(Date.now() / 1000 - time) > 10 ||
        !Number.isFinite(price) || price <= 0) return rows;
    if (time > lastQuoteTime) {
      const t = Math.floor(time / 60) * 60;
      const sample = sampled.get(t);
      if (sample) {
        sample.h = Math.max(sample.h, price);
        sample.l = Math.min(sample.l, price);
        sample.c = price;
        sample.time = time;
      } else {
        sampled.set(t, { t, o: price, h: price, l: price, c: price, time });
        for (const minute of sampled.keys()) {
          if (minute < t - 300 * 60) sampled.delete(minute);
        }
      }
      lastQuoteTime = time;
    }

    const current = Math.floor(lastQuoteTime / 60) * 60;
    let snapshot = snapshots.get(rows);
    // 老请求迟到时，以已经接收的较新原始快照为准。
    if (snapshot && cached && cached.bucket <= current && cached.asOf > snapshot.asOf) {
      snapshot = cached;
    }
    const original = snapshot ? snapshot.bars : rows;
    const byTime = new Map(original.map(bar => [bar.t, bar]));
    for (const s of sampled.values()) {
      const b = byTime.get(s.t);
      if (!b || b.sampledOnly) {
        byTime.set(s.t, { t: s.t, o: s.o, h: s.h, l: s.l, c: s.c,
          sampledOnly: true, partialStart: true });
        continue;
      }
      // 上游已收盘的 OHLC 优先；形成中的 OHLC 保留原开盘与中途观测到的极值。
      if (s.t !== (snapshot?.bucket ?? current)) continue;
      byTime.set(s.t, { ...b, h: Math.max(b.h, s.h), l: Math.min(b.l, s.l),
        c: snapshot && s.time < snapshot.asOf ? b.c : s.c });
    }
    const result = Array.from(byTime.values()).sort((a, b) => a.t - b.t).slice(-301);
    if (snapshot) snapshots.set(result, snapshot);
    return result;
  }

  function withBands(bars) {
    const typical = [];
    const ranges = [];
    return bars.map((bar, i) => {
      const { h, l, c } = bar;
      const previousClose = i ? bars[i-1].c : c;
      typical.push((h + l + c) / 3);
      ranges.push(Math.max(h - l, Math.abs(h - previousClose), Math.abs(l - previousClose)));
      if (i < 100) return { ...bar, mid:null, upper:null, lower:null };

      // 与五分钟模型使用相同求和顺序。只有真实存在的柱参与计算。
      let weighted = 0;
      let range = 0;
      for (let j = i - 55; j <= i; j++) weighted += (j - i + 56) * typical[j];
      for (let j = i - 99; j <= i; j++) range += ranges[j];
      const mid = weighted / 1596;
      const width = 2.5 * (range / 100);
      return { ...bar, mid, upper:mid + width, lower:mid - width };
    });
  }

  return Object.freeze({ load, withBands, applyQuote, resetQuotes });
})();
