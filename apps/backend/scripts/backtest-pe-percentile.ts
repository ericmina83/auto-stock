/**
 * Research script (not a served feature): standalone test of a *valuation-based* entry
 * signal — "this stock's PE today is unusually low relative to its own history" — as an
 * alternative/complement to the price-action "at support" signal tested in
 * backtest-support.ts. See README.md "Roadmap: 3-month / 7% return goal" for context.
 *
 * Rationale (from discussion): dividend yield is a noisy "cheapness" signal because
 * payout is a discretionary board decision (a struggling company can keep paying to
 * avoid signaling trouble, inflating yield on a falling price — the "yield trap" this
 * project already found evidence of). PE ties valuation directly to earnings, so a
 * stock's *own* PE percentile — not an absolute "PE < 20" cutoff, which doesn't account
 * for structurally different normal PE levels across sectors — is tested here as the
 * "is this genuinely cheap right now" signal instead.
 *
 * Business quality gate: operating margin (營業利益率) > 0, ranked by operating margin
 * descending — not revenue growth. Revenue growth % ranking was tried first and
 * rejected: it surfaced small construction/real-estate developers and brokerages whose
 * revenue is lumpy/base-effect-prone (one company showed a 161,966% cumulative
 * "growth" that was a statistical artifact, not business quality). Operating margin is
 * a ratio of same-period figures, not a year-over-year comparison, so it isn't subject
 * to the same small-base blowups, and — being computed purely from core operating
 * income — it structurally excludes non-operating noise (asset sales, investment
 * gains, FX). Revenue growth (not shrinking) is kept as a secondary gate, not the
 * ranking key. Non-operating share of pre-tax profit is also computed and flagged
 * (not hard-excluded) so earnings propped up by one-off items are visible, not hidden.
 *
 * Valuation is meant to be the *timing* signal, not the quality filter, so there's
 * still no PE/PB/yield gate on the universe itself.
 *
 * This is deliberately simpler than backtest-support.ts: no stop-loss/target/entry
 * confirmation, just "when PE hits a new low percentile, what does the forward N-day
 * return look like" — the same first-pass question asked of the support signal
 * originally, before any tuning.
 *
 * Usage: pnpm --filter @auto-stock/backend backtest:pe-percentile
 */
import { NestFactory } from '@nestjs/core';
import { DailyOhlcv, Market } from '@auto-stock/shared';
import { AppModule } from '../src/app.module';
import { MarketDataService } from '../src/market-data/market-data.service';
import { PriceHistoryService } from '../src/market-data/price-history.service';
import { ProfitabilityService } from '../src/market-data/profitability.service';
import { RevenueService } from '../src/market-data/revenue.service';
import {
  DailyValuation,
  ValuationHistoryService,
} from '../src/market-data/valuation-history.service';

const UNIVERSE_LIMIT = 20;
const HISTORY_MONTHS = 24;
// NT$ thousands; excludes near-zero-revenue investment-holding-type companies where
// any ratio (growth rate, margin) can blow up on a tiny denominator — same root cause
// as the construction-developer and 能率亞洲/鑽石投資-style distortions found earlier,
// generalized: the fix isn't picking a different ratio, it's requiring a real business.
const MIN_MONTHLY_REVENUE = 50_000; // NT$50 million/month
const MIN_VALUATION_HISTORY = 120; // ~6 months before trusting a percentile at all
const PE_PERCENTILE_THRESHOLD = 0.2; // bottom 20% of this stock's own observed PE range
const FORWARD_HOLD_DAYS = 63; // ~3 trading months
const NON_OPERATING_FLAG_THRESHOLD = 40; // % of pre-tax profit from non-operating items
const STOP_LOSS_PCT = 4; // matches backtest-support.ts, for comparability
const TARGET_PCT = 8;
const REQUEST_DELAY_MS = 300;

