import { DailyOhlcv } from '@auto-stock/shared';
import {
  computeRsi,
  closeStrengthPct,
  isVolumeSpike,
  isVolumeContracting,
  isRsiRecoveringFromOversold,
  stochasticK,
  isKdGoldenCross,
  sma,
  classifyTrend,
  classifyLongTermTrend,
  emaSeries,
  macdHistogram,
  volumeRatio,
  dayOverDayPct,
  hasThreeMonthRevenueGrowthAbove20,
  computeAddLevels,
  simulateAveraging,
  percentileRank,
  percentile,
  findAsOf,
  mean,
  sumSquaredError,
} from './backtest-pe-percentile';
import { RevenueHistoryPoint } from '../src/market-data/revenue-history.repository';

/** Builds a run of daily bars from just closes, deriving a small, consistent
 * high/low band and flat volume unless overridden — enough for most indicator tests
 * that only care about closes. */
function makeBars(
  closes: number[],
  opts: { volumes?: number[]; startDate?: string } = {},
): DailyOhlcv[] {
  const start = opts.startDate
    ? new Date(opts.startDate)
    : new Date('2025-01-01');
  return closes.map((close, i) => {
    const date = new Date(start);
    date.setDate(date.getDate() + i);
    return {
      date: date.toISOString().slice(0, 10),
      open: close,
      high: close + 1,
      low: close - 1,
      close,
      volume: opts.volumes ? opts.volumes[i] : 1000,
    };
  });
}

/** A long monotonic run (for classifyTrend/classifyLongTermTrend/MACD warmup, which
 * need 120-240+ days of history). */
function makeMonotonicBars(
  length: number,
  start: number,
  dailyChange: number,
): DailyOhlcv[] {
  const closes = Array.from({ length }, (_, i) => start + i * dailyChange);
  return makeBars(closes);
}

describe('sma', () => {
  it('averages the last `period` closes ending at endIndex', () => {
    const bars = makeBars([10, 20, 30, 40, 50]);
    expect(sma(bars, 4, 5)).toBe(30);
    expect(sma(bars, 2, 3)).toBe(20); // (10+20+30)/3
  });

  it('returns null when there is not enough history', () => {
    const bars = makeBars([10, 20, 30]);
    expect(sma(bars, 2, 5)).toBeNull();
  });

  it('handles period=1 as just the close itself', () => {
    const bars = makeBars([10, 20, 30]);
    expect(sma(bars, 1, 1)).toBe(20);
  });
});

describe('classifyTrend', () => {
  it('classifies a long, steady uptrend as bull', () => {
    const bars = makeMonotonicBars(150, 100, 1);
    expect(classifyTrend(bars, bars.length - 1)).toBe('bull');
  });

  it('classifies a long, steady downtrend as bear', () => {
    const bars = makeMonotonicBars(150, 300, -1);
    expect(classifyTrend(bars, bars.length - 1)).toBe('bear');
  });

  it('classifies a flat series as consolidation', () => {
    const bars = makeMonotonicBars(150, 100, 0);
    expect(classifyTrend(bars, bars.length - 1)).toBe('consolidation');
  });

  it('returns null without enough history for the longest MA', () => {
    const bars = makeMonotonicBars(50, 100, 1);
    expect(classifyTrend(bars, bars.length - 1)).toBeNull();
  });
});

describe('classifyLongTermTrend', () => {
  it('classifies a long, steady uptrend as bull', () => {
    const bars = makeMonotonicBars(280, 100, 1);
    expect(classifyLongTermTrend(bars, bars.length - 1)).toBe('bull');
  });

  it('classifies a long, steady downtrend as bear', () => {
    const bars = makeMonotonicBars(280, 500, -1);
    expect(classifyLongTermTrend(bars, bars.length - 1)).toBe('bear');
  });

  it('returns null without enough history for the 240-day MA', () => {
    const bars = makeMonotonicBars(200, 100, 1);
    expect(classifyLongTermTrend(bars, bars.length - 1)).toBeNull();
  });

  it('requires the slope to clear the minimum steepness, not just be positive', () => {
    // A barely-creeping series (well under LONG_TERM_MIN_SLOPE_PCT = 3%) with
    // otherwise bullish MA ordering should NOT read as bull.
    const bars = makeMonotonicBars(280, 1000, 0.01);
    expect(classifyLongTermTrend(bars, bars.length - 1)).not.toBe('bull');
  });
});

