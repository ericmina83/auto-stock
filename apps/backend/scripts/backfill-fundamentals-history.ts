/**
 * One-time backfill (not a served feature, not a recurring job): populates
 * RevenueHistory and ProfitabilityHistory from FinMind — TWSE/TPEx's own open data
 * only serves the *latest* period (see RevenueService/ProfitabilityService), so
 * every backtest so far has applied today's fundamentals snapshot uniformly across
 * the whole backtest window (the "point-in-time bias" flagged since Step 4). This
 * gives a genuine historical archive instead.
 *
 * Scope (from discussion, 2026-07-12): TWSE only, matching the "Universe: TWSE only"
 * decision — all ~1,078 TWSE-listed stocks, not just today's quality-gated
 * candidates, since which stocks pass the gate changes over time and we want the
 * archive to cover names that qualify at any point, not just today's winners.
 *
 * Resumable: skips a stock entirely if it already has any RevenueHistory or
 * ProfitabilityHistory rows on or after FETCH_START — safe to re-run after an
 * interruption without re-spending FinMind's rate limit on stocks already done.
 *
 * Rate limiting: FinMind allows 600 req/hr with a token (FINMIND_API_TOKEN in .env),
 * 300/hr without. Two requests per stock (revenue + financial statements); paced to
 * roughly 580/hr to leave headroom. ~1,078 stocks ⇒ roughly 3.5-4 hours end to end.
 *
 * Usage: pnpm --filter @auto-stock/backend backfill:fundamentals
 */
import { NestFactory } from '@nestjs/core';
import { Market } from '@auto-stock/shared';
import { AppModule } from '../src/app.module';
import { FinMindService } from '../src/market-data/finmind.service';
import { MarketDataService } from '../src/market-data/market-data.service';
import { ProfitabilityHistoryRepository } from '../src/market-data/profitability-history.repository';
import { RevenueHistoryRepository } from '../src/market-data/revenue-history.repository';

// 5 years back gives ample lookback for computing YoY/cumulative-YoY comparisons
// across however wide a backtest window ends up being used, at zero extra request
// cost (FinMind returns the whole range in one call per stock either way).
const FETCH_YEARS_BACK = 5;
const REQUEST_DELAY_MS = 6200; // ~580 req/hr, under FinMind's 600/hr token limit

interface RevenuePoint {
  date: string;
  monthlyRevenue: number;
  yoyGrowthPct: number | null;
  cumulativeYoyGrowthPct: number | null;
}

interface ProfitabilityPoint {
  date: string;
  operatingMarginPct: number | null;
  netMarginPct: number | null;
  nonOperatingSharePct: number | null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Derives yoy/cumulative-yoy growth for every disclosed month from the raw revenue
 * series — FinMind doesn't provide these pre-computed (unlike TWSE/TPEx's own
 * latest-period feed, which discloses them directly per regulatory requirement). */
function deriveRevenuePoints(
  rows: {
    date: string;
    revenue: number;
    revenue_year: number;
    revenue_month: number;
  }[],
): RevenuePoint[] {
  const byYearMonth = new Map<string, number>();
  for (const row of rows) {
    byYearMonth.set(`${row.revenue_year}-${row.revenue_month}`, row.revenue);
  }

  return rows.map((row) => {
    const lastYearRevenue = byYearMonth.get(
      `${row.revenue_year - 1}-${row.revenue_month}`,
    );
    const yoyGrowthPct =
      lastYearRevenue !== undefined && lastYearRevenue !== 0
        ? ((row.revenue - lastYearRevenue) / lastYearRevenue) * 100
        : null;

    let thisYearSum = 0;
    let lastYearSum = 0;
    let complete = true;
    for (let m = 1; m <= row.revenue_month; m++) {
      const thisYearMonth = byYearMonth.get(`${row.revenue_year}-${m}`);
      const lastYearMonth = byYearMonth.get(`${row.revenue_year - 1}-${m}`);
      if (thisYearMonth === undefined || lastYearMonth === undefined) {
        complete = false;
        break;
      }
      thisYearSum += thisYearMonth;
      lastYearSum += lastYearMonth;
    }
    const cumulativeYoyGrowthPct =
      complete && lastYearSum !== 0
        ? ((thisYearSum - lastYearSum) / lastYearSum) * 100
        : null;

    return {
      date: row.date,
      monthlyRevenue: row.revenue,
      yoyGrowthPct,
      cumulativeYoyGrowthPct,
    };
  });
}

