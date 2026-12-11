// 仅绘制 MT4 拟合轨道和前五根高低突破候选；原指标的算法、信号均未经核实。
window.GoldMt4Preview = (() => {
  const period = 300;

  function compute(closedBars, asOf, forming = null) {
    if (!Array.isArray(closedBars) || !Number.isFinite(asOf)) {
      throw new TypeError('需要提供 M5 报价和 UTC 观测时间');
    }
    const known = closedBars.filter(bar => bar.t + period <= asOf);
    const closedCount = known.length;
    if (forming !== null) {
      if (!Number.isFinite(forming.observedAt) ||
          !(forming.t <= forming.observedAt && forming.observedAt <= asOf && asOf < forming.t + period)) {
        throw new RangeError('需要提供观测时刻已经取得的当前 M5 快照');
      }
      known.push(forming);
    }

    const bars = [];
    const ranges = [];
    const signals = [];
    for (const source of known) {
      const { t, o, h, l, c } = source;
      const previous = bars.at(-1);
      if (!Number.isInteger(t) || t % period !== 0 || (previous && t <= previous.t) ||
          ![o, h, l, c].every(Number.isFinite) || l <= 0 ||
          l > Math.min(o, c) || h < Math.max(o, c)) {
        throw new Error('需要按时间递增的有效 M5 报价');
      }
      const previousClose = previous ? previous.c : c;
      ranges.push(Math.max(h - l, Math.abs(h - previousClose), Math.abs(l - previousClose)));
      bars.push({ ...source, mid: null, upper: null, lower: null, provisional: null });
    }

    // 与独立核对模块 candidateChannel 使用相同的有效窗口、归一化及求和顺序。
    for (let i = 120; i < bars.length; i++) {
      const last = Math.min(i + 64, bars.length - 1);
      let sum = 0, weight = 0;
      for (let j = i - 64; j <= last; j++) {
        const w = 65 - Math.abs(j - i);
        sum += bars[j].c * w;
        weight += w;
      }
      let rangeSum = 0;
      for (let j = i - 119; j <= i - 10; j++) rangeSum += ranges[j];
      const mid = sum / weight;
      const width = 3 * rangeSum / 110;
      const bar = bars[i];
      bar.mid = mid;
      bar.upper = mid + width;
      bar.lower = mid - width;
      bar.provisional = last < i + 64 || (forming !== null && last === bars.length - 1);
    }

    // 突破由已收盘价格独立确认。缺少任一根前置 M5 即跳过本根。
    for (let i = 5; i < closedCount; i++) {
      const bar = bars[i];
      if (bar.t - bars[i - 5].t !== 5 * period) continue;
      const prior = bars.slice(i - 5, i);
      const high = Math.max(...prior.map(item => item.h));
      const low = Math.min(...prior.map(item => item.l));
      if (bar.c > high) signals.push([bar.t + period, 1]);
      if (bar.c < low) signals.push([bar.t + period, -1]);
    }
    return { bars, signals };
  }

  return Object.freeze({ compute, label: 'MT4 拟合对照｜未经原版验证' });
})();
