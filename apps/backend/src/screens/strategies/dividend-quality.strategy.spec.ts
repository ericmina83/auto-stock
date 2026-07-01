import { ConfigService } from '@nestjs/config';
import { Market, StockMetric } from '@auto-stock/shared';
import { DividendsRepository } from '../../dividends/dividends.repository';
import { DividendQualityStrategy } from './dividend-quality.strategy';

function metric(overrides: Partial<StockMetric>): StockMetric {
  return {
    date: '2026-06-24',
    market: Market.TWSE,
    code: '0000',
    name: 'test',
    closePrice: 100,
    dividendYield: null,
    dividendPerShare: null,
    peRatio: null,
    pbRatio: null,
    ...overrides,
  };
}

function buildStrategy(
  yearlyTotals: Map<string, { fiscalYear: number; total: number }[]>,
) {
  const config = {
    // Threshold is forced to 0 so these tests can assert on relative scores
    // without needing to also tune inputs to clear the real default cutoff.
    get: (key: string, defaultValue: unknown) =>
      key === 'DIVIDEND_QUALITY_THRESHOLD' ? 0 : defaultValue,
  } as unknown as ConfigService;
  const dividendsRepository = {
    findYearlyTotals: () => Promise.resolve(yearlyTotals),
  } as unknown as DividendsRepository;
  return new DividendQualityStrategy(config, dividendsRepository);
}

describe('DividendQualityStrategy', () => {
  it('scores a stock with a higher yield above one with a lower yield, all else equal', async () => {
    const strategy = buildStrategy(new Map());
    const hits = await strategy.run([
      metric({ code: '1101', dividendYield: 8 }),
      metric({ code: '1102', dividendYield: 3 }),
    ]);
    const highYield = hits.find((h) => h.code === '1101');
    const lowYield = hits.find((h) => h.code === '1102');
    expect(highYield).toBeDefined();
    expect(lowYield).toBeDefined();
    expect(highYield!.metricValue).toBeGreaterThan(lowYield!.metricValue);
  });

  it('penalizes a stock whose latest fiscal year payout dropped from the prior year', async () => {
    const yearlyTotals = new Map([
      [
        'TWSE-1101',
        [
          { fiscalYear: 2024, total: 2 },
          { fiscalYear: 2025, total: 2 },
          { fiscalYear: 2026, total: 1 },
        ],
      ],
      [
        'TWSE-1102',
        [
          { fiscalYear: 2024, total: 2 },
          { fiscalYear: 2025, total: 2 },
          { fiscalYear: 2026, total: 2 },
        ],
      ],
    ]);
    const strategy = buildStrategy(yearlyTotals);
    const hits = await strategy.run([
      metric({ code: '1101', dividendYield: 6, peRatio: 10 }),
      metric({ code: '1102', dividendYield: 6, peRatio: 10 }),
    ]);
    const cutStock = hits.find((h) => h.code === '1101');
    const steadyStock = hits.find((h) => h.code === '1102');
    expect(steadyStock).toBeDefined();
    expect(cutStock?.metricValue ?? 0).toBeLessThan(steadyStock!.metricValue);
  });

  it('excludes TPEx stocks even with a strong dividend profile', async () => {
    const strategy = buildStrategy(new Map());
    const hits = await strategy.run([
      metric({ market: Market.TPEX, code: '5001', dividendYield: 10 }),
    ]);
    expect(hits).toHaveLength(0);
  });
});
