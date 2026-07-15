# TODO — 3-month / 7% return strategy roadmap

Outstanding work identified while researching the support + PE-percentile signals (see
README.md "Roadmap: 3-month / 7% return goal", Steps 1-7). Nothing here is scheduled —
this is a backlog to pick from, not a commitment. Update this file as items are done or
new ones come up; don't let it drift out of sync with the README's Step log.

## Strategy validation

- [x] **Out-of-sample validation.** Done — see README Step 8 (2026-07-11). Result: the
  *raw* PE-percentile entry signal generalizes (72.5% win / +16.41% median out-of-sample,
  actually better than the recent-window numbers Steps 1-7 tuned against), but the fixed
  4%/8% stop-loss/target does not (recent window's median is a full +8% target hit;
  out-of-sample it's a full -4% stop-out). Follow-up (averaging into the position
  instead of a fixed stop) is done too — see Step 9 and the checked-off
  volatility-adjusted stop-loss item below.
- [ ] **Large-cap comparison for the PE-percentile signal.** Step 4 compared the
  support signal against large caps (0050-style pool); the PE-percentile signal
  (Steps 5-7) has never been tested against that pool.
- [ ] **Apply the TWSE-only universe decision elsewhere.** README "Universe: TWSE
  only" (2026-07-12) restricts `backtest-pe-percentile.ts` to TWSE (上市), excluding
  TPEX (上櫃) for liquidity/spread reasons — not yet applied to `backtest-support.ts`
  or the live `ScreensService`/`SupportService`, which still include TPEX.
- [x] **Expand sample size.** Done — see README Step 19 (2026-07-14). Blocked in Step
  17 by the TWSE rate-limiting bug (below); once fixed, the full 491-stock universe
  ran cleanly (13,443 raw signals, vs. 564 on the old ~20-stock subset). Per-trade
  numbers held (71.0% win rate), and account-level rolling 3-month ≥7% hit rate
  improved to 12.1% (from 8.0% on 20 stocks, 3.2% originally) — real progress, though
  non-overlapping quarters still haven't hit 7% (0/11, three now-close misses around
  +6.6-6.9%).
