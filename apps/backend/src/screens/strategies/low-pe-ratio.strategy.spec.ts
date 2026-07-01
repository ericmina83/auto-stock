import { ConfigService } from '@nestjs/config';
import { Market, StockMetric } from '@auto-stock/shared';
import { LowPeRatioStrategy } from './low-pe-ratio.strategy';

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

describe('LowPeRatioStrategy', () => {
  const config = { get: () => 30 } as unknown as ConfigService;
  const strategy = new LowPeRatioStrategy(config);

  it('includes stocks below the threshold', async () => {
    const hits = await strategy.run([metric({ peRatio: 29.9 })]);
    expect(hits).toHaveLength(1);
  });

  it('excludes stocks at or above the threshold', async () => {
    const hits = await strategy.run([metric({ peRatio: 30 })]);
    expect(hits).toHaveLength(0);
  });

  it('excludes stocks with a null pe ratio', async () => {
    const hits = await strategy.run([metric({ peRatio: null })]);
    expect(hits).toHaveLength(0);
  });

  it('excludes stocks with a non-positive pe ratio (e.g. a loss-making company)', async () => {
    const hits = await strategy.run([metric({ peRatio: -5 })]);
    expect(hits).toHaveLength(0);
  });

  it('includes TPEx stocks below the threshold', async () => {
    const hits = await strategy.run([
      metric({ market: Market.TPEX, peRatio: 15 }),
    ]);
    expect(hits).toHaveLength(1);
  });

  it('maps matching stocks into screen hit candidates', async () => {
    const hits = await strategy.run([
      metric({ code: '1101', name: '台泥', peRatio: 12.3 }),
    ]);
    expect(hits[0]).toMatchObject({
      screenKey: 'low-pe-ratio',
      code: '1101',
      name: '台泥',
      metricValue: 12.3,
    });
  });
});
