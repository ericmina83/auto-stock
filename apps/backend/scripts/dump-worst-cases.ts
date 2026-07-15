/**
 * One-off helper (not part of the regular backtest) to pull full OHLC + moving-average
 * data for a handful of known worst-case signals, for charting. Re-derives the exact
 * same signals findSignals would produce (same PE ceiling, same trend/support gates) so
 * entry/exit price and date match the real backtest run, then dumps bars with
 * MA10/20/60/120 computed alongside so a chart can overlay them.
 *
 * Usage: node -r ts-node/register/transpile-only scripts/dump-worst-cases.ts
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { PriceHistoryService } from '../src/market-data/price-history.service';
import { ProfitabilityHistoryRepository } from '../src/market-data/profitability-history.repository';
import { RevenueHistoryRepository } from '../src/market-data/revenue-history.repository';
import { ValuationHistoryService } from '../src/market-data/valuation-history.service';
import {
  findSignals,
  sma,
  classifyTrend,
  classifyShortTermTrend,
} from './backtest-pe-percentile';
import { Market } from '@auto-stock/shared';
import * as fs from 'fs';

const HISTORY_MONTHS = 36;
const PE_ABSOLUTE_CEILING = 50;

// Known worst-case signals (from the full backtest log), identified by stock code and
// the signalDate printed in the "基本面通過但仍停損出場" diagnostic list.
const TARGETS: { code: string; signalDate: string }[] = [
  { code: '5525', signalDate: '2026-02-23' },
  { code: '3054', signalDate: '2026-06-08' },
  { code: '5522', signalDate: '2026-06-01' },
];

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const valuationHistory = app.get(ValuationHistoryService);
    const priceHistory = app.get(PriceHistoryService);
    const revenueHistoryRepo = app.get(RevenueHistoryRepository);
    const profitabilityHistoryRepo = app.get(ProfitabilityHistoryRepository);

    const results: unknown[] = [];

    for (const target of TARGETS) {
      console.log(`抓取 ${target.code} ...`);
      const [valuations, bars] = await Promise.all([
        valuationHistory.fetchHistory(Market.TWSE, target.code, HISTORY_MONTHS),
        priceHistory.fetchHistory(Market.TWSE, target.code, HISTORY_MONTHS),
      ]);
      const barIndexByDate = new Map(bars.map((b, index) => [b.date, index]));

      const fundamentalsFromDate = new Date();
      fundamentalsFromDate.setMonth(
        fundamentalsFromDate.getMonth() - (HISTORY_MONTHS + 6),
      );
      const [revenueHistory, profitabilityHistory] = await Promise.all([
        revenueHistoryRepo.findRange(
          Market.TWSE,
          target.code,
          fundamentalsFromDate,
        ),
        profitabilityHistoryRepo.findRange(
          Market.TWSE,
          target.code,
          fundamentalsFromDate,
        ),
      ]);

      const signals = findSignals(
        valuations,
        bars,
        barIndexByDate,
        revenueHistory,
        profitabilityHistory,
        PE_ABSOLUTE_CEILING,
      );

      const match = signals.find((s) => s.signalDate === target.signalDate);
      if (!match) {
        console.warn(`  找不到訊號 ${target.code} ${target.signalDate}`);
        continue;
      }

      const entryIndex = barIndexByDate.get(match.entryDate)!;
      const exitIndex = barIndexByDate.get(match.avgExitDate)!;
      const windowStart = Math.max(0, entryIndex - 80);
      const windowEnd = Math.min(bars.length - 1, exitIndex + 20);

      const series: {
        date: string;
        open: number;
        high: number;
        low: number;
        close: number;
        ma10: number | null;
        ma20: number | null;
        ma60: number | null;
        ma120: number | null;
      }[] = [];
      for (let i = windowStart; i <= windowEnd; i++) {
        series.push({
          date: bars[i].date,
          open: bars[i].open,
          high: bars[i].high,
          low: bars[i].low,
          close: bars[i].close,
          ma10: sma(bars, i, 10),
          ma20: sma(bars, i, 20),
          ma60: sma(bars, i, 60),
          ma120: sma(bars, i, 120),
        });
      }

      // Reconstruct blended avg cost / hard stop price from the trace (avgTrace's last
      // point before exit holds cumulative shares/invested).
      const lastTrace = match.avgTrace[match.avgTrace.length - 1];
      const avgCost = lastTrace.invested / lastTrace.shares;
      const hardStopPrice = avgCost * 0.88;

      results.push({
        code: target.code,
        signalDate: match.signalDate,
        entryDate: match.entryDate,
        entryPrice: match.entryPrice,
        peRatio: match.peRatio,
        trendRegimeAtEntry: classifyTrend(bars, entryIndex),
        shortTermTrendAtEntry: classifyShortTermTrend(bars, entryIndex),
        avgExitDate: match.avgExitDate,
        avgReturnPct: match.avgReturnPct,
        avgAddsUsed: match.avgAddsUsed,
        avgCost,
        hardStopPrice,
        trace: match.avgTrace,
        series,
      });
    }

    fs.writeFileSync('/tmp/worst-cases.json', JSON.stringify(results, null, 2));
    console.log('寫入 /tmp/worst-cases.json');
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