- [x] **Fix TWSE rate-limiting and re-fetch the ~466 stocks Step 17 missed.** Done —
  see README Step 19 (2026-07-14). Added `MONTH_FETCH_DELAY_MS = 300` pacing between
  month-level requests inside `ValuationHistoryService`/`PriceHistoryService`'s fetch
  loops (not just the existing per-stock `REQUEST_DELAY_MS` — the actual bug was zero
  delay *within* a single stock's up-to-36 month fetch), and changed the research
  scripts' `NestFactory.createApplicationContext(..., { logger: false })` to
  `{ logger: ['error', 'warn'] }` so a fetch failure like Step 17's is visible instead
  of silent. Validated in stages (60-stock controlled run, zero failures) before the
  full run — which also came back with zero fetch failures across all 491 stocks.

## Point-in-time data (closing the remaining look-ahead bias)

- [x] **Historical monthly revenue and quarterly income statements, backfilled.**
  Done (2026-07-12/13) — see README "Point-in-time fundamentals: FinMind backfill".
  Closes both of the items this section used to have (accumulate-going-forward, and
  the MOPS-session-blocking gap) at once, via FinMind rather than a from-scratch MOPS
  scraper: `RevenueHistory` + `ProfitabilityHistory` now hold ~5 years of real history
  for all 1,078 TWSE stocks (`ValuationHistoryService`'s PE/PB/yield archive already
  existed from Step 5 — this was the missing piece).
- [x] **Wire the new historical archive into `backtest-pe-percentile.ts`.** Done —
  see README Step 15 (2026-07-13). Partial fix, by design: each *signal* is now
  re-checked against fundamentals as of its own date (100% of signals had a record to
  check; ~27% would have failed the gate back then), but universe *selection* (which
  20 names get walked at all) still ranks by today's margin. Result: filtering out
  the point-in-time-failing 27% barely moves win rate/hit rate (all within 1-3pp) —
  reassuring for Steps 8-14's conclusions, though it doesn't prove the
  selection-level gap (see next item) is harmless in general.
- [ ] **Cross-sectional point-in-time universe selection.** The bigger, still-open
  half of the point-in-time fix: Step 15 only corrects which *signals* count within
  an already-fixed 20-name universe. A stock that would have ranked in the top 20 by
  operating margin 18 months ago but doesn't today is still never tested at all.
  Closing this needs re-ranking the full ~1,078-stock universe at every historical
  date the backtest considers — materially bigger than Step 15, since most of those
  stocks don't have cached price/valuation history yet (would need live fetches, not
  just DB reads like Step 15's fundamentals check).
- [ ] **Keep the archive current.** The backfill is a one-time script
  (`backfill-fundamentals-history.ts`), not a recurring job — new months/quarters
  won't appear automatically. Either re-run it periodically, or add a scheduled job
  (mirroring `DailyScreenJob`/`DailySupportJob`) that appends new periods as they're
  disclosed.
- [ ] **TPEX equivalent.** The backfill is TWSE-only, matching the "Universe: TWSE
  only" decision — if that decision is ever revisited, TPEX would need the same
  backfill (FinMind's datasets cover TPEX too, per its own docs).

## Additional entry-confirmation signals (from the 4-bucket menu — A, B, D tested, C isn't)

- [ ] **C. Institutional flow confirmation** — 外資/投信買賣超 turning net-buy. Needs a
  new data source (TWSE/TPEx publish daily 三大法人買賣超 via open API); not yet built.
  **Now the clearer next step** — see README Step 25 (2026-07-14): a fitted model
  combining every price/volume-derived technical feature tested so far (RSI, KD,
  volume spike/contraction, close-strength, run-up) found essentially zero combinable
  signal (out-of-sample R²≈0, ranking inverted). Since all of those come from the same
  daily-OHLCV source, this is a genuinely different data source, not another spin on
  the same inputs that have already come back empty individually *and* combined.
- [x] **D. Momentum-oscillator confirmation** — RSI recovering from oversold, KD golden
  cross. Tested — see README Steps 23-25. Neither showed a standalone edge, and
  combining them with everything else via a fitted linear model still found nothing
  (Step 25). Not adopted.

## Strategy integration

- [ ] **Build the three-tier framework** discussed after the support+PE-percentile
  results: quality gate (revenue growth + operating margin) → if PE percentile is
  genuinely cheap, value-buy directly; if not, fall back to the support+confirmation
  swing approach (Steps 1-4). Currently these two signals exist as separate research
  scripts, never combined into one screen.
- [x] **Concurrent-names diversification cap.** Done — see README Step 10
  (2026-07-11). Capping at 6 concurrent names (`MAX_CONCURRENT_NAMES`, middle of the
  original "~5-8 names" range) took 75 of 130 signals; the taken subset's win
  rate/median/worst-case are statistically indistinguishable from the unconstrained
  Step 9 numbers — diversification looks close to free on trade quality, it just costs
  deal flow (~42% of signals skipped on timing collisions).
- [x] **Portfolio equity curve / max-drawdown circuit breaker.** Done — see README
  Step 11 (2026-07-12). Two findings, both important: (1) the breaker (10% trip / 4%
  resume) doesn't reduce max drawdown at all — identical -11.73% with and without it,
  since it can only block new entries, not exit positions already open when the
  drawdown happens — it's currently a pure cost (83 → 46 signals taken), no measured
  benefit. (2) Bigger finding: account-*level* rolling 3-month return is nowhere near
  the per-trade numbers (only 3.2%/0.3% of windows hit 7%, without/with breaker,
  vs. ~70-77% of individual *trades*) — capital dilution from `TOTAL_CAPITAL`'s
  fully-reserved sizing, not a signal problem. See the new capital-efficiency item
  below, which is now the most direct lever for closing the gap to the 7% goal.
- [x] **Capital-efficiency: is `TOTAL_CAPITAL`'s fully-reserved sizing too
  conservative?** Partially done — see README Step 20 (2026-07-14). Made
  `TOTAL_CAPITAL` an actual entry-time constraint (previously just a reporting
  denominator) and confirmed the direction: at 75% of capital (NT$140,000), rolling
  3-month ≥7% hit rate improved 12.1% → 18.4%, real cost (max drawdown -9.11% →
  -13.44%), not an artifact. **Not closed**: results below 75% aren't trustworthy yet —
  adds to an already-open position are still priced into each signal's own
  independently-computed trace, unaware of portfolio-level capital, so at 50% and
  below the simulation silently overspends the stated budget (39.2% of days overshoot
  at 33% capital, worst case 166.7% over). Real fund utilization measured directly:
  46.2% average, never above 88.9% even at full capital.
- [x] **Capital-gate the ADD decision, not just new entries.** Done — see README Step
  21 (2026-07-14). Built `simulatePortfolioWithGatedAdds`, a day-by-day re-simulation
  (not the old pre-computed-trace approach) where every open position's add/target/
  stop is evaluated live against shared portfolio capital. Tried as its own variable at
  75% capital (NT$140,000): max drawdown improved -13.44% → -11.01%, at the cost of a
  small hit to the ≥7% hit rate (18.4% → 16.3%) — a real risk/return trade-off, not a
  free win, and the effect size was small (only 6 adds actually blocked across 186
  positions). **Also tried, same run**: holding more/smaller-sized names (12 x
  NT$5,000 instead of 6 x NT$10,000, same worst-case total) — nearly doubled signals
  taken (186 → 376) and raised the hit rate more (18.4% → 22.3%), at a bigger drawdown
  cost (-13.44% → -16.81%). Combining both didn't help further — same hit rate as
  12-names alone, worse drawdown (-17.74%) — capital-gating rarely binds once capital
  is already spread across 12 names, so stacking it added cost without benefit in this
  sample. 12-names-alone looks like the more promising lever of the two so far, but
  neither is an obviously "better" choice — it's a real risk/return dial, not a fix.
- [x] **Support-level-based add spacing** (replaces the fixed `ADD_TRIGGER_PCT`).
  Done — see README Step 12 (2026-07-12). `computeAddLevels` reuses `analyzeSupport`
  (from `apps/backend/src/screens/support.ts`) to find a real support level at least
  `ADD_TRIGGER_PCT × MAX_ADDS` below entry price, evenly dividing the entry-to-support
  distance into `MAX_ADDS` fixed price levels (e.g. entry 50, support 40, 2 adds → 45
  and 40); falls back to the original fixed-percentage spacing when no support is
  found far enough below entry (73.3% of signals used real support, not fallback).
  Result: a wash on the full-period aggregate (76.0% vs. 76.7% win rate), but the
  strongest out-of-sample number of any variant tested so far (81.0% vs. the fixed
  version's 74.5%) — encouraging, not conclusive given modest sample size.
  - **Sub-item, deliberately deferred**: when no support is found within the fetched
    `HISTORY_MONTHS` window, fetch further back (beyond 36 months) specifically for
    that stock's support search, instead of falling back to the fixed percentage —
    e.g. a stock on a 3-year uptrend may have no support 8%+ below entry *within* the
    fetched window, but a genuine older support level further back. Not implemented:
    real complexity (extra live TWSE/TPEx API calls per signal that lacks nearby
    support, not just per stock) for a benefit that's unverified. Per discussion, only
    worth doing if the fallback rate turns out high enough to matter — check the
    `backtest-pe-percentile.ts` output's "支撐位加碼間距" usage stat first.
- [x] **Trend-regime entry confirmation for the PE-percentile signal.** Done — see
  README Step 13 (2026-07-12). `classifyTrend` labels bull/bear/consolidation from
  MA20/60/120 ordering + slope. First cut (require consolidating *after* a recent real
  downtrend) was too strict to trust (150 → 31 signals, inconclusive at that sample
  size). Loosened to simply excluding entries where the stock is *currently* in a
  downtrend (bull or consolidation both pass) — retained 76.7% of signals (115/150)
  and improved the out-of-sample win rate meaningfully (81.0% → 86.4%, n=44) without
  moving the full-period/recent numbers. Lesson for next time: the broad, simple
  filter beat the narrow, precise one.
- [x] **Support-proximity entry confirmation for the PE-percentile signal.** Done, and
  superseded by a bigger redesign — see README Step 18 (2026-07-14). `analyzeSupport`'s
  `atSupport` is now a hard entry requirement (along with `classifyTrend` not being
  bear), and `PE_ABSOLUTE_CEILING = 50` replaced the percentile-rank trigger entirely
  as the valuation gate — motivated by 2330 never firing a single signal in 3 years
  despite a real ~45% PE dip that a percentile-of-own-history cutoff was too strict to
  catch. Result: signal count roughly quadrupled (150 → 564) on the same universe,
  per-trade win rate held (69-71%), and account-level rolling 3-month ≥7% hit rate
  improved (3.2% → 8.0%), though non-overlapping quarters still haven't hit 7% (0/11,
  but several much closer misses now).
- [ ] **量縮 entry confirmation for the PE-percentile signal.** Still open — a
  *different* candidate check from the same original discussion, not yet built or
  tested: shrinking volume while price is still falling, distinct from Step 3's
  volume-spike-on-reversal (that confirms buying showed up; this one flags selling
  pressure exhausting *before* any bounce is confirmed).
- [x] **Absolute PE ceiling, alongside the existing percentile gate.** Done — see
  README Step 16 (2026-07-13). `PE_ABSOLUTE_CEILING = 50` added as an AND condition
  on the entry trigger itself (percentile alone was never enough — see the discussion
  in the Step 16 write-up on why dropping the percentile leg instead was rejected).
  Controlled same-day comparison (needed — universe selection is a live snapshot, so
  a naive cross-run comparison confounds the ceiling with ordinary universe drift,
  caught before trusting the first, uncontrolled result): 155 → 150 signals (-3.2%),
  win rate 69.7% → 69.3%, essentially no change. Keeping it anyway as near-free
  insurance against a logically indefensible signal (calling PE 90-100 "cheap") —
  this sample just didn't happen to catch a case where it mattered.
- [x] **Volatility-adjusted stop-loss/target.** Done, via a different mechanism than
  originally proposed — see README Step 9 (2026-07-11). Instead of ATR-scaling the
  stop width, `backtest-pe-percentile.ts` now also tests averaging into the position
  (up to 2 adds, capped) with stop/target measured off the blended cost. Result: win
  rate/median return barely move between the recent and out-of-sample windows (76.9%
  → 74.5%, median +8.00% both), vs. the fixed stop's collapse (53.8% → 37.3%,
  +8.00% → -4.00%) — this is now the leading risk-management approach, not the fixed
  4%/8% stop. Not yet production-ready: see the new portfolio-level risk rules item
  below, which this result makes more load-bearing, not less.
- [ ] **Position-size caps for the averaging strategy.** New from Step 9: unlike the
  fixed-stop scheme (every trade risks the same 1 unit), a trade that uses both adds
  has committed 3x the capital of one that never added, and its -12% bailout is on
  that larger base. The per-trade % stats in Step 9/10 don't capture this — needs
  explicit position-size/capital-exposure caps before this is safe to size for real
  money. Feeds directly into the portfolio equity curve item above rather than being a
  separate mechanism.

## Entry/exit mechanism refinements (from Step 20 discussion, 2026-07-14)

Not started — captured from discussion after Step 20 surfaced the box-consolidation
timeout pattern and the capital-efficiency findings. Ideas to factor in next time this
area is worked on, not a commitment to build all of them.

- [x] **Split trend classification into long-term (stock-picking) vs. short-term
  (entry-timing) horizons, plus a box-consolidation entry gate.** Built and
  **cancelled** — see README Step 22 (2026-07-14). `classifyLongTermTrend` (MA
  60/120/240 + slope-steepness) and `detectBoxConsolidation` (real box above a
  post-high pullback, 價漲量增/價跌量縮 volume-confirmed) were both built per the
  user's own method, but the composite gate (mid+long-term bull AND box AND volume AND
  slope) passed only 0.4% of signals (57/13,504) — too restrictive to use, and the
  tiny surviving subset wasn't even better quality. Code fully removed rather than
  left half-working. Same lesson as Step 13: stacked AND conditions collapse sample
  size before any single condition can be judged. If this is revisited, test each
  condition (long-term trend, box, volume confirmation, slope) *individually* first,
  not pre-combined.
