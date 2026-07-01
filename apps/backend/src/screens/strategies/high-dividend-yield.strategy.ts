import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Market, ScreenHitCandidate, StockMetric } from '@auto-stock/shared';
import { ScreenStrategy } from '../screen-strategy.interface';

@Injectable()
export class HighDividendYieldStrategy implements ScreenStrategy {
  readonly key = 'high-dividend-yield';

  constructor(private readonly config: ConfigService) {}

  readonly metricLabel = '殖利率 (%)';

  get label(): string {
    const threshold = this.config.get<number>(
      'HIGH_DIVIDEND_YIELD_THRESHOLD',
      5,
    );
    return `現金殖利率 > ${threshold}%`;
  }

  async run(metrics: StockMetric[]): Promise<ScreenHitCandidate[]> {
    const threshold = this.config.get<number>(
      'HIGH_DIVIDEND_YIELD_THRESHOLD',
      5,
    );
    return metrics
      .filter(
        (metric) =>
          // TPEx dividend-event data is too sparse to compute a reliable payout
          // progress, so this screen is scoped to TWSE-listed stocks for now.
          metric.market === Market.TWSE &&
          metric.dividendYield !== null &&
          metric.dividendYield >= threshold,
      )
      .map((metric) => ({
        screenKey: this.key,
        date: metric.date,
        market: metric.market,
        code: metric.code,
        name: metric.name,
        metricValue: metric.dividendYield as number,
      }));
  }
}
