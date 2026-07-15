/**
 * Raw shapes of FinMind's REST API (https://api.finmindtrade.com/api/v4/data), used
 * only to backfill historical monthly revenue and quarterly income statements that
 * TWSE/TPEx's own open data doesn't serve (they only return the latest period).
 */

export interface FinMindResponse<T> {
  msg: string;
  status: number;
  data: T[];
}

/** One TaiwanStockMonthRevenue row — the revenue month's raw figure, no pre-computed
 * growth rate (unlike TWSE/TPEx's own latest-period feed). */
export interface FinMindRevenueRow {
  date: string; // YYYY-MM-01, first of the revenue month
  stock_id: string;
  country: string;
  revenue: number;
  revenue_month: number;
  revenue_year: number;
}

/** One TaiwanStockFinancialStatements row — long format, one row per line item per
 * quarter. `type` is the stable field to match on (`origin_name` is the Chinese
 * label FinMind mirrors from the disclosure, occasionally with a parenthetical
 * suffix like "（損失）" — less reliable to match exactly). */
export interface FinMindFinancialStatementRow {
  date: string; // quarter-end date
  stock_id: string;
  type: string;
  value: number;
  origin_name: string;
}
