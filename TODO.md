# TODO — 3-month / 7% return strategy roadmap

Outstanding work identified while researching the support + PE-percentile signals (see
README.md "Roadmap: 3-month / 7% return goal", Steps 1-7). Nothing here is scheduled —
this is a backlog to pick from, not a commitment. Update this file as items are done or
new ones come up; don't let it drift out of sync with the README's Step log.

## Strategy validation

- [ ] **Out-of-sample validation.** Every round so far (Steps 1-7) tuned against the
  same 15-20 stock universe and the same ~24-month window. Re-run the winning
  combination (revenue floor + margin cap + PE percentile + stop-loss) against a
  *different* time window to check it isn't curve-fit to this specific history.
- [ ] **Large-cap comparison for the PE-percentile signal.** Step 4 compared the
  support signal against large caps (0050-style pool); the PE-percentile signal
  (Steps 5-7) has never been tested against that pool.
- [ ] **Expand sample size.** All PE-percentile results so far are ~77-102 signals
  across ~15-20 stocks — directionally useful but too small to trust on its own.
  Widening the universe (raise `UNIVERSE_LIMIT`) would help once point-in-time data
  makes a wider universe meaningful (see below).

## Point-in-time data (closing the remaining look-ahead bias)

- [ ] **Start accumulating real historical snapshots now.** The daily/weekly jobs
  already fetch `RevenueService` / `ProfitabilityService` / `ValuationHistoryService`
  data live; none of it is persisted. Snapshotting these into the database (the way
  `StockDailyBar` already caches price history) means in a few months there will be a
  genuine point-in-time archive for operating margin, revenue growth, and the revenue
  floor — not just yield (Step 4) — turning future backtests from "today's snapshot
  applied to history" into actually point-in-time correct.
- [ ] **TPEx/TWSE historical monthly revenue and quarterly EPS.** Confirmed in Step 5
  that MOPS's historical query system blocks plain GET requests (session/referer
  required). Proper scraping (like FinMind does) would close this gap without waiting
  months for the snapshot approach above to accumulate enough history.

## Additional entry-confirmation signals (from the 4-bucket menu — A and B tested, C and D aren't)

- [ ] **C. Institutional flow confirmation** — 外資/投信買賣超 turning net-buy. Needs a
  new data source (TWSE/TPEx publish daily 三大法人買賣超 via open API); not yet built.
- [ ] **D. Momentum-oscillator confirmation** — RSI recovering from oversold, KD golden
  cross. Computable from `StockDailyBar` already cached, no new data source needed;
  never actually tested despite being in the original menu.

## Strategy integration

- [ ] **Build the three-tier framework** discussed after the support+PE-percentile
  results: quality gate (revenue growth + operating margin) → if PE percentile is
  genuinely cheap, value-buy directly; if not, fall back to the support+confirmation
  swing approach (Steps 1-4). Currently these two signals exist as separate research
  scripts, never combined into one screen.
- [ ] **Portfolio-level risk rules**: diversify across ~5-8 names, a max-drawdown
  circuit breaker for the whole basket — part of the original 4-step plan (README
  "Roadmap" intro), never implemented.
- [ ] **Volatility-adjusted stop-loss/target** (e.g. ATR-based) instead of the fixed
  4%/8% used throughout — worth trying given how differently large-cap vs small-cap
  universes behaved.

## Production wiring (only once a combination is actually validated)

- [ ] **Turn the validated approach into a real feature** — a service + DB table + API
  + scheduled job + notification, mirroring how `SupportService`/`SupportHit` were
  built for the support signal. Everything from Step 5 onward (`ValuationHistoryService`,
  `ProfitabilityService`, `backtest-pe-percentile.ts`) is still a research script, not
  wired into the live screener.
- [ ] **Goal tracker**: starting capital, 7% target, days remaining, live progress
  against the target for whichever basket is chosen — from the original 4-step plan,
  never built.
