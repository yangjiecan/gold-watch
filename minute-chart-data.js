// 图表打开后，由调用方传入本次行情的 Unix 秒。加载脚本时不会发起请求。
window.GoldMinuteData = (() => {
  const sources = ['https://api.biquote.io', 'https://biquote.io'];
  const path = '/api/XAUUSD/ohlc?interval=1m&limit=300';
  let cached = null;
  let pending = null;
  let retryAt = 0;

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

  async function load(nowEpochSeconds) {
    if (!Number.isFinite(nowEpochSeconds) || nowEpochSeconds < 1) {
      throw new Error('请提供图表当前报价时间（Unix 秒）');
    }
    const bucket = Math.floor(nowEpochSeconds / 60) * 60;
    let bars;
    if (cached?.bucket === bucket && Date.now() - cached.at < 15000) {
      bars = cached.bars;
    } else {
      if (Date.now() < retryAt) throw limited();
      if (!pending || pending.bucket !== bucket) {
        const job = { bucket, task: null };
        job.task = read(bucket).then(result => {
          if (pending === job) cached = { bucket, at: Date.now(), bars: result };
          return result;
        }).finally(() => {
          if (pending === job) pending = null;
        });
        pending = job;
      }
      bars = await pending.task;
    }
    return bars.map(bar => ({ ...bar }));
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

  return Object.freeze({ load, withBands });
})();
