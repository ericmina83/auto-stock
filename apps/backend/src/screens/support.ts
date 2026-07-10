import { DailyOhlcv, SupportLevel, SupportMethod } from '@auto-stock/shared';

/**
 * Tunables for the support detector. All have sensible defaults; callers only
 * override what they care about.
 */
export interface SupportOptions {
  /** Bars on each side used to confirm a swing/pivot low. Larger = fewer, more significant pivots. */
  pivotWindow: number;
  /** Candidate prices within this percent of each other are merged into one level. */
  clusterTolerancePct: number;
  /** Current price within this percent above the nearest level counts as "at support". */
  atSupportPct: number;
  /** Moving-average lengths treated as dynamic support. */
  maPeriods: number[];
  /** Number of price buckets used for the volume profile. */
  volumeBins: number;
}

export const DEFAULT_SUPPORT_OPTIONS: SupportOptions = {
  pivotWindow: 5,
  clusterTolerancePct: 1.5,
  atSupportPct: 3,
  maPeriods: [20, 60, 120, 240],
  volumeBins: 24,
};

/** A single price nominated as support by one method, before clustering. */
interface RawLevel {
  price: number;
  weight: number;
  method: SupportMethod;
}

/** Simple moving average of the last `period` closes, or null if not enough bars. */
function sma(bars: DailyOhlcv[], period: number): number | null {
  if (bars.length < period) return null;
  const slice = bars.slice(bars.length - period);
  const sum = slice.reduce((acc, bar) => acc + bar.close, 0);
  return sum / period;
}

/**
 * Swing lows: a bar whose low is the minimum within `window` bars on each side.
 * More recent pivots are weighted higher because old support matters less.
 */
function pivotLows(bars: DailyOhlcv[], window: number): RawLevel[] {
  const levels: RawLevel[] = [];
  const lastIndex = bars.length - 1;
  for (let i = window; i <= lastIndex - window; i++) {
    const low = bars[i].low;
    let isPivot = true;
    for (let j = i - window; j <= i + window; j++) {
      if (bars[j].low < low) {
        isPivot = false;
        break;
      }
    }
    if (isPivot) {
      // recency in [0, 1]; a pivot at the very start contributes ~1, the newest ~2.
      const recency = i / lastIndex;
      levels.push({ price: low, weight: 1 + recency, method: 'pivot' });
    }
  }
  return levels;
}

/**
 * Volume profile: bucket the price range and sum traded volume per bucket. Buckets
 * whose volume is above the average bucket carry weight proportional to their share,
 * so heavily-traded price shelves become support.
 */
function volumeNodes(bars: DailyOhlcv[], bins: number): RawLevel[] {
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const max = Math.max(...highs);
  const min = Math.min(...lows);
  if (!(max > min)) return [];

  const binSize = (max - min) / bins;
  const volumes = new Array<number>(bins).fill(0);
  let totalVolume = 0;
  for (const bar of bars) {
    const typical = (bar.high + bar.low + bar.close) / 3;
    // clamp so a typical price exactly at `max` lands in the last bin, not out of range.
    const idx = Math.min(bins - 1, Math.floor((typical - min) / binSize));
    volumes[idx] += bar.volume;
    totalVolume += bar.volume;
  }
  if (totalVolume <= 0) return [];

  const avgBinVolume = totalVolume / bins;
  const levels: RawLevel[] = [];
  for (let i = 0; i < bins; i++) {
    if (volumes[i] <= avgBinVolume) continue;
    const price = min + (i + 0.5) * binSize;
    // a bin with 20% of all volume => share 0.2 => weight 1.0
    const weight = (volumes[i] / totalVolume) * 5;
    levels.push({ price, weight, method: 'volume' });
  }
  return levels;
}

