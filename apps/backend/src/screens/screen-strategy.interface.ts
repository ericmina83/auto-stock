import { ScreenHitCandidate, StockMetric } from '@auto-stock/shared';

export interface ScreenStrategy {
  readonly key: string;
  /** Human-readable tag label shown in the UI, e.g. "現金殖利率 > 5%". */
  readonly label: string;
  /** Column header for `metricValue` when a screen's hits are rendered as a table, e.g. "殖利率 (%)". */
  readonly metricLabel: string;
  run(metrics: StockMetric[]): Promise<ScreenHitCandidate[]>;
}