describe('computeRsi', () => {
  it('is 100 for a monotonic all-gains run (avgLoss = 0)', () => {
    const bars = makeBars(Array.from({ length: 15 }, (_, i) => 100 + i));
    expect(computeRsi(bars, 14, 14)).toBe(100);
  });

  it('is 0 for a monotonic all-losses run', () => {
    const bars = makeBars(Array.from({ length: 15 }, (_, i) => 114 - i));
    expect(computeRsi(bars, 14, 14)).toBe(0);
  });

  it('matches hand-computed RSI for a mixed gain/loss run', () => {
    // changes: +2, -1, +2, -1 over 4 days -> avgGain=1, avgLoss=0.5, RS=2,
    // RSI = 100 - 100/(1+2) = 66.67
    const bars = makeBars([100, 102, 101, 103, 102]);
    expect(computeRsi(bars, 4, 4)).toBeCloseTo(66.67, 1);
  });

  it('returns null without enough history', () => {
    const bars = makeBars([100, 101, 102]);
    expect(computeRsi(bars, 2, 14)).toBeNull();
  });
});

describe('stochasticK', () => {
  it('matches hand-computed %K over a known high/low range', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 105,
        low: 95,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 108,
        low: 98,
        close: 102,
        volume: 1,
      },
      {
        date: '2025-01-03',
        open: 102,
        high: 110,
        low: 100,
        close: 105,
        volume: 1,
      },
      {
        date: '2025-01-04',
        open: 105,
        high: 107,
        low: 90,
        close: 95,
        volume: 1,
      },
      {
        date: '2025-01-05',
        open: 95,
        high: 106,
        low: 95,
        close: 104,
        volume: 1,
      },
    ];
    // lowestLow=90, highestHigh=110, range=20, close=104 -> (104-90)/20*100=70
    expect(stochasticK(bars, 4, 5)).toBeCloseTo(70, 5);
  });

  it('returns null on a zero-range window', () => {
    const bars = makeBars([100, 100, 100]).map((b) => ({
      ...b,
      high: 100,
      low: 100,
    }));
    expect(stochasticK(bars, 2, 3)).toBeNull();
  });

  it('returns null without enough history', () => {
    const bars = makeBars([100, 101]);
    expect(stochasticK(bars, 1, 9)).toBeNull();
  });
});

describe('closeStrengthPct', () => {
  it('is 0.5 when the close sits exactly mid-range', () => {
    expect(
      closeStrengthPct({
        date: 'x',
        open: 0,
        high: 110,
        low: 100,
        close: 105,
        volume: 0,
      }),
    ).toBeCloseTo(0.5, 10);
  });

  it('is 1 when the close is at the day high, 0 at the day low', () => {
    expect(
      closeStrengthPct({
        date: 'x',
        open: 0,
        high: 110,
        low: 100,
        close: 110,
        volume: 0,
      }),
    ).toBe(1);
    expect(
      closeStrengthPct({
        date: 'x',
        open: 0,
        high: 110,
        low: 100,
        close: 100,
        volume: 0,
      }),
    ).toBe(0);
  });

  it('is null on a zero-range (limit-locked) day', () => {
    expect(
      closeStrengthPct({
        date: 'x',
        open: 0,
        high: 100,
        low: 100,
        close: 100,
        volume: 0,
      }),
    ).toBeNull();
  });
});