/** Longer moving averages are stronger support than shorter ones. */
function maLevels(bars: DailyOhlcv[], periods: number[]): RawLevel[] {
  const levels: RawLevel[] = [];
  for (const period of periods) {
    const value = sma(bars, period);
    if (value === null) continue;
    levels.push({ price: value, weight: 0.6 + period / 200, method: 'ma' });
  }
  return levels;
}

/**
 * Merge nearby raw levels into clustered support levels. A cluster that several
 * different methods agree on gets a confluence bonus, which is the whole point of
 * "multi-method scoring": one signal is noise, three signals stacked is a floor.
 */
function clusterLevels(
  raw: RawLevel[],
  tolerancePct: number,
): { price: number; score: number; methods: SupportMethod[] }[] {
  const sorted = [...raw].sort((a, b) => a.price - b.price);
  const clusters: {
    price: number;
    score: number;
    methods: SupportMethod[];
    weightSum: number;
    weightedPrice: number;
  }[] = [];

  for (const level of sorted) {
    const last = clusters[clusters.length - 1];
    const withinTolerance =
      last &&
      Math.abs(level.price - last.price) / last.price <= tolerancePct / 100;
    if (withinTolerance) {
      last.weightSum += level.weight;
      last.weightedPrice += level.price * level.weight;
      last.price = last.weightedPrice / last.weightSum;
      if (!last.methods.includes(level.method)) last.methods.push(level.method);
    } else {
      clusters.push({
        price: level.price,
        weightSum: level.weight,
        weightedPrice: level.price * level.weight,
        methods: [level.method],
        score: 0,
      });
    }
  }

  return clusters.map((c) => ({
    price: c.price,
    methods: c.methods,
    // confluence bonus: +50% score for each method beyond the first.
    score: c.weightSum * (1 + 0.5 * (c.methods.length - 1)),
  }));
}

export interface SupportResult {
  currentPrice: number;
  date: string;
  levels: SupportLevel[];
  nearestSupport: SupportLevel | null;
  atSupport: boolean;
}

/**
 * Locate support levels below the current price by combining swing lows, moving
 * averages and the volume profile, then scoring price zones where they agree.
 * Returns null when there aren't enough bars to say anything meaningful.
 */
export function analyzeSupport(
  bars: DailyOhlcv[],
  options: Partial<SupportOptions> = {},
): SupportResult | null {
  const opts = { ...DEFAULT_SUPPORT_OPTIONS, ...options };
  // need at least enough bars for a couple of pivots to exist.
  if (bars.length < opts.pivotWindow * 2 + 2) return null;

  const ordered = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const latest = ordered[ordered.length - 1];
  const currentPrice = latest.close;
  if (!(currentPrice > 0)) return null;

  const raw = [
    ...pivotLows(ordered, opts.pivotWindow),
    ...maLevels(ordered, opts.maPeriods),
    ...volumeNodes(ordered, opts.volumeBins),
  ];

  const clustered = clusterLevels(raw, opts.clusterTolerancePct)
    // support lives at or below the current price; anything meaningfully above is resistance.
    .filter((c) => c.price <= currentPrice * 1.002);

  if (clustered.length === 0) {
    return {
      currentPrice,
      date: latest.date,
      levels: [],
      nearestSupport: null,
      atSupport: false,
    };
  }

  const maxScore = Math.max(...clustered.map((c) => c.score));
  const levels: SupportLevel[] = clustered
    .map((c) => ({
      price: Math.round(c.price * 100) / 100,
      strength: Math.round((c.score / maxScore) * 100),
      methods: c.methods,
      distancePct:
        Math.round(((currentPrice - c.price) / currentPrice) * 10000) / 100,
    }))
    // nearest support first (highest price at or below current).
    .sort((a, b) => b.price - a.price);

  const nearestSupport = levels[0] ?? null;
  const atSupport =
    nearestSupport !== null && nearestSupport.distancePct <= opts.atSupportPct;

  return { currentPrice, date: latest.date, levels, nearestSupport, atSupport };
}
