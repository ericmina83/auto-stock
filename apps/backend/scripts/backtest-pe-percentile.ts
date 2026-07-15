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
 * Out-of-sample check (TODO.md "Strategy validation"): Steps 1-7 tuned every parameter
 * here (revenue floor, margin cap, PE percentile threshold, stop/target) against the
 * same rolling ~24-month window. To check this isn't curve-fit to that specific
 * history, the fetch window is widened to HISTORY_MONTHS and results are reported
 * separately for the SPLIT_MONTHS_AGO-most-recent months (closest to what was actually
 * tuned on) vs. the older remainder (never seen during tuning) — same universe, same
 * formula, same parameters, just measured over a period that wasn't used to pick them.
 * This does *not* fix the separate, already-documented point-in-time bias (the universe
 * itself is still today's snapshot, per Step 4/7) — it only tests temporal robustness of
 * the entry/exit rule given a fixed universe.
 *
 * Step 8 (2026-07-11) found that check split in an interesting way: the *raw* signal
 * generalized (better out-of-sample than on the recent window), but the fixed 4%/8%
 * stop-loss/target did not — its out-of-sample median flipped from a full target hit to
 * a full stop-out, meaning trades that would have recovered by day 63 were getting
 * stopped out along the way. A third outcome, "averaging," is measured alongside raw
 * and stop/target-managed to test a fix raised in discussion: since the quality gate
 * already selects for fundamentally sound businesses, and per Step 1b's own framing ("a
 * falling price in a genuinely healthy business is a buying opportunity, not a risk"), a
 * post-entry dip arguably calls for adding to the position at a better price rather than
 * cutting it. See the ADD_TRIGGER_PCT/MAX_ADDS/HARD_STOP_PCT constants below for the
 * exact mechanics and the position-cap reasoning.
 *
 * Step 9 (2026-07-11) confirmed averaging generalizes far better than the fixed stop
 * (win rate/median barely move between the recent and out-of-sample windows, vs. the
 * fixed stop's collapse) — but flagged that per-trade capital isn't uniform: a trade
 * that used both adds has committed 3x the capital of one that never added. A final
 * pass, `simulateConcurrency`, applies a portfolio-level diversification cap
 * (MAX_CONCURRENT_NAMES below): walks all signals in chronological order and skips one
 * if the name already has an open position or the cap is already full, reporting return
 * stats for the taken signals only. This is *not* a full day-by-day equity/drawdown
 * simulation (that needs mark-to-market across all open positions every trading day, a
 * materially different simulation than this file's per-signal approach) — it only
 * answers "how much deal flow gets left on the table by capping concurrent names," not
 * "what does the portfolio's equity curve/max-drawdown look like." The latter is still
 * open on TODO.md.
 *
 * Step 10 (2026-07-11) found the concurrent-names cap costs deal flow (~42% of signals
 * skipped) but not trade quality (taken subset's stats matched the unconstrained
 * numbers almost exactly) — encouraging, but still didn't answer the actual portfolio
 * equity-curve/max-drawdown question flagged above.
 *
 * Step 11 (2026-07-12) builds that: `simulateAveraging` now also returns a day-by-day
 * `trace` (shares/invested-capital held on each day the position is open), and
 * `simulatePortfolioEquityCurve` uses it to walk every trading day across the whole
 * universe, marking all open positions to market to compute total equity
 * (TOTAL_CAPITAL + realized P&L so far + unrealized P&L of open positions). Peak
 * equity is tracked running; when the drawdown from that peak exceeds
 * DRAWDOWN_TRIP_PCT, new entries are blocked (existing open positions are unaffected —
 * they still exit under their own predetermined rule) until the drawdown recovers to
 * within DRAWDOWN_RESUME_PCT (a narrower hysteresis band, so the breaker doesn't flap
 * on/off right at the trip boundary). New entries are still also gated by the same
 * MAX_CONCURRENT_NAMES/one-position-per-name rule as `simulateConcurrency`.
 * Approximation worth flagging: a day's entry decisions are gated by that same day's
 * own mark-to-market drawdown, not the prior day's close — a same-day look-ahead a
 * live system wouldn't have. Fine for this research pass, not something to carry into
 * a production trading rule as-is.
 *
 * Step 11 (2026-07-12) found two things: the breaker doesn't reduce max drawdown at
 * all (it can only block new entries, not rescue positions already open when a
 * drawdown happens), and — the bigger finding — account-*level* rolling 3-month
 * returns are nowhere near the per-trade numbers (~3%/0.3% of windows hit 7%, vs.
 * ~70-77% of individual trades), because TOTAL_CAPITAL's fully-reserved sizing leaves
 * most capital idle most of the time, diluting sharp per-trade wins into a much
 * gentler account-level curve.
 *
 * Step 12 (2026-07-12), from discussion: replaces the fixed ADD_TRIGGER_PCT spacing
 * with support-level-based add spacing. `computeAddLevels` reuses `analyzeSupport`
 * (built for the support signal, in `src/screens/support.ts`) to find a real support
 * level at least `ADD_TRIGGER_PCT * MAX_ADDS` below the entry price, then evenly
 * divides the entry-to-support distance into MAX_ADDS fixed price levels — e.g. entry
 * 50, support 40, 2 adds → add at 45 and 40. Falls back to the original fixed-percent
 * spacing when no support is found far enough below entry (rather than dropping the
 * signal). Deliberately tested alone, without also changing entry-side confirmation
 * (a separate item on TODO.md), so any change in results is attributable to this one
 * mechanism — same reasoning as Step 2 before Step 3 layered on volume confirmation.
 * Support was found (not fallback) for 73.3% of signals; result was a wash on the
 * full-period aggregate but the strongest out-of-sample number of any variant so far.
 *
 * Step 13 (2026-07-12), from discussion: entry-side trend-regime confirmation.
 * `classifyTrend` labels each day bull/bear/consolidation from MA20/60/120 ordering
 * plus MA20's slope (rising/falling vs. TREND_SLOPE_LOOKBACK_DAYS ago). First cut
 * required "consolidating after a real recent downtrend" — only 20.7% of signals
 * passed (150 → 31), and results were inconclusive at that sample size (full-period
 * win rate barely moved, +1.4pp; the recent-window subset got worse; only the
 * smallest, noisiest out-of-sample subset, n=16, looked meaningfully better). Loosened
 * per discussion to simply excluding signals where the stock is *currently* in a
 * downtrend (regime is bull or consolidation, not bear) — keeps far more signals
 * while still avoiding entries mid-decline. At the time, every signal was still
 * generated and reported as before, with a `passedTrendGate` flag and a parallel
 * report filtered to the subset that passed it, so the filter's effect stayed
 * isolated rather than baked into signal generation itself. Step 18 later folded this
 * check directly into signal generation (see that step's comment above `findSignals`),
 * making the flag and parallel report redundant — removed then.
 *
 * Step 14 (2026-07-12): universe restricted to TWSE (上市) only — TPEX (上櫃) is
 * thinner-traded with wider spreads, so a backtest's simulated fill price is less
 * trustworthy as something actually executable. See README "Universe: TWSE only" for
 * the full rationale. This is a standing decision, not a one-off experiment: TPEX
 * names are excluded from universe selection before any other gate runs.
 *
 * Step 15 (2026-07-13): every step through Step 14 gated the *universe* (which 20
 * stocks even get tested) using today's fundamentals snapshot, applied uniformly
 * across the whole 36-month backtest window — the point-in-time bias flagged since
 * Step 4. Now that `RevenueHistory`/`ProfitabilityHistory` hold a real backfilled
 * archive (see README "Point-in-time fundamentals: FinMind backfill"), each
 * individual *signal* is additionally re-checked against the fundamentals that
 * actually existed at that signal's own date — `passedPointInTimeGate`. This is a
 * deliberately partial fix, not the full one: universe *selection* (which 20 names
 * get walked at all) still uses today's ranking, so a stock that would have ranked in
 * the top 20 eighteen months ago but doesn't today is still never tested. Closing
 * that fully needs cross-sectional re-ranking of the whole ~1,078-stock universe at
 * every historical date, a materially bigger undertaking — see TODO.md. This step
 * only answers "of the signals we already generate, how many still count once
 * fundamentals are checked as of their own date, not today's."
 *
 * Step 16 (2026-07-13), from discussion: PE_ABSOLUTE_CEILING added to the entry
 * trigger itself (not a post-hoc filter, unlike Steps 13/15) — `isCheap` now requires
 * *both* the percentile check (this stock's own bottom 20%) *and* PE <= 50. AND, not
 * a replacement for the percentile leg: dropping percentile in favor of "PE<=50
 * alone" was considered and rejected in discussion — that collapses the signal into
 * "any reasonably-valued quality stock, entry timing irrelevant," losing the
 * dip-timing premise this whole roadmap has tested since Step 1. See the constant's
 * comment for why 50 specifically. Changes signal generation itself, so every
 * downstream stat (support spacing, trend gate, point-in-time gate) reflects the new
 * definition automatically. `findSignals` takes `peCeiling` as a parameter (not a
 * hardcoded read of the constant) specifically so `bootstrap` can call it twice per
 * stock — once with the ceiling, once without — from the *same* fetched
 * valuations/bars for the *same* day's universe. Universe selection is a live,
 * today's-snapshot call, so a naive before/after comparison across two separate runs
 * (different days) would confound the ceiling's effect with ordinary universe drift;
 * this keeps the comparison controlled the same way Step 11 compared the drawdown
 * breaker on vs. off within one run.
 *
 * Step 17 (2026-07-13), from discussion: UNIVERSE_LIMIT widened from 20 to 500 (see
 * the constant's comment) — targets the capital-dilution problem discussed after
 * Step 15/16 (only ~1-2 trades completing per quarter against 6 concurrent slots,
 * most of TOTAL_CAPITAL sitting idle). Deliberately *not* combined with hardening the
 * trend/support-proximity gates from a tag into a real filter in the same step, even
 * though both were raised in the same conversation — changing the universe size and
 * the entry rule at once would confound which change caused any result shift, the
 * same lesson Step 16 already learned the hard way. Universe-size effect gets
 * measured on its own first; gate-hardening is a follow-up step against this new
 * baseline.
 *
 * Usage: pnpm --filter @auto-stock/backend backtest:pe-percentile
 */
import { NestFactory } from '@nestjs/core';
import { DailyOhlcv, Market } from '@auto-stock/shared';
import { AppModule } from '../src/app.module';
import { MarketDataService } from '../src/market-data/market-data.service';
import { PriceHistoryService } from '../src/market-data/price-history.service';
import {
  ProfitabilityHistoryPoint,
  ProfitabilityHistoryRepository,
} from '../src/market-data/profitability-history.repository';
import { ProfitabilityService } from '../src/market-data/profitability.service';
import {
  RevenueHistoryPoint,
  RevenueHistoryRepository,
} from '../src/market-data/revenue-history.repository';
import { analyzeSupport } from '../src/screens/support';
import { RevenueService } from '../src/market-data/revenue.service';
import {
  DailyValuation,
  ValuationHistoryService,
} from '../src/market-data/valuation-history.service';

// Step 17 (2026-07-13): widened from 20 — originally a computational ceiling (every
// stock needed a live price/valuation history fetch; testing hundreds wasn't
// tractable), not a claim that only 20 names were good enough. Now that
// RevenueHistory/ProfitabilityHistory cover all TWSE names (Step 15) and
// StockDailyBar/StockDailyValuation cache price/valuation history after first fetch,
// that ceiling is mostly gone — set high enough to effectively mean "every stock that
// passes the quality gate," not just the top 20 by margin. ~491 TWSE stocks passed
// the gate as of a live check on 2026-07-12; 500 leaves headroom without being
// unbounded. Directly targets the capital-dilution problem from Step 11/discussion:
// more candidate stocks should mean the 6 concurrent slots get filled more often
// instead of sitting idle.
const UNIVERSE_LIMIT = 500;
// Widened from 24 (Steps 1-7) to 36 to leave room for a genuine out-of-sample split
// below — TWSE/TPEx per-stock valuation history is verified back to at least 2023
// (Step 5), so 36 months back stays inside that verified range.
const HISTORY_MONTHS = 36;
// Signals from the most recent SPLIT_MONTHS_AGO months are reported as the "recent"
// window (closest to the ~24-month window Steps 1-7 tuned against); everything older
// is reported as "out-of-sample" — the same formula, applied to history that was never
// used to pick these parameters.
const SPLIT_MONTHS_AGO = 18;
// NT$ thousands; excludes near-zero-revenue investment-holding-type companies where
// any ratio (growth rate, margin) can blow up on a tiny denominator — same root cause
// as the construction-developer and 能率亞洲/鑽石投資-style distortions found earlier,
// generalized: the fix isn't picking a different ratio, it's requiring a real business.
const MIN_MONTHLY_REVENUE = 50_000; // NT$50 million/month
const MIN_VALUATION_HISTORY = 120; // ~6 months before trusting a percentile at all
// Step 16: absolute ceiling alongside the percentile trigger — a stock whose PE has
// *always* been elevated (e.g. 力旺's own bottom-20% works out to PE 89) can still
// pass the percentile check while being objectively expensive. AND, not OR: keeps
// the percentile check as the *timing* trigger (isCheap still only fires on the
// transition into "cheap for this stock," not "PE<=50 all the time" — dropping the
// percentile leg would collapse the signal into "any reasonably-valued quality
// stock, timing irrelevant," a different strategy from the dip-timing premise this
// whole roadmap has tested since Step 1). 50 is close to the semiconductor sector's
// own median PE (45.6, checked live 2026-07-12) — not an arbitrarily tight cutoff.
const PE_ABSOLUTE_CEILING = 50;
const FORWARD_HOLD_DAYS = 63; // ~3 trading months
const NON_OPERATING_FLAG_THRESHOLD = 40; // % of pre-tax profit from non-operating items
const STOP_LOSS_PCT = 4; // matches backtest-support.ts, for comparability
// Step 28 (from discussion): lowered 8 -> 4 so a target hit is easier/faster to reach —
// paired with HOLD_IF_STILL_ELIGIBLE below, which turns this into a floor rather than
// an automatic sell: many quicker +4% cycles compounding over the 3-month window,
// instead of waiting for one +8% move. Also reused as the averaging variant's
// take-profit, off blended cost.
const TARGET_PCT = 4;
const REQUEST_DELAY_MS = 300;

// --- Averaging-down variant (see Step 8 discussion in the doc comment above) ---
// Simulated as dollar-cost averaging: buy one equal-sized (UNIT_SIZE) unit at entry,
// then another each time price drops ADD_TRIGGER_PCT below the current *blended*
// average cost, up to MAX_ADDS times — bounding concentration risk in a single name
// instead of averaging down without limit. Exits fully at TARGET_PCT above the blended
// cost (same number as the fixed-stop variant's target, just measured off a different
// reference price), or at HARD_STOP_PCT below blended cost once MAX_ADDS is used up —
// a "this specific thesis was wrong" bailout, deliberately wider than ADD_TRIGGER_PCT
// since it should rarely trigger, not a tactical stop.
// Known limitation, inherited from the rest of this script: the quality gate is
// today's-snapshot-only (Step 4/7), so there's no point-in-time re-check of
// fundamentals before each add — an add always assumes the original entry's quality
// gate still holds today. Closing this needs the point-in-time snapshot work already
// tracked in TODO.md.
const ADD_TRIGGER_PCT = 4; // drop below blended cost that triggers the next add
const MAX_ADDS = 2; // position cap: initial unit + up to 2 adds = 3 units max
const HARD_STOP_PCT = 12; // final bailout below blended cost, once MAX_ADDS is used up
const UNIT_SIZE = 10_000; // arbitrary NT$ per unit — only the resulting % return matters

// --- Portfolio-level diversification cap (see Step 9 discussion in the doc comment
// above) --- middle of the "diversify across ~5-8 names" range from the original
// 4-step plan (README "Roadmap" intro). Only bounds *concurrent* names — see
// `simulateConcurrency`'s doc comment for what this does and doesn't cover.
const MAX_CONCURRENT_NAMES = 6;

// --- Portfolio equity curve / max-drawdown circuit breaker (Step 11) ---
// TOTAL_CAPITAL is sized as a fully-reserved ceiling — enough for MAX_CONCURRENT_NAMES
// positions to each use every one of their MAX_ADDS adds simultaneously — so a position
// never has to skip an add for lack of capital; equity accounting is then just
// TOTAL_CAPITAL + realized P&L + unrealized P&L, no separate cash-flow bookkeeping.
const TOTAL_CAPITAL = MAX_CONCURRENT_NAMES * (MAX_ADDS + 1) * UNIT_SIZE;
// Because TOTAL_CAPITAL fully covers every open position's worst case (-HARD_STOP_PCT
// each), a single maxed-out losing position only drags total equity down by
// HARD_STOP_PCT * (3 * UNIT_SIZE / TOTAL_CAPITAL) — a few percent, not 12. Reaching
// -10% portfolio-wide needs multiple positions losing badly at once, which is the
// point: this is meant to be a rare, "something is systemically wrong" backstop, not a
// routine brake. A first-pass choice, not yet tuned.
const DRAWDOWN_TRIP_PCT = 10;
const DRAWDOWN_RESUME_PCT = 4; // narrower band so the breaker doesn't flap at the edge

// --- Trend-regime entry confirmation (Step 13) ---
// Bull/bear/consolidation from moving-average ordering + MA20 slope — the same
// building block (SMA) support.ts uses, reimplemented locally so this research script
// doesn't reach into the live support-signal module for something this simple.
const TREND_MA_SHORT = 20;
const TREND_MA_MID = 60;
const TREND_MA_LONG = 120;
const TREND_SLOPE_LOOKBACK_DAYS = 10; // days back MA20 is compared against for rising/falling

// Step 28 (from discussion): the medium-term (20/60/120) trend read is a lagging,
// weeks-to-months structural signal — a stock can still read "bull" on this while its
// most recent few days are in outright freefall (百達-KY's own case: bullish MA
// structure baked in from weeks earlier, crashing -6.5%/day at entry). A second,
// faster classifier (10/20/60) reacts to the last couple of weeks instead — "not bear"
// now passes if *either* read clears, loosening the gate instead of tightening it
// further (same lesson as Step 13: broad beats narrow).
const SHORT_TERM_MA_SHORT = 10;
const SHORT_TERM_MA_MID = 20;
const SHORT_TERM_MA_LONG = 60;
const SHORT_TERM_SLOPE_LOOKBACK_DAYS = 5;

// Step 21 (from discussion): trading days looked back to measure "how much has this
// stock already run up right before entry" — the case-study hypothesis (台汽電/遠雄/
// 百達-KY all ran up hard immediately before the signal, then reversed fast). 20 = the
// same medium-term window used elsewhere in the codebase for momentum context.
const RECENT_RUNUP_LOOKBACK_DAYS = 20;

// Step 22 (from discussion): the box-consolidation composite (long+mid-term bull +
// box + volume + slope, all AND'ed) turned out too restrictive (0.4% pass rate, Step
// 22's own log) and got cancelled — same lesson Step 13 already learned once
// (stacked AND conditions collapse sample size fast; the broad, simple filter beat the
// narrow precise one). Replaced with two independent, separately-tested ideas instead
// of one more composite — tagged only, not combined with each other, so each can be
// judged on its own:
//
// 1. Anti-chase-HIGH: RSI, a bounded momentum oscillator (unlike Step 21's raw %
//    run-up, already tested and rejected at the population level) — reject entries
//    where short-term momentum is already overbought.
// 2. Anti-chase-LOW: require the entry day's own candle to close in the upper half of
//    its range — confirms buyers actually pushed back by end of day, instead of
//    entering while the candle is still closing near its low (the falling-knife case).
const RSI_PERIOD = 14;
const RSI_OVERBOUGHT_THRESHOLD = 70;
const CLOSE_STRENGTH_THRESHOLD = 0.5;

/** Wilder's RSI over `period` days ending at `index` (simple, not exponentially
 * smoothed — fine for a single point-in-time read, not a running series). Null if
 * there isn't enough history. */
export function computeRsi(
  bars: DailyOhlcv[],
  index: number,
  period: number,
): number | null {
  if (index < period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = index - period + 1; i <= index; i++) {
    const change = bars[i].close - bars[i - 1].close;
    if (change > 0) gains += change;
    else losses -= change;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Where the close fell within the day's own high-low range — 0 = closed at the low
 * (weak, sellers won the day), 1 = closed at the high (strong, buyers won the day).
 * Null on a zero-range day (e.g. limit-locked), which can't be judged either way. */
export function closeStrengthPct(bar: DailyOhlcv): number | null {
  const range = bar.high - bar.low;
  if (range <= 0) return null;
  return (bar.close - bar.low) / range;
}

// Step 23 (from discussion): the RSI-ceiling and close-strength filters both came back
// weak or inverted (Step 22) — the close-strength result was the interesting one: a
// WEAK close at support consistently outperformed a strong one across all three
// windows, hinting the real signal might be capitulation (climactic selling), not
// "wait for confirmation." Four new, mutually independent candidates, each tagged and
// reported alone (never AND'ed together — the box-gate/Step 13 lesson): two opposite
// volume hypotheses (does a volume SPIKE mark capitulation, or does volume
// CONTRACTING mark selling exhaustion — 量縮, from the original entry-confirmation
// backlog), and two classic oscillator reversal reads never tested before (RSI
// actually recovering off an oversold low, vs. Step 22's RSI-as-ceiling; and a KD
// golden cross from oversold, the other half of the original "D. momentum-oscillator"
// backlog item).
const VOLUME_LOOKBACK_DAYS = 20;
const VOLUME_SPIKE_MULTIPLE = 1.5;
const VOLUME_CONTRACTION_RECENT_DAYS = 5;
const VOLUME_CONTRACTION_PRIOR_DAYS = 10;
const VOLUME_CONTRACTION_RATIO = 0.7;
const RSI_OVERSOLD_THRESHOLD = 30;
const RSI_RECOVERY_LOOKBACK_DAYS = 5;
const KD_PERIOD = 9;
const KD_SMOOTHING = 3;
const KD_OVERSOLD_THRESHOLD = 30;

/** Today's volume vs. the trailing VOLUME_LOOKBACK_DAYS average (excluding today) —
 * true when today spiked at least VOLUME_SPIKE_MULTIPLE above normal, a capitulation
 * candidate alongside a weak close (see closeStrengthPct). */
export function isVolumeSpike(
  bars: DailyOhlcv[],
  index: number,
): boolean | null {
  if (index < VOLUME_LOOKBACK_DAYS) return null;
  let sum = 0;
  for (let i = index - VOLUME_LOOKBACK_DAYS; i < index; i++)
    sum += bars[i].volume;
  const avgVolume = sum / VOLUME_LOOKBACK_DAYS;
  if (avgVolume <= 0) return null;
  return bars[index].volume >= avgVolume * VOLUME_SPIKE_MULTIPLE;
}

/** 量縮: is recent volume (last VOLUME_CONTRACTION_RECENT_DAYS) meaningfully lower than
 * the volume in the window before that — selling drying up, the opposite hypothesis to
 * isVolumeSpike. */
export function isVolumeContracting(
  bars: DailyOhlcv[],
  index: number,
): boolean | null {
  const recentStart = index - VOLUME_CONTRACTION_RECENT_DAYS + 1;
  const priorStart = recentStart - VOLUME_CONTRACTION_PRIOR_DAYS;
  if (priorStart < 0) return null;
  let recentSum = 0;
  for (let i = recentStart; i <= index; i++) recentSum += bars[i].volume;
  let priorSum = 0;
  for (let i = priorStart; i < recentStart; i++) priorSum += bars[i].volume;
  const recentAvg = recentSum / VOLUME_CONTRACTION_RECENT_DAYS;
  const priorAvg = priorSum / VOLUME_CONTRACTION_PRIOR_DAYS;
  if (priorAvg <= 0) return null;
  return recentAvg <= priorAvg * VOLUME_CONTRACTION_RATIO;
}

/** Did RSI dip below RSI_OVERSOLD_THRESHOLD within the last RSI_RECOVERY_LOOKBACK_DAYS
 * and has it climbed since — "coming out of oversold," not Step 22's ceiling read. */
export function isRsiRecoveringFromOversold(
  bars: DailyOhlcv[],
  index: number,
): boolean | null {
  const rsiNow = computeRsi(bars, index, RSI_PERIOD);
  if (rsiNow === null) return null;
  let wasOversold = false;
  let minRsi = rsiNow;
  for (
    let i = Math.max(RSI_PERIOD, index - RSI_RECOVERY_LOOKBACK_DAYS);
    i <= index;
    i++
  ) {
    const rsiPast = computeRsi(bars, i, RSI_PERIOD);
    if (rsiPast === null) continue;
    if (rsiPast < RSI_OVERSOLD_THRESHOLD) wasOversold = true;
    if (rsiPast < minRsi) minRsi = rsiPast;
  }
  return wasOversold && rsiNow > minRsi;
}

/** Raw %K (stochastic) over KD_PERIOD days ending at `index`. */
export function stochasticK(
  bars: DailyOhlcv[],
  index: number,
  period: number,
): number | null {
  if (index + 1 < period) return null;
  let lowestLow = Infinity;
  let highestHigh = -Infinity;
  for (let i = index - period + 1; i <= index; i++) {
    if (bars[i].low < lowestLow) lowestLow = bars[i].low;
    if (bars[i].high > highestHigh) highestHigh = bars[i].high;
  }
  const range = highestHigh - lowestLow;
  if (range <= 0) return null;
  return ((bars[index].close - lowestLow) / range) * 100;
}

/** KD golden cross: %K crosses above its own KD_SMOOTHING-day average (%D) on this
 * exact day, with %D still in oversold territory — the classic KD setup, never tested
 * in this project before (it was on the original entry-confirmation menu, item D,
 * alongside RSI). */
export function isKdGoldenCross(
  bars: DailyOhlcv[],
  index: number,
): boolean | null {
  const kToday = stochasticK(bars, index, KD_PERIOD);
  const kYesterday = stochasticK(bars, index - 1, KD_PERIOD);
  if (kToday === null || kYesterday === null) return null;

  const dValues: number[] = [];
  for (let offset = KD_SMOOTHING - 1; offset >= 0; offset--) {
    const k = stochasticK(bars, index - offset, KD_PERIOD);
    if (k === null) return null;
    dValues.push(k);
  }
  const dToday = dValues.reduce((a, b) => a + b, 0) / dValues.length;

  const dYesterdayValues: number[] = [];
  for (let offset = KD_SMOOTHING; offset >= 1; offset--) {
    const k = stochasticK(bars, index - offset, KD_PERIOD);
    if (k === null) return null;
    dYesterdayValues.push(k);
  }
  const dYesterday =
    dYesterdayValues.reduce((a, b) => a + b, 0) / dYesterdayValues.length;

  const crossedUp = kYesterday <= dYesterday && kToday > dToday;
  return crossedUp && dToday < KD_OVERSOLD_THRESHOLD;
}

export type TrendRegime = 'bull' | 'bear' | 'consolidation';

/** Simple moving average of the `period` closes ending at (and including) `endIndex`,
 * or null if there isn't enough history yet. */
export function sma(
  bars: DailyOhlcv[],
  endIndex: number,
  period: number,
): number | null {
  if (endIndex + 1 < period) return null;
  let sum = 0;
  for (let i = endIndex - period + 1; i <= endIndex; i++) sum += bars[i].close;
  return sum / period;
}

/**
 * Bull: MA20 > MA60 > MA120 and MA20 is above where it was
 * TREND_SLOPE_LOOKBACK_DAYS ago. Bear: the reverse ordering and falling MA20.
 * Anything else (tangled/flat MAs) is consolidation. Null when there isn't enough
 * history for all three MAs yet.
 */
export function classifyTrend(
  bars: DailyOhlcv[],
  index: number,
): TrendRegime | null {
  const maShort = sma(bars, index, TREND_MA_SHORT);
  const maMid = sma(bars, index, TREND_MA_MID);
  const maLong = sma(bars, index, TREND_MA_LONG);
  if (maShort === null || maMid === null || maLong === null) return null;

  const priorIndex = index - TREND_SLOPE_LOOKBACK_DAYS;
  const maShortPrior =
    priorIndex >= 0 ? sma(bars, priorIndex, TREND_MA_SHORT) : null;
  const rising = maShortPrior !== null && maShort > maShortPrior;
  const falling = maShortPrior !== null && maShort < maShortPrior;

  if (maShort > maMid && maMid > maLong && rising) return 'bull';
  if (maShort < maMid && maMid < maLong && falling) return 'bear';
  return 'consolidation';
}

/**
 * Step 28 (from discussion): faster counterpart to classifyTrend — same MA-ordering
 * logic, 10/20/60-day windows and a shorter slope lookback (5 days) instead of
 * 20/60/120 and 10 days, so it reacts to the last couple of weeks rather than the last
 * couple of months. Used to loosen (not replace) the entry gate's "not bear" check —
 * see findSignals.
 */
export function classifyShortTermTrend(
  bars: DailyOhlcv[],
  index: number,
): TrendRegime | null {
  const maShort = sma(bars, index, SHORT_TERM_MA_SHORT);
  const maMid = sma(bars, index, SHORT_TERM_MA_MID);
  const maLong = sma(bars, index, SHORT_TERM_MA_LONG);
  if (maShort === null || maMid === null || maLong === null) return null;

  const priorIndex = index - SHORT_TERM_SLOPE_LOOKBACK_DAYS;
  const maShortPrior =
    priorIndex >= 0 ? sma(bars, priorIndex, SHORT_TERM_MA_SHORT) : null;
  const rising = maShortPrior !== null && maShort > maShortPrior;
  const falling = maShortPrior !== null && maShort < maShortPrior;

  if (maShort > maMid && maMid > maLong && rising) return 'bull';
  if (maShort < maMid && maMid < maLong && falling) return 'bear';
  return 'consolidation';
}

// Step 26 (from discussion): feature set for the random-forest model — reinstates the
// long-term trend classifier (cancelled with the box-gate in Step 22, but the
// classifier itself, not the box detector, is wanted again here) plus several new
// technical reads never computed before (MACD, day-over-day price/volume change, a
// continuous volume ratio replacing the old spike/contraction booleans, 20/60-day
// stochastic position, and a stricter revenue-growth-consistency check).
const LONG_TERM_MA_SHORT = 60;
const LONG_TERM_MA_MID = 120;
const LONG_TERM_MA_LONG = 240;
const LONG_TERM_SLOPE_LOOKBACK_DAYS = 20;
const LONG_TERM_MIN_SLOPE_PCT = 3;
const MACD_FAST_PERIOD = 12;
const MACD_SLOW_PERIOD = 26;
const MACD_SIGNAL_PERIOD = 9;
const VOLUME_RATIO_LOOKBACK_DAYS = 20;
const THREE_MONTH_REVENUE_GROWTH_THRESHOLD = 20;

/** Long-term counterpart to classifyTrend (60/120/240-day MAs instead of 20/60/120),
 * with a minimum slope-steepness requirement, not just direction. */
export function classifyLongTermTrend(
  bars: DailyOhlcv[],
  index: number,
): TrendRegime | null {
  const maShort = sma(bars, index, LONG_TERM_MA_SHORT);
  const maMid = sma(bars, index, LONG_TERM_MA_MID);
  const maLong = sma(bars, index, LONG_TERM_MA_LONG);
  if (maShort === null || maMid === null || maLong === null) return null;

  const priorIndex = index - LONG_TERM_SLOPE_LOOKBACK_DAYS;
  const maShortPrior =
    priorIndex >= 0 ? sma(bars, priorIndex, LONG_TERM_MA_SHORT) : null;
  if (maShortPrior === null) return null;
  const slopePct = ((maShort - maShortPrior) / maShortPrior) * 100;

  if (maShort > maMid && maMid > maLong && slopePct >= LONG_TERM_MIN_SLOPE_PCT)
    return 'bull';
  if (maShort < maMid && maMid < maLong && slopePct <= -LONG_TERM_MIN_SLOPE_PCT)
    return 'bear';
  return 'consolidation';
}

/** Full EMA series over `values`, `period`-span, seeded with a simple average of the
 * first `period` values (standard convention) then smoothed forward. `null` for every
 * index before the warmup completes — every point after that is seeded from the same
 * fixed start, so the series is internally consistent (unlike recomputing a one-off
 * EMA per point with a shifting, arbitrary seed window). */
export function emaSeries(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = Array.from(
    { length: values.length },
    () => null,
  );
  if (values.length < period) return result;
  const k = 2 / (period + 1);
  let value = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
  result[period - 1] = value;
  for (let i = period; i < values.length; i++) {
    value = values[i] * k + value * (1 - k);
    result[i] = value;
  }
  return result;
}

/** MACD histogram (MACD line minus its own signal line) at `index` — the single most
 * information-dense MACD read (captures both trend direction and crossover momentum
 * in one number). Null until there's enough history for the slow EMA plus the signal
 * line's own smoothing window. */
export function macdHistogram(
  bars: DailyOhlcv[],
  index: number,
): number | null {
  if (index + 1 < MACD_SLOW_PERIOD + MACD_SIGNAL_PERIOD) return null;
  const closes = bars.slice(0, index + 1).map((b) => b.close);
  const fastSeries = emaSeries(closes, MACD_FAST_PERIOD);
  const slowSeries = emaSeries(closes, MACD_SLOW_PERIOD);
  const macdLine: number[] = [];
  for (let i = MACD_SLOW_PERIOD - 1; i < closes.length; i++) {
    const fast = fastSeries[i];
    const slow = slowSeries[i];
    if (fast === null || slow === null) return null;
    macdLine.push(fast - slow);
  }
  if (macdLine.length < MACD_SIGNAL_PERIOD) return null;
  const signalSeries = emaSeries(macdLine, MACD_SIGNAL_PERIOD);
  const lastSignal = signalSeries[signalSeries.length - 1];
  if (lastSignal === null) return null;
  return macdLine[macdLine.length - 1] - lastSignal;
}

/** Today's volume vs. the trailing VOLUME_RATIO_LOOKBACK_DAYS average (excluding
 * today) — continuous replacement for the old binary spike/contraction flags, so the
 * model finds its own threshold instead of us hard-coding one (per discussion). */
export function volumeRatio(bars: DailyOhlcv[], index: number): number | null {
  if (index < VOLUME_RATIO_LOOKBACK_DAYS) return null;
  let sum = 0;
  for (let i = index - VOLUME_RATIO_LOOKBACK_DAYS; i < index; i++)
    sum += bars[i].volume;
  const avgVolume = sum / VOLUME_RATIO_LOOKBACK_DAYS;
  if (avgVolume <= 0) return null;
  return bars[index].volume / avgVolume;
}

/** % change vs. the prior trading day — positive = up day, negative = down day. */
export function dayOverDayPct(
  values: { today: number; yesterday: number } | null,
): number | null {
  if (values === null || values.yesterday === 0) return null;
  return ((values.today - values.yesterday) / values.yesterday) * 100;
}

/** True if the three most recent monthly revenue records at/before `asOf` each show
 * >THREE_MONTH_REVENUE_GROWTH_THRESHOLD% YoY growth — a stricter, consistency-focused
 * read than the single-month or cumulative growth figures already used elsewhere. */
export function hasThreeMonthRevenueGrowthAbove20(
  revenueHistory: RevenueHistoryPoint[],
  asOf: string,
): boolean | null {
  const upToAsOf = revenueHistory.filter((r) => r.date <= asOf);
  if (upToAsOf.length < 3) return null;
  const lastThree = upToAsOf.slice(-3);
  if (lastThree.some((r) => r.yoyGrowthPct === null)) return null;
  return lastThree.every(
    (r) => (r.yoyGrowthPct as number) > THREE_MONTH_REVENUE_GROWTH_THRESHOLD,
  );
}

interface Signal {
  market: string;
  code: string;
  name: string;
  signalDate: string;
  peRatio: number;
  peePercentileRank: number; // 0-1, where this PE ranks among all observed so far
  /** Step 24 (from discussion): the day the order actually fills — the day *after*
   * signalDate, since the user trades EOD-only (decides after signalDate's close,
   * places a pre-set order, earliest possible fill is the next session). Distinct from
   * signalDate: the setup is recognized on signalDate, but no trade exists until
   * entryDate's fill. */
  entryDate: string;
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
  /** Averaging outcome: dollar-cost-average into the position on further dips (up to
   * MAX_ADDS times) instead of a tactical stop-loss, exiting at TARGET_PCT above the
   * blended cost or HARD_STOP_PCT below it — see the constants' doc comment above. */
  avgExitDate: string;
  avgReturnPct: number;
  avgExitReason: 'target' | 'stop' | 'timeout';
  avgAddsUsed: number;
  /** Step 28: how many times a target touch was held through instead of sold, because
   * `isCurrentlyEligible` said the setup still qualified as a fresh entry that day. */
  avgTargetHoldCount: number;
  /** Day-by-day state while the averaging position is open (entry day through the day
   * before exit) — shares held and cumulative capital invested as of each date, used
   * by `simulatePortfolioEquityCurve` to mark the position to market on any given day. */
  avgTrace: { date: string; shares: number; invested: number }[];
  /** True if a real support level was found far enough below entry to derive add
   * levels from (Step 12); false means this signal fell back to the original
   * avgCost-relative fixed-percentage spacing. */
  avgUsedSupportSpacing: boolean;
  /** Step 13: this signal's trend classification at entry (bull/consolidation/bear).
   * Step 18: bear is now excluded at entry by construction — see `findSignals` — so
   * this can only ever be 'bull' or 'consolidation' here; kept for reporting. */
  trendRegimeAtEntry: TrendRegime | null;
  /** Step 20 (from discussion): trend classification on the averaging position's own
   * exit date — unlike trendRegimeAtEntry, this *can* be 'bear', since nothing re-checks
   * trend during the hold. Answers "did a fundamentally-sound entry actually turn bear
   * before it stopped out" instead of guessing from the entry-side gate alone. */
  trendRegimeAtExit: TrendRegime | null;
  /** Step 15: this signal's fundamentals re-checked as of its own signal date (from
   * the RevenueHistory/ProfitabilityHistory backfill), not today's snapshot — null
   * when no historical record exists yet that far back. `passedPointInTimeGate`
   * applies the exact same formula as universe selection (operating margin >0 and
   * <=100, revenue not shrinking, monthly revenue floor). Every signal is still
   * generated and reported regardless — this only tags it for a parallel filtered
   * report, same pattern as Step 13. */
  pointInTimeOperatingMarginPct: number | null;
  pointInTimeRevenueGrowthPct: number | null;
  passedPointInTimeGate: boolean | null;
  /** Step 21 (from discussion): % price change over the RECENT_RUNUP_LOOKBACK_DAYS
   * trading days immediately before entry — testing the case-study hypothesis that
   * "bought right after an already-sharp run-up" (not fundamentals, not trend regime)
   * is what's actually behind fast stop-outs like 台汽電/遠雄/百達-KY. Null when there
   * isn't enough bar history before entry to compute it. */
  recentRunUpPct: number | null;
  /** Step 22: RSI(14) at entry — anti-chase-high candidate, tagged only. Null when
   * there isn't enough history for the RSI window yet. */
  rsiAtEntry: number | null;
  passedRsiFilter: boolean | null;
  /** Step 22: where the entry day's own candle closed within its high-low range —
   * anti-chase-low candidate, tagged only. Null on a zero-range day. */
  closeStrengthAtEntry: number | null;
  passedCloseStrengthFilter: boolean | null;
  /** Step 23: four new, independent entry-quality candidates (see the doc comment
   * above their detector functions) — all tagged only, never combined with each other
   * or with the filters above. */
  isVolumeSpikeAtEntry: boolean | null;
  isVolumeContractingAtEntry: boolean | null;
  isRsiRecoveringAtEntry: boolean | null;
  isKdGoldenCrossAtEntry: boolean | null;
  /** Step 25: fitted multi-factor score (see fitCombinedScoreModel) — null until
   * bootstrap() fits the model and assigns it, and null forever for signals missing a
   * feature the model needs. `signalScore` prefers this over its own hand-picked
   * formula whenever it's present. */
  combinedScore: number | null;
  /** Step 26 (from discussion): new feature set for the random-forest model — see the
   * detector functions' doc comments above for what each one means. */
  longTermTrendAtEntry: TrendRegime | null;
  volumeRatioAtEntry: number | null;
  stochastic20AtEntry: number | null;
  stochastic60AtEntry: number | null;
  latestMonthRevenueYoyPct: number | null;
  threeMonthRevenueGrowthAbove20: boolean | null;
  macdHistogramAtEntry: number | null;
  volumeDiffPct: number | null;
  priceDiffPct: number | null;
}

/**
 * Step 12: derives fixed add-price levels from real technical support instead of a
 * floating percentage. Reuses `analyzeSupport` (built for the support signal) over the
 * price history up to and including entry — no look-ahead — to find the nearest
 * support level at least `ADD_TRIGGER_PCT * MAX_ADDS` below entry price, then evenly
 * divides the entry-to-support distance into MAX_ADDS price levels (e.g. entry 50,
 * support 40, 2 adds → 45 and 40). Returns null when no support is found far enough
 * below entry — `simulateAveraging` falls back to the original avgCost-relative
 * spacing in that case, so this only changes behavior for signals where a real support
 * level actually exists.
 */
export function computeAddLevels(
  bars: DailyOhlcv[],
  entryIndex: number,
  entryPrice: number,
): number[] | null {
  const minDistancePct = ADD_TRIGGER_PCT * MAX_ADDS;
  const support = analyzeSupport(bars.slice(0, entryIndex + 1));
  const target = support?.levels.find((l) => l.distancePct >= minDistancePct);
  if (!target) return null;

  const step = (entryPrice - target.price) / MAX_ADDS;
  return Array.from(
    { length: MAX_ADDS },
    (_, i) => entryPrice - step * (i + 1),
  );
}

/**
 * Simulates dollar-cost averaging into a position instead of a tactical stop-loss: buys
 * one equal-sized unit at entry, then another each time price drops to the next
 * `addLevels` price (from `computeAddLevels`, or — when null — ADD_TRIGGER_PCT below
 * the current blended average cost) up to MAX_ADDS times.
 *
 * Step 28 (from discussion, simplified per follow-up — no held/floor state, just two
 * plain daily checks, in this order):
 * 1. 停損: every day, if price has fallen to HARD_STOP_PCT below the blended cost, exit.
 * 2. 停利: every day, if the close is above TARGET_PCT above the blended cost *and*
 *    the setup no longer qualifies as a fresh entry (`isCurrentlyEligible`), exit at
 *    that close. If it's still above target but still eligible, nothing happens —
 *    hold and re-check tomorrow. If price is above target one day and back below it
 *    the next, the target check simply doesn't fire that next day (no memory of the
 *    earlier touch, no floor) — the position only leaves via the stop, a qualifying
 *    target-day, or the final timeout.
 */
export function simulateAveraging(
  bars: DailyOhlcv[],
  entryIndex: number,
  maxIndex: number,
  addLevels: number[] | null,
  entryPrice: number,
  isCurrentlyEligible: (index: number) => boolean = () => false,
): {
  exitDate: string;
  returnPct: number;
  exitReason: Signal['avgExitReason'];
  addsUsed: number;
  trace: Signal['avgTrace'];
  targetHoldCount: number;
} {
  let totalInvested = UNIT_SIZE;
  let totalShares = UNIT_SIZE / entryPrice;
  let addsUsed = 0;
  let targetHoldCount = 0;
  const trace: Signal['avgTrace'] = [
    {
      date: bars[entryIndex].date,
      shares: totalShares,
      invested: totalInvested,
    },
  ];

  const exit = (
    date: string,
    exitPrice: number,
    reason: Signal['avgExitReason'],
  ) => ({
    exitDate: date,
    returnPct:
      Math.round(
        ((totalShares * exitPrice - totalInvested) / totalInvested) * 10000,
      ) / 100,
    exitReason: reason,
    addsUsed,
    trace,
    targetHoldCount,
  });

  for (let j = entryIndex + 1; j <= maxIndex; j++) {
    const avgCost = totalInvested / totalShares;
    const targetPrice = avgCost * (1 + TARGET_PCT / 100);
    const hardStopPrice = avgCost * (1 - HARD_STOP_PCT / 100);

    // 停損: checked first, every day, unconditional.
    if (bars[j].low <= hardStopPrice) {
      return exit(bars[j].date, hardStopPrice, 'stop');
    }

    // 停利: checked every day — above target AND no longer a qualifying entry.
    if (bars[j].close > targetPrice) {
      if (isCurrentlyEligible(j)) {
        targetHoldCount++;
      } else {
        return exit(bars[j].date, bars[j].close, 'target');
      }
    }

    const addTriggerPrice = addLevels
      ? addLevels[addsUsed]
      : avgCost * (1 - ADD_TRIGGER_PCT / 100);
    if (addsUsed < MAX_ADDS && bars[j].low <= addTriggerPrice) {
      totalInvested += UNIT_SIZE;
      totalShares += UNIT_SIZE / addTriggerPrice;
      addsUsed++;
    }
    trace.push({
      date: bars[j].date,
      shares: totalShares,
      invested: totalInvested,
    });
  }

  const exitBar = bars[maxIndex];
  return exit(exitBar.date, exitBar.close, 'timeout');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fraction of `sortedHistory` at or below `value` — 0 = lowest ever seen, 1 = highest. */
export function percentileRank(sortedHistory: number[], value: number): number {
  let count = 0;
  for (const v of sortedHistory) {
    if (v <= value) count++;
    else break;
  }
  return count / sortedHistory.length;
}

/**
 * Step 22 (from discussion): a stock passing the quality gates only means it's
 * *eligible*, not that it's the best of the day's eligible names — previously, when
 * multiple signals fired the same date and competed for a MAX_CONCURRENT_NAMES slot,
 * whichever came first in the array won (an accident of universe iteration order, not
 * a quality judgment). Used as a same-day tiebreaker, not a global sort: composite of
 * operating margin, revenue growth (capped — several of the highest figures seen in
 * this data are plausible small-base artifacts, see Step 21, so an uncapped score
 * would just reward that distortion), and PE cheapness within the stock's own history.
 */
function signalScore(s: Signal): number {
  // Step 25: combinedScore is deliberately NOT used here — its out-of-sample
  // validation came back inverted (the model's "top half" underperformed its own
  // "bottom half"), so wiring it into live ranking would actively hurt results, not
  // just fail to help. combinedScore is still computed and reported (see
  // reportCombinedScoreModel) as a diagnostic, just not trusted for real decisions.
  let score = 0;
  score += s.pointInTimeOperatingMarginPct ?? 0;
  score += Math.min(s.pointInTimeRevenueGrowthPct ?? 0, 100);
  score -= s.peePercentileRank * 20;
  return score;
}

// Step 25 (from discussion): every technical candidate tested alone (Steps 21-23) came
// back weak — but "weak alone" doesn't mean "zero information," especially combined
// with correlated features. Real quant desks handle this with a fitted multi-factor
// model, not more hand-picked AND/OR gates (the box-gate mistake). This is that model:
// ordinary linear regression (gradient descent, L2-regularized) predicting avgReturnPct
// from every candidate feature tested so far — fundamentals, PE cheapness, and all six
// technical reads (RSI ceiling/recovery, close-strength, run-up, volume spike/
// contraction, KD cross) — fit ONCE on the out-of-sample (older) window only, then
// applied to score every signal, so the fit never sees the data it's later evaluated
// against (reuses the existing out-of-sample split, not a new train/test mechanism).
const REGRESSION_LEARNING_RATE = 0.05;
const REGRESSION_ITERATIONS = 500;
const REGRESSION_L2 = 0.01;

// Step 26 (from discussion): feature set revised per explicit instructions — peRank
// (percentile) replaced with raw PE (lower is better, no percentile transform);
// volumeSpike/volumeContracting's two binaries collapsed into one continuous
// volumeRatio (let the model find its own threshold instead of us hard-coding 1.5x/
// 0.7x); nine new reads added (20/60-day stochastic position, latest-month and
// 3-month-consistency revenue growth, mid/long-term trend booleans, MACD histogram,
// day-over-day price/volume change). "有沒有盤整" and gross-margin-consistency were
// discussed and deliberately left out (no box detector, no gross-margin data backfill
// yet) per the user's own call.
const FEATURE_NAMES = [
  'operatingMargin',
  'revenueGrowthCapped',
  'peRatio',
  'rsi',
  'closeStrength',
  'recentRunUp',
  'volumeRatio',
  'rsiRecovering',
  'kdGoldenCross',
  'stochastic20',
  'stochastic60',
  'latestMonthRevenueYoy',
  'threeMonthRevenueGrowthAbove20',
  'midTermBull',
  'longTermBull',
  'longTermBear',
  'macdHistogram',
  'volumeDiff',
  'priceDiff',
] as const;
type FeatureName = (typeof FEATURE_NAMES)[number];

/** Pulls the raw (unstandardized) feature vector for one signal, or null if any
 * feature isn't computable for it (insufficient history, zero-range day, etc.) — both
 * the regression and the random forest only train/score on signals where every
 * feature is present, so they're comparing the same inputs throughout, not silently
 * zero-filling gaps. */
function extractFeatures(s: Signal): Record<FeatureName, number> | null {
  if (
    s.pointInTimeOperatingMarginPct === null ||
    s.pointInTimeRevenueGrowthPct === null ||
    s.rsiAtEntry === null ||
    s.closeStrengthAtEntry === null ||
    s.recentRunUpPct === null ||
    s.volumeRatioAtEntry === null ||
    s.isRsiRecoveringAtEntry === null ||
    s.isKdGoldenCrossAtEntry === null ||
    s.stochastic20AtEntry === null ||
    s.stochastic60AtEntry === null ||
    s.latestMonthRevenueYoyPct === null ||
    s.threeMonthRevenueGrowthAbove20 === null ||
    s.trendRegimeAtEntry === null ||
    s.longTermTrendAtEntry === null ||
    s.macdHistogramAtEntry === null ||
    s.volumeDiffPct === null ||
    s.priceDiffPct === null
  ) {
    return null;
  }
  return {
    operatingMargin: s.pointInTimeOperatingMarginPct,
    revenueGrowthCapped: Math.min(s.pointInTimeRevenueGrowthPct, 100),
    peRatio: s.peRatio,
    rsi: s.rsiAtEntry,
    closeStrength: s.closeStrengthAtEntry,
    recentRunUp: s.recentRunUpPct,
    volumeRatio: s.volumeRatioAtEntry,
    rsiRecovering: s.isRsiRecoveringAtEntry ? 1 : 0,
    kdGoldenCross: s.isKdGoldenCrossAtEntry ? 1 : 0,
    stochastic20: s.stochastic20AtEntry,
    stochastic60: s.stochastic60AtEntry,
    latestMonthRevenueYoy: s.latestMonthRevenueYoyPct,
    threeMonthRevenueGrowthAbove20: s.threeMonthRevenueGrowthAbove20 ? 1 : 0,
    midTermBull: s.trendRegimeAtEntry === 'bull' ? 1 : 0,
    longTermBull: s.longTermTrendAtEntry === 'bull' ? 1 : 0,
    longTermBear: s.longTermTrendAtEntry === 'bear' ? 1 : 0,
    macdHistogram: s.macdHistogramAtEntry,
    volumeDiff: s.volumeDiffPct,
    priceDiff: s.priceDiffPct,
  };
}

interface FittedModel {
  featureStats: Record<FeatureName, { mean: number; std: number }>;
  weights: Record<FeatureName, number>;
  bias: number;
  trainSize: number;
  trainR2: number;
}

/** Ordinary least squares via batch gradient descent on z-scored features (so
 * coefficient magnitude is directly comparable across features with different
 * natural scales, e.g. margin% vs. a 0/1 flag) with a small L2 penalty (ridge) since
 * several features here are correlated (RSI ceiling and RSI-recovering both reason
 * about the same underlying oscillator). */
function fitCombinedScoreModel(
  trainSignals: Signal[],
  getTarget: (s: Signal) => number = (s) => s.avgReturnPct,
): FittedModel | null {
  const rows: { features: Record<FeatureName, number>; target: number }[] = [];
  for (const s of trainSignals) {
    const features = extractFeatures(s);
    if (features !== null) rows.push({ features, target: getTarget(s) });
  }
  if (rows.length < 100) return null;

  const featureStats = {} as Record<FeatureName, { mean: number; std: number }>;
  for (const name of FEATURE_NAMES) {
    const values = rows.map((r) => r.features[name]);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance =
      values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
    featureStats[name] = { mean, std: Math.sqrt(variance) || 1 };
  }

  const X = rows.map((r) =>
    FEATURE_NAMES.map(
      (name) =>
        (r.features[name] - featureStats[name].mean) / featureStats[name].std,
    ),
  );
  const y = rows.map((r) => r.target);
  const n = X.length;
  const numFeatures = FEATURE_NAMES.length;

  const weights: number[] = Array.from({ length: numFeatures }, () => 0);
  let bias = 0;
  for (let iter = 0; iter < REGRESSION_ITERATIONS; iter++) {
    const gradW: number[] = Array.from({ length: numFeatures }, () => 0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let pred = bias;
      for (let j = 0; j < numFeatures; j++) pred += X[i][j] * weights[j];
      const error = pred - y[i];
      for (let j = 0; j < numFeatures; j++) gradW[j] += error * X[i][j];
      gradB += error;
    }
    for (let j = 0; j < numFeatures; j++) {
      weights[j] -=
        REGRESSION_LEARNING_RATE * (gradW[j] / n + REGRESSION_L2 * weights[j]);
    }
    bias -= REGRESSION_LEARNING_RATE * (gradB / n);
  }

  const yMean = y.reduce((a, b) => a + b, 0) / n;
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    let pred = bias;
    for (let j = 0; j < numFeatures; j++) pred += X[i][j] * weights[j];
    ssRes += (y[i] - pred) ** 2;
    ssTot += (y[i] - yMean) ** 2;
  }
  const trainR2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;

  const weightsByName = {} as Record<FeatureName, number>;
  FEATURE_NAMES.forEach((name, i) => (weightsByName[name] = weights[i]));

  return { featureStats, weights: weightsByName, bias, trainSize: n, trainR2 };
}

/** Applies a fitted model to one signal — null if the model doesn't exist or this
 * signal is missing a feature the model needs. */
function scoreWithModel(s: Signal, model: FittedModel | null): number | null {
  if (model === null) return null;
  const features = extractFeatures(s);
  if (features === null) return null;
  let score = model.bias;
  for (const name of FEATURE_NAMES) {
    const z =
      (features[name] - model.featureStats[name].mean) /
      model.featureStats[name].std;
    score += z * model.weights[name];
  }
  return score;
}

// Step 26 (from discussion): random forest regression, built from scratch (no
// external ML library — this keeps the whole pipeline in plain TypeScript, and every
// step is auditable rather than trusting an opaque library's defaults). Chosen over
// an RNN per the tradeoff discussed: a forest of CART regression trees needs no
// gradient training, no sequence framing, and is straightforward to validate for
// correctness; an RNN's backprop-through-time would be much higher-risk to hand-roll
// correctly in this codebase. Trees split on raw (unstandardized) feature values —
// unlike the linear regression above, tree splits are scale-invariant, so no z-scoring
// is needed here.
const FOREST_NUM_TREES = 100;
const FOREST_MAX_DEPTH = 6;
const FOREST_MIN_SAMPLES_LEAF = 20;
const FOREST_SPLIT_CANDIDATES = 10; // candidate thresholds tried per feature per node

interface TreeNode {
  featureIndex: number | null; // null = leaf
  threshold: number | null;
  left: TreeNode | null;
  right: TreeNode | null;
  value: number | null; // leaf prediction
}

export function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function sumSquaredError(indices: number[], y: number[]): number {
  if (indices.length === 0) return 0;
  const m = mean(indices.map((i) => y[i]));
  return indices.reduce((sum, i) => sum + (y[i] - m) ** 2, 0);
}

/** One CART regression tree: at each node, samples `numFeaturesToConsider` random
 * feature indices (the "random" in random forest — decorrelates trees in the
 * ensemble), tries up to FOREST_SPLIT_CANDIDATES threshold points per candidate
 * feature, and picks whichever (feature, threshold) pair minimizes the sum of
 * within-child squared error. Recurses until FOREST_MAX_DEPTH, or a node can't be
 * split without violating FOREST_MIN_SAMPLES_LEAF. `importance` accumulates each
 * feature's total error-reduction across every split it wins, weighted by node size —
 * the standard "mean decrease in impurity" importance measure. */
function buildTree(
  X: number[][],
  y: number[],
  indices: number[],
  numFeaturesToConsider: number,
  depth: number,
  importance: number[],
): TreeNode {
  if (
    depth >= FOREST_MAX_DEPTH ||
    indices.length < FOREST_MIN_SAMPLES_LEAF * 2
  ) {
    return {
      featureIndex: null,
      threshold: null,
      left: null,
      right: null,
      value: mean(indices.map((i) => y[i])),
    };
  }

  const numFeatures = X[0].length;
  const candidateFeatures = new Set<number>();
  while (
    candidateFeatures.size < Math.min(numFeaturesToConsider, numFeatures)
  ) {
    candidateFeatures.add(Math.floor(Math.random() * numFeatures));
  }

  const parentError = sumSquaredError(indices, y);
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestError = parentError;
  let bestLeft: number[] = [];
  let bestRight: number[] = [];

  for (const featureIdx of candidateFeatures) {
    const sortedValues = [
      ...new Set(indices.map((i) => X[i][featureIdx])),
    ].sort((a, b) => a - b);
    if (sortedValues.length < 2) continue;
    const step = Math.max(
      1,
      Math.floor(sortedValues.length / FOREST_SPLIT_CANDIDATES),
    );
    for (let t = step; t < sortedValues.length; t += step) {
      const threshold = (sortedValues[t - 1] + sortedValues[t]) / 2;
      const left = indices.filter((i) => X[i][featureIdx] <= threshold);
      const right = indices.filter((i) => X[i][featureIdx] > threshold);
      if (
        left.length < FOREST_MIN_SAMPLES_LEAF ||
        right.length < FOREST_MIN_SAMPLES_LEAF
      )
        continue;
      const error = sumSquaredError(left, y) + sumSquaredError(right, y);
      if (error < bestError) {
        bestError = error;
        bestFeature = featureIdx;
        bestThreshold = threshold;
        bestLeft = left;
        bestRight = right;
      }
    }
  }

  if (bestFeature === -1) {
    return {
      featureIndex: null,
      threshold: null,
      left: null,
      right: null,
      value: mean(indices.map((i) => y[i])),
    };
  }

  importance[bestFeature] += (parentError - bestError) * indices.length;

  return {
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildTree(
      X,
      y,
      bestLeft,
      numFeaturesToConsider,
      depth + 1,
      importance,
    ),
    right: buildTree(
      X,
      y,
      bestRight,
      numFeaturesToConsider,
      depth + 1,
      importance,
    ),
    value: null,
  };
}

function predictTree(node: TreeNode, x: number[]): number {
  if (node.value !== null) return node.value;
  return x[node.featureIndex!] <= node.threshold!
    ? predictTree(node.left!, x)
    : predictTree(node.right!, x);
}

interface FittedForest {
  trees: TreeNode[];
  importance: Record<FeatureName, number>;
  trainSize: number;
}

/** Bags FOREST_NUM_TREES trees, each on its own bootstrap resample of `trainSignals`
 * (sampling with replacement — the "bagging" in bootstrap aggregating), and sums each
 * tree's feature-importance contributions into one normalized ranking. */
function fitRandomForest(
  trainSignals: Signal[],
  getTarget: (s: Signal) => number = (s) => s.avgReturnPct,
): FittedForest | null {
  const rows: { features: Record<FeatureName, number>; target: number }[] = [];
  for (const s of trainSignals) {
    const features = extractFeatures(s);
    if (features !== null) rows.push({ features, target: getTarget(s) });
  }
  if (rows.length < 100) return null;

  const X = rows.map((r) => FEATURE_NAMES.map((name) => r.features[name]));
  const y = rows.map((r) => r.target);
  const n = X.length;
  const numFeaturesToConsider = Math.max(
    1,
    Math.round(Math.sqrt(FEATURE_NAMES.length)),
  );

  const importance: number[] = Array.from(
    { length: FEATURE_NAMES.length },
    () => 0,
  );
  const trees: TreeNode[] = [];
  for (let t = 0; t < FOREST_NUM_TREES; t++) {
    const bootstrapIndices = Array.from({ length: n }, () =>
      Math.floor(Math.random() * n),
    );
    trees.push(
      buildTree(X, y, bootstrapIndices, numFeaturesToConsider, 0, importance),
    );
  }

  const totalImportance = importance.reduce((a, b) => a + b, 0) || 1;
  const importanceByName = {} as Record<FeatureName, number>;
  FEATURE_NAMES.forEach((name, i) => {
    importanceByName[name] = importance[i] / totalImportance;
  });

  return { trees, importance: importanceByName, trainSize: n };
}

function scoreWithForest(
  s: Signal,
  forest: FittedForest | null,
): number | null {
  if (forest === null) return null;
  const features = extractFeatures(s);
  if (features === null) return null;
  const x = FEATURE_NAMES.map((name) => features[name]);
  return mean(forest.trees.map((tree) => predictTree(tree, x)));
}

/** Walks every node in one tree, collecting the threshold wherever it split on
 * `featureIndex` — the whole point of this (from discussion): rather than us
 * hand-picking a round-number cutoff (15%/20%/25%/30%, Step 21's approach), let the
 * tree's own search (already run for every split, over real candidate thresholds
 * scored by actual error reduction) tell us where the data itself found a genuine
 * separation, if any. */
function collectThresholds(
  node: TreeNode,
  featureIndex: number,
  out: number[],
): void {
  if (node.featureIndex === null) return;
  if (node.featureIndex === featureIndex) out.push(node.threshold!);
  collectThresholds(node.left!, featureIndex, out);
  collectThresholds(node.right!, featureIndex, out);
}

/**
 * Step 27 (from discussion): reports the distribution of split thresholds a fitted
 * forest actually chose for `featureName`, across every tree — a data-driven answer
 * to "what counts as too high/too low," instead of guessing round numbers. A
 * threshold used often, clustered in a narrow range, is a real candidate; thresholds
 * scattered all over the feature's range mean the tree isn't finding a consistent
 * cutoff at all (i.e. there isn't really a threshold effect to find). Finding a
 * cluster here is *not* itself proof the cutoff works — see the out-of-sample check
 * already run above; this only tells us what to test next, not whether it holds up.
 */
function reportFeatureThresholds(
  forest: FittedForest | null,
  featureName: FeatureName,
): void {
  if (forest === null) return;
  const featureIndex = FEATURE_NAMES.indexOf(featureName);
  const thresholds: number[] = [];
  for (const tree of forest.trees) {
    collectThresholds(tree, featureIndex, thresholds);
  }
  console.log(`\n=== ${featureName} 在森林裡實際被選中的分裂門檻 ===`);
  if (thresholds.length === 0) {
    console.log('這個特徵從未被選為分裂依據 — 樹找不到任何有效的切分點。');
    return;
  }
  thresholds.sort((a, b) => a - b);
  console.log(
    `共被使用 ${thresholds.length} 次 ｜ 中位數 ${percentile(thresholds, 0.5).toFixed(2)} ｜ P25 ${percentile(thresholds, 0.25).toFixed(2)} ｜ P75 ${percentile(thresholds, 0.75).toFixed(2)} ｜ 範圍 ${thresholds[0].toFixed(2)} ~ ${thresholds[thresholds.length - 1].toFixed(2)}`,
  );
}

function reportRandomForestModel(
  forest: FittedForest | null,
  testSignals: Signal[],
  label: string,
): void {
  console.log(
    `\n=== Step 26/27: 隨機森林模型 (${FOREST_NUM_TREES}棵樹,樣本外窗口訓練,訓練目標=${label}) ===`,
  );
  if (forest === null) {
    console.log('訓練樣本不足 (< 100 筆有完整特徵的訊號),略過。');
    return;
  }
  console.log(`訓練樣本數: ${forest.trainSize}`);
  const sortedImportance = [...FEATURE_NAMES].sort(
    (a, b) => forest.importance[b] - forest.importance[a],
  );
  console.log('特徵重要性 (依變異數降低量排序,總和=100%):');
  for (const name of sortedImportance) {
    console.log(`  ${name}: ${(forest.importance[name] * 100).toFixed(1)}%`);
  }

  const scored = testSignals
    .map((s) => ({ signal: s, score: scoreWithForest(s, forest) }))
    .filter((x): x is { signal: Signal; score: number } => x.score !== null);
  if (scored.length < 20) {
    console.log('樣本外測試集資料不足,無法驗證。');
    return;
  }
  scored.sort((a, b) => b.score - a.score);
  const half = Math.floor(scored.length / 2);
  const topHalf = scored.slice(0, half);
  const bottomHalf = scored.slice(half);
  const topWinRate =
    (topHalf.filter((x) => x.signal.avgReturnPct > 0).length / topHalf.length) *
    100;
  const bottomWinRate =
    (bottomHalf.filter((x) => x.signal.avgReturnPct > 0).length /
      bottomHalf.length) *
    100;
  const topAvg =
    topHalf.reduce((sum, x) => sum + x.signal.avgReturnPct, 0) / topHalf.length;
  const bottomAvg =
    bottomHalf.reduce((sum, x) => sum + x.signal.avgReturnPct, 0) /
    bottomHalf.length;
  console.log(
    `\n樣本外驗證 (近18個月窗口,${scored.length} 個訊號,依模型分數分兩半;評估一律用實際部署的加碼攤平報酬 avgReturnPct,不管訓練目標是什麼):`,
  );
  console.log(
    `高分那一半: 勝率 ${topWinRate.toFixed(1)}% 平均報酬 ${topAvg.toFixed(2)}% ｜ 低分那一半: 勝率 ${bottomWinRate.toFixed(1)}% 平均報酬 ${bottomAvg.toFixed(2)}%`,
  );

  // Quintiles, not just a half-split — a real ranking model should show a *monotonic*
  // gradient from worst to best bucket, not just "top half beats bottom half" (which
  // a model that's only right at the extremes could still pass).
  const quintileSize = Math.floor(scored.length / 5);
  if (quintileSize >= 10) {
    console.log('五分位數 (Q1=分數最低 ... Q5=分數最高):');
    for (let q = 0; q < 5; q++) {
      const start = q * quintileSize;
      const end = q === 4 ? scored.length : start + quintileSize;
      const bucket = scored.slice(start, end);
      const winRate =
        (bucket.filter((x) => x.signal.avgReturnPct > 0).length /
          bucket.length) *
        100;
      const avg =
        bucket.reduce((sum, x) => sum + x.signal.avgReturnPct, 0) /
        bucket.length;
      console.log(
        `  Q${q + 1}: 勝率 ${winRate.toFixed(1)}% 平均報酬 ${avg.toFixed(2)}% (n=${bucket.length})`,
      );
    }
  }
}

function reportCombinedScoreModel(
  model: FittedModel | null,
  testSignals: Signal[],
  label: string,
): void {
  console.log(
    `\n=== Step 25/27: 加權組合評分模型 (線性迴歸,樣本外窗口訓練,訓練目標=${label}) ===`,
  );
  if (model === null) {
    console.log('訓練樣本不足 (< 100 筆有完整特徵的訊號),略過。');
    return;
  }
  console.log(
    `訓練樣本數: ${model.trainSize} ｜ 訓練集 R²: ${model.trainR2.toFixed(3)} (解釋力,不是勝率)`,
  );
  const sortedWeights = [...FEATURE_NAMES].sort(
    (a, b) => Math.abs(model.weights[b]) - Math.abs(model.weights[a]),
  );
  console.log('各特徵權重 (標準化後,依影響力排序 — 正值代表越高越好):');
  for (const name of sortedWeights) {
    console.log(`  ${name}: ${model.weights[name].toFixed(3)}`);
  }

  const scored = testSignals
    .map((s) => ({ signal: s, score: scoreWithModel(s, model) }))
    .filter((x): x is { signal: Signal; score: number } => x.score !== null);
  if (scored.length < 20) {
    console.log('樣本外測試集資料不足,無法驗證。');
    return;
  }
  scored.sort((a, b) => b.score - a.score);
  const half = Math.floor(scored.length / 2);
  const topHalf = scored.slice(0, half);
  const bottomHalf = scored.slice(half);
  const topWinRate =
    (topHalf.filter((x) => x.signal.avgReturnPct > 0).length / topHalf.length) *
    100;
  const bottomWinRate =
    (bottomHalf.filter((x) => x.signal.avgReturnPct > 0).length /
      bottomHalf.length) *
    100;
  const topAvg =
    topHalf.reduce((sum, x) => sum + x.signal.avgReturnPct, 0) / topHalf.length;
  const bottomAvg =
    bottomHalf.reduce((sum, x) => sum + x.signal.avgReturnPct, 0) /
    bottomHalf.length;
  console.log(
    `\n樣本外驗證 (近18個月窗口,${scored.length} 個訊號,依模型分數分兩半;評估一律用實際部署的加碼攤平報酬 avgReturnPct,不管訓練目標是什麼):`,
  );
  console.log(
    `高分那一半: 勝率 ${topWinRate.toFixed(1)}% 平均報酬 ${topAvg.toFixed(2)}% ｜ 低分那一半: 勝率 ${bottomWinRate.toFixed(1)}% 平均報酬 ${bottomAvg.toFixed(2)}%`,
  );
}

/** Most recent record with `date <= asOf`, from a `date`-ascending-sorted array — the
 * point-in-time lookup Step 15 uses against RevenueHistory/ProfitabilityHistory.
 * Null if no record exists that far back yet (fine — the backfill only reaches ~5
 * years). Binary search since these arrays are ~60-80 points per stock, called once
 * per signal, not performance-critical, but linear scan would be needlessly O(n²)
 * across a stock's whole 36-month signal set. */
export function findAsOf<T extends { date: string }>(
  records: T[],
  asOf: string,
): T | null {
  let lo = 0;
  let hi = records.length - 1;
  let result: T | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid].date <= asOf) {
      result = records[mid];
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return result;
}

/**
 * Step 18 (2026-07-14) entry mechanism, from discussion: PE_ABSOLUTE_CEILING is now a
 * *valuation-reasonableness gate* (like the operating-margin/revenue-growth gates —
 * "is this stock's price sane at all"), not a timing trigger. Entry *timing* is
 * handed off entirely to technical analysis: `analyzeSupport`'s `atSupport` (price is
 * actually sitting on a real support level — reused from the support signal, but for
 * the first time as an entry gate here rather than just an add-spacing input) and
 * `classifyTrend` not being bear (Step 13's trend check, now a real filter instead of
 * a post-hoc tag). A signal fires on the transition into "PE<=ceiling AND at support
 * AND not bear," walking day by day — the same state-transition shape as the old
 * percentile trigger, just a different definition of "eligible." The percentile rank
 * is still computed and stored on the signal for reference, it just no longer gates
 * anything. This supersedes PE_PERCENTILE_THRESHOLD as the entry trigger; see the
 * constant's own comment for why the percentile-only design was abandoned (2330 台積電
 * never triggered a single signal in 3 years despite PE falling to its own 28.9th
 * percentile — a real, sizeable dip that a strict 20th-percentile cutoff missed
 * entirely).
 */
export function findSignals(
  valuations: DailyValuation[],
  bars: DailyOhlcv[],
  barIndexByDate: Map<string, number>,
  revenueHistory: RevenueHistoryPoint[],
  profitabilityHistory: ProfitabilityHistoryPoint[],
  peCeiling: number | null,
): Omit<Signal, 'market' | 'code' | 'name'>[] {
  const signals: Omit<Signal, 'market' | 'code' | 'name'>[] = [];
  const observedPe: number[] = [];
  let wasEligible = false;

  // Step 28 (from discussion): re-checkable at any future bar index, not just the
  // signal's own entry day — lets simulateAveraging ask "would this still qualify as
  // a fresh entry today" when a target is touched, instead of always selling. Built
  // once per stock (peByDate is static for the whole call), reused for every signal.
  const peByDate = new Map<string, number>();
  for (const v of valuations) {
    if (v.peRatio !== null && v.peRatio > 0) peByDate.set(v.date, v.peRatio);
  }
  const isCurrentlyEligible = (index: number): boolean => {
    const peRatio = peByDate.get(bars[index].date);
    if (peRatio === undefined) return false;
    const peOk = peCeiling === null || peRatio <= peCeiling;
    const trend = classifyTrend(bars, index);
    const shortTermTrend = classifyShortTermTrend(bars, index);
    const notBear =
      (trend !== null && trend !== 'bear') ||
      (shortTermTrend !== null && shortTermTrend !== 'bear');
    const support = analyzeSupport(bars.slice(0, index + 1));
    return peOk && notBear && (support?.atSupport ?? false);
  };

  for (let i = 0; i < valuations.length; i++) {
    const v = valuations[i];
    if (v.peRatio === null || v.peRatio <= 0) {
      wasEligible = false;
      continue;
    }

    const entryIndexForDate = barIndexByDate.get(v.date);

    if (
      observedPe.length >= MIN_VALUATION_HISTORY &&
      entryIndexForDate !== undefined
    ) {
      const sorted = [...observedPe].sort((a, b) => a - b);
      const rank = percentileRank(sorted, v.peRatio);
      const peOk = peCeiling === null || v.peRatio <= peCeiling;
      const trendNow = classifyTrend(bars, entryIndexForDate);
      const shortTermTrendNow = classifyShortTermTrend(bars, entryIndexForDate);
      // Step 28: "not bear" now passes on either read, not just the medium-term one —
      // loosening, not tightening, per the 百達-KY case (medium-term MA structure can
      // still say bull while the last couple of weeks are actually falling, and
      // vice versa).
      const notBear =
        (trendNow !== null && trendNow !== 'bear') ||
        (shortTermTrendNow !== null && shortTermTrendNow !== 'bear');
      const supportNow = analyzeSupport(bars.slice(0, entryIndexForDate + 1));
      const atSupportNow = supportNow?.atSupport ?? false;
      const isEligible = peOk && notBear && atSupportNow;

      if (isEligible && !wasEligible) {
        const signalIndex = entryIndexForDate;
        const fillIndex = signalIndex + 1;
        // Step 24 (from discussion): the user trades EOD-only — the setup is only
        // knowable after signalIndex's own close, so the earliest possible trade is
        // fillIndex (the next session), via a pre-set limit order at signalIndex's
        // close (the last price actually seen when deciding). A gap-down open fills
        // at the better (lower) open price, matching how a real limit order works; if
        // fillIndex's low never reaches the limit, the order simply never fills and no
        // signal is generated for this setup — no same-day reaction is ever assumed.
        if (fillIndex < bars.length) {
          const limitPrice = bars[signalIndex].close;
          const fillBar = bars[fillIndex];
          const filled = fillBar.low <= limitPrice;
          const entryPrice =
            fillBar.open <= limitPrice ? fillBar.open : limitPrice;

          if (filled) {
            const entryIndex = fillIndex;
            const maxIndex = Math.min(
              bars.length - 1,
              entryIndex + FORWARD_HOLD_DAYS,
            );

            const rawExit = bars[maxIndex];
            const rawReturnPct =
              Math.round(((rawExit.close - entryPrice) / entryPrice) * 10000) /
              100;

            const stopPrice = entryPrice * (1 - STOP_LOSS_PCT / 100);
            const targetPrice = entryPrice * (1 + TARGET_PCT / 100);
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
                ((managedExitPrice - entryPrice) / entryPrice) * 10000,
              ) / 100;

            const addLevels = computeAddLevels(bars, entryIndex, entryPrice);
            const averaging = simulateAveraging(
              bars,
              entryIndex,
              maxIndex,
              addLevels,
              entryPrice,
              isCurrentlyEligible,
            );
            const trendRegimeAtEntry = trendNow;
            const exitIndex = barIndexByDate.get(averaging.exitDate);
            const trendRegimeAtExit =
              exitIndex !== undefined ? classifyTrend(bars, exitIndex) : null;

            // Setup-day diagnostics (RSI/volume/close-strength/run-up) describe
            // signalIndex — the day the pattern was actually recognized — not fillIndex,
            // which is just the trade-mechanics day the order happens to execute on.
            const runUpStartIndex = signalIndex - RECENT_RUNUP_LOOKBACK_DAYS;
            const recentRunUpPct =
              runUpStartIndex >= 0
                ? Math.round(
                    ((bars[signalIndex].close - bars[runUpStartIndex].close) /
                      bars[runUpStartIndex].close) *
                      10000,
                  ) / 100
                : null;

            const rsiAtEntry = computeRsi(bars, signalIndex, RSI_PERIOD);
            const passedRsiFilter =
              rsiAtEntry === null
                ? null
                : rsiAtEntry < RSI_OVERBOUGHT_THRESHOLD;
            const closeStrengthAtEntry = closeStrengthPct(bars[signalIndex]);
            const passedCloseStrengthFilter =
              closeStrengthAtEntry === null
                ? null
                : closeStrengthAtEntry >= CLOSE_STRENGTH_THRESHOLD;

            const isVolumeSpikeAtEntry = isVolumeSpike(bars, signalIndex);
            const isVolumeContractingAtEntry = isVolumeContracting(
              bars,
              signalIndex,
            );
            const isRsiRecoveringAtEntry = isRsiRecoveringFromOversold(
              bars,
              signalIndex,
            );
            const isKdGoldenCrossAtEntry = isKdGoldenCross(bars, signalIndex);

            const longTermTrendAtEntry = classifyLongTermTrend(
              bars,
              signalIndex,
            );
            const volumeRatioAtEntry = volumeRatio(bars, signalIndex);
            const stochastic20AtEntry = stochasticK(bars, signalIndex, 20);
            const stochastic60AtEntry = stochasticK(bars, signalIndex, 60);
            const macdHistogramAtEntry = macdHistogram(bars, signalIndex);
            const volumeDiffPct =
              signalIndex >= 1
                ? dayOverDayPct({
                    today: bars[signalIndex].volume,
                    yesterday: bars[signalIndex - 1].volume,
                  })
                : null;
            const priceDiffPct =
              signalIndex >= 1
                ? dayOverDayPct({
                    today: bars[signalIndex].close,
                    yesterday: bars[signalIndex - 1].close,
                  })
                : null;

            const revenueAsOf = findAsOf(revenueHistory, v.date);
            const profitabilityAsOf = findAsOf(profitabilityHistory, v.date);
            const pointInTimeOperatingMarginPct =
              profitabilityAsOf?.operatingMarginPct ?? null;
            const pointInTimeRevenueGrowthPct =
              revenueAsOf?.cumulativeYoyGrowthPct ?? null;
            const latestMonthRevenueYoyPct = revenueAsOf?.yoyGrowthPct ?? null;
            const threeMonthRevenueGrowthAbove20 =
              hasThreeMonthRevenueGrowthAbove20(revenueHistory, v.date);
            const passedPointInTimeGate =
              revenueAsOf === null || profitabilityAsOf === null
                ? null
                : (profitabilityAsOf.operatingMarginPct ?? -Infinity) > 0 &&
                  (profitabilityAsOf.operatingMarginPct ?? -Infinity) <= 100 &&
                  (revenueAsOf.cumulativeYoyGrowthPct ?? -Infinity) >= 0 &&
                  revenueAsOf.monthlyRevenue >= MIN_MONTHLY_REVENUE;

            signals.push({
              signalDate: v.date,
              peRatio: v.peRatio,
              peePercentileRank: Math.round(rank * 100) / 100,
              entryDate: fillBar.date,
              entryPrice,
              rawExitDate: rawExit.date,
              rawExitPrice: rawExit.close,
              rawReturnPct,
              managedExitDate: managedExitBar.date,
              managedExitPrice: Math.round(managedExitPrice * 100) / 100,
              managedReturnPct,
              managedExitReason,
              avgExitDate: averaging.exitDate,
              avgReturnPct: averaging.returnPct,
              avgExitReason: averaging.exitReason,
              avgAddsUsed: averaging.addsUsed,
              avgTargetHoldCount: averaging.targetHoldCount,
              avgTrace: averaging.trace,
              avgUsedSupportSpacing: addLevels !== null,
              trendRegimeAtEntry,
              trendRegimeAtExit,
              pointInTimeOperatingMarginPct,
              pointInTimeRevenueGrowthPct,
              passedPointInTimeGate,
              recentRunUpPct,
              rsiAtEntry,
              passedRsiFilter,
              closeStrengthAtEntry,
              passedCloseStrengthFilter,
              isVolumeSpikeAtEntry,
              isVolumeContractingAtEntry,
              isRsiRecoveringAtEntry,
              isKdGoldenCrossAtEntry,
              combinedScore: null,
              longTermTrendAtEntry,
              volumeRatioAtEntry,
              stochastic20AtEntry,
              stochastic60AtEntry,
              latestMonthRevenueYoyPct,
              threeMonthRevenueGrowthAbove20,
              macdHistogramAtEntry,
              volumeDiffPct,
              priceDiffPct,
            });
          }
        }
      }
      wasEligible = isEligible;
    }

    observedPe.push(v.peRatio);
  }

  return signals;
}

export function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx];
}

/**
 * Prints stats for one return definition (raw uncapped, stop/target-managed, or
 * averaging) over the same signal set, via `getReturn`, so all three are reported in a
 * directly comparable form. Pass `getExitReason` to also break down exits by
 * target/stop/timeout (works for either the fixed-stop or averaging variant, via
 * whichever accessor is passed).
 */
function report(
  signals: Signal[],
  label: string,
  getReturn: (s: Signal) => number,
  getExitReason?: (s: Signal) => Signal['managedExitReason'],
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

  if (getExitReason) {
    const targetHits = signals.filter((s) => getExitReason(s) === 'target');
    const stopHits = signals.filter((s) => getExitReason(s) === 'stop');
    const timeouts = signals.filter((s) => getExitReason(s) === 'timeout');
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

/** Follow-up stat for the averaging variant: how often it actually added to the
 * position, since that's the behavior difference from a plain buy-and-hold. */
function reportAddsUsed(signals: Signal[]): void {
  if (signals.length === 0) return;
  const avgAdds =
    signals.reduce((sum, s) => sum + s.avgAddsUsed, 0) / signals.length;
  const addedAtLeastOnce = signals.filter((s) => s.avgAddsUsed > 0);
  console.log(
    `平均加碼次數: ${avgAdds.toFixed(2)} ｜ 有加碼過的訊號比例: ${((addedAtLeastOnce.length / signals.length) * 100).toFixed(1)}%`,
  );
}

/** Step 28 follow-up stat: how often a target touch was held through (setup still
 * eligible) instead of sold — the whole point of lowering TARGET_PCT to 4%. */
function reportTargetHoldUsage(signals: Signal[]): void {
  if (signals.length === 0) return;
  const avgHolds =
    signals.reduce((sum, s) => sum + s.avgTargetHoldCount, 0) / signals.length;
  const heldAtLeastOnce = signals.filter((s) => s.avgTargetHoldCount > 0);
  console.log(
    `平均目標價撐住次數: ${avgHolds.toFixed(2)} ｜ 有撐過至少一次的訊號比例: ${((heldAtLeastOnce.length / signals.length) * 100).toFixed(1)}%`,
  );
}

/** Step 12 follow-up stat: how often a real support level was found far enough below
 * entry to derive add levels from, vs. falling back to the original fixed-percentage
 * spacing — needed to interpret whether Step 12's results reflect the new mechanism or
 * mostly the old fallback. */
function reportSupportSpacingUsage(signals: Signal[]): void {
  if (signals.length === 0) return;
  const usedSupport = signals.filter((s) => s.avgUsedSupportSpacing);
  console.log(
    `支撐位加碼間距: ${usedSupport.length}/${signals.length} (${((usedSupport.length / signals.length) * 100).toFixed(1)}%) ｜ 其餘 fallback 回固定${ADD_TRIGGER_PCT}%間距`,
  );
}

/** Step 13 stat, still meaningful post-Step-18: breakdown of every signal's trend
 * classification at entry. (The "passed the gate" fraction dropped in Step 18 — bear
 * is now excluded at entry by construction, so it would always read 100%.) */
function reportTrendGateUsage(signals: Signal[]): void {
  if (signals.length === 0) return;
  const byRegime = new Map<string, number>();
  for (const s of signals) {
    const key = s.trendRegimeAtEntry ?? 'unknown';
    byRegime.set(key, (byRegime.get(key) ?? 0) + 1);
  }
  const regimeBreakdown = [...byRegime.entries()]
    .map(
      ([regime, count]) =>
        `${regime} ${count} (${((count / signals.length) * 100).toFixed(1)}%)`,
    )
    .join(' ｜ ');
  console.log(`進場當下趨勢分佈 — ${regimeBreakdown}`);
}

/** Step 15 follow-up stat: how many signals have a point-in-time fundamentals record
 * to check at all, and of those, how many would still pass the same quality gate
 * used for universe selection — checked as of their own signal date, not today. */
function reportPointInTimeGateUsage(signals: Signal[]): void {
  if (signals.length === 0) return;
  const withData = signals.filter((s) => s.passedPointInTimeGate !== null);
  const passed = signals.filter((s) => s.passedPointInTimeGate === true);
  console.log(
    `有時間點基本面資料可查: ${withData.length}/${signals.length} (${((withData.length / signals.length) * 100).toFixed(1)}%)`,
  );
  if (withData.length > 0) {
    console.log(
      `通過時間點正確的品質門檻 (營業利益率>0且<=100、營收未萎縮、月營收達標,皆用訊號當下的資料): ${passed.length}/${withData.length} (${((passed.length / withData.length) * 100).toFixed(1)}%)`,
    );
  }
}

/**
 * Step 22 (from discussion), anti-chase-high candidate: RSI(${RSI_PERIOD}) at entry,
 * reported alone (not AND'ed with the close-strength filter below) — the lesson from
 * the cancelled box-consolidation gate was that stacking conditions collapses sample
 * size before any of them can be judged individually.
 */
function reportRsiFilterUsage(signals: Signal[]): void {
  const withData = signals.filter((s) => s.rsiAtEntry !== null);
  if (withData.length === 0) return;
  const passed = withData.filter((s) => s.passedRsiFilter === true);
  const excluded = withData.filter((s) => s.passedRsiFilter === false);
  console.log(
    `\n=== RSI(${RSI_PERIOD}) 追高濾網 (RSI < ${RSI_OVERBOUGHT_THRESHOLD} 才算未過熱) ===`,
  );
  console.log(
    `保留 ${passed.length}/${withData.length} (${((passed.length / withData.length) * 100).toFixed(1)}%) ｜ 排除 ${excluded.length} (RSI 過熱)`,
  );
  if (passed.length > 0 && excluded.length > 0) {
    const passedWinRate =
      (passed.filter((s) => s.avgReturnPct > 0).length / passed.length) * 100;
    const excludedWinRate =
      (excluded.filter((s) => s.avgReturnPct > 0).length / excluded.length) *
      100;
    const passedAvg =
      passed.reduce((sum, s) => sum + s.avgReturnPct, 0) / passed.length;
    const excludedAvg =
      excluded.reduce((sum, s) => sum + s.avgReturnPct, 0) / excluded.length;
    console.log(
      `保留組勝率 ${passedWinRate.toFixed(1)}% 平均報酬 ${passedAvg.toFixed(2)}% ｜ 排除組(RSI過熱)勝率 ${excludedWinRate.toFixed(1)}% 平均報酬 ${excludedAvg.toFixed(2)}%`,
    );
  }
}

/**
 * Step 22 (from discussion), anti-chase-low candidate: did the entry day's own candle
 * close in the upper half of its range (buyers pushed back by end of day) — reported
 * alone, same reasoning as the RSI filter above.
 */
function reportCloseStrengthFilterUsage(signals: Signal[]): void {
  const withData = signals.filter((s) => s.closeStrengthAtEntry !== null);
  if (withData.length === 0) return;
  const passed = withData.filter((s) => s.passedCloseStrengthFilter === true);
  const excluded = withData.filter(
    (s) => s.passedCloseStrengthFilter === false,
  );
  console.log(
    `\n=== 進場當日收盤強度濾網 (收在當日高低點上半段,>= ${CLOSE_STRENGTH_THRESHOLD}) ===`,
  );
  console.log(
    `保留 ${passed.length}/${withData.length} (${((passed.length / withData.length) * 100).toFixed(1)}%) ｜ 排除 ${excluded.length} (收在當日下半段,可能還在下跌)`,
  );
  if (passed.length > 0 && excluded.length > 0) {
    const passedWinRate =
      (passed.filter((s) => s.avgReturnPct > 0).length / passed.length) * 100;
    const excludedWinRate =
      (excluded.filter((s) => s.avgReturnPct > 0).length / excluded.length) *
      100;
    const passedAvg =
      passed.reduce((sum, s) => sum + s.avgReturnPct, 0) / passed.length;
    const excludedAvg =
      excluded.reduce((sum, s) => sum + s.avgReturnPct, 0) / excluded.length;
    console.log(
      `保留組勝率 ${passedWinRate.toFixed(1)}% 平均報酬 ${passedAvg.toFixed(2)}% ｜ 排除組(收在下半段)勝率 ${excludedWinRate.toFixed(1)}% 平均報酬 ${excludedAvg.toFixed(2)}%`,
    );
  }
}

/**
 * Step 23 (from discussion): generic version of the same "does this boolean tag mark
 * a real difference" report used for RSI/close-strength above — reused for the four
 * new candidates instead of repeating the same block four times. `present` picks out
 * the "has True" group; everything else with non-null data is the comparison group.
 */
function reportBooleanSignalUsage(
  signals: Signal[],
  label: string,
  getFlag: (s: Signal) => boolean | null,
): void {
  const withData = signals.filter((s) => getFlag(s) !== null);
  if (withData.length === 0) return;
  const present = withData.filter((s) => getFlag(s) === true);
  const absent = withData.filter((s) => getFlag(s) === false);
  console.log(`\n=== ${label} ===`);
  console.log(
    `符合: ${present.length}/${withData.length} (${((present.length / withData.length) * 100).toFixed(1)}%)`,
  );
  if (present.length > 0 && absent.length > 0) {
    const presentWinRate =
      (present.filter((s) => s.avgReturnPct > 0).length / present.length) * 100;
    const absentWinRate =
      (absent.filter((s) => s.avgReturnPct > 0).length / absent.length) * 100;
    const presentAvg =
      present.reduce((sum, s) => sum + s.avgReturnPct, 0) / present.length;
    const absentAvg =
      absent.reduce((sum, s) => sum + s.avgReturnPct, 0) / absent.length;
    console.log(
      `符合組勝率 ${presentWinRate.toFixed(1)}% 平均報酬 ${presentAvg.toFixed(2)}% ｜ 不符合組勝率 ${absentWinRate.toFixed(1)}% 平均報酬 ${absentAvg.toFixed(2)}%`,
    );
  }
}

/**
 * Portfolio-level diversification cap: walks all signals in chronological order,
 * tracking which names currently have an open position (using each signal's own
 * `avgExitDate` from the averaging simulation to know when a position frees up).
 * Skips a signal if its name already has an open position, or if MAX_CONCURRENT_NAMES
 * positions are already open — otherwise takes it. Does *not* model shared capital
 * across positions or a portfolio equity curve (see the doc comment at the top of this
 * file for why that's a separate, bigger piece of work) — this only answers "how many
 * signals survive a concurrent-names cap, and how do the taken ones perform."
 */
function simulateConcurrency(
  signals: Signal[],
  maxConcurrent: number,
): { taken: Signal[]; skipped: Signal[] } {
  // Step 24: ordered/opened by entryDate (when the position actually fills), not
  // signalDate (when the setup was merely recognized) — the two differ now that entry
  // execution is modeled a day later, see findSignals.
  const sorted = [...signals].sort(
    (a, b) =>
      a.entryDate.localeCompare(b.entryDate) || signalScore(b) - signalScore(a),
  );
  const openPositions: { code: string; exitDate: string }[] = [];
  const taken: Signal[] = [];
  const skipped: Signal[] = [];

  for (const signal of sorted) {
    for (let i = openPositions.length - 1; i >= 0; i--) {
      if (openPositions[i].exitDate < signal.entryDate) {
        openPositions.splice(i, 1);
      }
    }

    const alreadyHolding = openPositions.some((p) => p.code === signal.code);
    if (alreadyHolding || openPositions.length >= maxConcurrent) {
      skipped.push(signal);
      continue;
    }

    openPositions.push({ code: signal.code, exitDate: signal.avgExitDate });
    taken.push(signal);
  }

  return { taken, skipped };
}

interface EquityPoint {
  date: string;
  equity: number;
  drawdownPct: number;
  breakerTripped: boolean;
  // Step 20: capital actually deployed in open positions as of this date (sum of
  // each open position's current invested amount, including any adds applied so
  // far) — the numerator for "what fraction of workingCapital is actually at work,"
  // which is what's behind the account-level dilution Steps 11-19 kept finding.
  deployedCapital: number;
}

/**
 * Full day-by-day portfolio simulation — see Step 11 in the doc comment at the top of
 * this file for the design and its known approximation. Walks every date in
 * `allDates`, marking all currently-open averaging positions to market (via each
 * signal's `avgTrace`) to compute total equity as TOTAL_CAPITAL + realized P&L so far
 * + unrealized P&L of open positions. Tracks the running peak and the drawdown from
 * it; trips the circuit breaker (blocking new entries only — open positions are
 * unaffected) past DRAWDOWN_TRIP_PCT, resumes once drawdown recovers to within
 * DRAWDOWN_RESUME_PCT. New entries are also still gated by the same
 * MAX_CONCURRENT_NAMES/one-position-per-name rule as `simulateConcurrency`.
 * Pass `enableBreaker = false` to compute the same equity curve/max-drawdown with the
 * breaker mechanism disabled (concurrency cap still applies) — the baseline needed to
 * tell whether the breaker actually changes the natural drawdown, not just how many
 * signals get skipped while it happens to be tripped.
 */
function simulatePortfolioEquityCurve(
  signals: Signal[],
  allDates: string[],
  barsByCode: Map<string, DailyOhlcv[]>,
  barIndexByCode: Map<string, Map<string, number>>,
  enableBreaker = true,
  // Step 20: working capital actually reserved for this run — defaults to
  // TOTAL_CAPITAL's fully-reserved worst-case sizing, but callers can pass a smaller
  // value to test whether less-conservative sizing closes the per-trade/account-level
  // gap (see TODO.md "Capital-efficiency"). New entries are now also gated by whether
  // deployed capital + one more unit still fits under this budget — previously only
  // MAX_CONCURRENT_NAMES/one-per-name gated entries, so TOTAL_CAPITAL was purely a
  // reporting denominator, never an actual constraint on what got opened.
  workingCapital = TOTAL_CAPITAL,
): {
  curve: EquityPoint[];
  taken: Signal[];
  skipped: Signal[];
  tripCount: number;
  maxDrawdownPct: number;
  capitalConstrainedSkips: number;
} {
  const signalsByDate = new Map<string, Signal[]>();
  for (const s of signals) {
    if (!signalsByDate.has(s.entryDate)) signalsByDate.set(s.entryDate, []);
    signalsByDate.get(s.entryDate)!.push(s);
  }
  // Step 22: same-day competitors ranked by signalScore, highest first, so a limited
  // MAX_CONCURRENT_NAMES slot goes to the best-looking candidate that day rather than
  // whichever happened to come first in the array.
  for (const daySignals of signalsByDate.values()) {
    daySignals.sort((a, b) => signalScore(b) - signalScore(a));
  }

  const openPositions = new Map<string, Signal>();
  const taken: Signal[] = [];
  const skipped: Signal[] = [];
  const curve: EquityPoint[] = [];

  let realizedPnL = 0;
  let peakEquity = workingCapital;
  let breakerTripped = false;
  let tripCount = 0;
  let maxDrawdownPct = 0;
  let capitalConstrainedSkips = 0;

  for (const date of allDates) {
    for (const [code, signal] of [...openPositions]) {
      if (signal.avgExitDate <= date) {
        const invested = UNIT_SIZE * (1 + signal.avgAddsUsed);
        realizedPnL += invested * (signal.avgReturnPct / 100);
        openPositions.delete(code);
      }
    }

    let unrealizedPnL = 0;
    let deployedCapital = 0;
    for (const [code, signal] of openPositions) {
      const idxByDate = barIndexByCode.get(code);
      const bars = barsByCode.get(code);
      if (!idxByDate || !bars) continue;

      let sharesToday = 0;
      let investedToday = UNIT_SIZE;
      for (let i = signal.avgTrace.length - 1; i >= 0; i--) {
        if (signal.avgTrace[i].date <= date) {
          sharesToday = signal.avgTrace[i].shares;
          investedToday = signal.avgTrace[i].invested;
          break;
        }
      }
      deployedCapital += investedToday;
      const idx = idxByDate.get(date);
      if (idx !== undefined) {
        unrealizedPnL += sharesToday * bars[idx].close - investedToday;
      }
    }

    const equity = workingCapital + realizedPnL + unrealizedPnL;
    if (equity > peakEquity) peakEquity = equity;
    const drawdownPct = ((equity - peakEquity) / peakEquity) * 100;
    if (drawdownPct < maxDrawdownPct) maxDrawdownPct = drawdownPct;

    if (enableBreaker) {
      if (breakerTripped) {
        if (drawdownPct >= -DRAWDOWN_RESUME_PCT) breakerTripped = false;
      } else if (drawdownPct <= -DRAWDOWN_TRIP_PCT) {
        breakerTripped = true;
        tripCount++;
      }
    }

    curve.push({ date, equity, drawdownPct, breakerTripped, deployedCapital });

    for (const signal of signalsByDate.get(date) ?? []) {
      const alreadyHolding = openPositions.has(signal.code);
      // New position only — adds to already-open positions are priced into the
      // signal's own avgTrace (computed independently, see simulateAveraging) and
      // aren't re-checked against capital here. A known approximation: capital
      // constraints only bite at entry, not on the add decision partway through a
      // held position. See TODO.md "Capital-efficiency" for the scope of this gap.
      const wouldExceedCapital = deployedCapital + UNIT_SIZE > workingCapital;
      if (
        alreadyHolding ||
        openPositions.size >= MAX_CONCURRENT_NAMES ||
        breakerTripped
      ) {
        skipped.push(signal);
        continue;
      }
      if (wouldExceedCapital) {
        skipped.push(signal);
        capitalConstrainedSkips++;
        continue;
      }
      openPositions.set(signal.code, signal);
      taken.push(signal);
      deployedCapital += UNIT_SIZE;
    }
  }

  return {
    curve,
    taken,
    skipped,
    tripCount,
    maxDrawdownPct,
    capitalConstrainedSkips,
  };
}

interface GatedOpenPosition {
  code: string;
  entryIndex: number;
  maxIndex: number;
  addLevels: number[] | null;
  totalShares: number;
  totalInvested: number;
  addsUsed: number;
}

/**
 * Step 20 follow-up (from discussion), two experiments in one function since both
 * change how capital is shared across positions: unlike simulatePortfolioEquityCurve,
 * which reads each signal's *pre-computed* avgTrace/avgExitReason (decided in
 * isolation by simulateAveraging, capital-unaware), this re-simulates every open
 * position day-by-day *inside* the portfolio loop, so both the add decision and the
 * resulting exit trajectory are capital-aware — the fix the overshoot diagnostic
 * flagged as missing.
 *
 * - `gateAdds`: when true, an add is skipped (not just delayed) if it would push
 *   deployed capital over `workingCapital` — "if the capital's spoken for, don't add"
 *   per discussion, tried as its own variable, not bundled with the names/unit-size
 *   change below.
 * - `maxConcurrentNames`/`unitSize`: parameterized (previously hardcoded to the
 *   MAX_CONCURRENT_NAMES/UNIT_SIZE constants) so "hold more, smaller-sized names" can
 *   be tested as a separate variable — e.g. 12 names x NT$5,000 instead of 6 x
 *   NT$10,000, same worst-case TOTAL_CAPITAL either way.
 *
 * Trade-off versus the pre-computed-trace approach: a skipped add means a smaller
 * position going forward, which shifts *when* target/hard-stop next trigger — this
 * function recomputes that live, rather than reusing a trace computed under the
 * assumption that every add succeeds.
 */
function simulatePortfolioWithGatedAdds(
  signals: Signal[],
  allDates: string[],
  barsByCode: Map<string, DailyOhlcv[]>,
  barIndexByCode: Map<string, Map<string, number>>,
  workingCapital: number,
  maxConcurrentNames: number,
  unitSize: number,
  gateAdds: boolean,
): {
  curve: EquityPoint[];
  taken: number;
  skipped: number;
  capitalConstrainedSkips: number;
  addsSkippedForCapital: number;
  maxDrawdownPct: number;
} {
  const signalsByDate = new Map<string, Signal[]>();
  for (const s of signals) {
    if (!signalsByDate.has(s.entryDate)) signalsByDate.set(s.entryDate, []);
    signalsByDate.get(s.entryDate)!.push(s);
  }
  // Step 22: same-day competitors ranked by signalScore, highest first, so a limited
  // MAX_CONCURRENT_NAMES slot goes to the best-looking candidate that day rather than
  // whichever happened to come first in the array.
  for (const daySignals of signalsByDate.values()) {
    daySignals.sort((a, b) => signalScore(b) - signalScore(a));
  }

  const openPositions = new Map<string, GatedOpenPosition>();
  const curve: EquityPoint[] = [];
  let realizedPnL = 0;
  let peakEquity = workingCapital;
  let maxDrawdownPct = 0;
  let taken = 0;
  let skipped = 0;
  let capitalConstrainedSkips = 0;
  let addsSkippedForCapital = 0;

  for (const date of allDates) {
    for (const [code, pos] of [...openPositions]) {
      const bars = barsByCode.get(code)!;
      const idx = barIndexByCode.get(code)!.get(date);
      if (idx === undefined || idx <= pos.entryIndex) continue;

      const avgCost = pos.totalInvested / pos.totalShares;
      const targetPrice = avgCost * (1 + TARGET_PCT / 100);
      const hardStopPrice = avgCost * (1 - HARD_STOP_PCT / 100);
      const bar = bars[idx];

      let exitPrice: number | null = null;
      if (bar.low <= hardStopPrice) {
        exitPrice = hardStopPrice;
      } else if (bar.high >= targetPrice) {
        exitPrice = targetPrice;
      } else if (idx >= pos.maxIndex) {
        exitPrice = bar.close;
      }

      if (exitPrice !== null) {
        const returnPct =
          ((pos.totalShares * exitPrice - pos.totalInvested) /
            pos.totalInvested) *
          100;
        realizedPnL += pos.totalInvested * (returnPct / 100);
        openPositions.delete(code);
        continue;
      }

      const addTriggerPrice = pos.addLevels
        ? pos.addLevels[pos.addsUsed]
        : avgCost * (1 - ADD_TRIGGER_PCT / 100);
      if (pos.addsUsed < MAX_ADDS && bar.low <= addTriggerPrice) {
        const deployedNow = [...openPositions.values()].reduce(
          (sum, p) => sum + p.totalInvested,
          0,
        );
        const capitalOk = !gateAdds || deployedNow + unitSize <= workingCapital;
        if (capitalOk) {
          pos.totalInvested += unitSize;
          pos.totalShares += unitSize / addTriggerPrice;
          pos.addsUsed++;
        } else {
          addsSkippedForCapital++;
        }
      }
    }

    let unrealizedPnL = 0;
    let deployedCapital = 0;
    for (const [code, pos] of openPositions) {
      deployedCapital += pos.totalInvested;
      const idx = barIndexByCode.get(code)!.get(date);
      if (idx === undefined) continue;
      unrealizedPnL +=
        pos.totalShares * barsByCode.get(code)![idx].close - pos.totalInvested;
    }

    const equity = workingCapital + realizedPnL + unrealizedPnL;
    if (equity > peakEquity) peakEquity = equity;
    const drawdownPct = ((equity - peakEquity) / peakEquity) * 100;
    if (drawdownPct < maxDrawdownPct) maxDrawdownPct = drawdownPct;
    curve.push({
      date,
      equity,
      drawdownPct,
      breakerTripped: false,
      deployedCapital,
    });

    for (const signal of signalsByDate.get(date) ?? []) {
      const alreadyHolding = openPositions.has(signal.code);
      if (alreadyHolding || openPositions.size >= maxConcurrentNames) {
        skipped++;
        continue;
      }
      if (deployedCapital + unitSize > workingCapital) {
        skipped++;
        capitalConstrainedSkips++;
        continue;
      }
      const entryIndex = barIndexByCode.get(signal.code)?.get(signal.entryDate);
      const bars = barsByCode.get(signal.code);
      if (entryIndex === undefined || !bars) {
        skipped++;
        continue;
      }
      const maxIndex = Math.min(
        bars.length - 1,
        entryIndex + FORWARD_HOLD_DAYS,
      );
      const addLevels = computeAddLevels(bars, entryIndex, signal.entryPrice);
      openPositions.set(signal.code, {
        code: signal.code,
        entryIndex,
        maxIndex,
        addLevels,
        totalShares: unitSize / signal.entryPrice,
        totalInvested: unitSize,
        addsUsed: 0,
      });
      deployedCapital += unitSize;
      taken++;
    }
  }

  return {
    curve,
    taken,
    skipped,
    capitalConstrainedSkips,
    addsSkippedForCapital,
    maxDrawdownPct,
  };
}

/**
 * Step 20 (from discussion): direct answer to "why is fund utilization so low" —
 * `deployedCapital / workingCapital` on every day in the curve, not just the
 * theoretical "6 signals, no adds = 1/3" case reasoned about by hand. Reports the
 * distribution and, separately, the fraction of days with *zero* capital deployed at
 * all (fully idle, not just partially).
 */
function reportCapitalUtilization(
  curve: EquityPoint[],
  workingCapital: number,
  label: string,
): void {
  console.log(`\n=== ${label} ===`);
  if (curve.length === 0) {
    console.log('權益曲線無資料。');
    return;
  }
  const utilization = curve.map(
    (p) => (p.deployedCapital / workingCapital) * 100,
  );
  const sorted = [...utilization].sort((a, b) => a - b);
  const avg = utilization.reduce((sum, u) => sum + u, 0) / utilization.length;
  const idleDays = curve.filter((p) => p.deployedCapital === 0).length;
  console.log(
    `平均資金使用率: ${avg.toFixed(1)}% ｜ 中位數: ${percentile(sorted, 0.5).toFixed(1)}%`,
  );
  console.log(
    `分布 — P25: ${percentile(sorted, 0.25).toFixed(1)}% ｜ P75: ${percentile(sorted, 0.75).toFixed(1)}% ｜ 最高: ${sorted[sorted.length - 1].toFixed(1)}%`,
  );
  console.log(
    `完全閒置 (0 部位) 的天數: ${idleDays}/${curve.length} (${((idleDays / curve.length) * 100).toFixed(1)}%)`,
  );
}

/**
 * Step 20 (from discussion): breaks down exit reason (target/stop/timeout) by entry
 * trend regime and add usage, to see whether "held to timeout" trades share a
 * recognizable pattern (e.g. entered mid-consolidation with no clear direction) rather
 * than being a random tail of the target/stop outcomes.
 */
function reportExitReasonContext(signals: Signal[]): void {
  if (signals.length === 0) return;
  const reasons: Signal['avgExitReason'][] = ['target', 'stop', 'timeout'];
  console.log('\n=== 出場原因細分 (依進場當下趨勢、加碼次數) ===');
  for (const reason of reasons) {
    const subset = signals.filter((s) => s.avgExitReason === reason);
    if (subset.length === 0) continue;
    const avgReturn =
      subset.reduce((sum, s) => sum + s.avgReturnPct, 0) / subset.length;
    const avgAdds =
      subset.reduce((sum, s) => sum + s.avgAddsUsed, 0) / subset.length;
    const byRegime = new Map<string, number>();
    for (const s of subset) {
      const key = s.trendRegimeAtEntry ?? 'unknown';
      byRegime.set(key, (byRegime.get(key) ?? 0) + 1);
    }
    const regimeStr = [...byRegime.entries()]
      .map(([r, c]) => `${r} ${((c / subset.length) * 100).toFixed(0)}%`)
      .join(' ｜ ');
    const byExitRegime = new Map<string, number>();
    for (const s of subset) {
      const key = s.trendRegimeAtExit ?? 'unknown';
      byExitRegime.set(key, (byExitRegime.get(key) ?? 0) + 1);
    }
    const exitRegimeStr = [...byExitRegime.entries()]
      .map(([r, c]) => `${r} ${((c / subset.length) * 100).toFixed(0)}%`)
      .join(' ｜ ');
    console.log(
      `${reason}: ${subset.length} 個訊號 (${((subset.length / signals.length) * 100).toFixed(1)}%) ｜ 平均報酬 ${avgReturn.toFixed(2)}% ｜ 平均加碼 ${avgAdds.toFixed(2)} 次 ｜ 進場趨勢 — ${regimeStr} ｜ 出場趨勢 — ${exitRegimeStr}`,
    );
  }
}

/**
 * Step 20 (from discussion): direct case-study answer to "if PE<=50 and fundamentals
 * are genuinely good (point-in-time revenue growing, margin positive), why does the
 * position still lose money?" Filters to signals that passed the point-in-time
 * fundamentals gate (not today's snapshot — see passedPointInTimeGate) yet hit the
 * hard stop, and reports whether trend had degraded to bear by exit (nothing re-checks
 * trend mid-hold — entry only guarantees non-bear on the signal date itself).
 */
function reportFundamentallyStrongLosers(signals: Signal[]): void {
  const losers = signals.filter(
    (s) => s.passedPointInTimeGate === true && s.avgExitReason === 'stop',
  );
  console.log(
    `\n=== 基本面通過但仍停損出場的訊號 (共 ${losers.length} 個) ===`,
  );
  if (losers.length === 0) return;
  const turnedBear = losers.filter((s) => s.trendRegimeAtExit === 'bear');
  console.log(
    `出場當下趨勢已轉為空頭: ${turnedBear.length}/${losers.length} (${((turnedBear.length / losers.length) * 100).toFixed(1)}%)`,
  );

  // Step 21 (from discussion): does this cohort specifically show more "already ran up
  // before entry" than the general population? Direct test of the case-study
  // hypothesis, not just three anecdotes.
  const loserRunUps = losers
    .map((s) => s.recentRunUpPct)
    .filter((v): v is number => v !== null);
  const allRunUps = signals
    .map((s) => s.recentRunUpPct)
    .filter((v): v is number => v !== null);
  if (loserRunUps.length > 0 && allRunUps.length > 0) {
    const loserAvg =
      loserRunUps.reduce((a, b) => a + b, 0) / loserRunUps.length;
    const allAvg = allRunUps.reduce((a, b) => a + b, 0) / allRunUps.length;
    console.log(
      `此群組進場前${RECENT_RUNUP_LOOKBACK_DAYS}日平均漲幅: ${loserAvg.toFixed(1)}% ｜ 全部訊號平均: ${allAvg.toFixed(1)}%`,
    );
  }

  const sorted = [...losers].sort(
    (a, b) =>
      (b.pointInTimeRevenueGrowthPct ?? -Infinity) -
      (a.pointInTimeRevenueGrowthPct ?? -Infinity),
  );
  console.log('營收成長率最強、卻仍停損的前 10 個案例:');
  for (const s of sorted.slice(0, 10)) {
    console.log(
      `  ${s.market} ${s.code} ${s.name} ${s.signalDate} PE=${s.peRatio.toFixed(1)} 營收年增率=${s.pointInTimeRevenueGrowthPct?.toFixed(1)}% 營業利益率=${s.pointInTimeOperatingMarginPct?.toFixed(1)}% 進場前${RECENT_RUNUP_LOOKBACK_DAYS}日漲幅=${s.recentRunUpPct?.toFixed(1) ?? 'N/A'}% 進場趨勢=${s.trendRegimeAtEntry} → 出場(${s.avgExitDate})趨勢=${s.trendRegimeAtExit} 報酬=${s.avgReturnPct.toFixed(2)}%`,
    );
  }
}

/**
 * Step 21 (from discussion): breaks down recentRunUpPct (price change over the
 * RECENT_RUNUP_LOOKBACK_DAYS before entry) by exit reason, the general-population
 * version of the case-study hypothesis — is "bought right after a sharp run-up"
 * associated with stopping out, across all 13,000+ signals, not just the three
 * charted examples?
 */
function reportRunUpByExitReason(signals: Signal[]): void {
  const withData = signals.filter((s) => s.recentRunUpPct !== null);
  if (withData.length === 0) return;
  console.log(
    `\n=== 進場前${RECENT_RUNUP_LOOKBACK_DAYS}日漲幅,依出場原因細分 (${withData.length} 個訊號有資料) ===`,
  );
  const reasons: Signal['avgExitReason'][] = ['target', 'stop', 'timeout'];
  for (const reason of reasons) {
    const subset = withData.filter((s) => s.avgExitReason === reason);
    if (subset.length === 0) continue;
    const runUps = subset.map((s) => s.recentRunUpPct!);
    const avg = runUps.reduce((a, b) => a + b, 0) / runUps.length;
    const sorted = [...runUps].sort((a, b) => a - b);
    console.log(
      `${reason}: 平均 ${avg.toFixed(1)}% ｜ 中位數 ${percentile(sorted, 0.5).toFixed(1)}% ｜ P75 ${percentile(sorted, 0.75).toFixed(1)}%`,
    );
  }
}

/**
 * Step 21 (from discussion): the actual test of the case-study hypothesis as a
 * candidate entry filter — controlled comparison (same signal set, just filtered) at
 * a few thresholds, reporting how much of the population it would exclude and whether
 * the excluded group really does perform worse than the kept group.
 */
function reportRunUpFilterTest(signals: Signal[]): void {
  const withData = signals.filter((s) => s.recentRunUpPct !== null);
  if (withData.length === 0) return;
  console.log(
    `\n=== 「近期已暴衝」濾網測試 (排除進場前漲幅超過門檻的訊號) ===`,
  );
  for (const threshold of [15, 20, 25, 30]) {
    const excluded = withData.filter((s) => s.recentRunUpPct! > threshold);
    const kept = withData.filter((s) => s.recentRunUpPct! <= threshold);
    const excludedWinRate =
      excluded.length > 0
        ? (excluded.filter((s) => s.avgReturnPct > 0).length /
            excluded.length) *
          100
        : NaN;
    const keptWinRate =
      (kept.filter((s) => s.avgReturnPct > 0).length / kept.length) * 100;
    const excludedAvgReturn =
      excluded.length > 0
        ? excluded.reduce((sum, s) => sum + s.avgReturnPct, 0) / excluded.length
        : NaN;
    const keptAvgReturn =
      kept.reduce((sum, s) => sum + s.avgReturnPct, 0) / kept.length;
    console.log(
      `門檻 >${threshold}%: 排除 ${excluded.length}/${withData.length} (${((excluded.length / withData.length) * 100).toFixed(1)}%) ｜ 被排除組勝率 ${excludedWinRate.toFixed(1)}% 平均報酬 ${excludedAvgReturn.toFixed(2)}% ｜ 保留組勝率 ${keptWinRate.toFixed(1)}% 平均報酬 ${keptAvgReturn.toFixed(2)}%`,
    );
  }
}

/**
 * The most direct answer to "did the account actually grow 7% in 3 months," as
 * opposed to the per-*trade* hit-rate reported elsewhere: computes the account's own
 * FORWARD_HOLD_DAYS-trading-day return starting from every day in the equity curve
 * (equity[i + FORWARD_HOLD_DAYS] vs. equity[i]), then reports win rate / 7%-hit rate /
 * distribution over that set of rolling windows. Caveat worth being explicit about:
 * consecutive windows overlap almost entirely (window i and i+1 share all but one
 * day), so these are *not* independent samples — a stretch of `FORWARD_HOLD_DAYS`
 * unusually good or bad days shows up in dozens of overlapping windows, not one. Read
 * this as "the shape of what a 3-month holding period looked like across this
 * history," not as N independent trials.
 */
function reportRollingPortfolioReturns(
  curve: EquityPoint[],
  label: string,
): void {
  console.log(`\n=== ${label} ===`);
  if (curve.length <= FORWARD_HOLD_DAYS) {
    console.log('權益曲線天數不足,無法計算滾動報酬率。');
    return;
  }

  const returns: number[] = [];
  for (let i = 0; i + FORWARD_HOLD_DAYS < curve.length; i++) {
    const start = curve[i].equity;
    const end = curve[i + FORWARD_HOLD_DAYS].equity;
    returns.push(((end - start) / start) * 100);
  }

  const wins = returns.filter((r) => r > 0);
  const hitGoal = returns.filter((r) => r >= 7);
  const avg = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const sorted = [...returns].sort((a, b) => a - b);

  console.log(
    `滾動 ${FORWARD_HOLD_DAYS} 交易日視窗數: ${returns.length} (重疊,非獨立樣本 — 見函式註解)`,
  );
  console.log(
    `帳戶 3 個月成長 > 0% 的視窗比例: ${((wins.length / returns.length) * 100).toFixed(1)}%`,
  );
  console.log(
    `帳戶 3 個月成長 ≥ 7% 的視窗比例: ${((hitGoal.length / returns.length) * 100).toFixed(1)}%`,
  );
  console.log(`平均帳戶 3 個月報酬: ${avg.toFixed(2)}%`);
  console.log(`中位數: ${percentile(sorted, 0.5).toFixed(2)}%`);
  console.log(
    `分布 — 最差: ${sorted[0].toFixed(2)}% ｜ P25: ${percentile(sorted, 0.25).toFixed(2)}% ｜ P75: ${percentile(sorted, 0.75).toFixed(2)}% ｜ 最佳: ${sorted[sorted.length - 1].toFixed(2)}%`,
  );
}

/**
 * Non-overlapping FORWARD_HOLD_DAYS-day chunks of the equity curve, walked backward
 * from the most recent day so the most recent quarter is always a clean full window
 * (any leftover days at the start of history are simply dropped, not padded into a
 * short chunk). Unlike `reportRollingPortfolioReturns`'s highly-overlapping windows,
 * these are independent, non-overlapping periods — the right lens for "was the
 * account's return concentrated in one regime (e.g. the recent bull run), or spread
 * out across different periods," which the overlapping rolling view can't answer
 * (a strong recent run shows up in dozens of overlapping windows, inflating how
 * pervasive it looks).
 */
function reportQuarterlyPortfolioReturns(
  curve: EquityPoint[],
  label: string,
): void {
  console.log(`\n=== ${label} ===`);
  if (curve.length <= FORWARD_HOLD_DAYS) {
    console.log('權益曲線天數不足,無法切出任何一季。');
    return;
  }

  const chunks: { startDate: string; endDate: string; returnPct: number }[] =
    [];
  for (
    let end = curve.length - 1;
    end - FORWARD_HOLD_DAYS >= 0;
    end -= FORWARD_HOLD_DAYS
  ) {
    const start = end - FORWARD_HOLD_DAYS;
    const startEquity = curve[start].equity;
    const endEquity = curve[end].equity;
    chunks.push({
      startDate: curve[start].date,
      endDate: curve[end].date,
      returnPct: ((endEquity - startEquity) / startEquity) * 100,
    });
  }
  chunks.reverse(); // oldest first, chronological order

  const wins = chunks.filter((c) => c.returnPct > 0);
  const hitGoal = chunks.filter((c) => c.returnPct >= 7);
  console.log(
    `不重疊季度數: ${chunks.length} (每段 ${FORWARD_HOLD_DAYS} 個交易日,由最近往回切,開頭不足一段的天數捨去)`,
  );
  console.log(
    `其中成長 > 0% 的季度: ${wins.length}/${chunks.length} ｜ 達成 ≥7% 的季度: ${hitGoal.length}/${chunks.length}`,
  );
  for (const c of chunks) {
    console.log(
      `  ${c.startDate} ~ ${c.endDate}: ${c.returnPct >= 0 ? '+' : ''}${c.returnPct.toFixed(2)}%`,
    );
  }
}

/** Runs all three return definitions (raw, fixed stop/target, averaging) for one
 * signal subset, under a shared heading — used once per period (full/recent/OOS). */
function reportPeriod(signals: Signal[], heading: string): void {
  console.log(`\n\n${heading}`);
  report(
    signals,
    `原始 (無停損,持有${FORWARD_HOLD_DAYS}個交易日)`,
    (s) => s.rawReturnPct,
  );
  report(
    signals,
    `加停損/停利 (停損${STOP_LOSS_PCT}% / 停利${TARGET_PCT}%,相對進場價)`,
    (s) => s.managedReturnPct,
    (s) => s.managedExitReason,
  );
  report(
    signals,
    `加碼攤平 (支撐位間距,找不到支撐時 fallback 回每跌${ADD_TRIGGER_PCT}%;最多${MAX_ADDS}次;停利${TARGET_PCT}% / 停損${HARD_STOP_PCT}%,皆相對加碼後均價)`,
    (s) => s.avgReturnPct,
    (s) => s.avgExitReason,
  );
  reportAddsUsed(signals);
  reportTargetHoldUsage(signals);
  reportSupportSpacingUsage(signals);
  reportTrendGateUsage(signals);

  reportPointInTimeGateUsage(signals);
  const pointInTimeGated = signals.filter(
    (s) => s.passedPointInTimeGate === true,
  );
  report(
    pointInTimeGated,
    `加碼攤平,僅通過時間點正確品質門檻的訊號 (用訊號當下的營收/利潤率重新驗證,不是今天的快照)`,
    (s) => s.avgReturnPct,
    (s) => s.avgExitReason,
  );
  reportAddsUsed(pointInTimeGated);

  reportRsiFilterUsage(signals);
  reportCloseStrengthFilterUsage(signals);

  reportBooleanSignalUsage(
    signals,
    `量價候選訊號1: 進場當日爆量 (>= ${VOLUME_SPIKE_MULTIPLE}倍${VOLUME_LOOKBACK_DAYS}日均量) — 洗盤/恐慌性賣壓假設`,
    (s) => s.isVolumeSpikeAtEntry,
  );
  reportBooleanSignalUsage(
    signals,
    `量價候選訊號2: 量縮 (近${VOLUME_CONTRACTION_RECENT_DAYS}日均量 <= 前${VOLUME_CONTRACTION_PRIOR_DAYS}日均量 x ${VOLUME_CONTRACTION_RATIO}) — 賣壓竭盡假設`,
    (s) => s.isVolumeContractingAtEntry,
  );
  reportBooleanSignalUsage(
    signals,
    `震盪指標候選訊號1: RSI 從超賣區回升 (近${RSI_RECOVERY_LOOKBACK_DAYS}日曾低於${RSI_OVERSOLD_THRESHOLD}且已回升)`,
    (s) => s.isRsiRecoveringAtEntry,
  );
  reportBooleanSignalUsage(
    signals,
    `震盪指標候選訊號2: KD 黃金交叉 (K線由下往上穿越D線,且D<${KD_OVERSOLD_THRESHOLD})`,
    (s) => s.isKdGoldenCrossAtEntry,
  );
}

async function bootstrap(): Promise<void> {
  // Step 17 fix: `logger: false` was silencing PriceHistoryService/
  // ValuationHistoryService's `this.logger.warn` calls on fetch failure, which masked
  // the TWSE rate-limiting bug (466/491 stocks silently returned "0 days" of data,
  // with no visible error). 'error'/'warn' keeps startup noise down while surfacing
  // exactly the failures that matter here.
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const marketData = app.get(MarketDataService);
    const revenueService = app.get(RevenueService);
    const profitabilityService = app.get(ProfitabilityService);
    const valuationHistory = app.get(ValuationHistoryService);
    const priceHistory = app.get(PriceHistoryService);
    const revenueHistoryRepo = app.get(RevenueHistoryRepository);
    const profitabilityHistoryRepo = app.get(ProfitabilityHistoryRepository);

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
    // TWSE (上市) only, per decision (2026-07-12): TPEX (上櫃) is thinner-traded with
    // wider spreads, so a backtest fill price is less trustworthy as something
    // actually executable — see README "Universe: TWSE only" for the full rationale.
    const universe = metrics
      .filter((metric) => {
        if (metric.market !== Market.TWSE) return false;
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
    // Step 16 control group: same universe/data, PE_ABSOLUTE_CEILING disabled — for a
    // same-run, same-day comparison of the ceiling's effect (see the doc comment at
    // the top of this file for why a cross-run comparison would be confounded).
    const allSignalsNoCeiling: Signal[] = [];
    // Retained across the loop (not just used locally) for simulatePortfolioEquityCurve,
    // which needs every stock's full price history to mark open positions to market on
    // any given day, not just the day a signal fired.
    const barsByCode = new Map<string, DailyOhlcv[]>();
    const barIndexByCode = new Map<string, Map<string, number>>();
    for (const stock of universe) {
      console.log(
        `抓取 ${stock.market} ${stock.code} ${stock.name} 的歷史估值與價量...`,
      );
      let valuations: DailyValuation[];
      let bars: Awaited<ReturnType<typeof priceHistory.fetchHistory>>;
      try {
        [valuations, bars] = await Promise.all([
          valuationHistory.fetchHistory(
            stock.market,
            stock.code,
            HISTORY_MONTHS,
          ),
          priceHistory.fetchHistory(stock.market, stock.code, HISTORY_MONTHS),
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
      barsByCode.set(stock.code, bars);
      barIndexByCode.set(stock.code, barIndexByDate);

      // Point-in-time fundamentals (Step 15) — DB-only, no extra live fetch, since
      // the whole TWSE universe was already backfilled (see README "Point-in-time
      // fundamentals: FinMind backfill"). A generous lookback so even the oldest
      // signals in the window have a real "as of" record to check against.
      const fundamentalsFromDate = new Date();
      fundamentalsFromDate.setMonth(
        fundamentalsFromDate.getMonth() - (HISTORY_MONTHS + 6),
      );
      const [revenueHistory, profitabilityHistory] = await Promise.all([
        revenueHistoryRepo.findRange(
          stock.market,
          stock.code,
          fundamentalsFromDate,
        ),
        profitabilityHistoryRepo.findRange(
          stock.market,
          stock.code,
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
      console.log(`  找到 ${signals.length} 個訊號`);
      for (const signal of signals) {
        allSignals.push({
          market: stock.market,
          code: stock.code,
          name: stock.name,
          ...signal,
        });
      }

      const signalsNoCeiling = findSignals(
        valuations,
        bars,
        barIndexByDate,
        revenueHistory,
        profitabilityHistory,
        null,
      );
      for (const signal of signalsNoCeiling) {
        allSignalsNoCeiling.push({
          market: stock.market,
          code: stock.code,
          name: stock.name,
          ...signal,
        });
      }
    }

    const splitCutoff = new Date();
    splitCutoff.setMonth(splitCutoff.getMonth() - SPLIT_MONTHS_AGO);
    const splitCutoffIso = splitCutoff.toISOString().slice(0, 10);
    const recentSignals = allSignals.filter(
      (s) => s.signalDate >= splitCutoffIso,
    );
    const outOfSampleSignals = allSignals.filter(
      (s) => s.signalDate < splitCutoffIso,
    );

    // Step 25 (from discussion): fit once on the older, out-of-sample window only,
    // then score every signal (both windows) — signalScore (used by every
    // concurrency/portfolio simulation below) picks this up automatically once
    // combinedScore is assigned, replacing the old hand-picked formula wherever the
    // fitted score is computable.
    const combinedScoreModel = fitCombinedScoreModel(outOfSampleSignals);
    for (const s of allSignals) {
      s.combinedScore = scoreWithModel(s, combinedScoreModel);
    }
    reportCombinedScoreModel(
      combinedScoreModel,
      recentSignals,
      'avgReturnPct (加碼攤平,有停利停損天花板)',
    );

    // Step 26: random forest, same out-of-sample fit / recent-window validation split
    // as the linear model above. Diagnostic only for now, same as combinedScore was
    // before its validation came back — not wired into signalScore until (if) the
    // out-of-sample check actually shows a real, monotonic edge.
    const forestModel = fitRandomForest(outOfSampleSignals);
    reportRandomForestModel(
      forestModel,
      recentSignals,
      'avgReturnPct (加碼攤平,有停利停損天花板)',
    );
    reportFeatureThresholds(forestModel, 'recentRunUp');

    // Step 27 (from discussion): does training on the *uncensored* label find more
    // signal? avgReturnPct is capped at exactly +TARGET_PCT/-HARD_STOP_PCT the moment
    // either barrier is touched — two very different setups (a weak +8% bounce that
    // then crashes vs. a monster rally) get an identical label once censored, which
    // could be destroying exactly the information these features might carry.
    // rawReturnPct (fixed FORWARD_HOLD_DAYS hold, no stop/target management at all)
    // preserves the full, uncapped outcome instead. Same features, same train/test
    // split — only the label changes. Evaluation below still scores against the real
    // deployed metric (avgReturnPct), not rawReturnPct, since that's what we'd
    // actually trade.
    const rawTargetModel = fitCombinedScoreModel(
      outOfSampleSignals,
      (s) => s.rawReturnPct,
    );
    reportCombinedScoreModel(
      rawTargetModel,
      recentSignals,
      'rawReturnPct (固定持有63天,無停利停損)',
    );
    const rawTargetForest = fitRandomForest(
      outOfSampleSignals,
      (s) => s.rawReturnPct,
    );
    reportRandomForestModel(
      rawTargetForest,
      recentSignals,
      'rawReturnPct (固定持有63天,無停利停損)',
    );
    reportFeatureThresholds(rawTargetForest, 'recentRunUp');

    reportPeriod(
      allSignals,
      `########## 全部 ${HISTORY_MONTHS} 個月 (${allSignals.length} 個訊號) ##########`,
    );
    reportPeriod(
      recentSignals,
      `########## 近 ${SPLIT_MONTHS_AGO} 個月 (${splitCutoffIso} 起, ${recentSignals.length} 個訊號) — 與 Step 1-7 調參窗口最接近 ##########`,
    );
    reportPeriod(
      outOfSampleSignals,
      `########## 樣本外:${splitCutoffIso} 以前 (${outOfSampleSignals.length} 個訊號) — Step 1-7 調參從未用過這段資料 ##########`,
    );

    const { taken, skipped } = simulateConcurrency(
      allSignals,
      MAX_CONCURRENT_NAMES,
    );
    console.log(
      `\n\n########## 同時最多持有 ${MAX_CONCURRENT_NAMES} 檔 (全部 ${HISTORY_MONTHS} 個月) ##########`,
    );
    console.log(
      `${allSignals.length} 個訊號中,採納 ${taken.length} 個、跳過 ${skipped.length} 個 (同檔已有部位或已達上限)`,
    );
    report(
      taken,
      `加碼攤平,僅採納的訊號 (支撐位間距,找不到時 fallback 回每跌${ADD_TRIGGER_PCT}%;最多${MAX_ADDS}次;停利${TARGET_PCT}% / 停損${HARD_STOP_PCT}%,皆相對加碼後均價)`,
      (s) => s.avgReturnPct,
      (s) => s.avgExitReason,
    );
    reportAddsUsed(taken);
    reportSupportSpacingUsage(taken);

    const allDatesSet = new Set<string>();
    for (const bars of barsByCode.values()) {
      for (const bar of bars) allDatesSet.add(bar.date);
    }
    const allDates = [...allDatesSet].sort();

    const baseline = simulatePortfolioEquityCurve(
      allSignals,
      allDates,
      barsByCode,
      barIndexByCode,
      false,
    );
    console.log(
      `\n\n########## 逐日權益曲線基準線 (無熔斷,僅並發${MAX_CONCURRENT_NAMES}檔上限) ##########`,
    );
    console.log(
      `${allSignals.length} 個訊號中,採納 ${baseline.taken.length} 個、跳過 ${baseline.skipped.length} 個`,
    );
    console.log(
      `最大回撤 (自然發生,無熔斷介入): ${baseline.maxDrawdownPct.toFixed(2)}%`,
    );

    const withBreaker = simulatePortfolioEquityCurve(
      allSignals,
      allDates,
      barsByCode,
      barIndexByCode,
      true,
    );
    console.log(
      `\n\n########## 逐日權益曲線 + 回撤熔斷 (資金 NT$${TOTAL_CAPITAL.toLocaleString()}, 觸發於回撤${DRAWDOWN_TRIP_PCT}% / 回升至${DRAWDOWN_RESUME_PCT}%內恢復) ##########`,
    );
    console.log(
      `${allSignals.length} 個訊號中,採納 ${withBreaker.taken.length} 個、跳過 ${withBreaker.skipped.length} 個 (同檔已有部位、已達${MAX_CONCURRENT_NAMES}檔上限、或熔斷中)`,
    );
    console.log(
      `最大回撤: ${withBreaker.maxDrawdownPct.toFixed(2)}% ｜ 熔斷觸發次數: ${withBreaker.tripCount}`,
    );
    console.log(
      `對照:無熔斷的自然最大回撤是 ${baseline.maxDrawdownPct.toFixed(2)}%,熔斷把它${withBreaker.maxDrawdownPct > baseline.maxDrawdownPct ? '收斂到' : '並未改善,仍是'} ${withBreaker.maxDrawdownPct.toFixed(2)}%`,
    );
    report(
      withBreaker.taken,
      `加碼攤平,權益曲線約束下採納的訊號 (支撐位間距,找不到時 fallback 回每跌${ADD_TRIGGER_PCT}%;最多${MAX_ADDS}次;停利${TARGET_PCT}% / 停損${HARD_STOP_PCT}%,皆相對加碼後均價)`,
      (s) => s.avgReturnPct,
      (s) => s.avgExitReason,
    );
    reportAddsUsed(withBreaker.taken);
    reportSupportSpacingUsage(withBreaker.taken);

    reportRollingPortfolioReturns(
      baseline.curve,
      `投資組合滾動 3 個月報酬率 (無熔斷,僅並發${MAX_CONCURRENT_NAMES}檔上限)`,
    );
    reportRollingPortfolioReturns(
      withBreaker.curve,
      `投資組合滾動 3 個月報酬率 (有熔斷,回撤${DRAWDOWN_TRIP_PCT}% / 回升至${DRAWDOWN_RESUME_PCT}%內恢復)`,
    );
    reportQuarterlyPortfolioReturns(
      baseline.curve,
      `投資組合不重疊季度報酬率 (無熔斷,僅並發${MAX_CONCURRENT_NAMES}檔上限) — 逐季列出,檢查是否只有近期(多頭)表現特別好`,
    );

    reportCapitalUtilization(
      baseline.curve,
      TOTAL_CAPITAL,
      `資金使用率 (無熔斷,基準 NT$${TOTAL_CAPITAL.toLocaleString()})`,
    );
    reportExitReasonContext(allSignals);
    reportFundamentallyStrongLosers(allSignals);
    reportRunUpByExitReason(allSignals);
    reportRunUpFilterTest(allSignals);

    // Step 20 (from discussion): TOTAL_CAPITAL's fully-reserved sizing (worst case —
    // MAX_CONCURRENT_NAMES names all maxed out on adds simultaneously) means most
    // capital sits idle most of the time, diluting per-trade returns into weak
    // account-level ones (Step 19 diagnosed ~2.8-3x). Controlled same-run comparison —
    // same signals, same day's data — across a range of smaller working-capital
    // levels, now that simulatePortfolioEquityCurve actually enforces the budget at
    // entry (previously TOTAL_CAPITAL was purely a reporting denominator).
    console.log(
      `\n\n########## 資金效率測試 (同一批訊號,僅改變可運用資金上限;基準 NT$${TOTAL_CAPITAL.toLocaleString()} = ${MAX_CONCURRENT_NAMES}檔 x ${MAX_ADDS + 1}單位) ##########`,
    );
    for (const capitalFraction of [1, 0.75, 0.5, 1 / 3, 0.25]) {
      const workingCapital =
        Math.round((TOTAL_CAPITAL * capitalFraction) / UNIT_SIZE) * UNIT_SIZE;
      const result = simulatePortfolioEquityCurve(
        allSignals,
        allDates,
        barsByCode,
        barIndexByCode,
        false,
        workingCapital,
      );
      console.log(
        `\n--- 資金上限 NT$${workingCapital.toLocaleString()} (${(capitalFraction * 100).toFixed(0)}% of ${TOTAL_CAPITAL.toLocaleString()}) ---`,
      );
      console.log(
        `採納 ${result.taken.length} 個、跳過 ${result.skipped.length} 個 (其中 ${result.capitalConstrainedSkips} 個是資金不足,其餘是並發上限/同檔已有部位) ｜ 最大回撤: ${result.maxDrawdownPct.toFixed(2)}%`,
      );
      // Known approximation (see simulatePortfolioEquityCurve's comment): adds to an
      // already-open position aren't capital-checked, only new entries are — so at a
      // tight budget, an open position's own adds can push deployedCapital over the
      // stated workingCapital. Reported explicitly so the result isn't trusted blindly
      // at low capital fractions if this turns out to be large.
      const overshootDays = result.curve.filter(
        (p) => p.deployedCapital > workingCapital,
      );
      if (overshootDays.length > 0) {
        const worstOvershootPct = Math.max(
          ...overshootDays.map(
            (p) =>
              ((p.deployedCapital - workingCapital) / workingCapital) * 100,
          ),
        );
        console.log(
          `⚠️ 加碼未受資金上限約束,實際部署超過上限的天數: ${overshootDays.length}/${result.curve.length} (${((overshootDays.length / result.curve.length) * 100).toFixed(1)}%) ｜ 最嚴重超出 ${worstOvershootPct.toFixed(1)}%`,
        );
      }
      reportCapitalUtilization(
        result.curve,
        workingCapital,
        `資金使用率 (資金上限 NT$${workingCapital.toLocaleString()})`,
      );
      reportRollingPortfolioReturns(
        result.curve,
        `投資組合滾動 3 個月報酬率 (資金上限 NT$${workingCapital.toLocaleString()})`,
      );
    }

    // Step 20 follow-up (from discussion): two variables tried against the 75%
    // (NT$140,000) working capital that Step 20 already validated as a clean,
    // trustworthy improvement — (1) skip an add entirely once capital is spoken for,
    // instead of silently overspending (the exact gap the overshoot detector above
    // flagged), and (2) hold more, smaller-sized names (12 x NT$5,000 instead of 6 x
    // NT$10,000 — same worst-case TOTAL_CAPITAL either way). 2x2 design, each cell
    // isolating one or both changes against the same "current method" control.
    const settledWorkingCapital =
      Math.round((TOTAL_CAPITAL * 0.75) / UNIT_SIZE) * UNIT_SIZE;
    console.log(
      `\n\n########## 加碼資金閘門 + 持股數/單位金額 實驗 (基準資金 NT$${settledWorkingCapital.toLocaleString()} = 75% of ${TOTAL_CAPITAL.toLocaleString()}) ##########`,
    );
    const experiments: {
      label: string;
      maxNames: number;
      unitSize: number;
      gateAdds: boolean;
    }[] = [
      {
        label: '現行方法 (6檔 x NT$10,000, 加碼不受資金閘門約束)',
        maxNames: MAX_CONCURRENT_NAMES,
        unitSize: UNIT_SIZE,
        gateAdds: false,
      },
      {
        label: '實驗1: 6檔 x NT$10,000, 資金滿了就不加碼',
        maxNames: MAX_CONCURRENT_NAMES,
        unitSize: UNIT_SIZE,
        gateAdds: true,
      },
      {
        label: '實驗2: 12檔 x NT$5,000, 加碼不受資金閘門約束',
        maxNames: 12,
        unitSize: 5_000,
        gateAdds: false,
      },
      {
        label: '實驗1+2: 12檔 x NT$5,000, 資金滿了就不加碼',
        maxNames: 12,
        unitSize: 5_000,
        gateAdds: true,
      },
    ];
    for (const exp of experiments) {
      const result = simulatePortfolioWithGatedAdds(
        allSignals,
        allDates,
        barsByCode,
        barIndexByCode,
        settledWorkingCapital,
        exp.maxNames,
        exp.unitSize,
        exp.gateAdds,
      );
      console.log(`\n--- ${exp.label} ---`);
      console.log(
        `採納 ${result.taken} 個、跳過 ${result.skipped} 個 (其中 ${result.capitalConstrainedSkips} 個新倉位是資金不足) ｜ 加碼因資金不足被跳過: ${result.addsSkippedForCapital} 次 ｜ 最大回撤: ${result.maxDrawdownPct.toFixed(2)}%`,
      );
      reportCapitalUtilization(
        result.curve,
        settledWorkingCapital,
        `資金使用率 (${exp.label})`,
      );
      reportRollingPortfolioReturns(
        result.curve,
        `投資組合滾動 3 個月報酬率 (${exp.label})`,
      );
    }

    console.log(
      `\n\n########## PE 絕對天花板對照 (同一批股票、同一天資料,僅比較有無 PE<=${PE_ABSOLUTE_CEILING} 這條件) ##########`,
    );
    report(
      allSignalsNoCeiling,
      `無 PE 天花板 (僅百分位條件)`,
      (s) => s.avgReturnPct,
      (s) => s.avgExitReason,
    );
    report(
      allSignals,
      `有 PE 天花板 (百分位 AND PE<=${PE_ABSOLUTE_CEILING})`,
      (s) => s.avgReturnPct,
      (s) => s.avgExitReason,
    );
    const signalCountChangePct =
      allSignalsNoCeiling.length > 0
        ? ((allSignals.length - allSignalsNoCeiling.length) /
            allSignalsNoCeiling.length) *
          100
        : 0;
    console.log(
      `訊號數變化: ${allSignalsNoCeiling.length} → ${allSignals.length} (${signalCountChangePct.toFixed(1)}%)`,
    );
  } finally {
    await app.close();
  }
}

// Guards against running the live bootstrap (real DB/network calls) just from
// importing this module's exported pure functions for unit tests — only runs when
// this file is executed directly (`npm run backtest:pe-percentile`), not on import.
if (require.main === module) {
  bootstrap().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
