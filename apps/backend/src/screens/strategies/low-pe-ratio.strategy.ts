import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScreenHitCandidate, StockMetric } from '@auto-stock/shared';
import { ScreenStrategy } from '../screen-strategy.interface';

@Injectable()
export class LowPeRatioStrategy implements ScreenStrategy {
  readonly key = 'low-pe-ratio';

  constructor(private readonly config: ConfigService) {}

  readonly metricLabel = '本益比';

  get label(): string {
    const threshold = this.config.get<number>('LOW_PE_RATIO_THRESHOLD', 30);
    return `本益比 < ${threshold}`;
  }

  async run(metrics: StockMetric[]): Promise<ScreenHitCandidate[]> {
    const threshold = this.config.get<number>('LOW_PE_RATIO_THRESHOLD', 30);
    return metrics
      .filter(
        (metric) =>
          metric.peRatio !== null &&
          metric.peRatio > 0 &&
          metric.peRatio < threshold,
      )
      .map((metric) => ({
        screenKey: this.key,
        date: metric.date,
        market: metric.market,
        code: metric.code,
        name: metric.name,
        metricValue: metric.peRatio as number,
      }));
  }
}
