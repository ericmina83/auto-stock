import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScreenHitCandidate, StockMetric } from '@auto-stock/shared';
import { MarketDataRepository } from '../../market-data/market-data.repository';
import { ScreenStrategy } from '../screen-strategy.interface';

const LOOKBACK_DAYS = 20;
// A stock's price snapshot isn't guaranteed on every calendar day (weekends,
// holidays), so ask for enough calendar days of history to reliably contain
// LOOKBACK_DAYS trading-day rows.
const HISTORY_WINDOW_DAYS = 35;

@Injectable()
export class PriceMomentumStrategy implements ScreenStrategy {
  readonly key = 'price-momentum';
  readonly metricLabel = `${LOOKBACK_DAYS}日報酬率 (%)`;

  constructor(
    private readonly config: ConfigService,
    private readonly marketDataRepository: MarketDataRepository,
  ) {}

  get label(): string {
    const threshold = this.config.get<number>('PRICE_MOMENTUM_THRESHOLD', 10);
    return `${LOOKBACK_DAYS}日動能 ≥ ${threshold}%`;
  }

  async run(metrics: StockMetric[]): Promise<ScreenHitCandidate[]> {
    const threshold = this.config.get<number>('PRICE_MOMENTUM_THRESHOLD', 10);
    const series =
      await this.marketDataRepository.findRecentCloseSeries(
        HISTORY_WINDOW_DAYS,
      );

    const hits: ScreenHitCandidate[] = [];
    for (const metric of metrics) {
      const history = series.get(`${metric.market}-${metric.code}`);
      // Not enough accumulated daily snapshots yet to compute a reliable
      // trailing return — skip rather than guessing from partial data.
      if (!history || history.length < LOOKBACK_DAYS) continue;

      const window = history.slice(-LOOKBACK_DAYS);
      const startPrice = window[0].closePrice;
      const latestPrice = window.at(-1)!.closePrice;
      if (startPrice <= 0) continue;

      const movingAverage =
        window.reduce((sum, point) => sum + point.closePrice, 0) /
        window.length;
      const trailingReturn = ((latestPrice - startPrice) / startPrice) * 100;

      if (trailingReturn >= threshold && latestPrice > movingAverage) {
        hits.push({
          screenKey: this.key,
          date: metric.date,
          market: metric.market,
          code: metric.code,
          name: metric.name,
          metricValue: Math.round(trailingReturn * 10) / 10,
        });
      }
    }
    return hits;
  }
}