interface Signal {
  market: string;
  code: string;
  name: string;
  signalDate: string;
  peRatio: number;
  peePercentileRank: number; // 0-1, where this PE ranks among all observed so far
  entryPrice: number;
  /** Raw outcome: hold exactly FORWARD_HOLD_DAYS, no risk management — shows the true,
   * uncapped distribution (including rare large winners), but not what a real position
   * would experience without discipline. */
  rawExitDate: string;
  rawExitPrice: number;
  rawReturnPct: number;
  /** Managed outcome: same stop-loss/target/timeout simulation as backtest-support.ts,
   * so the two signals' risk-adjusted results are comparable. */
  managedExitDate: string;
  managedExitPrice: number;
  managedReturnPct: number;
  managedExitReason: 'target' | 'stop' | 'timeout';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fraction of `sortedHistory` at or below `value` — 0 = lowest ever seen, 1 = highest. */
function percentileRank(sortedHistory: number[], value: number): number {
  let count = 0;
  for (const v of sortedHistory) {
    if (v <= value) count++;
    else break;
  }
  return count / sortedHistory.length;
}

/**
 * Walks a stock's valuation history day by day; whenever PE transitions into the
 * bottom `PE_PERCENTILE_THRESHOLD` of everything observed so far, records a signal and
 * measures two outcomes from the price history: the raw uncapped return after holding
 * exactly FORWARD_HOLD_DAYS, and a stop-loss/target-managed return (same mechanics as
 * backtest-support.ts) so the two are directly comparable.
 */
function findSignals(
  valuations: DailyValuation[],
  bars: DailyOhlcv[],
  barIndexByDate: Map<string, number>,
): Omit<Signal, 'market' | 'code' | 'name'>[] {
  const signals: Omit<Signal, 'market' | 'code' | 'name'>[] = [];
  const observedPe: number[] = [];
  let wasCheap = false;

  for (let i = 0; i < valuations.length; i++) {
    const v = valuations[i];
    if (v.peRatio === null || v.peRatio <= 0) {
      wasCheap = false;
      continue;
    }

    if (observedPe.length >= MIN_VALUATION_HISTORY) {
      const sorted = [...observedPe].sort((a, b) => a - b);
      const rank = percentileRank(sorted, v.peRatio);
      const isCheap = rank <= PE_PERCENTILE_THRESHOLD;

      if (isCheap && !wasCheap) {
        const entryIndex = barIndexByDate.get(v.date);
        if (entryIndex !== undefined) {
          const entry = bars[entryIndex];
          const maxIndex = Math.min(
            bars.length - 1,
            entryIndex + FORWARD_HOLD_DAYS,
          );

          const rawExit = bars[maxIndex];
          const rawReturnPct =
            Math.round(
              ((rawExit.close - entry.close) / entry.close) * 10000,
            ) / 100;

          const stopPrice = entry.close * (1 - STOP_LOSS_PCT / 100);
          const targetPrice = entry.close * (1 + TARGET_PCT / 100);
          let managedExitIndex = maxIndex;
          let managedExitReason: Signal['managedExitReason'] = 'timeout';
          for (let j = entryIndex + 1; j <= maxIndex; j++) {
            if (bars[j].low <= stopPrice) {
              managedExitIndex = j;
              managedExitReason = 'stop';
              break;
            }
            if (bars[j].high >= targetPrice) {
              managedExitIndex = j;
              managedExitReason = 'target';
              break;
            }
          }
          const managedExitBar = bars[managedExitIndex];
          const managedExitPrice =
            managedExitReason === 'stop'
              ? stopPrice
              : managedExitReason === 'target'
                ? targetPrice
                : managedExitBar.close;
          const managedReturnPct =
            Math.round(
              ((managedExitPrice - entry.close) / entry.close) * 10000,
            ) / 100;

          signals.push({
            signalDate: v.date,
            peRatio: v.peRatio,
            peePercentileRank: Math.round(rank * 100) / 100,
            entryPrice: entry.close,
            rawExitDate: rawExit.date,
            rawExitPrice: rawExit.close,
            rawReturnPct,
            managedExitDate: managedExitBar.date,
            managedExitPrice: Math.round(managedExitPrice * 100) / 100,
            managedReturnPct,
            managedExitReason,
          });
        }
      }
      wasCheap = isCheap;
    }

    observedPe.push(v.peRatio);
  }

  return signals;
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

/**
 * Prints stats for one return definition (raw uncapped vs. stop/target-managed) over
 * the same signal set, via `getReturn`, so the two are reported in a directly
 * comparable form.
 */
function report(
  signals: Signal[],
  label: string,
  getReturn: (s: Signal) => number,
  showExitReasons = false,
): void {
  console.log(`\n=== ${label} ===`);
  console.log(`總訊號數: ${signals.length}`);
  if (signals.length === 0) {
    console.log('沒有產生任何訊號,無法統計。');
    return;
  }

  const wins = signals.filter((s) => getReturn(s) > 0);
  const hitGoal = signals.filter((s) => getReturn(s) >= 7);
  const avgReturn =
    signals.reduce((sum, s) => sum + getReturn(s), 0) / signals.length;
  const sortedReturns = signals.map(getReturn).sort((a, b) => a - b);

  console.log(
    `勝率 (報酬 > 0%): ${((wins.length / signals.length) * 100).toFixed(1)}%`,
  );
  console.log(
    `達成 7% 目標的比例: ${((hitGoal.length / signals.length) * 100).toFixed(1)}%`,
  );

  if (showExitReasons) {
    const targetHits = signals.filter((s) => s.managedExitReason === 'target');
    const stopHits = signals.filter((s) => s.managedExitReason === 'stop');
    const timeouts = signals.filter((s) => s.managedExitReason === 'timeout');
    console.log(
      `出場原因 — 停利: ${targetHits.length} (${((targetHits.length / signals.length) * 100).toFixed(1)}%) ｜ 停損: ${stopHits.length} (${((stopHits.length / signals.length) * 100).toFixed(1)}%) ｜ 到期: ${timeouts.length} (${((timeouts.length / signals.length) * 100).toFixed(1)}%)`,
    );
  }

  console.log(`平均報酬: ${avgReturn.toFixed(2)}%`);
  console.log(`中位數報酬: ${percentile(sortedReturns, 0.5).toFixed(2)}%`);
  console.log(
    `分布 — 最差: ${sortedReturns[0].toFixed(2)}% ｜ P25: ${percentile(sortedReturns, 0.25).toFixed(2)}% ｜ P75: ${percentile(sortedReturns, 0.75).toFixed(2)}% ｜ 最佳: ${sortedReturns[sortedReturns.length - 1].toFixed(2)}%`,
  );

  console.log('個股明細:');
  const byStock = new Map<string, Signal[]>();
  for (const signal of signals) {
    const key = `${signal.market} ${signal.code} ${signal.name}`;
    if (!byStock.has(key)) byStock.set(key, []);
    byStock.get(key)!.push(signal);
  }
  for (const [key, stockSignals] of byStock) {
    const avg =
      stockSignals.reduce((sum, s) => sum + getReturn(s), 0) /
      stockSignals.length;
    console.log(
      `  ${key}: ${stockSignals.length} 個訊號, 平均報酬 ${avg.toFixed(2)}%`,
    );
  }
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: false,
  });