describe('volumeRatio / isVolumeSpike / isVolumeContracting', () => {
  it('computes today vs. the trailing 20-day average', () => {
    const volumes = [...Array.from({ length: 20 }, () => 1000), 2500];
    const bars = makeBars(
      Array.from({ length: 21 }, () => 100),
      { volumes },
    );
    expect(volumeRatio(bars, 20)).toBeCloseTo(2.5, 5);
    expect(isVolumeSpike(bars, 20)).toBe(true); // >= 1.5x
  });

  it('flags contraction when recent volume is well below the prior window', () => {
    // prior 10 days at 1000, most recent 5 days at 500 (0.5x < 0.7x threshold)
    const volumes = [
      ...Array.from({ length: 10 }, () => 1000),
      ...Array.from({ length: 5 }, () => 500),
    ];
    const bars = makeBars(
      Array.from({ length: 15 }, () => 100),
      { volumes },
    );
    expect(isVolumeContracting(bars, 14)).toBe(true);
  });

  it('does not flag contraction when recent volume is close to the prior window', () => {
    const volumes = [
      ...Array.from({ length: 10 }, () => 1000),
      ...Array.from({ length: 5 }, () => 950),
    ];
    const bars = makeBars(
      Array.from({ length: 15 }, () => 100),
      { volumes },
    );
    expect(isVolumeContracting(bars, 14)).toBe(false);
  });

  it('returns null without enough history', () => {
    const bars = makeBars(Array.from({ length: 5 }, () => 100));
    expect(volumeRatio(bars, 4)).toBeNull();
    expect(isVolumeContracting(bars, 4)).toBeNull();
  });
});

describe('isRsiRecoveringFromOversold', () => {
  it('is true after a dip below 30 followed by a recovery', () => {
    // Sharp drop (drives RSI well below 30), then a bounce.
    const drop = Array.from({ length: 20 }, (_, i) => 200 - i * 8); // steep fall
    const bounce = [drop[drop.length - 1] + 5, drop[drop.length - 1] + 10];
    const bars = makeBars([...drop, ...bounce]);
    expect(isRsiRecoveringFromOversold(bars, bars.length - 1)).toBe(true);
  });

  it('is false for a steady uptrend that never gets oversold', () => {
    const bars = makeMonotonicBars(30, 100, 2);
    expect(isRsiRecoveringFromOversold(bars, bars.length - 1)).toBe(false);
  });
});

describe('isKdGoldenCross', () => {
  it('detects a cross from oversold when %K turns up through %D', () => {
    // Falling into a trough then bouncing hard should produce a golden cross
    // somewhere in the recovery leg.
    const fall = Array.from({ length: 15 }, (_, i) => 150 - i * 5);
    const rise = Array.from(
      { length: 10 },
      (_, i) => fall[fall.length - 1] + i * 6,
    );
    const bars = makeBars([...fall, ...rise]);
    const crosses = bars.map((_, i) => isKdGoldenCross(bars, i));
    expect(crosses.some((c) => c === true)).toBe(true);
  });

  it('does not cross on a flat series', () => {
    const bars = makeMonotonicBars(30, 100, 0);
    expect(isKdGoldenCross(bars, bars.length - 1)).toBe(false);
  });
});

describe('emaSeries', () => {
  it('seeds with a simple average, then smooths forward with the standard multiplier', () => {
    // period=2: k = 2/3. Seed at index1 = avg(10,20) = 15.
    // index2 = 30*(2/3) + 15*(1/3) = 20 + 5 = 25.
    const series = emaSeries([10, 20, 30], 2);
    expect(series[0]).toBeNull();
    expect(series[1]).toBeCloseTo(15, 10);
    expect(series[2]).toBeCloseTo(25, 10);
  });

  it('is all null when there are fewer values than the period', () => {
    const series = emaSeries([10, 20], 5);
    expect(series).toEqual([null, null]);
  });
});

describe('macdHistogram', () => {
  // A *perfectly linear* (constant-slope) trend is the wrong fixture for this: the
  // MACD line converges to a constant on constant velocity, so the histogram (which
  // measures acceleration/deceleration of momentum, not the trend's raw direction)
  // correctly converges to ~0 there — confirmed by hand-deriving the EMA math, not a
  // bug. An *accelerating* trend is what should show a real, growing histogram.
  it('is positive on an accelerating uptrend', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 100 + i + 0.3 * i * i);
    const bars = makeBars(closes);
    const histogram = macdHistogram(bars, bars.length - 1);
    expect(histogram).not.toBeNull();
    expect(histogram as number).toBeGreaterThan(0);
  });

  it('is negative on an accelerating downtrend', () => {
    const closes = Array.from({ length: 60 }, (_, i) => 2000 - i - 0.3 * i * i);
    const bars = makeBars(closes);
    const histogram = macdHistogram(bars, bars.length - 1);
    expect(histogram).not.toBeNull();
    expect(histogram as number).toBeLessThan(0);
  });

  it('returns null without enough history for the slow EMA + signal warmup', () => {
    const bars = makeMonotonicBars(20, 100, 1);
    expect(macdHistogram(bars, bars.length - 1)).toBeNull();
  });
});

