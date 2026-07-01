import { ConfigService } from '@nestjs/config';
import { Market, StockMetric } from '@auto-stock/shared';
import { HighDividendYieldStrategy } from './high-dividend-yield.strategy';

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

describe('HighDividendYieldStrategy', () => {
  const config = { get: () => 5 } as unknown as ConfigService;
  const strategy = new HighDividendYieldStrategy(config);

  it('includes stocks exactly at the threshold', async () => {
    const hits = await strategy.run([metric({ dividendYield: 5 })]);
    expect(hits).toHaveLength(1);
  });

  it('excludes stocks below the threshold', async () => {
    const hits = await strategy.run([metric({ dividendYield: 4.99 })]);
    expect(hits).toHaveLength(0);
  });

  it('excludes stocks with a null dividend yield', async () => {
    const hits = await strategy.run([metric({ dividendYield: null })]);
    expect(hits).toHaveLength(0);
  });

  it('excludes TPEx stocks even above the threshold', async () => {
    const hits = await strategy.run([
      metric({ market: Market.TPEX, dividendYield: 20 }),
    ]);
    expect(hits).toHaveLength(0);
  });

  it('maps matching stocks into screen hit candidates', async () => {
    const hits = await strategy.run([
      metric({ code: '1101', name: '台泥', dividendYield: 6.2 }),
    ]);
    expect(hits[0]).toMatchObject({
      screenKey: 'high-dividend-yield',
      code: '1101',
      name: '台泥',
      metricValue: 6.2,
    });
  });
});