  try {
    const marketData = app.get(MarketDataService);
    const revenueService = app.get(RevenueService);
    const profitabilityService = app.get(ProfitabilityService);
    const valuationHistory = app.get(ValuationHistoryService);
    const priceHistory = app.get(PriceHistoryService);

    console.log('抓取今日市場快照、營收與獲利能力資料...');
    const [metrics, revenues, profitability] = await Promise.all([
      marketData.fetchAll(),
      revenueService.fetchAll(),
      profitabilityService.fetchAll(),
    ]);
    const revenueByKey = new Map(
      revenues.map((r) => [`${r.market}-${r.code}`, r]),
    );
    const profitabilityByKey = new Map(
      profitability.map((p) => [`${p.market}-${p.code}`, p]),
    );

    // Primary gate: operating margin > 0 (core business actually profitable — a ratio
    // of same-period figures, so it isn't distorted by small-base YoY% blowups the way
    // revenue growth is). Secondary gate: revenue not shrinking. Ranked by operating
    // margin, not growth rate, so lumpy-revenue names don't dominate the sort.
    const universe = metrics
      .filter((metric) => {
        const revenue = revenueByKey.get(`${metric.market}-${metric.code}`);
        const profit = profitabilityByKey.get(
          `${metric.market}-${metric.code}`,
        );
        const operatingMargin = profit?.operatingMarginPct ?? -Infinity;
        return (
          operatingMargin > 0 &&
          operatingMargin <= 100 && // >100% isn't a real operating margin — likely an
          // investment-holding-style company booking equity-method gains as "operating
          // income," not a tiny-base artifact (verified: these names have real revenue)
          (revenue?.cumulativeYoyGrowthPct ?? -Infinity) >= 0 &&
          (revenue?.monthlyRevenue ?? 0) >= MIN_MONTHLY_REVENUE
        );
      })
      .sort(
        (a, b) =>
          (profitabilityByKey.get(`${b.market}-${b.code}`)
            ?.operatingMarginPct ?? 0) -
          (profitabilityByKey.get(`${a.market}-${a.code}`)
            ?.operatingMarginPct ?? 0),
      )
      .slice(0, UNIVERSE_LIMIT);

    console.log(
      `母體共 ${universe.length} 檔 (營業利益率>0 且營收未萎縮且月營收≥${(MIN_MONTHLY_REVENUE / 1000).toFixed(0)}百萬,依營業利益率排序):`,
    );
    for (const stock of universe) {
      const revenue = revenueByKey.get(`${stock.market}-${stock.code}`);
      const profit = profitabilityByKey.get(`${stock.market}-${stock.code}`);
      const flag =
        (profit?.nonOperatingSharePct ?? 0) >= NON_OPERATING_FLAG_THRESHOLD
          ? ` ⚠️業外佔比${profit!.nonOperatingSharePct!.toFixed(0)}%`
          : '';
      const monthlyRevenueM = revenue?.monthlyRevenue
        ? (revenue.monthlyRevenue / 1000).toFixed(0)
        : '?';
      console.log(
        `  ${stock.market} ${stock.code} ${stock.name} [${profit?.industry ?? '?'}] 月營收=${monthlyRevenueM}百萬 營業利益率=${profit?.operatingMarginPct?.toFixed(1)}% 淨利率=${profit?.netMarginPct?.toFixed(1)}% 營收年增率=${revenue?.cumulativeYoyGrowthPct?.toFixed(1)}%${flag}`,
      );
    }

    const allSignals: Signal[] = [];
    for (const stock of universe) {
      console.log(
        `抓取 ${stock.market} ${stock.code} ${stock.name} 的歷史估值與價量...`,
      );
      let valuations: DailyValuation[];
      let bars: Awaited<ReturnType<typeof priceHistory.fetchHistory>>;
      try {
        [valuations, bars] = await Promise.all([
          valuationHistory.fetchHistory(
            stock.market as Market,
            stock.code,
            HISTORY_MONTHS,
          ),
          priceHistory.fetchHistory(
            stock.market as Market,
            stock.code,
            HISTORY_MONTHS,
          ),
        ]);
      } catch (error) {
        console.warn(`  抓取失敗: ${(error as Error).message}`);
        continue;
      }
      await sleep(REQUEST_DELAY_MS);

      if (valuations.length < MIN_VALUATION_HISTORY + 20 || bars.length === 0) {
        console.log(`  歷史資料不足 (估值 ${valuations.length} 天),略過`);
        continue;
      }

      const barIndexByDate = new Map(bars.map((b, index) => [b.date, index]));
      const signals = findSignals(valuations, bars, barIndexByDate);
      console.log(`  找到 ${signals.length} 個訊號`);
      for (const signal of signals) {
        allSignals.push({
          market: stock.market,
          code: stock.code,
          name: stock.name,
          ...signal,
        });
      }
    }

    report(
      allSignals,
      `原始 (無停損,持有${FORWARD_HOLD_DAYS}個交易日)`,
      (s) => s.rawReturnPct,
    );
    report(
      allSignals,
      `加停損/停利 (停損${STOP_LOSS_PCT}% / 停利${TARGET_PCT}%)`,
      (s) => s.managedReturnPct,
      true,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
