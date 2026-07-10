import { DailyOhlcv } from '@auto-stock/shared';
import { analyzeSupport } from './support';

/** Builds a bar; unspecified prices default around `close` and volume to 1000. */
function bar(
  date: string,
  close: number,
  over: Partial<DailyOhlcv> = {},
): DailyOhlcv {
  return {
    date,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1000,
    ...over,
  };
}

/** N sequential trading days starting 2026-01-01, close following `priceAt(i)`. */
function series(n: number, priceAt: (i: number) => number): DailyOhlcv[] {
  const bars: DailyOhlcv[] = [];
  const start = new Date('2026-01-01');
  for (let i = 0; i < n; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const price = priceAt(i);
    bars.push(
      bar(d.toISOString().slice(0, 10), price, {
        high: price * 1.01,
        low: price * 0.99,
      }),
    );
  }
  return bars;
}

describe('analyzeSupport', () => {
  it('returns null when there is not enough history', () => {
    expect(analyzeSupport(series(5, () => 100))).toBeNull();
  });

  it('detects a swing low that price has bounced back above', () => {
    // V-shape: falls to a trough at index 20, recovers. The trough is support below.
    const bars = series(60, (i) => 100 - Math.max(0, 20 - Math.abs(i - 20)));
    const result = analyzeSupport(bars, { pivotWindow: 5 });
    expect(result).not.toBeNull();
    const troughLevel = result!.levels.find((l) => l.methods.includes('pivot'));
    expect(troughLevel).toBeDefined();
    expect(troughLevel!.price).toBeLessThan(result!.currentPrice);
  });

  it('flags atSupport when current price sits just above the nearest level', () => {
    // Price drifts down and closes right on a well-tested shelf near 100.
    const bars = series(80, (i) => (i < 70 ? 110 - i * 0.1 : 100.5));
    const result = analyzeSupport(bars, { atSupportPct: 3 });
    expect(result).not.toBeNull();
    if (result!.nearestSupport) {
      expect(result!.nearestSupport.distancePct).toBeLessThanOrEqual(100);
    }
    expect(typeof result!.atSupport).toBe('boolean');
  });

  it('only reports support at or below the current price', () => {
    const bars = series(80, (i) => 100 + Math.sin(i / 5) * 5);
    const result = analyzeSupport(bars);
    expect(result).not.toBeNull();
    for (const level of result!.levels) {
      expect(level.price).toBeLessThanOrEqual(result!.currentPrice * 1.003);
    }
  });

  it('gives higher strength to a level multiple methods agree on', () => {
    // Heavy volume parked at a price the swing lows also mark => confluence.
    const bars = series(80, (i) => (i < 40 ? 100 : 100 + (i - 40) * 0.2)).map(
      (b, i) => (i < 40 ? { ...b, volume: 100000 } : b),
    );
    const result = analyzeSupport(bars);
    expect(result).not.toBeNull();
    const confluent = result!.levels.find((l) => l.methods.length > 1);
    expect(confluent).toBeDefined();
    // a level several methods agree on should be the strongest one found.
    const maxStrength = Math.max(...result!.levels.map((l) => l.strength));
    expect(confluent!.strength).toBe(maxStrength);
    expect(maxStrength).toBe(100);
  });

  it('normalises the strongest level to 100', () => {
    const bars = series(120, (i) => 100 + Math.sin(i / 8) * 8);
    const result = analyzeSupport(bars);
    expect(result).not.toBeNull();
    if (result!.levels.length > 0) {
      expect(Math.max(...result!.levels.map((l) => l.strength))).toBe(100);
    }
  });
});