- [x] **RSI ceiling and close-strength entry filters.** Tested independently — see
  README Step 22. RSI≥70 ceiling: noise-level, direction flips between test windows.
  Close-strength (require entry-day candle to close in the upper half of its range):
  consistently **inverted** across all three windows — a weak close at support beat a
  strong one every time. Not adopted; the inversion is flagged as a lead (a weak close
  may mark real capitulation) but wasn't confirmed causal — see the volume-based
  candidates below, which tried to test that lead directly.
- [x] **Four more entry-timing candidates: volume spike, 量縮 (volume contraction),
  RSI-recovering-from-oversold, KD golden cross.** Tested independently — see README
  Step 23/24. None showed a real, consistent edge (present-vs-absent groups within
  ~1pp of each other on win rate, across all three test windows, both before and after
  the Step 24 execution fix below). Not adopted. At this point, four technical-signal
  ideas in a row (recent run-up, RSI, close-strength, and this batch of four) have all
  failed to differentiate entry quality — worth treating "another technical filter"
  as a lower-probability lever going forward, not a dead end, but not the next thing to
  reach for by default either.
- [ ] **Proposed valuation gate tied to long-term trend**: PE≤50 when long-term
  bullish, a tighter PE≤30 (or 20) when long-term bearish. `classifyLongTermTrend`
  exists (see above) but the box-gate work it was built for got cancelled — this item
  is still untested and could be tried against `classifyLongTermTrend` alone, without
  the box/volume/slope conditions that made the composite too restrictive.
