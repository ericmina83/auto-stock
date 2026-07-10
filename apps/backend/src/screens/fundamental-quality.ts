import { StockMetric } from '@auto-stock/shared';

/** Thresholds that define an "acceptable fundamentals" stock for support screening. */
export interface QualityOptions {
  /** Minimum dividend yield in percent. */
  minDividendYield: number;
  /** Maximum PE ratio (must also be positive — negative PE means losses). */
  maxPeRatio: number;
  /** Maximum price-to-book ratio (must also be positive). */
  maxPbRatio: number;
  /**
   * Minimum cumulative (YTD) YoY revenue growth in percent. Default 0 means "must not
   * be shrinking." A high dividend yield on a company whose revenue is genuinely
   * declining is usually a yield trap (the price fell, not that the payout is safe),
   * so this is the gate that actually distinguishes "quality dip" from "falling knife" —
   * not a cap on yield, which would also throw out genuinely strong compounders.
   */
  minRevenueGrowthPct: number;
}

export const DEFAULT_QUALITY_OPTIONS: QualityOptions = {
  minDividendYield: 4,
  maxPeRatio: 20,
  maxPbRatio: 2.5,
  minRevenueGrowthPct: 0,
};

/**
 * A stock passes the fundamental gate when it pays a healthy dividend, isn't expensive
 * on either earnings or book value, and its underlying business is growing (or at least
 * not shrinking). Any missing metric fails the gate, because we don't want to buy
 * "support" in something we can't value.
 *
 * Revenue growth is what lets a price drop be treated as "cheaper," not "riskier": a
 * quality company with growing revenue that dips is a buying opportunity; a company
 * with shrinking revenue is not made safe by a high dividend yield.
 */
export function isQualityFundamental(
  metric: StockMetric,
  revenueGrowthPct: number | null,
  options: Partial<QualityOptions> = {},
): boolean {
  const opts = { ...DEFAULT_QUALITY_OPTIONS, ...options };
  const { dividendYield, peRatio, pbRatio } = metric;

  if (dividendYield === null || dividendYield < opts.minDividendYield) {
    return false;
  }
  if (peRatio === null || peRatio <= 0 || peRatio > opts.maxPeRatio) {
    return false;
  }
  if (pbRatio === null || pbRatio <= 0 || pbRatio > opts.maxPbRatio) {
    return false;
  }
  if (
    revenueGrowthPct === null ||
    revenueGrowthPct < opts.minRevenueGrowthPct
  ) {
    return false;
  }
  return true;
}