describe('dayOverDayPct', () => {
  it('is positive on an up day, negative on a down day', () => {
    expect(dayOverDayPct({ today: 110, yesterday: 100 })).toBeCloseTo(10, 10);
    expect(dayOverDayPct({ today: 90, yesterday: 100 })).toBeCloseTo(-10, 10);
  });

  it('is null when yesterday is zero or input is null', () => {
    expect(dayOverDayPct({ today: 10, yesterday: 0 })).toBeNull();
    expect(dayOverDayPct(null)).toBeNull();
  });
});

describe('hasThreeMonthRevenueGrowthAbove20', () => {
  function point(date: string, yoy: number | null): RevenueHistoryPoint {
    return {
      date,
      monthlyRevenue: 1_000_000,
      yoyGrowthPct: yoy,
      cumulativeYoyGrowthPct: yoy,
    };
  }

  it('is true when the three most recent months all clear the threshold', () => {
    const history = [
      point('2025-01-01', 25),
      point('2025-02-01', 30),
      point('2025-03-01', 22),
    ];
    expect(hasThreeMonthRevenueGrowthAbove20(history, '2025-03-15')).toBe(true);
  });

  it('is false when any of the three most recent months misses', () => {
    const history = [
      point('2025-01-01', 25),
      point('2025-02-01', 15),
      point('2025-03-01', 22),
    ];
    expect(hasThreeMonthRevenueGrowthAbove20(history, '2025-03-15')).toBe(
      false,
    );
  });

  it('only considers months at or before asOf (no look-ahead)', () => {
    const history = [
      point('2025-01-01', 5),
      point('2025-02-01', 5),
      point('2025-03-01', 5),
      point('2025-04-01', 50), // a later, better month that shouldn't count yet
    ];
    expect(hasThreeMonthRevenueGrowthAbove20(history, '2025-03-15')).toBe(
      false,
    );
  });

  it('is null when fewer than three months of history exist', () => {
    const history = [point('2025-01-01', 25), point('2025-02-01', 30)];
    expect(hasThreeMonthRevenueGrowthAbove20(history, '2025-02-15')).toBeNull();
  });
});

describe('percentileRank', () => {
  it('matches hand-computed rank fractions on sorted history', () => {
    const sorted = [1, 2, 3, 4, 5];
    expect(percentileRank(sorted, 3)).toBeCloseTo(0.6, 10); // 3/5
    expect(percentileRank(sorted, 0)).toBe(0);
    expect(percentileRank(sorted, 10)).toBe(1);
  });
});

describe('percentile', () => {
  it('picks the nearest-rank value at each quantile', () => {
    const sorted = [1, 2, 3, 4, 5];
    expect(percentile(sorted, 0)).toBe(1);
    expect(percentile(sorted, 0.5)).toBe(3);
    expect(percentile(sorted, 0.99)).toBe(5);
  });

  it('never indexes past the end of the array', () => {
    const sorted = [1, 2, 3];
    expect(percentile(sorted, 1)).toBe(3);
  });
});

describe('findAsOf', () => {
  const records = [
    { date: '2025-01-01', value: 'a' },
    { date: '2025-03-01', value: 'b' },
    { date: '2025-06-01', value: 'c' },
  ];

  it('finds the most recent record at or before the given date', () => {
    expect(findAsOf(records, '2025-04-15')?.value).toBe('b');
  });

  it('matches exactly when asOf lands exactly on a record date', () => {
    expect(findAsOf(records, '2025-03-01')?.value).toBe('b');
  });

  it('returns the latest record when asOf is after everything', () => {
    expect(findAsOf(records, '2099-01-01')?.value).toBe('c');
  });

  it('returns null when asOf is before every record', () => {
    expect(findAsOf(records, '2020-01-01')).toBeNull();
  });

  it('returns null for an empty array', () => {
    expect(findAsOf([], '2025-01-01')).toBeNull();
  });
});

