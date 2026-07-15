/**
 * Research script (not a served feature): backtests the "quality fundamentals + at
 * support" signal against real TWSE/TPEx history to check whether it's plausible to
 * hit a 7% return within a 3-month holding window. See README.md "Roadmap: 3-month /
 * 7% return goal" for the context and the caveats on data limitations.
 *
 * Important limitation: TWSE/TPEx only expose *current* dividend yield/PE/PB via free
 * API, not a historical archive, so this uses *today's* quality-fundamentals universe
 * and backtests the *support* entry (which has full price history) against it. This is
 * a proxy, not a true point-in-time backtest — treat results as indicative, not exact.
 *
 * Usage: pnpm --filter @auto-stock/backend backtest:support
 */
import { NestFactory } from '@nestjs/core';
import { DailyOhlcv, Market, StockMetric } from '@auto-stock/shared';
import { AppModule } from '../src/app.module';
import {
  DividendEventRecord,
  DividendsService,
} from '../src/dividends/dividends.service';
import { MarketDataService } from '../src/market-data/market-data.service';
import { PriceHistoryService } from '../src/market-data/price-history.service';
import { RevenueService } from '../src/market-data/revenue.service';
import {
  DEFAULT_QUALITY_OPTIONS,
  isQualityFundamental,
} from '../src/screens/fundamental-quality';
import { analyzeSupport } from '../src/screens/support';

/**
 * Approximate large-cap / 0050-style comparison pool (hand-picked, not live-fetched —
 * there's no free API for current index constituents, and exact membership isn't the
 * point here). Used to sanity-check whether results on the dynamically-selected
 * high-yield small/mid-cap universe are a real edge or an artifact of that universe
 * being picked by today's snapshot (see README "why compare against large caps").
 */
const LARGE_CAP_CANDIDATES = [
  '2330',
  '2317',
  '2454',
  '2412',
  '2882',
  '2881',
  '2891',
  '2886',
  '5880',
  '2892',
  '2884',
  '2880',
  '2887',
  '2890',
  '1216',
  '1301',
  '1303',
  '1326',
  '6505',
  '2002',
  '2207',
  '2308',
  '2382',
  '3711',
  '2357',
  '3008',
  '2379',
  '3034',
  '2395',
  '9910',
];

/**
 * Reconstructs what a stock's trailing annualized dividend yield actually was on a
 * given historical date, using only dividend decisions disclosed on or before that
 * date (TWSE's t187ap45_L archive, ~15 months deep) and the historical price on that
 * date — i.e. what someone watching the market on that day could have known, unlike
 * today's snapshot yield which reflects the payout picture as of *today*.
 *
 * TWSE-only: TPEx has no equivalent decision archive (see dividends.service.ts), so
 * this returns null for TPEx stocks and callers should treat that as "unverifiable,"
 * not "fails the gate."
 */
function reconstructedYieldAt(
  events: DividendEventRecord[],
  date: string,
  price: number,
): number | null {
  if (!(price > 0)) return null;
  const knownByDate = events
    .filter(
      (e) =>
        e.eventDate !== null && e.eventDate <= date && e.cashDividend !== null,
    )
    .sort((a, b) => (a.eventDate! > b.eventDate! ? -1 : 1));
  if (knownByDate.length === 0) return null;

  const latest = knownByDate[0];
  const multiplier = latest.periodLabel.includes('季')
    ? 4
    : latest.periodLabel === '上半年' || latest.periodLabel === '下半年'
      ? 2
      : 1; // '年度' or unrecognized — treat the disclosed figure as already annual
  const annualDividend = latest.cashDividend! * multiplier;
  return (annualDividend / price) * 100;
}

const UNIVERSE_LIMIT = 15;
const HISTORY_MONTHS = 24;
const STOP_LOSS_PCT = 4; // exit if price falls this far below entry
const TARGET_PCT = 8; // exit if price rises this far above entry (the "7% goal" plus margin)
const MAX_HOLD_DAYS = 63; // ~3 trading months; forces a time-based exit if neither hits
const MIN_TRAILING_BARS = 250; // require ~a year of history before trusting a signal (MA240 needs it)
const REQUEST_DELAY_MS = 300; // be gentle with the public STOCK_DAY/tradingStock endpoints
const CONFIRMATION_WINDOW_DAYS = 10; // days allowed for the "no new low" confirmation to arrive
const VOLUME_LOOKBACK_DAYS = 20; // window used to compute "normal" volume before the touch
const VOLUME_SPIKE_MULTIPLIER = 1.2; // entry-day volume must exceed this × the baseline average

