(() => {
  'use strict';

  const UP = '#068577';
  const DOWN = '#D8554E';
  const ink = '#1F303D';
  const MUTED = '#75818C';
  const FONT = 'Inter, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const price = value => value.toFixed(2);
  const clock = time => new Date((time + 8 * 3600) * 1000).toISOString().slice(5, 16).replace('T', ' ');
  const eventClock = time => time % 60 ? clock(time) + ':' + String(time % 60).padStart(2, '0') : clock(time);
  const color = bar => bar.c >= bar.o ? UP : DOWN;
  // 信号色遵循指标图例，独立于单根蜡烛的涨跌色。
  const LONG = { direction: '上破', edge: '#AA3B31', fill: 'rgba(224, 79, 62, .16)', tint: '#FCF0EE' };
  const SHORT = { direction: '下破', edge: '#36733B', fill: 'rgba(65, 151, 69, .16)', tint: '#EDF6EE' };
  const INVALID = { edge: '#87929C', fill: 'rgba(112, 125, 138, .035)', tint: '#F0F3F5' };
  const PENDING = '#B27B1A';
  const MA20 = '#B47A18';
  const hasMA = bar => !bar.forming && Number.isFinite(bar.ma20);
  const HIGHER_RAILS = {upper:'#6585A5',lower:'#6585A5',mid:'#849CB4'};
  const hasChannel = b => Number.isFinite(b.upper) && Number.isFinite(b.lower) && b.upper >= b.lower;
  const higherName = period => period === 1800 ? '30 分钟' : '1 小时';
  const PREVIEW_RAILS = { upper: '#C9514B', lower: '#4779B4', mid: '#A1ACB5' };

  function indexAtOrAfter(bars, time) {
    let low = 0;
    let high = bars.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (bars[mid].t < time) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  function halfHourTrends(bars) {
    const halfHours = [];
    let sum = 0;
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      const end = bar.t - bar.t % 1800 + 1800;
      if (i + 1 < bars.length && bars[i + 1].t < end) continue;
      if (!Number.isFinite(bar.c)) continue;
      // 用整数比较均线，保留中间价半点，同时避免平价被浮点误差标成顺势。
      const close = Math.round(bar.c * 1e6);
      const n = halfHours.length;
      sum += close;
      if (n >= 20) sum -= halfHours[n - 20].close;
      const direction = n >= 19 ? Math.sign(20 * close - sum) : 0;
      halfHours.push({ end, close, direction });
    }
    return halfHours;
  }

  function signalZones(bars, signals) {
    // 信号记录收盘时间，K 线记录开盘时间。只框突破柱之前的五根。
    const byClose = new Map(signals);
    if (!byClose.size) return [];
    const halfHours = halfHourTrends(bars);
    let closedCount = 0;
    const zones = [];
    for (let i = 5; i < bars.length; i++) {
      const time = bars[i].t + 300;
      const side = byClose.get(time);
      if (side !== 1 && side !== -1) continue;
      const prior = bars.slice(i - 5, i);
      if (prior.some((b, j) => b.t !== time - (6 - j) * 300)) continue;
      const high = Math.max(...prior.map(b => b.h));
      const low = Math.min(...prior.map(b => b.l));
      if (Number.isFinite(high) && Number.isFinite(low) && high > low) {
        // 整点或半点可用刚收盘的 M30，其余时刻只能用更早已收盘的桶。
        while (closedCount < halfHours.length && halfHours[closedCount].end <= time) closedCount++;
        const trendAligned = halfHours[closedCount - 1]?.direction === side;
        zones.push({ index: i, time, side, high, low, close: bars[i].c, trendAligned,
          start: time - 1800, end: time - 300 });
      }
    }
    return zones;
  }

  // 策略可能使用更长的预热历史，按收盘时间定位，不直接复用外部数组下标。
  function nativeSignals(bars, input, period, asOf) {
    const result = new Map();
    for (const zone of input) {
      if (zone?.period !== period || (zone.side !== 1 && zone.side !== -1) ||
          !Number.isSafeInteger(zone.time) || zone.time % period) continue;
      const end = zone.time - period;
      const index = indexAtOrAfter(bars, end);
      if (index < 5 || bars[index]?.t !== end) continue;
      const candles = bars.slice(index - 5, index + 1);
      const start = end - 5 * period;
      if (candles.some((b, j) => b.t !== start + j * period || b.sampledOnly || b.partialStart)) continue;
      const prior = candles.slice(0, 5);
      const high = Math.max(...prior.map(b => b.h));
      const low = Math.min(...prior.map(b => b.l));
      const close = bars[index].c;
      if (![high, low, close].every(Number.isFinite) || high <= low) continue;
      if (period >= 1800) {
        // 只显示本周期真实收盘突破，不继承分钟级观察、收回确认或持仓信息。
        if (zone.time > asOf || candles.some(b => b.forming) ||
            (zone.side === 1 ? close <= high : close >= low)) continue;
        result.set(zone.time, {period, index, start, end, high, low, close, time:zone.time, side:zone.side});
        continue;
      }
      const z = { period, index, start, end, high, low, close, time: zone.time, side: zone.side,
        trendAligned: zone.trendAligned === true, quality: zone.quality, reason: zone.reason };
      if (zone.macro) z.macro = zone.macro;
      if (zone.quality === 'confirmed') {
        const at = zone.confirmedAt;
        const open = Math.floor((at - 1) / period) * period;
        const bar = bars[indexAtOrAfter(bars, open)];
        if (!Number.isSafeInteger(at) || at <= zone.time || at % 60 ||
            bar?.t !== open || bar.sampledOnly || bar.partialStart) {
          z.quality = 'watch';
          z.reason = '等待完整的确认数据';
        } else {
          z.confirmedAt = at;
          z.confirmPrice = zone.confirmPrice ?? (open + period === at ? bar.c : null);
        }
      } else if (zone.quality === 'invalid') {
        z.invalidAt = Number.isSafeInteger(zone.invalidAt) && zone.invalidAt >= zone.time ? zone.invalidAt :
          Number.isFinite(asOf) ? asOf : bars.at(-1).t + period;
      } else if (zone.quality !== 'watch') continue;
      result.set(zone.time, z);
    }
    return [...result.values()].sort((a,b) => a.time - b.time);
  }

  // 回放、向左翻页时只揭示当时已经发生的状态，原因和确认价也不能穿越到过去。
  function stateAt(z, cutoff) {
    if (!(z.confirmedAt > cutoff || z.invalidAt > cutoff)) return z;
    const {confirmedAt, confirmPrice, invalidAt, reason, ...watch} = z;
    return {...watch, quality: 'watch'};
  }

  const zoneColor = z => z.quality === 'invalid' ? INVALID : z.side > 0 ? LONG : SHORT;
  const trendLabel = z => z.period === 60 ? '5分钟顺势' : '30分钟顺势';

  function segment(ctx, x, y, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  function badge(ctx, x, y, width, height, background, radius = 5) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = background;
    ctx.fill();
  }

  function axisStep(range, height) {
    const target = range / Math.max(2, Math.floor(height / 54));
    const base = 10 ** Math.floor(Math.log10(target));
    return [1, 2, 2.5, 5, 10].find(n => n * base >= target) * base;
  }

  window.GoldChart = class GoldChart {
    static zonesAt(bars, signals, asOf) {
      return signalZones(bars, signals).filter(z => z.time <= asOf);
    }

    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.bars = [];
      this.alerts = [];
      this.zones = [];
      this.periodSeconds = 300;
      this.count = this.span = 96;
      this.offset = 0;
      this.wheelPixels = 0;
      this.fitAll = false;
      this.decimals = 2;
      this.us30Overlay = null;
      this.channelFits = { short:false, 1800:true, 3600:true };
      this.hover = this.drag = null;
      Object.assign(canvas.style, {
        display: 'block', width: '100%', height: '100%', touchAction: 'pan-y pinch-zoom', cursor: 'crosshair'
      });
      this.bindEvents();
      if (typeof ResizeObserver !== 'undefined') {
        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(canvas);
      }
      window.addEventListener('resize', () => this.resize());
      this.resize();
    }

    get fitChannel() {
      return this.channelFits[this.higher ? this.periodSeconds : 'short'];
    }

    set fitChannel(value) {
      this.channelFits[this.higher ? this.periodSeconds : 'short'] = !!value;
    }

    fmtPrice(v) {
      return Number.isFinite(v) ? v.toFixed(this.decimals) : '—';
    }

    setData(bars, alerts, count, options = {}) {
      const period = [60, 300, 900, 1800, 3600].includes(options.periodSeconds) ? options.periodSeconds : 300;
      const asOf = Number.isFinite(options.asOf) ? options.asOf : Infinity;
      const changedPeriod = this.periodSeconds !== period;
      let anchor = null;
      if (!changedPeriod && this.offset && this.bars.length) {
        anchor = period === 60 ? this.bars.at(-1).t - this.offset * period :
          this.bars[this.bars.length - 1 - this.offset]?.t;
      }
      this.periodSeconds = period;
      this.higher = period >= 1800;
      this.compressed = this.higher || options.compressed === true;
      this.decimals = Number.isInteger(options.decimals) ? options.decimals : 2;
      this.us30Overlay = options.us30Overlay || null;
      this.reference = options.reference === true;
      this.preview = !this.higher && options.preview === true;
      // 大周期只接受已收盘的历史柱与当下明确标为形成中的快照，不提前展示最终四价。
      this.bars = this.higher ? (bars || []).filter(b => b.t <= asOf && (b.t + period <= asOf || b.forming)) : bars || [];
      this.showMA = this.higher && options.showMA !== false;
      this.nativeZones = !this.higher && Array.isArray(options.nativeZones) && !this.preview
        ? nativeSignals(this.bars, options.nativeZones, period, asOf) : null;
      this.projectMinutes = !this.nativeZones && period === 60 && Array.isArray(options.zoneBars);
      this.historyMarkers = this.reference || this.projectMinutes;
      this.alerts = period === 300 && !this.preview && !this.reference ? alerts || [] : [];
      const zoneBars = period === 300 ? this.bars : options.zoneBars || [];
      if (this.higher) {
        this.zones = Array.isArray(options.higherZones) ? nativeSignals(this.bars, options.higherZones, period, asOf) : [];
      }
      else if (!this.nativeZones) this.zones = GoldChart.zonesAt(zoneBars, options.signals || [], asOf);
      this.setGuides(options.timing, options.position, asOf, false);
      this.showBands = this.higher ? options.showBands === true && this.bars.some(hasChannel) :
        (period === 60 ? options.showBands === true : options.showBands !== false);
      const fitAll = options.fitAll === true;
      const next = this.higher && fitAll ? Math.max(1, this.bars.length) : Math.max(1, Math.floor(count) || 96);
      const previousCount = this.count;
      const changedRange = fitAll !== this.fitAll || (!fitAll && previousCount !== next);
      this.count = next;
      this.fitAll = fitAll;
      if (changedPeriod || changedRange || !this.bars.length) {
        this.reset();
        return;
      }
      if (fitAll && !this.offset && this.span === previousCount) this.span = next;
      // 新行情到达时，历史视图按最右一根的时间定位。
      if (anchor != null) {
        const previousOffset = this.offset;
        if (period === 60) {
          this.offset = clamp(Math.round((this.bars.at(-1).t - anchor) / period), 0, this.maxOffset());
        } else {
          let index = this.bars.findIndex(b => b.t === anchor);
          if (this.higher && index < 0) index = Math.max(0, indexAtOrAfter(this.bars, anchor) - 1);
          this.offset = index < 0 ? 0 : Math.min(this.maxOffset(), this.bars.length - 1 - index);
        }
        if (this.drag) this.drag.offset += this.offset - previousOffset;
      }
      this.draw();
    }

    setGuides(timing, position, asOf = this.asOf, redraw = true) {
      const boundary = this.nativeZones && (!redraw || this.nativeZones.some(z => {
        const resolved = z.confirmedAt ?? z.invalidAt;
        return (z.time <= this.asOf) !== (z.time <= asOf) || (resolved <= this.asOf) !== (resolved <= asOf);
      }));
      if (boundary) {
        this.zones = this.nativeZones.filter(z => z.time <= asOf).map(z => stateAt(z, asOf));
      }
      this.asOf = asOf;
      if (timing && (this.nativeZones || timing.period != null) && timing.period !== this.periodSeconds) timing = null;
      if (position && (this.nativeZones || position.period != null) && position.period !== this.periodSeconds) position = null;
      const live = !this.higher && !this.reference && !this.preview && Number.isFinite(asOf) && this.bars.length;
      const zone = this.zones.at(-1);
      const current = live && timing && zone && zone.time === timing.zoneTime &&
        timing.side === zone.side && zone.time <= asOf;
      const watching = current && (!this.nativeZones || zone.quality === 'watch') && ['watch', 'touched'].includes(timing.stage) &&
        asOf < timing.deadline && Number.isFinite(timing.level) && timing.level > 0;
      const ready = !this.nativeZones && current && timing.stage === 'ready' && timing.confirmedAt > zone.time &&
        timing.confirmedAt <= asOf && timing.confirmedAt % 60 === 0 &&
        Number.isFinite(timing.confirmPrice) && timing.confirmPrice > 0;
      const plan = live && position && Number.isFinite(position.start) && position.start <= asOf && Math.abs(position.side) === 1 &&
        Number.isFinite(position.entry) && position.entry > 0 ? position : null;
      const lines = [];
      if (plan) {
        lines.push({ name: '参考', value: plan.entry, color: '#405F82' });
        if (Number.isFinite(plan.stop) && plan.stop > 0) lines.push({ name: '止损', value: plan.stop, color: '#AC4239' });
        if (Number.isFinite(plan.take) && plan.take > 0) lines.push({ name: '止盈', value: plan.take, color: '#13795D' });
      } else if (watching) {
        lines.push({ name: '回调', value: timing.level, color: '#966213' });
      }
      const marker = ready ? { side: zone.side, time: timing.confirmedAt, close: timing.confirmPrice,
        high: zone.high, low: zone.low, trendAligned: zone.trendAligned, pullback: true } : null;
      const key = JSON.stringify([lines, marker]);
      if (this.guideKey === key && !boundary) return;
      this.guideKey = key;
      this.guideLines = lines;
      this.entryMarker = marker;
      if (redraw) this.draw();
    }

    // 持仓标注只接受订单页联动的 MT4 快照。
    setPositions(positions,account=false) {
      const marks = (account ? positions : []).filter(p => Number.isFinite(p.start) && p.start > 0 &&
        [1,-1].includes(p.side) && Number.isFinite(p.entry) && p.entry > 0 && !p.finished)
        .map(({start,side,entry,stop,take,tag}) => ({start,side,entry,stop,take,tag}));
      const key = JSON.stringify([account,marks]);
      if (this.positionKey === key) return;
      this.positionKey = key;
      this.account = account;
      this.positionMarks = marks;
      if (this.bars.length) this.draw();
    }

    positionLevels(bars) {
      if (!this.account || !this.positionMarks?.length || this.offset || this.preview || (this.reference && !this.higher)) return [];
      const {x,y,top,bottom} = this.layout;
      const levels = [], entries = new Map(), points = [];
      for (const p of this.positionMarks) {
        if (p.start > this.asOf) continue;
        const key = p.side + '/' + p.entry.toFixed(3);
        let line = entries.get(key);
        if (!line) {
          const active = !entries.size;
          const color = active ? '#165e59' : '#467976';
          const tag = this.layout.right < 400 ? p.tag.replace(/^MT4 /,'') : p.tag;
          line = {name:tag + (p.side === 1 ? ' 多' : ' 空'), value:p.entry, color, count:0, secondary:!active};
          entries.set(key,line);
          levels.push(line);
          if (active) {
            if (Number.isFinite(p.take) && p.take > 0) levels.push({name:'止盈',value:p.take,color:'#177757'});
            if (Number.isFinite(p.stop) && p.stop > 0) levels.push({name:'止损',value:p.stop,color:'#AA4239'});
          }
        }
        line.count++;
        // 成交属于当时正在形成的蜡烛，缺报价或移出屏幕时不挪到相邻 K 线。
        const open = Math.floor(p.start / this.periodSeconds) * this.periodSeconds;
        const index = indexAtOrAfter(bars,open), py = y(p.entry);
        if (bars[index]?.t === open && py >= top && py <= bottom) {
          points.push({x:x(index), y:py, active:p === this.positionMarks[0], color:line.color});
        }
      }
      for (const entry of entries.values()) {
        if (entry.count > 1) entry.name = 'MT4 '+entry.name.slice(-1) + '单 ×' + entry.count;
      }
      this.layout.positionPoints = points;
      return levels;
    }

    totalSlots() {
      if (this.periodSeconds === 60 && this.bars.length) {
        return 1 + Math.round((this.bars.at(-1).t - this.bars[0].t) / 60);
      }
      return this.bars.length;
    }

    maxOffset() {
      return Math.max(0, this.totalSlots() - this.span);
    }

    zoomLimits() {
      const total = this.totalSlots();
      const visible = Math.min(this.span, total);
      return { canZoomIn: visible > (this.higher ? 6 : 12), canZoomOut: visible < total };
    }

    zoomBy(factor, anchor = 1) {
      if (!Number.isFinite(factor) || factor <= 0 || factor === 1 || this.drag) return;
      const total = this.totalSlots();
      const length = Math.min(this.span, total);
      const { canZoomIn, canZoomOut } = this.zoomLimits();
      if (factor < 1 ? !canZoomIn : !canZoomOut) return;
      const rounded = Math.round(length * factor);
      const next = factor < 1 ? Math.min(length - 1, rounded) : Math.max(length + 1, rounded);
      this.span = clamp(next, Math.min(this.higher ? 6 : 12, total), total);
      this.wheelPixels = 0;
      const fraction = Number.isFinite(anchor) ? clamp(anchor, 0, 1) : 1;
      this.offset = clamp(this.offset + Math.round((length - this.span) * (1 - fraction)), 0, this.maxOffset());
      this.draw();
    }

    followLatest() {
      this.offset = 0;
      this.wheelPixels = 0;
      this.hover = null;
      this.draw();
    }

    focusLatestZone() {
      const z = this.zones.at(-1);
      if (!z || !this.bars.length) return false;
      const minute = this.periodSeconds === 60;
      let target = z.index;
      if (minute) {
        const available = this.bars;
        const first = indexAtOrAfter(available, z.start);
        const breakout = indexAtOrAfter(available, z.end);
        const closingMinute = available[indexAtOrAfter(available, z.time - 60)]?.t === z.time - 60;
        if (available.at(-1).t + 60 < z.time || (!closingMinute && first === breakout) ||
            breakout >= available.length || available[breakout].t >= z.time) return false;
        target = (z.time - available[0].t) / 60 - 1;
      }
      const total = this.totalSlots();
      const zoneStart = Math.max(0, target - (this.projectMinutes ? 29 : 5));
      if (z.confirmedAt) {
        const open = Math.floor((z.confirmedAt - 1) / this.periodSeconds) * this.periodSeconds;
        const i = indexAtOrAfter(this.bars, open);
        if (this.bars[i]?.t === open) target = minute ? (open - this.bars[0].t) / 60 : i;
      }
      const minimum = Math.max(this.projectMinutes ? 31 : 6, target - zoneStart + 1);
      this.span = Math.min(total, Math.max(this.span, minimum));
      const right = total - this.offset - 1;
      const left = right - this.span + 1;
      if (zoneStart < left || target > right) {
        this.offset = clamp(total - target - 1, 0, this.maxOffset());
      } else {
        this.offset = clamp(this.offset, 0, this.maxOffset());
      }
      this.hover = null;
      this.draw();
      return true;
    }

    visibleZones(bars, startTime, firstIndex, cutoff) {
      const result = [];
      if (!bars.length) return result;
      for (const z of this.zones) {
        if (z.time > cutoff || z.time <= bars[0].t || z.start > bars.at(-1).t) continue;
        if (!this.projectMinutes) {
          const confirmSlot = this.periodSeconds === 60 ? (z.end - startTime) / 60 : z.index - firstIndex;
          const left = Math.max(0, confirmSlot - 5);
          result.push({ ...stateAt(z, cutoff), confirmSlot, spans: confirmSlot > left ? [[left, confirmSlot]] : [] });
          continue;
        }
        // 只在有分钟报价的区段投影；空白分钟保留横轴距离。
        const breakout = indexAtOrAfter(bars, z.end);
        if (breakout === bars.length || bars[breakout].t >= z.time) continue;
        const spans = [];
        let i = indexAtOrAfter(bars, z.start);
        while (i < bars.length && bars[i].t < z.end) {
          const first = bars[i].t;
          let last = first;
          while (++i < bars.length && bars[i].t === last + 60 && bars[i].t < z.end) last = bars[i].t;
          spans.push([(first - startTime) / 60, (last + 60 - startTime) / 60]);
        }
        const lastMinute = z.time - 60;
        const confirmSlot = bars[indexAtOrAfter(bars, lastMinute)]?.t === lastMinute
          ? (lastMinute - startTime) / 60 : null;
        if (spans.length || confirmSlot !== null) result.push({ ...z, confirmSlot, spans });
      }
      return result;
    }

    // M5 的收回确认来自真实的 M1 收盘。横坐标按该根 M5 内已经过的时间定位。
    // 突破柱可能已离开视口，后续确认点仍独立可见，缺口处不借用相邻价格。
    visiblePullbacks(bars, startTime, cutoff) {
      if (!this.nativeZones || !bars.length) return [];
      const period = this.periodSeconds;
      const found = [];
      for (const z of this.zones) {
        const at = z.confirmedAt;
        if (z.quality !== 'confirmed' || at > cutoff || at <= bars[0].t) continue;
        const open = Math.floor((at - 1) / period) * period;
        const index = indexAtOrAfter(bars, open);
        const bar = bars[index];
        if (bar?.t !== open || bar.sampledOnly || bar.partialStart) continue;
        const close = z.confirmPrice;
        if (!Number.isFinite(close)) continue;
        const confirmSlot = period === 60 ? (open - startTime) / 60 : index;
        found.push({...z, pullback: true, breakoutTime: z.time, breakoutPrice: z.close,
          time: at, close, confirmSlot, pointSlot: confirmSlot + (at - open) / period - .5 });
      }
      return found;
    }

    reset() {
      if (this.drag && this.canvas.hasPointerCapture(this.drag.id)) {
        this.canvas.releasePointerCapture(this.drag.id);
      }
      this.offset = 0;
      this.span = this.count;
      this.wheelPixels = 0;
      this.hover = this.drag = null;
      this.draw();
    }

    resize() {
      const box = this.canvas.getBoundingClientRect();
      this.width = Math.round(box.width);
      this.height = Math.round(box.height);
      const ratio = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(this.width * ratio);
      this.canvas.height = Math.round(this.height * ratio);
      this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      this.draw();
    }

    bindEvents() {
      const canvas = this.canvas;
      const position = event => {
        const rect = canvas.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
      };
      canvas.addEventListener('pointerdown', event => {
        if (!this.layout || event.button !== 0 || this.drag) return;
        const pointer = position(event);
        this.drag = { id: event.pointerId, x: pointer.x, y: pointer.y, offset: this.offset,
          axis: event.pointerType === 'touch' ? null : 'x' };
        this.wheelPixels = 0;
        canvas.setPointerCapture(event.pointerId);
        this.hover = pointer;
        this.draw();
      });
      canvas.addEventListener('pointermove', event => {
        if (!this.layout) return;
        const pointer = position(event);
        if (this.drag) {
          if (event.pointerId !== this.drag.id) return;
          const dx = pointer.x - this.drag.x;
          if (!this.drag.axis) {
            const dy = pointer.y - this.drag.y;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 6) return;
            this.drag.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
          }
          if (this.drag.axis === 'y') return;
          const moved = Math.round(dx / this.layout.step);
          this.offset = clamp(this.drag.offset + moved, 0, this.maxOffset());
        }
        this.hover = pointer;
        this.draw();
      });
      const release = event => {
        if (!this.drag || event.pointerId !== this.drag.id) return;
        this.drag = null;
        if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
        if (event.type === 'pointercancel') this.hover = null;
        this.draw();
      };
      canvas.addEventListener('pointerup', release);
      canvas.addEventListener('pointercancel', release);
      canvas.addEventListener('lostpointercapture', release);
      canvas.addEventListener('pointerleave', () => {
        if (this.drag) return;
        this.hover = null;
        this.draw();
      });
      canvas.addEventListener('wheel', event => {
        const dx = event.deltaX || 0;
        const dy = event.deltaY || 0;
        if (!this.layout || this.drag || event.ctrlKey || event.metaKey ||
            Math.abs(dx) <= Math.abs(dy) * 1.2 || !this.maxOffset()) {
          this.wheelPixels = 0;
          return;
        }
        const { left, right, step } = this.layout;
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? right - left : 1;
        event.preventDefault();
        if (Math.sign(dx) !== Math.sign(this.wheelPixels)) this.wheelPixels = 0;
        this.wheelPixels += dx * unit;
        const slots = Math.trunc(this.wheelPixels / step);
        if (!slots) return;
        this.wheelPixels -= slots * step;
        const offset = clamp(this.offset - slots, 0, this.maxOffset());
        if (offset === this.offset) return;
        this.offset = offset;
        this.draw();
      }, { passive: false });
      canvas.addEventListener('dblclick', () => this.reset());
    }

    draw() {
      const { ctx, width, height } = this;
      if (this.onZoomChange) {
        const limits = this.zoomLimits();
        const prior = this.lastZoom;
        if (prior?.handler !== this.onZoomChange || prior.canZoomIn !== limits.canZoomIn ||
            prior.canZoomOut !== limits.canZoomOut) {
          this.lastZoom = { handler: this.onZoomChange, ...limits };
          this.onZoomChange(limits);
        }
      }
      this.layout = null;
      ctx.clearRect(0, 0, width, height);
      if (width < 100 || height < 80) return;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.font = '11px ' + FONT;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      if (!this.bars.length) {
        this.onViewport?.(null);
        return;
      }

      const right = width - (width < 480 ? (this.decimals === 1 ? 68 : 63) : (this.decimals === 1 ? 80 : 72));
      const bottom = height - 28;
      const left = 8;
      const minuteView = this.periodSeconds === 60 && !this.compressed;
      const endSlot = this.totalSlots() - this.offset;
      const length = Math.min(this.span, endSlot);
      // M1 横轴按实际经过的分钟数留白，十字线不会从空缺中借用旁边的价格。
      const startTime = this.compressed ? this.bars[endSlot-length].t : this.bars[0].t + (endSlot - length) * this.periodSeconds;
      const first = minuteView ? indexAtOrAfter(this.bars, startTime) : endSlot - length;
      const end = minuteView ? indexAtOrAfter(this.bars, startTime + length * 60) : endSlot;
      const bars = this.bars.slice(first, end);
      const endTime = minuteView ? startTime + (length - 1) * 60 : bars.at(-1).t;
      const cutoff = this.nativeZones && !this.offset ? this.asOf : endTime + this.periodSeconds;
      const zones = this.visibleZones(bars, startTime, first, cutoff);
      const pullbacks = this.visiblePullbacks(bars, startTime, cutoff);
      const step = (right - left - Math.min(26, right * 0.05)) / length;
      let min = Infinity;
      let max = -Infinity;
      let channelLow = Infinity;
      let channelHigh = -Infinity;
      for (const b of bars) {
        min = Math.min(min, b.l);
        max = Math.max(max, b.h);
        if (this.showMA && hasMA(b)) {
          min = Math.min(min, b.ma20);
          max = Math.max(max, b.ma20);
        }
        if (!this.showBands || (this.higher && !hasChannel(b))) continue;
        if (Number.isFinite(b.lower)) channelLow = Math.min(channelLow, b.lower);
        if (Number.isFinite(b.upper)) channelHigh = Math.max(channelHigh, b.upper);
      }
      for (const z of zones) {
        if (z.spans.length) {
          min = Math.min(min, z.low);
          max = Math.max(max, z.high);
        }
        if (z.confirmSlot !== null && Number.isFinite(z.close)) {
          min = Math.min(min, z.close);
          max = Math.max(max, z.close);
        }
      }
      for (const marker of pullbacks) {
        min = Math.min(min, marker.close);
        max = Math.max(max, marker.close);
      }
      if (this.us30Overlay?.emaLines) {
        for (const em of this.us30Overlay.emaLines) {
          for (let i = 0; i < bars.length; i++) {
            const v = em.byT?.get(bars[i].t);
            if (Number.isFinite(v)) {
              // 仅在均线距当前价格区间不过远时纳入缩放，防止 K 线被压扁。
              if (v >= min - (max - min) * 0.6 && v <= max + (max - min) * 0.6) {
                min = Math.min(min, v); max = Math.max(max, v);
              }
            }
          }
        }
      }
      if (this.us30Overlay?.box && Number.isFinite(this.us30Overlay.box.high) && Number.isFinite(this.us30Overlay.box.low)) {
        const bx = this.us30Overlay.box;
        if (bars.length && bars.at(-1).t >= bx.start && bars[0].t <= bx.end + 6 * 3600) {
          min = Math.min(min, bx.low);
          max = Math.max(max, bx.high);
        }
      }
      if (!bars.length) min = max = this.bars[first].c;
      // 默认让可见蜡烛和信号框占据主要高度，远处的通道仍按真实价格绘制。
      const margin = Math.max((max - min) * 0.04, 0.05);
      const channelExtendsScale = channelLow < min - margin || channelHigh > max + margin;
      const fit = this.fitChannel && (!this.higher || Number.isFinite(channelLow));
      min = Math.min(min, fit ? channelLow : Math.max(channelLow, min - margin));
      max = Math.max(max, fit ? channelHigh : Math.min(channelHigh, max + margin));
      const pad = Math.max((max - min) * (fit ? 0.06 : 0.03), 0.05);
      min -= pad;
      max += pad;
      const slotX = slot => left + (slot + 0.5) * step;
      const x = minuteView ? i => slotX((bars[i].t - startTime) / 60) : slotX;
      const compactLegend = (this.nativeZones && right < 400) ||
        (this.higher && (zones.length || Number.isFinite(channelLow)) && right < 375);
      const top = (!minuteView || this.projectMinutes || this.nativeZones) && height >= 180 && right >= 190
        ? compactLegend ? 42 : 24 : 0;
      const y = v => top + 14 + (max - v) / (max - min) * (bottom - top - 28);
      this.layout = { left, right, top, bottom, length, step, min, max, x, y, first, zones, pullbacks, slotX, startTime };
      this.onViewport?.({
        start: minuteView ? startTime : bars[0].t,
        end: endTime,
        last: bars.at(-1),
        historical: this.offset > 0,
        period: this.periodSeconds,
        visibleZoneCount: zones.length,
        latestZoneTime: this.zones.at(-1)?.time ?? null,
        channelExtendsScale
      });
      this.drawAxes(bars);
      if (!bars.length) {
        ctx.fillStyle = MUTED;
        ctx.textAlign = 'center';
        ctx.fillText('此时段无分钟报价', right / 2, bottom / 2);
        return;
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, right - left, bottom - top);
      ctx.clip();
      if (this.showBands) this.drawChannel(bars);
      if (this.us30Overlay) this.drawUs30Overlay(bars);
      this.drawZones();
      const body = clamp(step * 0.68, 1, 20);
      ctx.lineWidth = Math.min(1.3, body);
      bars.forEach((bar, i) => {
        const cx = x(i);
        ctx.fillStyle = ctx.strokeStyle = color(bar);
        segment(ctx, cx, y(bar.h), cx, y(bar.l));
        const bodyY = y(Math.max(bar.o, bar.c));
        const bodyH = Math.max(1, Math.abs(y(bar.c) - y(bar.o)));
        if (this.higher && bar.forming) {
          ctx.save();
          ctx.globalAlpha = .22;
          ctx.fillRect(cx - body / 2, bodyY, body, bodyH);
          ctx.globalAlpha = 1;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(cx - body / 2, bodyY, body, bodyH);
          ctx.restore();
        } else ctx.fillRect(cx - body / 2, bodyY, body, bodyH);
      });
      if (this.showMA) this.drawMA(bars);
      if (!this.higher) this.drawAlerts(bars);
      ctx.restore();
      if (top) this.drawLegend(bars);
      if (!this.offset) {
        const latest = bars.at(-1);
        const py = y(latest.c);
        ctx.strokeStyle = color(latest);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        segment(ctx, 0, py, right, py);
        ctx.setLineDash([]);
        badge(ctx, right + 1, py - 10, width - right - 3, 20, color(latest), 8);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.fillText(this.fmtPrice(latest.c), (width + right) / 2, py);
      }
      const occupied = [];
      const positions = this.positionLevels(bars);
      const levels = this.us30Overlay?.lines?.length ? this.us30Overlay.lines : this.guideLines;
      const guides = !this.account && !positions.length && (!this.offset || !!this.us30Overlay?.lines?.length) && levels.length;
      if (positions.length) this.drawPositionLines(occupied,positions);
      // 原生信号密集时先定位参考价签，随后让信号标签就近避开，圆点仍留在原价。
      if (guides && this.nativeZones) this.drawGuideLines(occupied,levels);
      this.drawConfirmations(bars, occupied);
      if (guides && !this.nativeZones) this.drawGuideLines(occupied,levels);
      if (positions.length) {
        ctx.save();
        for (const point of [...this.layout.positionPoints].reverse()) {
          if (this.layout.positionBoxes.some(b=>point.x>=b.x-5&&point.x<=b.x+b.w+5&&Math.abs(point.y-b.cy)<14)) continue;
          ctx.beginPath();
          ctx.arc(point.x,point.y,point.active ? 5 : 3.5,0,Math.PI*2);
          ctx.fillStyle = point.color;
          ctx.fill();
          ctx.strokeStyle = '#FFF';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.restore();
      }
      if (this.hover) this.drawCrosshair(bars);
    }

    drawAxes(bars) {
      const { width, ctx } = this;
      const { right, top, bottom, step, min, max, slotX, length, startTime, y } = this.layout;
      const tick = axisStep(max - min, bottom);
      ctx.strokeStyle = '#DFE5E9';
      ctx.fillStyle = MUTED;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.textAlign = 'right';
      for (let p = Math.ceil(min / tick) * tick; bars.length && p < max; p += tick) {
        const py = y(p);
        segment(ctx, 0, py, right, py);
        if (this.offset || Math.abs(py - y(bars[bars.length - 1].c)) > 18) {
          ctx.fillText(this.fmtPrice(p), width - 9, py);
        }
      }
      ctx.textAlign = 'center';
      const spacing = Math.max(1, Math.ceil((width < 480 ? 66 : 92) / step));
      const intervals = this.periodSeconds === 60 ?
        [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720] :
        [1, 2, 3, 6, 12, 24, 36, 48, 72, 144];
      const every = intervals.find(n => n >= spacing) || spacing;
      let last = -Infinity;
      const tickAt = (slot, timestamp) => {
        const px = slotX(slot);
        if (px < 23 || px > right - 20 || px - last < 52 || Math.floor(timestamp / this.periodSeconds) % every) return;
        const time = clock(timestamp);
        segment(ctx, px, top, px, bottom);
        ctx.fillText(time.endsWith('00:00') ? time.slice(0, 5) : time.slice(6), px, bottom + 15);
        last = px;
      };
      if (this.compressed) {
        this.drawHigherAxis(bars, every);
      } else if (this.periodSeconds === 60) {
        const firstTick = (every - (startTime / 60) % every) % every;
        for (let i = firstTick; i < length; i += every) tickAt(i, startTime + i * 60);
      } else {
        bars.forEach((bar, i) => tickAt(i, bar.t));
      }
      ctx.setLineDash([]);
      ctx.strokeStyle = '#E8ECEF';
      segment(ctx, 0, bottom, right, bottom);
      segment(ctx, right, top, right, bottom);
    }

    drawHigherAxis(bars, every) {
      const { ctx, periodSeconds: period } = this;
      const { left, right, top, bottom, x, step } = this.layout;
      const taken = [];
      const tick = (i, label) => {
        const px = x(i);
        const tx = clamp(px, left + 17, right - 18);
        if (taken.some(t => Math.abs(t - tx) < 52)) return;
        taken.push(tx);
        segment(ctx, px, top, px, bottom);
        ctx.fillText(label, tx, bottom + 15);
      };
      // 休市与缺报都压缩为相邻柱位。优先保留跨日日期，再填充北京时间。
      const times = bars.map(bar => clock(bar.t));
      const breaks = [];
      for (let i = 1; i < bars.length; i++) {
        const gap = bars[i].t - bars[i-1].t !== period;
        if (gap) breaks.push(x(i) - step / 2);
        if (times[i].slice(0,5) !== times[i-1].slice(0,5)) tick(i, times[i].slice(0,5));
      }
      bars.forEach((bar,i) => {
        if (i === 0 || Math.floor((bar.t + 28800) / period) % every === 0) tick(i, times[i].slice(6));
      });
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#9DA9B4';
      ctx.fillStyle = '#627180';
      let last = -Infinity;
      for (const px of breaks) {
        segment(ctx, px, top + 13, px, bottom);
        const tx = clamp(px, left + 12, right - 12);
        if (tx - last >= 35) {
          ctx.fillText('断档', tx, top + 6);
          last = tx;
        }
      }
      ctx.restore();
    }

    drawMA(bars) {
      const { ctx, periodSeconds: period } = this;
      const { x, y } = this.layout;
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = MA20;
      ctx.lineWidth = 1.7;
      ctx.lineJoin = 'round';
      ctx.setLineDash([]);
      let i = 0;
      while (i < bars.length) {
        if (!hasMA(bars[i])) { i++; continue; }
        const start = i++;
        ctx.beginPath();
        ctx.moveTo(x(start), y(bars[start].ma20));
        while (i < bars.length && hasMA(bars[i]) && bars[i].t === bars[i-1].t + period) {
          ctx.lineTo(x(i), y(bars[i].ma20));
          i++;
        }
        if (i > start + 1) ctx.stroke();
        else {
          ctx.arc(x(start), y(bars[start].ma20), 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    drawLegend(bars) {
      const { ctx } = this;
      ctx.save();
      ctx.textAlign = 'left';
      ctx.font = '500 12px ' + FONT;
      if (this.us30Overlay) {
        let x = 9;
        const pName = {60:'1 分钟',300:'5 分钟',900:'15 分钟',1800:'30 分钟',3600:'1 小时'}[this.periodSeconds] || '';
        ctx.fillStyle = ink;
        ctx.fillText('US30 · ' + pName, x, 13);
        x += ctx.measureText('US30 · ' + pName).width + 14;
        for (const em of this.us30Overlay.emaLines || []) {
          ctx.strokeStyle = ctx.fillStyle = em.color;
          ctx.lineWidth = 1.8;
          ctx.setLineDash(em.dashed ? [4, 2] : []);
          segment(ctx, x, 13, x + 14, 13);
          ctx.setLineDash([]);
          ctx.fillText(em.label, x + 18, 13);
          x += ctx.measureText(em.label).width + 30;
        }
        if (this.us30Overlay.box) {
          ctx.fillStyle = 'rgba(59, 130, 246, 0.22)';
          ctx.fillRect(x, 8, 10, 10);
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.7)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x, 8, 10, 10);
          ctx.fillStyle = '#2563eb';
          ctx.fillText('U1 开盘箱体', x + 15, 13);
        }
        ctx.restore();
        return;
      }
      if (this.higher) {
        ctx.fillStyle = ink;
        ctx.fillText(higherName(this.periodSeconds), 9, 13);
        let x = 65;
        if (this.showMA) {
          ctx.strokeStyle = ctx.fillStyle = MA20;
          ctx.lineWidth = 2;
          segment(ctx, x, 13, x+16, 13);
          ctx.fillText('MA20', x+22, 13);
          x += 67;
        }
        const line = this.layout.top === 42 ? 32 : 13;
        if (line === 32) x = 9;
        if (this.showBands && bars.some(hasChannel)) {
          ctx.strokeStyle = ctx.fillStyle = HIGHER_RAILS.upper;
          ctx.lineWidth = 1.5;
          segment(ctx, x, line, x+14, line);
          ctx.fillText('价格通道', x+19, line);
          x += 75;
        }
        if (this.layout.zones.length) {
          for (const style of [LONG, SHORT]) {
            badge(ctx, x, line-6, 11, 11, style.fill, 2);
            ctx.fillStyle = style.edge;
            ctx.fillText(style.direction, x+15, line);
            x += 50;
          }
        }
        if (bars.at(-1)?.forming) {
          ctx.fillStyle = MUTED;
          ctx.textAlign = 'right';
          ctx.fillText('形成中', this.layout.right - 5, 13);
        }
        ctx.restore();
        return;
      }
      const history = this.historyMarkers || !!this.nativeZones;
      if (history) {
        ctx.fillStyle = MUTED;
        ctx.fillText(this.nativeZones && this.periodSeconds === 60 ? '1 分钟' : '5 分钟', 9, 13);
      }
      for (const [i, style] of [LONG, SHORT].entries()) {
        const x = (history ? 53 : 9) + i * (this.preview ? 76 : 65);
        badge(ctx, x, 7, 11, 11, style.fill, 2);
        ctx.fillStyle = style.edge;
        const label = (this.preview ? '候选' : '') + style.direction;
        ctx.fillText((i ? '↓ ' : '↑ ') + label, x + 15, 13);
      }
      if (this.nativeZones) {
        const narrow = this.layout.top === 42;
        ctx.fillStyle = '#5C6976';
        ctx.font = '11px ' + FONT;
        ctx.fillText('虚线观察 · 实框确认 · 灰框失效', narrow ? 9 : 192, narrow ? 32 : 13);
      } else if (!this.preview && !history && this.layout.right >= 225) {
        ctx.fillStyle = PENDING;
        ctx.fillText('△ 待确认', 141, 13);
      }
      ctx.restore();
    }

    drawZones() {
      const { ctx } = this;
      const { slotX, y, step, zones } = this.layout;
      ctx.save();
      for (const z of zones) {
        const long = z.side === 1;
        const style = zoneColor(z);
        const watch = z.quality === 'watch', invalid = z.quality === 'invalid';
        ctx.setLineDash(watch ? [4, 3] : invalid ? [2, 3] : []);
        const top = y(z.high), bottom = y(z.low);
        for (const [start, end] of z.spans) {
          const left = slotX(start) - step / 2;
          const right = slotX(end) - step / 2;
          ctx.fillStyle = style.fill;
          ctx.globalAlpha = watch ? .45 : 1;
          ctx.fillRect(left, top, right - left, bottom - top);
          ctx.strokeStyle = style.edge;
          ctx.lineWidth = z.quality === 'confirmed' ? 1.4 : 1;
          ctx.globalAlpha = z.quality ? (invalid ? .65 : .8) : .55;
          ctx.strokeRect(left, top, right - left, bottom - top);
          ctx.globalAlpha = invalid ? .55 : watch ? .78 : 1;
          const edge = long ? top : bottom;
          segment(ctx, left, edge, right, edge);
        }
      }
      ctx.restore();
    }

    zoneTitle(z) {
      if (z.period && z.pullback) return '收回确认';
      if (z.pullback) return z.side > 0 ? '多头确认' : '空头确认';
      const direction = z.side > 0 ? LONG.direction : SHORT.direction;
      if (z.period) return direction + (z.quality === 'watch' ? '观察' : '');
      return this.preview ? '候选' + direction : direction + '确认';
    }

    drawConfirmations(bars, placed = []) {
      const { ctx } = this;
      const { left, right, top, bottom, slotX, y, zones, startTime } = this.layout;
      let markers = this.nativeZones ? [...zones, ...this.layout.pullbacks].sort((a,b) => a.time - b.time) : zones;
      if (!this.offset && this.entryMarker) {
        // 收盘时刻归前一根。M1 遇缺口时，绝不能把确认挪到相邻蜡烛。
        const at = this.entryMarker.time;
        const open = Math.floor((at - 1) / this.periodSeconds) * this.periodSeconds;
        const index = indexAtOrAfter(bars, open);
        const bar = bars[index];
        if (bar?.t === open && !bar.sampledOnly && !bar.partialStart) {
          const confirmSlot = this.periodSeconds === 60 ? (open - startTime) / 60 : index;
          this.layout.pullback = { ...this.entryMarker, confirmSlot };
          markers = [...zones, this.layout.pullback];
        }
      }
      this.layout.markers = markers;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // 先排最近的确认。密集区仍保留每个收盘价圆点，移到对应蜡烛可读完整说明。
      for (let i = markers.length - 1; i >= 0; i--) {
        const z = markers[i];
        if (z.confirmSlot === null || !Number.isFinite(z.close)) continue;
        const px = slotX(z.pointSlot ?? z.confirmSlot), py = y(z.close);
        if (py < top || py > bottom) continue;
        const style = zoneColor(z);
        const title = this.zoneTitle(z);
        const aligned = !this.preview && !z.pullback && z.quality !== 'invalid' && z.trendAligned;
        ctx.font = '600 11px ' + FONT;
        const width = Math.ceil(Math.max(ctx.measureText(title).width,
          aligned ? ctx.measureText(trendLabel(z)).width : 0)) + 14;
        const height = aligned ? 33 : 19;
        const bx = clamp(px - width / 2, left + 2, right - width - 2);
        for (const lift of [10, 32, 54]) {
          for (const side of [z.side, -z.side]) {
            const by = side > 0 ? py - lift - height : py + lift;
            if (by < top + 1 || by + height > bottom - 1) continue;
            if (placed.some(b => bx < b.x + b.w + 2 && bx + width + 2 > b.x &&
                by < b.y + b.h + 2 && by + height + 2 > b.y)) continue;
            const box = { x: bx, y: by, w: width, h: height };
            z.labelBox = box;
            placed.push(box);
            ctx.strokeStyle = style.edge;
            ctx.lineWidth = 1;
            segment(ctx, px, py, px, side > 0 ? by + height : by);
            badge(ctx, bx, by, width, height, z.pullback ? style.edge : style.tint);
            ctx.fillStyle = z.pullback ? '#FFFFFF' : style.edge;
            ctx.fillText(title, bx + width / 2, by + 9.5);
            if (aligned) {
              ctx.font = '10px ' + FONT;
              ctx.fillText(trendLabel(z), bx + width / 2, by + 24);
            }
            break;
          }
          if (z.labelBox) break;
        }
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fillStyle = style.edge;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
      return placed;
    }

    drawPositionLines(occupied,levels) {
      const {ctx} = this;
      const {left,right,top,bottom,y,positionPoints} = this.layout;
      this.layout.positionBoxes = [];
      if (right-left < 115 || bottom-top < 21) return;
      ctx.save();
      ctx.font = '600 11px ' + FONT;
      ctx.textAlign = 'center';
      // 价签集中在左侧，右侧留给最新蜡烛。高度有限时优先保留选中仓位的三个价签。
      const gap = 21, room = Math.floor((bottom-top)/gap);
      const labels = levels.slice(0,room).sort((a,b)=>b.value-a.value);
      let next = top+10, width = 0;
      for (const line of labels) {
        line.py = y(line.value);
        const arrow = line.py < top ? '↑ ' : line.py > bottom ? '↓ ' : '';
        line.title = arrow + line.name + ' ' + line.value.toFixed(3);
        width = Math.max(width,Math.ceil(ctx.measureText(line.title).width)+12);
        line.cy = Math.max(next,line.py);
        next = line.cy+gap;
      }
      next = bottom-10;
      for (let i=labels.length-1;i>=0;i--) {
        labels[i].cy = Math.min(next,labels[i].cy);
        next = labels[i].cy-gap;
      }
      const overlaps = x => positionPoints.reduce((n,p)=>n+
        (p.x>=x-6 && p.x<=x+width+6 && labels.some(l=>Math.abs(l.cy-p.y)<15) ? (p.active?100:1) : 0),0);
      const other = Math.max(left,right-width-14);
      const x = overlaps(left)>overlaps(other) ? other : left;
      for (const line of levels) {
        const py = y(line.value);
        if (py<top || py>bottom) continue;
        ctx.strokeStyle = line.color;
        ctx.lineWidth = 1;
        ctx.setLineDash(line.secondary ? [2,5] : [5,4]);
        segment(ctx,left,py,right-1,py);
        ctx.setLineDash([]);
        if (line.cy != null && line.cy!==py) {
          if (x===left) segment(ctx,x+width,line.cy,x+width+12,py);
          else segment(ctx,x,line.cy,x-12,py);
        }
      }
      for (const {cy,color,title} of labels) {
        this.layout.positionBoxes.push({x,cy,w:width});
        occupied.push({x,y:cy-9,w:width,h:18});
        badge(ctx,x,cy-9,width,18,color,4);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(title,x+width/2,cy);
      }
      for (const p of positionPoints) occupied.push({x:p.x-6,y:p.y-6,w:12,h:12});
      ctx.restore();
    }

    drawUs30Overlay(bars) {
      const ov = this.us30Overlay;
      if (!ov || !bars.length) return;
      const { ctx } = this;
      const { left, right, top, bottom, x, y, step } = this.layout;
      ctx.save();
      // 1. U1 美盘 09:30–09:50 ET 开盘箱体阴影与延伸突破轨
      if (ov.box && Number.isFinite(ov.box.high) && Number.isFinite(ov.box.low)) {
        const bx = ov.box;
        const iStart = bars.findIndex(b => b.t + this.periodSeconds > bx.start);
        const iEnd = bars.findLastIndex(b => b.t < bx.end);
        if (iStart >= 0 && bars[iStart].t < bx.end + 8 * 3600) {
          const x1 = Math.max(left, x(iStart) - step * 0.45);
          const x2 = iEnd >= iStart ? Math.min(right, x(iEnd) + step * 0.45) : Math.min(right, x1 + step * 3);
          const yTop = y(bx.high), yBot = y(bx.low);
          if (iEnd >= iStart) {
            ctx.fillStyle = 'rgba(59, 130, 246, 0.10)';
            ctx.fillRect(x1, yTop, Math.max(4, x2 - x1), Math.max(2, yBot - yTop));
            ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
            ctx.lineWidth = 1;
            ctx.strokeRect(x1, yTop, Math.max(4, x2 - x1), Math.max(2, yBot - yTop));
          }
          // 延伸突破参考虚线
          ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          segment(ctx, x1, yTop, right, yTop);
          segment(ctx, x1, yBot, right, yBot);
          ctx.setLineDash([]);
        }
      }
      // 2. EMA50 / EMA200 均线曲线
      if (Array.isArray(ov.emaLines)) {
        for (const em of ov.emaLines) {
          if (!em?.byT) continue;
          ctx.strokeStyle = em.color || '#D97706';
          ctx.lineWidth = em.width || 1.4;
          ctx.setLineDash(em.dashed ? [5, 3] : []);
          let started = false;
          ctx.beginPath();
          for (let i = 0; i < bars.length; i++) {
            const val = em.byT.get(bars[i].t);
            if (!Number.isFinite(val)) { started = false; continue; }
            const px = x(i), py = y(val);
            if (!started) { ctx.moveTo(px, py); started = true; }
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    drawGuideLines(occupied,levels = this.guideLines) {
      const { ctx } = this;
      const { left, right, top, bottom, y, slotX, length, step } = this.layout;
      if (right - left < 105 || bottom - top < 62) return;
      ctx.save();
      ctx.font = '600 11px ' + FONT;
      ctx.textAlign = 'center';
      const height = 18;
      // 让开最右侧蜡烛及当前价，避免行情变化时通过缩窄横轴为价签腾位置。
      const lastBodyLeft = slotX(length - 1) - Math.min(10, step * .34) - 6;
      occupied.push({ x: left, y: y(this.bars.at(-1).c) - 4, w: right - left, h: 8 });
      for (const { name, value, color } of levels) {
        const rawY = y(value);
        const visible = rawY >= top && rawY <= bottom;
        const valText = this.decimals === 1 ? value.toFixed(1) : value.toFixed(3);
        const title = (visible ? '' : rawY < top ? '↑ ' : '↓ ') + name + ' ' + valText;
        const width = Math.ceil(ctx.measureText(title).width) + 12;
        const x = Math.max(left + 2, Math.min(right - width - 5, lastBodyLeft - width));
        const desired = clamp(rawY, top + 10, bottom - 10);
        let cy = desired;
        const free = v => v >= top + 10 && v <= bottom - 10 && !occupied.some(b =>
          x < b.x + b.w + 2 && x + width + 2 > b.x && v - 10 < b.y + b.h && v + 10 > b.y);
        for (let shift = 19; !free(cy) && shift <= bottom - top; shift += 19) {
          cy = free(desired - shift) ? desired - shift : desired + shift;
        }
        if (!free(cy)) continue;
        if (visible) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 1;
          ctx.setLineDash([5, 4]);
          segment(ctx, left, rawY, right - 1, rawY);
          ctx.setLineDash([]);
          if (cy !== rawY) segment(ctx, x + width + 5, rawY, x + width, cy);
        }
        occupied.push({ x, y: cy - height / 2, w: width, h: height });
        badge(ctx, x, cy - height / 2, width, height, color, 4);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(title, x + width / 2, cy);
      }
      ctx.restore();
    }

    drawChannel(bars) {
      const { ctx } = this;
      const { x, y } = this.layout;
      const follows = i => this.periodSeconds === 300 || bars[i].t - bars[i - 1].t === this.periodSeconds;
      const valid = this.higher ? hasChannel : b => Number.isFinite(b.upper) && Number.isFinite(b.lower);
      let first = 0;
      while (first < bars.length) {
        if (!valid(bars[first])) { first++; continue; }
        let end = first + 1;
        while (end < bars.length && valid(bars[end]) && follows(end)) end++;
        ctx.beginPath();
        ctx.moveTo(x(first), y(bars[first].upper));
        for (let i = first + 1; i < end; i++) ctx.lineTo(x(i), y(bars[i].upper));
        for (let i = end - 1; i >= first; i--) ctx.lineTo(x(i), y(bars[i].lower));
        ctx.closePath();
        ctx.fillStyle = this.higher ? 'rgba(101, 133, 165, 0.075)' :
          this.preview ? 'rgba(106, 122, 137, 0.035)' : 'rgba(227, 179, 68, 0.075)';
        ctx.fill();
        first = end;
      }
      ctx.lineWidth = 1.2;
      for (const key of ['upper', 'lower', 'mid']) {
        ctx.strokeStyle = this.higher ? HIGHER_RAILS[key] :
          this.preview ? PREVIEW_RAILS[key] : (key === 'mid' ? '#C5A14F' : '#D8B66F');
        ctx.setLineDash(key === 'mid' ? [5, 5] : []);
        ctx.beginPath();
        let active = false;
        bars.forEach((bar, i) => {
          if (!Number.isFinite(bar[key]) || (this.higher && !valid(bar))) { active = false; return; }
          if (active && follows(i)) ctx.lineTo(x(i), y(bar[key]));
          else {
            ctx.moveTo(x(i), y(bar[key]));
            const next = bars[i+1];
            if (this.higher && (!next || !valid(next) || !follows(i+1) || !Number.isFinite(next[key]))) {
              ctx.fillStyle = ctx.strokeStyle;
              ctx.fillRect(x(i)-1.5, y(bar[key])-1, 3, 2);
            }
          }
          active = true;
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    drawAlerts(bars) {
      const { ctx } = this;
      const { x, y } = this.layout;
      const byTime = new Map();
      for (const a of this.alerts) {
        if (a.state && a.state !== 'pending') continue;
        if ((a.kind !== '30m' && a.kind !== 'focus') || Math.abs(a.side) !== 1) continue;
        const time = Math.floor(a.t / 300) * 300;
        if (a.kind === 'focus' || !byTime.has(time)) byTime.set(time, a);
      }
      let last = Infinity;
      for (let i = bars.length - 1; i >= 0; i--) {
        const a = byTime.get(bars[i].t);
        const px = x(i);
        if (!a || last - px < 15) continue;
        const up = a.side > 0;
        const tip = y(up ? bars[i].l : bars[i].h) + (up ? 4 : -4);
        const base = tip + (up ? 8 : -8);
        ctx.beginPath();
        ctx.moveTo(px, tip);
        ctx.lineTo(px - 5, base);
        ctx.lineTo(px + 5, base);
        ctx.closePath();
        ctx.fillStyle = PENDING;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.3;
        ctx.fill();
        ctx.stroke();
        last = px;
      }
    }

    drawCrosshair(bars) {
      const { ctx, hover, width } = this;
      const { left, right, top, bottom, length, step, min, max, x, y, zones, startTime } = this.layout;
      if (hover.x < 0 || hover.x > right || hover.y < top || hover.y > bottom) return;
      const markers = this.layout.markers;
      const labelled = markers.findLast(z => {
        const b = z.labelBox;
        if (b && hover.x >= b.x && hover.x <= b.x + b.w && hover.y >= b.y && hover.y <= b.y + b.h) return true;
        return z.period && Math.abs(hover.x - this.layout.slotX(z.pointSlot ?? z.confirmSlot)) <= 5 &&
          Math.abs(hover.y - y(z.close)) <= 6;
      });
      const slot = labelled?.confirmSlot ?? clamp(Math.floor((hover.x - left) / step), 0, length - 1);
      const time = startTime + slot * this.periodSeconds;
      const index = (this.periodSeconds === 60 && !this.compressed) ? indexAtOrAfter(bars, time) : slot;
      const b = bars[index];
      if (!b || (this.periodSeconds === 60 && !this.compressed && b.t !== time)) return;
      const px = labelled?.pointSlot != null ? this.layout.slotX(labelled.pointSlot) : x(index);
      const value = max - (hover.y - top - 14) / (bottom - top - 28) * (max - min);
      ctx.strokeStyle = '#74838F';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      segment(ctx, px, top, px, bottom);
      segment(ctx, 0, hover.y, right, hover.y);
      ctx.setLineDash([]);
      const py = clamp(hover.y, 10, bottom - 10);
      badge(ctx, right, py - 10, width - right - 1, 20, ink);
      const tx = clamp(px, 44, Math.max(44, right - 44));
      badge(ctx, tx - 44, bottom + 2, 88, 23, ink);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.fillText(this.fmtPrice(value), (right + width) / 2, py);
      ctx.fillText(clock(labelled?.period ? labelled.time : b.t), tx, bottom + 14);
      if (bottom - top < 115 || right < 138) return;
      const zone = labelled || markers.findLast(z => z.confirmSlot === slot) || zones.findLast(z => b.t >= z.start && b.t < z.end &&
        hover.y >= y(z.high) && hover.y <= y(z.low));
      const tipWidth = this.higher ? Math.min(216, right - 12) : zone ? Math.min(zone.period ? 221 : 164, right - 12) : (this.decimals === 1 ? 156 : 128);
      const bx = px < right / 2 ? right - tipWidth - 7 : 7;
      let rows;
      if (this.us30Overlay) {
        rows = [
          ['北京时间', clock(b.t)],
          ['开盘', this.fmtPrice(b.o)],
          ['最高', this.fmtPrice(b.h)],
          ['最低', this.fmtPrice(b.l)],
          [b.forming ? '最新价' : '收盘', this.fmtPrice(b.c)]
        ];
        if (Array.isArray(this.us30Overlay.emaLines)) {
          for (const em of this.us30Overlay.emaLines) {
            const v = em.byT?.get(b.t);
            if (Number.isFinite(v)) rows.push([em.label, this.fmtPrice(v)]);
          }
        }
      } else if (this.higher) {
        const channel = this.showBands && hasChannel(b);
        const compact = (zone || channel) && bottom - top < 220;
        const range = (a,c) => a.toFixed(3)+' / '+c.toFixed(3);
        rows = [['北京时间', clock(b.t)], ['状态', b.forming ? '形成中' : '已收盘']];
        if (compact) rows.push([b.forming?'开盘 / 现价':'开盘 / 收盘',range(b.o,b.c)], ['最高 / 最低',range(b.h,b.l)]);
        else rows.push(['开盘', b.o.toFixed(3)], ['最高', b.h.toFixed(3)], ['最低', b.l.toFixed(3)],
          [b.forming ? '最新价' : '收盘', b.c.toFixed(3)]);
        if (this.showMA && hasMA(b)) rows.push(['MA20', b.ma20.toFixed(3)]);
        if (channel) {
          rows.push(['上轨 / 下轨',range(b.upper,b.lower)]);
          if (Number.isFinite(b.mid)) rows.push(['通道中线',b.mid.toFixed(3)]);
        }
        if (zone) {
          rows.push([higherName(zone.period)+this.zoneTitle(zone),clock(zone.time)],['第六根收盘',zone.close.toFixed(3)]);
          if (compact) rows.push(['五根高低',range(zone.high,zone.low)]);
          else rows.push(['五根最高',zone.high.toFixed(3)],['五根最低',zone.low.toFixed(3)]);
        }
      } else if (!zone) {
        rows = [['开盘', price(b.o)], ['最高', price(b.h)], ['最低', price(b.l)], ['收盘', price(b.c)]];
      } else if (zone.period) {
        const state = {watch: '观察中', confirmed: '已收回确认', invalid: '已失效'};
        const direction = zone.side > 0 ? LONG.direction : SHORT.direction;
        rows = [
          [zone.period / 60 + ' 分钟' + direction, clock(zone.breakoutTime ?? zone.time)],
          ['第六根收盘', (zone.breakoutPrice ?? zone.close).toFixed(3)],
          ['五根最高', zone.high.toFixed(3)], ['五根最低', zone.low.toFixed(3)],
          ['状态', state[zone.quality]]
        ];
        if (zone.confirmedAt) {
          rows.push(['确认时间', clock(zone.confirmedAt)]);
          if (Number.isFinite(zone.confirmPrice)) rows.push(['确认价', zone.confirmPrice.toFixed(3)]);
        }
        if (zone.invalidAt) rows.push(['失效时间', eventClock(zone.invalidAt)]);
        if (zone.trendAligned) rows.push(['走势', trendLabel(zone)]);
        if (zone.macro) rows.push(['突破时 30分 / 1时',zone.macro]);
        if (zone.reason) rows.push(['原因', zone.reason]);
      } else {
        rows = [
          [this.zoneTitle(zone), clock(zone.time).slice(6)],
          ['收盘价', zone.close.toFixed(3)],
          ['五根最高', zone.high.toFixed(3)], ['五根最低', zone.low.toFixed(3)]
        ];
        if (!this.preview && zone.trendAligned) rows.push(['走势', '30分钟顺势']);
      }
      const rowHeight = Math.min(22, (bottom - top - 20) / rows.length);
      badge(ctx, bx, top + 6, tipWidth, 13 + rows.length * rowHeight, 'rgba(30, 44, 56, 0.94)', 7);
      ctx.font = (rowHeight < 16 ? '10px ' : '12px ') + FONT;
      for (const [i, [title, detail]] of rows.entries()) {
        ctx.fillStyle = '#C6D1DA';
        ctx.textAlign = 'left';
        const lineY = top + 12 + (i + .5) * rowHeight;
        ctx.fillText(title, bx + 9, lineY);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'right';
        ctx.fillText(detail, bx + tipWidth - 9, lineY, Math.max(20, tipWidth - 25 - ctx.measureText(title).width));
      }
    }
  };
})();
