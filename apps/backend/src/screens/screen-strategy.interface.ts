import { ScreenHitCandidate, StockMetric } from '@auto-stock/shared';

export interface ScreenStrategy {
  readonly key: string;
  run(metrics: StockMetric[]): ScreenHitCandidate[];
}
