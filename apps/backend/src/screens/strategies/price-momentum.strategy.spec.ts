import { ConfigService } from '@nestjs/config';
import { Market, StockMetric } from '@auto-stock/shared';
import { MarketDataRepository } from '../../market-data/market-data.repository';
import { PriceMomentumStrategy } from './price-momentum.strategy';

function metric(overrides: Partial<StockMetric>): StockMetric {
  return {
    date: '2026-06-24',
    market: Market.TWSE,
    code: '1101',
    name: 'test',
    closePrice: 100,
    dividendYield: null,
    dividendPerShare: null,
    peRatio: null,
    pbRatio: null,
    ...overrides,
  };
}

function series(prices: number[]) {
  return prices.map((closePrice, i) => ({
    date: `2026-06-${String(i + 1).padStart(2, '0')}`,
    closePrice,
  }));
}

function buildStrategy(history: { date: string; closePrice: number }[]) {
  const config = {
    get: (_key: string, defaultValue: unknown) => defaultValue,
  } as unknown as ConfigService;
  const marketDataRepository = {
    findRecentCloseSeries: () =>
      Promise.resolve(new Map([['TWSE-1101', history]])),
  } as unknown as MarketDataRepository;
  return new PriceMomentumStrategy(config, marketDataRepository);
}

describe('PriceMomentumStrategy', () => {
  it('skips a stock with fewer than 20 accumulated daily snapshots', async () => {
    const strategy = buildStrategy(series([100, 105, 110]));
    const hits = await strategy.run([metric({})]);
    expect(hits).toHaveLength(0);
  });

  it('excludes a stock whose trailing return is below the threshold', async () => {
    // Flat-to-slightly-up over 20 days: well under the 10% default threshold.
    const flat = Array.from({ length: 20 }, (_, i) => 100 + i * 0.1);
    const strategy = buildStrategy(series(flat));
    const hits = await strategy.run([metric({})]);
    expect(hits).toHaveLength(0);
  });

  it('excludes a stock that is up over the window but has since faded below its moving average', async () => {
    // Spikes early, fades by the end: return vs. day 1 clears the threshold,
    // but the latest price sits below the 20-day average.
    const fadedSpike = [100, ...Array(18).fill(150), 115];
    const strategy = buildStrategy(series(fadedSpike));
    const hits = await strategy.run([metric({})]);
    expect(hits).toHaveLength(0);
  });

  it('includes a stock trending up and above its own moving average', async () => {
    const uptrend = Array.from({ length: 20 }, (_, i) => 100 + i);
    const strategy = buildStrategy(series(uptrend));
    const hits = await strategy.run([metric({})]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      screenKey: 'price-momentum',
      code: '1101',
    });
  });
});