interface Trade {
  market: string;
  code: string;
  name: string;
  signalDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  exitReason: 'target' | 'stop' | 'timeout';
  returnPct: number;
  holdDays: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Average volume over the `lookback` days strictly before `endIndexExclusive`. */
function averageVolume(
  bars: DailyOhlcv[],
  endIndexExclusive: number,
  lookback: number,
): number {
  const start = Math.max(0, endIndexExclusive - lookback);
  const slice = bars.slice(start, endIndexExclusive);
  if (slice.length === 0) return 0;
  return slice.reduce((sum, bar) => sum + bar.volume, 0) / slice.length;
}

interface ConfirmationOptions {
  /** Delay entry until price stops making new lows since the touch (vs. buying on touch). */
  requireNoNewLow: boolean;
  /** On top of "no new low," also require the confirmation day's volume to spike above
   * the pre-touch baseline — real buying showing up, not just a quiet drift off the low. */
  requireVolumeConfirmation: boolean;
}

/**
 * Scans forward from a support touch for the first day that (a) does *not* make a new
 * low relative to the lowest point seen since the touch, and — if requested — (b) shows
 * a volume spike over the pre-touch baseline, i.e. real buying, not just a quiet pause.
 * Returns null if no such day arrives within CONFIRMATION_WINDOW_DAYS (the dip never
 * actually held, so no trade is taken).
 */
function findConfirmationIndex(
  bars: DailyOhlcv[],
  touchIndex: number,
  options: ConfirmationOptions,
): number | null {
  let runningMinLow = bars[touchIndex].low;
  const searchEnd = Math.min(
    bars.length - 1,
    touchIndex + CONFIRMATION_WINDOW_DAYS,
  );
  const baselineVolume = averageVolume(bars, touchIndex, VOLUME_LOOKBACK_DAYS);

  for (let j = touchIndex + 1; j <= searchEnd; j++) {
    if (bars[j].low >= runningMinLow) {
      // "反轉爆量" means a bullish day on above-average volume — real buying pushing
      // price up, not just high volume in general (which a panic-selling day would
      // also show, and that's the opposite of a confirmed reversal).
      const volumeOk =
        !options.requireVolumeConfirmation ||
        (bars[j].close > bars[j].open &&
          bars[j].volume >= baselineVolume * VOLUME_SPIKE_MULTIPLIER);
      if (volumeOk) return j;
    } else {
      runningMinLow = Math.min(runningMinLow, bars[j].low);
    }
  }
  return null;
}

/** Point-in-time dividend-yield gate applied at the touch date, not today's snapshot. */
interface PointInTimeYieldCheck {
  events: DividendEventRecord[]; // this stock's disclosed dividend events (empty for TPEx)
  minYield: number;
}

interface SimulationResult {
  trades: Omit<Trade, 'market' | 'code' | 'name'>[];
  /** Touches that would have been taken but failed the point-in-time yield check —
   * i.e. signals the naive today's-snapshot approach over-credits. */
  rejectedForStaleYield: number;
}

/**
 * Walks a stock's full bar history day by day, re-running the support detector on the
 * trailing window each time (exactly as the live screen would see it), and opens a
 * simulated trade whenever price transitions into "at support." Each trade exits at
 * whichever of stop-loss / target / max-hold happens first.
 *
 * When `options.requireNoNewLow` is set, entry is delayed from the touch day until the
 * confirmation described above — testing whether waiting for the dip to actually hold
 * (rather than buying on first touch) improves the outcome. If confirmation never
 * arrives within the window, the signal is skipped entirely (no trade).
 *
 * When `pointInTimeYield` is supplied, a touch is only accepted if the *reconstructed*
 * yield on that historical date also clears the threshold — catching signals that only
 * look like "quality" because of today's snapshot, not because the stock was actually
 * high-yield back when the touch happened.
 */
function simulateTrades(
  bars: DailyOhlcv[],
  options: ConfirmationOptions,
  pointInTimeYield?: PointInTimeYieldCheck,
): SimulationResult {
  const trades: Omit<Trade, 'market' | 'code' | 'name'>[] = [];
  let rejectedForStaleYield = 0;
  let wasAtSupport = false;
  let i = MIN_TRAILING_BARS;

  while (i < bars.length - 1) {
    const trailing = bars.slice(0, i + 1);
    const analysis = analyzeSupport(trailing);
    const atSupport = analysis?.atSupport ?? false;

    if (atSupport && !wasAtSupport) {
      const touchIndex = i;

      if (pointInTimeYield) {
        const yieldAtTouch = reconstructedYieldAt(
          pointInTimeYield.events,
          bars[touchIndex].date,
          bars[touchIndex].close,
        );
        // null = unverifiable (no disclosure yet, or no archive for this market) —
        // treated as failing, same as the live gate treats a missing metric as failing.
        if (yieldAtTouch === null || yieldAtTouch < pointInTimeYield.minYield) {
          rejectedForStaleYield++;
          wasAtSupport = false;
          i++;
          continue;
        }
      }

      const entryIndex = options.requireNoNewLow
        ? findConfirmationIndex(bars, touchIndex, options)
        : touchIndex;

      if (entryIndex === null) {
        // confirmation never arrived within the window — the dip didn't hold, skip it.
        i = Math.min(bars.length - 1, touchIndex + CONFIRMATION_WINDOW_DAYS);
        wasAtSupport = false;
        continue;
      }

      const entry = bars[entryIndex];
      const stopPrice = entry.close * (1 - STOP_LOSS_PCT / 100);
      const targetPrice = entry.close * (1 + TARGET_PCT / 100);
      const maxIndex = Math.min(bars.length - 1, entryIndex + MAX_HOLD_DAYS);

      let exitIndex = maxIndex;
      let exitReason: Trade['exitReason'] = 'timeout';
      for (let j = entryIndex + 1; j <= maxIndex; j++) {
        if (bars[j].low <= stopPrice) {
          exitIndex = j;
          exitReason = 'stop';
          break;
        }
        if (bars[j].high >= targetPrice) {
          exitIndex = j;
          exitReason = 'target';
          break;
        }
      }

      const exitBar = bars[exitIndex];
      const exitPrice =
        exitReason === 'stop'
          ? stopPrice
          : exitReason === 'target'
            ? targetPrice
            : exitBar.close;
      const returnPct = ((exitPrice - entry.close) / entry.close) * 100;

      trades.push({
        signalDate: entry.date,
        entryPrice: entry.close,
        exitDate: exitBar.date,
        exitPrice: Math.round(exitPrice * 100) / 100,
        exitReason,
        returnPct: Math.round(returnPct * 100) / 100,
        holdDays: exitIndex - entryIndex,
      });

      // jump past this trade so overlapping holds on the same stock aren't double-counted
      i = exitIndex;
      wasAtSupport = false;
      continue;
    }

    wasAtSupport = atSupport;
    i++;
  }

  return { trades, rejectedForStaleYield };
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

function report(trades: Trade[], label: string): void {
  console.log(`\n=== 回測結果: ${label} ===`);
  console.log(`總交易數: ${trades.length}`);
  if (trades.length === 0) {
    console.log('沒有產生任何訊號,無法統計。');
    return;
  }

  const wins = trades.filter((t) => t.returnPct > 0);
  const hitGoal = trades.filter((t) => t.returnPct >= 7);
  const targetHits = trades.filter((t) => t.exitReason === 'target');
  const stopHits = trades.filter((t) => t.exitReason === 'stop');
  const timeouts = trades.filter((t) => t.exitReason === 'timeout');
  const avgReturn = trades.reduce((s, t) => s + t.returnPct, 0) / trades.length;
  const avgHoldDays =
    trades.reduce((s, t) => s + t.holdDays, 0) / trades.length;
  const sortedReturns = [...trades]
    .map((t) => t.returnPct)
    .sort((a, b) => a - b);

  console.log(
    `勝率 (報酬 > 0%): ${((wins.length / trades.length) * 100).toFixed(1)}%`,
  );
  console.log(
    `達成 7% 目標的比例: ${((hitGoal.length / trades.length) * 100).toFixed(1)}%`,
  );
  console.log(
    `出場原因 — 停利: ${targetHits.length} (${((targetHits.length / trades.length) * 100).toFixed(1)}%) ｜ 停損: ${stopHits.length} (${((stopHits.length / trades.length) * 100).toFixed(1)}%) ｜ 到期: ${timeouts.length} (${((timeouts.length / trades.length) * 100).toFixed(1)}%)`,
  );
  console.log(`平均報酬: ${avgReturn.toFixed(2)}%`);
  console.log(`中位數報酬: ${percentile(sortedReturns, 0.5).toFixed(2)}%`);
  console.log(
    `分布 — 最差: ${sortedReturns[0].toFixed(2)}% ｜ P25: ${percentile(sortedReturns, 0.25).toFixed(2)}% ｜ P75: ${percentile(sortedReturns, 0.75).toFixed(2)}% ｜ 最佳: ${sortedReturns[sortedReturns.length - 1].toFixed(2)}%`,
  );
  console.log(`平均持有天數: ${avgHoldDays.toFixed(1)} 個交易日`);

  console.log('\n個股明細:');
  const byStock = new Map<string, Trade[]>();
  for (const trade of trades) {
    const key = `${trade.market} ${trade.code} ${trade.name}`;
    if (!byStock.has(key)) byStock.set(key, []);
    byStock.get(key)!.push(trade);
  }
  for (const [key, stockTrades] of byStock) {
    const avg =
      stockTrades.reduce((s, t) => s + t.returnPct, 0) / stockTrades.length;
    console.log(
      `  ${key}: ${stockTrades.length} 筆交易, 平均報酬 ${avg.toFixed(2)}%`,
    );
  }
}

const CONFIRMATION_VARIANTS: { label: string; options: ConfirmationOptions }[] =
  [
    {
      label: '無確認 (原本,碰到就進場)',
      options: { requireNoNewLow: false, requireVolumeConfirmation: false },
    },
    {
      label: '加入「不破新低」確認',
      options: { requireNoNewLow: true, requireVolumeConfirmation: false },
    },
    {
      label: '加入「不破新低」+「反轉爆量」確認',
      options: { requireNoNewLow: true, requireVolumeConfirmation: true },
    },
  ];

/**
 * Runs all three confirmation variants against one universe and prints a report per
 * variant. When `dividendEventsByCode` is supplied, also runs a fourth comparison —
 * the best variant (no-new-low + volume) gated by the *reconstructed point-in-time*
 * yield instead of today's snapshot — restricted to TWSE (the only market with a
 * dividend-decision archive), against a same-subset baseline for a fair comparison.
 */
async function runBacktestForUniverse(
  universeLabel: string,
  universe: StockMetric[],
  priceHistory: PriceHistoryService,
  dividendEventsByCode?: Map<string, DividendEventRecord[]>,
): Promise<void> {
  console.log(
    `\n########## 母體: ${universeLabel} (${universe.length} 檔) ##########`,
  );
  const tradesByVariant: Trade[][] = CONFIRMATION_VARIANTS.map(() => []);
  const pointInTimeTrades: Trade[] = [];
  let totalRejectedForStaleYield = 0;
  let pointInTimeStockCount = 0;

  for (const stock of universe) {
    console.log(
      `抓取 ${stock.market} ${stock.code} ${stock.name} 的歷史價量...`,
    );
    let bars: DailyOhlcv[];
    try {
      bars = await priceHistory.fetchHistory(
        stock.market,
        stock.code,
        HISTORY_MONTHS,
      );
    } catch (error) {
      console.warn(`  抓取失敗: ${(error as Error).message}`);
      continue;
    }
    await sleep(REQUEST_DELAY_MS);

    if (bars.length < MIN_TRAILING_BARS + 20) {
      console.log(`  歷史資料不足 (${bars.length} 根 K 棒),略過`);
      continue;
    }

    const counts: string[] = [];
    CONFIRMATION_VARIANTS.forEach((variant, index) => {
      const { trades } = simulateTrades(bars, variant.options);
      counts.push(`${variant.label}: ${trades.length} 筆`);
      for (const trade of trades) {
        tradesByVariant[index].push({
          market: stock.market,
          code: stock.code,
          name: stock.name,
          ...trade,
        });
      }
    });

    if (dividendEventsByCode && stock.market === Market.TWSE) {
      pointInTimeStockCount++;
      const events = dividendEventsByCode.get(stock.code) ?? [];
      const { trades, rejectedForStaleYield } = simulateTrades(
        bars,
        { requireNoNewLow: true, requireVolumeConfirmation: true },
        { events, minYield: DEFAULT_QUALITY_OPTIONS.minDividendYield },
      );
      totalRejectedForStaleYield += rejectedForStaleYield;
      for (const trade of trades) {
        pointInTimeTrades.push({
          market: stock.market,
          code: stock.code,
          name: stock.name,
          ...trade,
        });
      }
      counts.push(
        `+歷史殖利率把關: ${trades.length} 筆 (被拒 ${rejectedForStaleYield})`,
      );
    }

    console.log(`  ${counts.join(' ｜ ')}`);
  }

  CONFIRMATION_VARIANTS.forEach((variant, index) => {
    report(tradesByVariant[index], `${universeLabel} — ${variant.label}`);
  });

  if (dividendEventsByCode) {
    const bestVariantTwseOnly = tradesByVariant[2].filter(
      (t) => t.market === (Market.TWSE as string),
    );
    console.log(
      `\n[歷史殖利率把關] ${pointInTimeStockCount} 檔 TWSE 股票納入檢查,共 ${totalRejectedForStaleYield} 次「碰支撐」訊號因為當時的殖利率其實還不到 4%(是今天才變高)而被拒絕。`,
    );
    report(
      bestVariantTwseOnly,
      `${universeLabel} — 不破新低+反轉爆量 (僅TWSE子集,對照組,未加歷史殖利率把關)`,
    );
    report(
      pointInTimeTrades,
      `${universeLabel} — 不破新低+反轉爆量 + 歷史殖利率把關 (僅TWSE)`,
    );
  }
}

async function bootstrap(): Promise<void> {
  // Step 17 fix: 'error'/'warn' surfaces fetch failures instead of silencing them
  // entirely (see backtest-pe-percentile.ts's bootstrap() for the bug this masked).
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const marketData = app.get(MarketDataService);
    const priceHistory = app.get(PriceHistoryService);
    const revenueService = app.get(RevenueService);
    const dividendsService = app.get(DividendsService);

    console.log('抓取今日市場快照以決定回測母體...');
    const [metrics, revenues, dividendEvents] = await Promise.all([
      marketData.fetchAll(),
      revenueService.fetchAll(),
      dividendsService.fetchAll(),
    ]);
    const dividendEventsByCode = new Map<string, DividendEventRecord[]>();
    for (const event of dividendEvents) {
      if (event.market !== Market.TWSE) continue; // only TWSE has the decision archive
      const list = dividendEventsByCode.get(event.code) ?? [];
      list.push(event);
      dividendEventsByCode.set(event.code, list);
    }
    const revenueByKey = new Map(
      revenues.map((r) => [`${r.market}-${r.code}`, r]),
    );
    const passesQuality = (metric: StockMetric) => {
      const revenue = revenueByKey.get(`${metric.market}-${metric.code}`);
      return isQualityFundamental(
        metric,
        revenue?.cumulativeYoyGrowthPct ?? null,
      );
    };

    const highYieldUniverse = metrics
      .filter(passesQuality)
      .sort((a, b) => (b.dividendYield ?? 0) - (a.dividendYield ?? 0))
      .slice(0, UNIVERSE_LIMIT);

    console.log(
      `高殖利率母體共 ${highYieldUniverse.length} 檔 (今日基本面優質股 + 營收未萎縮):`,
    );
    for (const stock of highYieldUniverse) {
      const revenue = revenueByKey.get(`${stock.market}-${stock.code}`);
      console.log(
        `  ${stock.market} ${stock.code} ${stock.name} 殖利率=${stock.dividendYield} 累計營收年增率=${revenue?.cumulativeYoyGrowthPct?.toFixed(1)}%`,
      );
    }

    const largeCapUniverse = metrics.filter(
      (metric) =>
        metric.market === Market.TWSE &&
        LARGE_CAP_CANDIDATES.includes(metric.code) &&
        passesQuality(metric),
    );

    console.log(
      `\n大型權值股母體共 ${largeCapUniverse.length} / ${LARGE_CAP_CANDIDATES.length} 檔通過同一套基本面關卡:`,
    );
    for (const stock of largeCapUniverse) {
      const revenue = revenueByKey.get(`${stock.market}-${stock.code}`);
      console.log(
        `  ${stock.market} ${stock.code} ${stock.name} 殖利率=${stock.dividendYield} 累計營收年增率=${revenue?.cumulativeYoyGrowthPct?.toFixed(1)}%`,
      );
    }

    await runBacktestForUniverse(
      '高殖利率中小型股',
      highYieldUniverse,
      priceHistory,
      dividendEventsByCode,
    );
    await runBacktestForUniverse(
      '大型權值股 (0050 概念)',
      largeCapUniverse,
      priceHistory,
      dividendEventsByCode,
    );
  } finally {
    await app.close();
  }
}

bootstrap().catch((error) => {
  console.error(error);
  process.exit(1);
});