describe('mean / sumSquaredError', () => {
  it('computes the arithmetic mean', () => {
    expect(mean([1, 2, 3, 4, 5])).toBe(3);
  });

  it('computes total squared deviation from the mean of the selected indices', () => {
    // values [10, 20, 30], all indices -> mean=20, SSE = 100+0+100 = 200
    expect(sumSquaredError([0, 1, 2], [10, 20, 30])).toBeCloseTo(200, 10);
  });

  it('is zero for a single-index selection (no deviation from itself)', () => {
    expect(sumSquaredError([1], [10, 20, 30])).toBe(0);
  });

  it('is zero for an empty selection', () => {
    expect(sumSquaredError([], [10, 20, 30])).toBe(0);
  });
});

describe('simulateAveraging', () => {
  const entryPrice = 100;

  it("exits at that day's close (not the exact target price) once close is above target and the setup is no longer eligible, regardless of prior adds", () => {
    // Day 1: dips to trigger one add (fallback spacing, addLevels=null), then
    // Day 2: closes above the new (lower) blended-cost target while ineligible
    // (the default when isCurrentlyEligible is omitted).
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 100,
        low: 95.5,
        close: 96,
        volume: 1,
      }, // triggers add at 96 (4% below 100)
      {
        date: '2025-01-03',
        open: 96,
        high: 106,
        low: 104,
        close: 105,
        volume: 1,
      }, // closes above the post-add target (avgCost 97.96 -> target 101.88)
    ];
    const result = simulateAveraging(bars, 0, 2, null, entryPrice);
    expect(result.exitReason).toBe('target');
    expect(result.exitDate).toBe('2025-01-03');
    expect(result.addsUsed).toBe(1);
    // totalShares = 100 + 10000/96 = 204.1667; exits at close 105.
    expect(result.returnPct).toBeCloseTo(7.19, 2);
  });

  it('exits at exactly -12.00% when the hard stop is hit, by construction', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 100,
        low: 50,
        close: 60,
        volume: 1,
      }, // straight to hard stop
    ];
    const result = simulateAveraging(bars, 0, 1, null, entryPrice);
    expect(result.exitReason).toBe('stop');
    expect(result.returnPct).toBeCloseTo(-12, 6);
    expect(result.addsUsed).toBe(0);
  });

  it('checks the hard stop before the target on the same day (conservative ordering)', () => {
    // A single wild day whose range spans both the stop and the target price —
    // the function should treat this as a stop-out, not a lucky target hit.
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 120,
        low: 80,
        close: 100,
        volume: 1,
      },
    ];
    const result = simulateAveraging(bars, 0, 1, null, entryPrice);
    expect(result.exitReason).toBe('stop');
  });

  it('times out at the final bar close when neither target nor stop is ever hit', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 102,
        low: 98,
        close: 101,
        volume: 1,
      },
      {
        date: '2025-01-03',
        open: 101,
        high: 103,
        low: 99,
        close: 102,
        volume: 1,
      },
    ];
    const result = simulateAveraging(bars, 0, 2, null, entryPrice);
    expect(result.exitReason).toBe('timeout');
    expect(result.exitDate).toBe('2025-01-03');
    expect(result.returnPct).toBeCloseTo(2, 6); // exits at final close, 102 vs entry 100
  });

  it('uses the provided addLevels array (support-based spacing) instead of the fallback', () => {
    // addLevels chosen so each add's new (lower) blended cost still keeps the hard
    // stop below the *next* addLevels price — otherwise the hard-stop check (which
    // the code evaluates before the add-trigger check, deliberately: risk control
    // takes priority over adding more capital) would fire first and mask the add.
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 100,
        low: 95,
        close: 96,
        volume: 1,
      }, // triggers add at addLevels[0]=96
      { date: '2025-01-03', open: 96, high: 96, low: 89, close: 90, volume: 1 }, // triggers add at addLevels[1]=90
      { date: '2025-01-04', open: 90, high: 95, low: 85, close: 88, volume: 1 }, // both adds used; neither stop nor target
    ];
    const result = simulateAveraging(bars, 0, 3, [96, 90], entryPrice);
    expect(result.addsUsed).toBe(2); // capped at MAX_ADDS
    expect(result.exitReason).toBe('timeout');
  });

  it('never records a trace point for the day an early exit fires', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 109,
        low: 99,
        close: 105,
        volume: 1,
      }, // hits target immediately
    ];
    const result = simulateAveraging(bars, 0, 1, null, entryPrice);
    // Only the initial entry-day trace point — the exit day itself never gets pushed.
    expect(result.trace).toHaveLength(1);
    expect(result.trace[0].date).toBe('2025-01-01');
  });

  it('defaults to selling at close on the first day above target when isCurrentlyEligible is omitted (always ineligible)', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 105,
        low: 99,
        close: 105,
        volume: 1,
      }, // closes above the +4% target (104)
    ];
    const result = simulateAveraging(bars, 0, 1, null, entryPrice);
    expect(result.exitReason).toBe('target');
    expect(result.targetHoldCount).toBe(0);
    expect(result.returnPct).toBeCloseTo(5, 6); // exits at close (105), not the target price
  });

  it('does not remember a prior close above target — a later day closing back at/below target neither holds nor exits, even if eligibility would have failed there', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 106,
        low: 103,
        close: 105,
        volume: 1,
      }, // closes above target (104), still eligible — held
      {
        date: '2025-01-03',
        open: 105,
        high: 105,
        low: 101,
        close: 102,
        volume: 1,
      }, // back at/below target — the daily check simply doesn't fire, regardless
      // of what isCurrentlyEligible would say (there is no memory of day 1's touch)
      {
        date: '2025-01-04',
        open: 102,
        high: 103,
        low: 100,
        close: 101,
        volume: 1,
      }, // still at/below target — falls through to timeout
    ];
    const eligibleOnlyOnDay1 = (index: number) => index === 1;
    const result = simulateAveraging(
      bars,
      0,
      3,
      null,
      entryPrice,
      eligibleOnlyOnDay1,
    );
    expect(result.targetHoldCount).toBe(1);
    expect(result.exitReason).toBe('timeout');
    expect(result.exitDate).toBe('2025-01-04');
    expect(result.returnPct).toBeCloseTo(1, 6); // exits at final close, 101 vs entry 100
  });

  it('holds on consecutive days while still eligible, then exits at close the first day eligibility fails while still above target', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 106,
        low: 103,
        close: 105,
        volume: 1,
      }, // above target (104), eligible — held
      {
        date: '2025-01-03',
        open: 105,
        high: 107,
        low: 104,
        close: 106,
        volume: 1,
      }, // above target, still eligible — held again
      {
        date: '2025-01-04',
        open: 106,
        high: 108,
        low: 105,
        close: 107,
        volume: 1,
      }, // above target, no longer eligible — exits here, at close
    ];
    const eligibleThroughDay2 = (index: number) => index <= 2;
    const result = simulateAveraging(
      bars,
      0,
      3,
      null,
      entryPrice,
      eligibleThroughDay2,
    );
    expect(result.targetHoldCount).toBe(2);
    expect(result.exitReason).toBe('target');
    expect(result.exitDate).toBe('2025-01-04');
    expect(result.returnPct).toBeCloseTo(7, 6); // exits at day 3's close, 107 vs entry 100
  });

  it('never overrides the hard stop, even when isCurrentlyEligible would say yes', () => {
    const bars: DailyOhlcv[] = [
      {
        date: '2025-01-01',
        open: 100,
        high: 100,
        low: 100,
        close: 100,
        volume: 1,
      },
      {
        date: '2025-01-02',
        open: 100,
        high: 100,
        low: 50,
        close: 60,
        volume: 1,
      }, // straight to hard stop
    ];
    const alwaysEligible = () => true;
    const result = simulateAveraging(
      bars,
      0,
      1,
      null,
      entryPrice,
      alwaysEligible,
    );
    expect(result.exitReason).toBe('stop');
    expect(result.returnPct).toBeCloseTo(-12, 6);
  });
});

describe('computeAddLevels', () => {
  it('returns null when no support level exists far enough below entry', () => {
    // A short, flat run with no real pivot structure below the entry price.
    const bars = makeBars(Array.from({ length: 30 }, () => 100));
    expect(computeAddLevels(bars, bars.length - 1, 100)).toBeNull();
  });
});