- [x] **Fix backtest execution to match the user's real EOD-only trading constraint.**
  Done — see README Step 24 (2026-07-14), a foundational fix, not a new filter. The
  user trades entirely after-hours (day job, no intraday access): decides using a
  day's closing data, places a pre-set limit order, earliest possible fill is the next
  session. `findSignals` previously entered at the *same day* the signal was computed
  from — impossible under this constraint. Fixed: signal recognized on day T (using
  only data through T's close), pre-set limit order at T's close, fills on T+1 (at
  T+1's open if better, otherwise at the limit if T+1's low reaches it, otherwise the
  order never fills and no signal is generated). Real effect, not a no-op: signals
  13,443 → 11,241 (-16.4%, roughly 1-in-6 setups don't fill), win rate 71.0% → 69.3%,
  but rolling 3-month ≥7% hit rate *improved* 12.1% → 19.2% and — a first in this
  whole roadmap — one non-overlapping quarter actually hit +13.27%. Real cost: max
  drawdown deepened -9.11% → -18.76% (the circuit breaker finally did something for
  the first time in the project, -18.76% → -13.69% with it on). This is now a standing
  constraint (saved to cross-session memory) that every future strategy idea in this
  repo must be checked against — no intraday reaction, ever.
- [ ] **Re-verify Step 19-20's capital-allocation experiments (75% capital, 12-names,
  capital-gated adds) under the Step 24 execution fix.** Those were all run against the
  execution model since fixed — both the signal population and per-trade returns
  shifted materially in Step 24, so those specific numbers shouldn't be trusted anymore
  without re-running. The qualitative lessons (capital sizing matters, more/smaller
  names raises hit rate at a drawdown cost) are probably still directionally right, but
  the exact percentages need a fresh run before being relied on.
- [ ] **Resistance-aware exits — a real gap, not just an extension.** Entry already
  checks support (`analyzeSupport`'s `atSupport`, Step 18) but exit has never checked
  resistance — `TARGET_PCT`/`HARD_STOP_PCT`/timeout are the only exit logic, all blind
  to where the stock's actual resistance levels sit. Needs a resistance-level detector
  (the mirror image of `analyzeSupport` — nearest overhead level from pivot
  highs/moving averages/volume profile) wired into the exit decision.
  - **Follow-up, once resistance detection exists**: check whether held positions that
    end up timing out are specifically stalling *at a resistance level* (not just
    generic consolidation) — if so, consider exiting early or tightening the target
    when price stalls at resistance instead of waiting out the full holding period.
- [ ] **Alert on mid-hold fundamentals deterioration.** The point-in-time fundamentals
  gate (Step 15) only checks at entry — nothing currently watches whether a held
  position's fundamentals (revenue growth, operating margin) deteriorate *during* the
  hold. Worth deciding whether that should trigger an early exit/alert, separate from
  the existing price-based stop/target/timeout logic. **Update from the case-study
  follow-up below**: this wouldn't have caught any of the three charted examples —
  fundamentals never deteriorated in those cases. Still worth having for a genuinely
  different failure mode (slow fundamental decay), just not a fix for this one.
- [x] **Case study: charted the three "fundamentals good, stopped out anyway" examples**
  (台汽電/遠雄/百達-KY) — see README Step 21 and the published artifact linked there.
  Finding, not obvious from the aggregate stats alone: all three had already run up
  hard *right before* the signal fired (台汽電 +68% in the 2 months before entry;
  遠雄 entered on ~5x normal volume) and reversed sharply within days. This isn't
  "fundamentals were fine but the trend quietly turned" — it's "bought right after an
  extended, volatile rally, which reversed." A long-term trend filter (see the
  long/short split item above) would likely still read these as bullish *at entry*,
  since the run-up itself drags a long-window average up — so "hold through it because
  the long-term line is still bullish" is not obviously the fix; it could just as
  easily turn a -12% loss into a much larger one on this exact failure mode. Worth
  testing as its own hypothesis before trusting it (see next item), not assuming it.
- [ ] **Test a "recent extension" filter as an entry gate.** New idea from the case
  study above: reject (or flag) an otherwise-eligible signal when the stock has already
  run up sharply in some trailing window (e.g. % gain over the last 10-20 trading days,
  or a volume-spike check) right before the signal date — the pattern all three charted
  cases shared. Different from `classifyTrend`'s bull/bear read, which doesn't
  distinguish "steady uptrend" from "just spiked." Needs a controlled comparison
  (signals with vs. without the filter, same run) before trusting it, same as every
  other entry-side change in this project.
- [x] **Rank candidate signals instead of treating every qualifying stock as equal.**
  Done — see README Step 22. `signalScore` (margin + capped revenue growth + PE
  cheapness) now breaks same-day ties across `simulateConcurrency`,
  `simulatePortfolioEquityCurve`, and `simulatePortfolioWithGatedAdds`, replacing the
  old accident-of-iteration-order behavior. Per the user's explicit instruction, wired
  in directly without a dedicated before/after benefit study.
- [x] **Fitted multi-factor scoring model, combining every technical candidate tested
  so far.** Tried and **reverted** — see README Step 25 (2026-07-14). A linear
  regression (all 10 features: margin, revenue growth, PE rank, RSI, close-strength,
  run-up, volume spike/contraction, RSI-recovery, KD cross) fit on the out-of-sample
  window came back with essentially zero explanatory power (R²≈0.004), and out-of-
  sample validation showed the model's ranking was actually *inverted* (top-scored
  half underperformed the bottom half). `signalScore` was wired to prefer this fitted
  score, then reverted back to the Step 22 hand-picked formula once the validation
  came back negative. Conclusion: no combinable signal exists in these ten
  price/volume-derived features — the next lever is genuinely new data (see the
  institutional-flow item above), not a fancier model on the same inputs.

## Production wiring (only once a combination is actually validated)

- [ ] **Turn the validated approach into a real feature** — a service + DB table + API
  + scheduled job + notification, mirroring how `SupportService`/`SupportHit` were
  built for the support signal. Everything from Step 5 onward (`ValuationHistoryService`,
  `ProfitabilityService`, `backtest-pe-percentile.ts`) is still a research script, not
  wired into the live screener.
- [ ] **Goal tracker**: starting capital, 7% target, days remaining, live progress
  against the target for whichever basket is chosen — from the original 4-step plan,
  never built.