/** Same ratio formulas as `deriveRatios` in profitability.service.ts, applied to
 * FinMind's per-quarter long-format line items instead of TWSE/TPEx's latest-only
 * wide-format feed. */
function deriveProfitabilityPoints(
  rows: { date: string; type: string; value: number }[],
): ProfitabilityPoint[] {
  const byQuarter = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!byQuarter.has(row.date)) byQuarter.set(row.date, new Map());
    byQuarter.get(row.date)!.set(row.type, row.value);
  }

  const points: ProfitabilityPoint[] = [];
  for (const [date, items] of byQuarter) {
    const revenue = items.get('Revenue') ?? null;
    const operatingIncome = items.get('OperatingIncome') ?? null;
    const nonOperatingIncome =
      items.get('TotalNonoperatingIncomeAndExpense') ?? null;
    const netIncome = items.get('IncomeAfterTaxes') ?? null;

    const operatingMarginPct =
      revenue !== null && revenue !== 0 && operatingIncome !== null
        ? (operatingIncome / revenue) * 100
        : null;
    const netMarginPct =
      revenue !== null && revenue !== 0 && netIncome !== null
        ? (netIncome / revenue) * 100
        : null;

    let nonOperatingSharePct: number | null = null;
    if (operatingIncome !== null && nonOperatingIncome !== null) {
      const preTaxProfit = operatingIncome + nonOperatingIncome;
      if (preTaxProfit > 0) {
        nonOperatingSharePct = (nonOperatingIncome / preTaxProfit) * 100;
      }
    }

    points.push({
      date,
      operatingMarginPct,
      netMarginPct,
      nonOperatingSharePct,
    });
  }
  return points;
}

async function bootstrap(): Promise<void> {
  // Step 17 fix: 'error'/'warn' surfaces fetch failures instead of silencing them
  // entirely (see backtest-pe-percentile.ts's bootstrap() for the bug this masked).
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const marketData = app.get(MarketDataService);
    const finmind = app.get(FinMindService);
    const revenueHistory = app.get(RevenueHistoryRepository);
    const profitabilityHistory = app.get(ProfitabilityHistoryRepository);

    console.log('抓取 TWSE 全部上市公司清單...');
    const metrics = await marketData.fetchTwse();
    const stocks = [...new Map(metrics.map((m) => [m.code, m])).values()];
    console.log(
      `共 ${stocks.length} 檔 TWSE 上市公司,開始回填月營收 + 季度財報歷史...`,
    );

    const fromDate = new Date();
    fromDate.setFullYear(fromDate.getFullYear() - FETCH_YEARS_BACK);
    const startDateStr = fromDate.toISOString().slice(0, 10);

    let done = 0;
    let skipped = 0;
    let failed = 0;

    for (const stock of stocks) {
      const already = await revenueHistory.findRange(
        Market.TWSE,
        stock.code,
        fromDate,
      );
      if (already.length > 0) {
        skipped++;
        continue;
      }

      try {
        const revenueRows = await finmind.fetchMonthlyRevenue(
          stock.code,
          startDateStr,
        );
        await sleep(REQUEST_DELAY_MS);
        const financialRows = await finmind.fetchFinancialStatements(
          stock.code,
          startDateStr,
        );
        await sleep(REQUEST_DELAY_MS);

        const revenuePoints = deriveRevenuePoints(revenueRows);
        const profitabilityPoints = deriveProfitabilityPoints(financialRows);

        await revenueHistory.upsertMany(Market.TWSE, stock.code, revenuePoints);
        await profitabilityHistory.upsertMany(
          Market.TWSE,
          stock.code,
          profitabilityPoints,
        );

        done++;
        console.log(
          `[${done + skipped + failed}/${stocks.length}] ${stock.code} ${stock.name}: ${revenuePoints.length} 個月營收, ${profitabilityPoints.length} 季財報`,
        );
      } catch (error) {
        failed++;
        console.warn(
          `[${done + skipped + failed}/${stocks.length}] ${stock.code} ${stock.name}: 失敗 — ${(error as Error).message}`,
        );
        await sleep(REQUEST_DELAY_MS);
      }
    }

    console.log(
      `\n完成。新回填 ${done} 檔、已有資料跳過 ${skipped} 檔、失敗 ${failed} 檔。`,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
