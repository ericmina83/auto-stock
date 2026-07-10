import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Market, ScreenHitCandidate, StockMetric } from '@auto-stock/shared';
import { DividendsRepository } from '../../dividends/dividends.repository';
import { ScreenStrategy } from '../screen-strategy.interface';

const MAX_TRACK_RECORD_YEARS = 5;
const PAYOUT_CUT_PENALTY = 30;

/** Percentile rank of `value` within `values`, 0-100 (ties split the rank). */
function percentileRank(values: number[], value: number): number {
  if (values.length === 0) return 50;
  let below = 0;
  let equal = 0;
  for (const v of values) {
    if (v < value) below++;
    else if (v === value) equal++;
  }
  return ((below + equal / 2) / values.length) * 100;
}

@Injectable()
export class DividendQualityStrategy implements ScreenStrategy {
  readonly key = 'dividend-quality';
  readonly metricLabel = '推薦分數';

  constructor(
    private readonly config: ConfigService,
    private readonly dividendsRepository: DividendsRepository,
  ) {}

  get label(): string {
    const threshold = this.config.get<number>('DIVIDEND_QUALITY_THRESHOLD', 60);
    return `高股息品質 (分數 ≥ ${threshold})`;
  }

  /** Consecutive most-recent fiscal years (capped) with a disclosed positive payout. */
  private trackRecordYears(
    yearlyTotals: { fiscalYear: number; total: number }[],
  ): number {
    let expectedYear = yearlyTotals.at(-1)?.fiscalYear;
    let count = 0;
    for (let i = yearlyTotals.length - 1; i >= 0; i--) {
      const entry = yearlyTotals[i];
      if (entry.fiscalYear !== expectedYear || entry.total <= 0) break;
      count++;
      expectedYear--;
      if (count >= MAX_TRACK_RECORD_YEARS) break;
    }
    return count;
  }

  private consistencyScore(
    yearlyTotals: { fiscalYear: number; total: number }[] | undefined,
  ): number {
    if (!yearlyTotals || yearlyTotals.length === 0) return 0;
    const base =
      (this.trackRecordYears(yearlyTotals) / MAX_TRACK_RECORD_YEARS) * 100;
    const latest = yearlyTotals.at(-1)!;
    const prior = yearlyTotals.at(-2);
    const wasCut = prior !== undefined && latest.total < prior.total;
    return Math.max(0, base - (wasCut ? PAYOUT_CUT_PENALTY : 0));
  }

  async run(metrics: StockMetric[]): Promise<ScreenHitCandidate[]> {
    const threshold = this.config.get<number>('DIVIDEND_QUALITY_THRESHOLD', 60);
    const weightYield = this.config.get<number>(
      'DIVIDEND_QUALITY_WEIGHT_YIELD',
      0.4,
    );
    const weightConsistency = this.config.get<number>(
      'DIVIDEND_QUALITY_WEIGHT_CONSISTENCY',
      0.3,
    );
    const weightValuation = this.config.get<number>(
      'DIVIDEND_QUALITY_WEIGHT_VALUATION',
      0.3,
    );

    // TPEx dividend-event data is too sparse to compute a reliable payout
    // consistency score, so this screen is scoped to TWSE-listed stocks for now.
    const twseMetrics = metrics.filter((m) => m.market === Market.TWSE);
    const yieldValues = twseMetrics
      .map((m) => m.dividendYield)
      .filter((v): v is number => v !== null);
    const peValues = twseMetrics
      .map((m) => m.peRatio)
      .filter((v): v is number => v !== null && v > 0)
      .map((pe) => 1 / pe);

    const yearlyTotalsByStock =
      await this.dividendsRepository.findYearlyTotals();

    const hits: ScreenHitCandidate[] = [];
    for (const metric of twseMetrics) {
      if (metric.dividendYield === null) continue;

      const yieldPercentile = percentileRank(yieldValues, metric.dividendYield);
      const valuationPercentile =
        metric.peRatio !== null && metric.peRatio > 0
          ? percentileRank(peValues, 1 / metric.peRatio)
          : 50;
      const consistency = this.consistencyScore(
        yearlyTotalsByStock.get(`${metric.market}-${metric.code}`),
      );

      const composite =
        weightYield * yieldPercentile +
        weightConsistency * consistency +
        weightValuation * valuationPercentile;

      if (composite >= threshold) {
        hits.push({
          screenKey: this.key,
          date: metric.date,
          market: metric.market,
          code: metric.code,
          name: metric.name,
          metricValue: Math.round(composite * 10) / 10,
        });
      }
    }
    return hits;
  }
}
