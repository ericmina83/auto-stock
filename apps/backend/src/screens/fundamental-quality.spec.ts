import { Market, StockMetric } from '@auto-stock/shared';
import { isQualityFundamental } from './fundamental-quality';

function metric(over: Partial<StockMetric>): StockMetric {
  return {
    date: '2026-06-24',
    market: Market.TWSE,
    code: '2330',
    name: 'test',
    closePrice: 100,
    dividendYield: 5,
    dividendPerShare: 5,
    peRatio: 12,
    pbRatio: 1.5,
    ...over,
  };
}

describe('isQualityFundamental', () => {
  it('passes a stock that clears all four gates', () => {
    expect(isQualityFundamental(metric({}), 5)).toBe(true);
  });

  it('rejects a low dividend yield', () => {
    expect(isQualityFundamental(metric({ dividendYield: 3 }), 5)).toBe(false);
  });

  it('rejects an expensive PE', () => {
    expect(isQualityFundamental(metric({ peRatio: 25 }), 5)).toBe(false);
  });

  it('rejects a loss-making (negative PE) stock', () => {
    expect(isQualityFundamental(metric({ peRatio: -8 }), 5)).toBe(false);
  });

  it('rejects an expensive PB', () => {
    expect(isQualityFundamental(metric({ pbRatio: 4 }), 5)).toBe(false);
  });

  it('rejects when any required metric is missing', () => {
    expect(isQualityFundamental(metric({ dividendYield: null }), 5)).toBe(
      false,
    );
    expect(isQualityFundamental(metric({ peRatio: null }), 5)).toBe(false);
    expect(isQualityFundamental(metric({ pbRatio: null }), 5)).toBe(false);
  });

  it('rejects shrinking revenue even with a high dividend yield (yield-trap guard)', () => {
    expect(
      isQualityFundamental(metric({ dividendYield: 14 }), -3),
    ).toBe(false);
  });

  it('rejects when revenue growth is unknown', () => {
    expect(isQualityFundamental(metric({}), null)).toBe(false);
  });

  it('passes flat (0%) revenue growth by default — "not shrinking" is the bar', () => {
    expect(isQualityFundamental(metric({}), 0)).toBe(true);
  });

  it('honours custom thresholds', () => {
    expect(
      isQualityFundamental(metric({ dividendYield: 3 }), 5, {
        minDividendYield: 3,
      }),
    ).toBe(true);
    expect(
      isQualityFundamental(metric({}), 2, { minRevenueGrowthPct: 5 }),
    ).toBe(false);
  });
});
