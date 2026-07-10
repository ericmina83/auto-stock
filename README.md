# auto-stock

Monorepo (pnpm + turbo) with:

- `apps/backend` — NestJS API (Prisma + Postgres)
- `apps/frontend` — Vite + React frontend
- `packages/shared` — shared types/utilities

## Features

### Screens (`/screens`)

Four independent screening strategies, each scored/ranked on its own metric. Run daily
by `DailyScreenJob` (Mon–Fri 18:00 Asia/Taipei); hits persist per strategy per day.

| key | metric | idea |
| --- | --- | --- |
| `high-dividend-yield` | 殖利率 (%) | high dividend yield |
| `low-pe-ratio` | 本益比 | cheap relative to earnings |
| `dividend-quality` | 推薦分數 | percentile-ranked composite of payout consistency etc. |
| `price-momentum` | N 日報酬率 (%) | recent price momentum |

```bash
POST /screens/:key/run        # run one strategy on demand
GET  /screens/:key/latest     # latest persisted hits for a strategy
GET  /screens/:key/history?date=YYYY-MM-DD
GET  /screens/tags/latest     # per-stock view: every strategy tag currently matched, grouped by stock
GET  /screens/recommendations # latest hits across all strategies (dashboard feed)
```

### Support screener (`/support`)

Fundamentals-gated technical support screen — see [below](#support-screener) for the
full writeup (methodology, tunables, and the 3-month/7% strategy research log).

### Holdings (`/holdings`)

Manual portfolio tracking: record buy lots, sell positions (FIFO), and view current
positions + realized trade history.

```bash
POST /holdings          # add a buy lot
POST /holdings/sell      # sell out of a position
GET  /holdings           # current open positions
GET  /holdings/history   # closed/realized trades
```

### Dividends (`/dividends`)

Fetches dividend events (TWSE/TPEx) and tracks year-to-date dividend collection
progress. `DailyDividendJob` refreshes this Mon–Fri 18:30 Asia/Taipei.

```bash
POST /dividends/refresh  # re-fetch and upsert dividend events
GET  /dividends/progress # this year's dividend collection progress
```

### Market data (`/market-data`)

```bash
GET /market-data/:code/latest  # latest cached metric snapshot for a stock
```

### Frontend pages

Dashboard (recommendations across all screens), Dividend Yield, Fundamentals, Holdings,
Support (with chart + per-stock detail), and Tags (per-stock tag summary).

### Notifications

`NotificationsService` sends LINE and/or email alerts for scheduled-job results
(dividend refresh, screen hits, support hits) — see `.env.example` for the optional
SMTP/LINE config.

## Prerequisites

- Node.js + pnpm (`packageManager: pnpm@9.15.4`)
- Docker (this project uses [colima](https://github.com/abiosoft/colima) as the local Docker runtime on macOS)

## 1. Start Docker / Postgres

If you're on macOS using colima, make sure the colima VM is running first:

```bash
colima start
```

Then start the Postgres container defined in [docker-compose.yml](docker-compose.yml):

```bash
docker compose up -d
```

This starts a `postgres:16-alpine` container exposed on `localhost:55432` (not the default 5432, to avoid clashing with any other local Postgres). Data persists in the `auto_stock_pgdata` volume.

Check it's running:

```bash
docker compose ps
```

Stop it with:

```bash
docker compose down
```

## 2. Configure environment variables

Copy the example env file and fill in any optional values (LINE/SMTP notifications, etc.):

```bash
cp .env.example .env
```

`DATABASE_URL` already points at the docker-compose Postgres instance by default.

## 3. Install dependencies

```bash
pnpm install
```

## 4. Run database migrations

```bash
pnpm --filter @auto-stock/backend prisma:migrate
```

## 5. Run the apps

```bash
pnpm dev      # runs all apps via turbo
```

Or individually:

```bash
pnpm --filter @auto-stock/backend dev
pnpm --filter @auto-stock/frontend dev
```

## Support screener

Finds fundamentally-sound stocks that are currently sitting on technical support.
Fundamentals gate the universe (dividend yield + PE + PB); support is then located by
scoring the confluence of swing/pivot lows, moving averages (MA20/60/120/240), and the
volume profile. Daily OHLCV history is pulled from the TWSE/TPEx `STOCK_DAY` endpoints and
cached in the `StockDailyBar` table, so only missing and current months are refetched.

### API

```bash
# Quality stocks currently at support (runs the full screen live; first run is slow)
GET /support?months=8&limit=30

# Full support analysis for one stock (any fundamentals)
GET /support/TWSE/2330
GET /support/TPEX/6488

# Latest / historical persisted results from the scheduled run
GET /support/latest
GET /support/history?date=2026-07-08
```

### Scheduled run

`DailySupportJob` runs Mon–Fri at 18:30 Asia/Taipei (just after the daily dividend screen),
persists hits to `SupportHit`, and sends a LINE/Email notification of quality stocks at support.

### Tunable env vars (optional)

```bash
QUALITY_MIN_DIVIDEND_YIELD=4   # minimum dividend yield %
QUALITY_MAX_PE_RATIO=20        # maximum PE (must be positive)
QUALITY_MAX_PB_RATIO=2.5       # maximum price-to-book (must be positive)
```

> Note: TWSE volume is reported in shares and TPEx in thousand-shares; the fetcher
> normalises both to raw shares before storing.

### Roadmap: 3-month / 7% return goal (2026-07-08)

Discussed pursuing a concrete goal — 7% portfolio return within a 3-month window — using
this project's screens. Decisions and reasoning worth keeping:

> See `TODO.md` for the outstanding backlog from this roadmap (out-of-sample validation,
> point-in-time data, unbuilt entry-confirmation signals, strategy integration,
> production wiring). This section is the narrative log of what was tried and found;
> `TODO.md` is the actionable list of what's left.

- **7% in 3 months can't come from dividend yield alone.** The existing high-dividend
  screen compounds to roughly 5-6%/year, i.e. ~1-1.5% over 3 months. The remaining 5-6%
  has to come from price appreciation, which reframes this as a swing-trading goal, not
  a buy-and-hold dividend strategy — different risk profile, needs entry/exit discipline.
- **Planned approach**, in order:
  1. **Backtest first.** Use the cached `StockDailyBar` history to check, historically,
     what 3-month forward returns looked like whenever the "quality fundamentals + at
     support" signal fired — win rate and average return, before building anything else
     on top of an unvalidated assumption.
  2. **Add a momentum filter only if the backtest justifies it** — monthly YoY revenue
     growth (月營收年增率, published via MOPS) is the common Taiwan-market momentum
     signal to layer on top of the fundamentals+support entry.
  3. **Define risk rules**: diversify across ~5-8 names, stop-loss below the support
     level, take-profit at a target R:R (≥2:1), and a max-drawdown circuit breaker for
     the whole basket.
  4. **Build a goal tracker**: starting capital, target %, days remaining, live progress
     against the 7% target for whatever basket is chosen.

#### Step 1 backtest result (2026-07-08) — the naive signal loses money

Built `apps/backend/scripts/backtest-support.ts` (`pnpm --filter @auto-stock/backend
backtest:support`, not a served feature — a research script). It takes today's
quality-fundamentals universe (can't get a historical fundamentals archive from
TWSE/TPEx's free APIs, only the latest snapshot, so this is a proxy, not a true
point-in-time backtest) and walks each stock's full price history day-by-day, opening a
simulated trade whenever price transitions into "at support," exiting at a fixed
8%-target / 4%-stop / 63-trading-day timeout.

Result over 15 stocks × 24 months (258 signals): **27.1% win rate, average return
-0.73%, 68.6% of trades stopped out.** The expected value at this hit rate and R:R is
negative — this combination, as currently defined, is a net loser, not a 7% winner.

**Root cause, diagnosed from the universe itself**: `isQualityFundamental` only floors
dividend yield (≥4%) with no ceiling, so the "quality" universe it picked was 15 stocks
yielding 9.9%–13.95%. A Taiwan-listed stock yielding >8-9% is usually a red flag (price
has fallen hard, mechanically inflating the yield), not a quality signal — so the
screen was buying falling knives, not quality names at a real floor. That also explains
the 68.6% stop-out rate and the short 11.1-day average hold: these were false supports
in an ongoing downtrend, not genuine bounces.

#### Step 1b (2026-07-08) — revenue growth gate, not a yield cap

Capping dividend yield was the wrong fix — it would also throw out genuinely strong
compounders that happen to yield a lot. The better framing (per discussion): a falling
price in a genuinely healthy business is a buying opportunity, not a risk; the actual
red flag is a *shrinking business*, independent of price action. So instead of capping
yield, added `RevenueService` (`apps/backend/src/market-data/revenue.service.ts`),
pulling monthly YoY revenue growth from the TWSE/TPEx MOPS open-data feeds
(`t187ap05_L` / `mopsfin_t187ap05_O`), and `isQualityFundamental` now requires
cumulative YoY revenue growth ≥ 0% (configurable via `QUALITY_MIN_REVENUE_GROWTH_PCT`)
as a fourth gate alongside yield/PE/PB.

Re-running the same backtest with this gate: **32.4% win rate, average return -0.28%**
(up from 27.1% / -0.73%). Directionally correct — the stocks it excluded (皇普, 大魯閣,
亞昕, 新潤, 華友聯, 隆大, 全心投控, 智基, 精元) had decent yields but shrinking revenue —
but still roughly breakeven, not a 7% edge.

**New diagnosis**: average hold is still short (12.5 trading days) and the stop-loss
rate is still high (64.3%), which points at entry *timing*, not the fundamentals gate
anymore. The screen currently enters the moment price is within 3% of a computed
support level, with no confirmation that the level actually held — so it's often buying
mid-slide, before the bounce (if any) has started.

**Next experiment**: require a confirmation that support held (e.g. a bounce off the
level, or price no longer making new lows) before entering, instead of entering on the
first touch. This is not a trend/momentum filter on the stock (which would conflict with
"a good company dipping is a buying opportunity") — it only changes *when within the dip*
to buy, still buying the same quality-filtered dips, just after the floor is confirmed
rather than on the way down to it.

Also still worth trying, in no particular order: re-running against a large-cap universe
(e.g. 0050 constituents) as a comparison point, since both runs so far skew toward thin,
high-yield small caps.

#### Step 2 (2026-07-08) — entry-timing menu, then test the cheapest one first

Before picking a specific confirmation signal, laid out the option space in four
strategic buckets (each fixes a different failure mode, not mutually exclusive):

- **A. Price-structure confirmation** (e.g. no new low after the touch, bullish
  reversal candle) — fixes "bought mid-slide, bounce hadn't started."
- **B. Volume confirmation** (selling volume drying up, then a reversal-day volume
  spike; OBV divergence) — fixes "bought a dead-cat bounce with no real buying."
- **C. Institutional flow confirmation** (外資/投信 net-buy turning positive, margin
  balance unwinding) — fixes "only retail is buying, smart money isn't in yet." Needs a
  new data source (TWSE/TPEx publish daily 三大法人買賣超 via open API), not yet built.
- **D. Momentum-oscillator confirmation** (RSI recovering from oversold, KD golden
  cross) — fixes "caught the falling knife before it stopped falling," without
  requiring an overall uptrend.

A, B, and D are all derivable from the `StockDailyBar` history already cached — no new
data source needed — so they're cheap to test before reaching for C.

**Tested A's simplest form first**: require the first day since the touch that does
*not* make a new low (implemented in `backtest-support.ts` as `findConfirmationIndex`,
gated by a `requireNoNewLow` flag so both variants run in the same pass over the same
cached bars). Result over the same 15-stock universe:

| variant | trades | win rate | avg return | stop-out rate | avg hold |
| --- | --- | --- | --- | --- | --- |
| No confirmation | 210 | 32.4% | -0.27% | 64.3% | 12.4 days |
| + "no new low" | 169 | 33.1% | **-0.10%** | 62.7% | 13.6 days |

Filtered out 41 signals that never stopped making new lows within the 10-day window
(i.e. the dip never actually held) — directionally correct, average return improved,
but **the effect is small and still net negative on its own.** Per-stock it's not a
uniform win either: some names improved a lot (3188: -0.59%→+1.00%), others got worse
(2536: -1.04%→-2.00%) — a single price-structure signal isn't precise enough alone.

**Next**: layer on B (volume confirmation) — "no new low" only checks price structure,
not whether real buying showed up, which is likely why the effect is muted.

#### Step 3 (2026-07-08) — volume confirmation: first positive average return, with caveats

Layered B (volume confirmation) on top of A ("no new low"): the confirmation day must
also show volume above a 20-day baseline (`VOLUME_SPIKE_MULTIPLIER = 1.2`). First
attempt at this check only compared volume magnitude and gave a *worse* result
(-0.19% avg) than "no new low" alone — caught the bug before trusting it: the check
didn't require the day to be bullish, so a high-volume *panic-selling* day (capitulation,
not accumulation) could pass it just as easily as a genuine reversal. Fixed by also
requiring `close > open` on the confirmation day (a real up day, not just a loud one),
then re-ran:

| variant | trades | win rate | avg return | stop-out rate |
| --- | --- | --- | --- | --- |
| No confirmation | 210 | 32.4% | -0.27% | 64.3% |
| + "no new low" | 169 | 33.1% | -0.10% | 62.7% |
| + "no new low" + bullish volume spike | 95 | **38.9%** | **+0.45%** | 61.1% |

First average-positive result across all four rounds of iteration, and the 7%-target
hit rate rose to 34.7%. **Two caveats before treating this as validated:**

1. Trade count nearly halved (210 → 95) as filters stacked — smaller sample, more
   sensitive to a few outliers. Per-stock detail confirms this: 6026 (+6.29%), 2010
   (+3.20%), 5522 (+2.86%) are carrying the average; 2536 (-2.80%), 2916 (-2.41%), 4303
   (-1.60%) are still net losers. Not a uniform improvement across the universe.
2. **All four rounds so far have tuned against the same 15-stock universe and the same
   24-month window** — the classic backtesting trap of iterating on one sample until it
   looks good, which risks curve-fitting to this specific history rather than finding a
   signal that generalizes. Before trusting this, it needs an out-of-sample check: a
   different time window and/or a different (e.g. large-cap) universe — still on the
   to-do list from Step 1.

#### Step 4 (2026-07-08) — large-cap comparison, and fixing the look-ahead bias for real

**Large-cap comparison.** Ran the same 3 confirmation variants against a hand-picked
~30-stock large-cap pool (`LARGE_CAP_CANDIDATES` in `backtest-support.ts`, an
approximate 0050-style list — no free API serves live index constituents, so this isn't
live-fetched). Only 3 stocks passed the same fundamentals gate (2357 華碩, 2884 玉山金,
5880 合庫金) — most true mega-caps (2330 etc.) yield well under 4% and get excluded by
the yield floor. All three confirmation variants were net *positive* on this pool, best
result +1.05% avg / 48.5% win rate on "no new low" alone — but n=3 stocks is too thin to
read much into on its own.

**The deeper problem, raised directly**: the whole universe (large-cap or small-cap) is
selected using *today's* snapshot, then tested against 24 months of *that stock's own*
price history — so a stock like 2442 or 2542 (cumulative revenue growth 400%–1780%) may
only look "quality" today because of how well it's already performed. Verified this is
partially, but not fully, fixable:

- Checked whether TWSE's monthly-revenue (`t187ap05_L`) and quarterly-EPS (`t187ap14_L`)
  open-data feeds have historical archives, the same way `t187ap45_L` (dividend
  decisions, already used by `DividendsService`) does. They don't — both return only the
  latest period for every company, no way to reconstruct historical PE or historical
  revenue growth from free TWSE/TPEx data.
- `t187ap45_L` **is** a real multi-period archive (~15 months, 2025-01 through 2026-03,
  1105 companies) — so dividend yield specifically *can* be reconstructed point-in-time:
  find the most recent dividend decision disclosed on or before a given historical date,
  annualize it (× 4 for quarterly, × 2 for half-year, × 1 for annual, inferred from
  `periodLabel`), divide by that date's actual price. Implemented as
  `reconstructedYieldAt()` in `backtest-support.ts`, gating touches (TWSE only — TPEx has
  no equivalent archive) by whether the yield *at the time of the touch* — not today's
  snapshot — actually cleared 4%.

**Result, on the TWSE subset of the high-yield small/mid-cap universe (7 stocks):**

| variant | trades | win rate | avg return | median return |
| --- | --- | --- | --- | --- |
| Best variant so far (no new low + volume), TWSE-only | 51 | 39.2% | +0.54% | -4.00% |
| + point-in-time yield gate | **18** | **50.0%** | **+2.00%** | **+8.00%** |

**896 of the ~950 touches checked were rejected** — the stock's yield at the time of the
touch was actually under 4%; it only looks high-yield today because the price kept
falling afterward. That's the bias the discussion identified, confirmed and quantified:
the overwhelming majority of credited "quality dip" signals in every prior round were
not, at the time, dips in genuinely high-yield stocks. Once restricted to touches that
really were high-yield at the time, results improve substantially — median return
crossing into full take-profit territory. Large-cap pool shows the same direction (367
of ~386 touches rejected, 7 remain, +1.14% avg).

**This is encouraging but not a green light — two things still limit it:**

1. **Sample collapsed to 18 trades.** Directionally strong, but far too few to trust on
   its own — this is a "worth pursuing further," not "validated," result.
2. **PE, PB, and revenue growth are still today's-snapshot-only** — no free archive
   exists for those (confirmed above), so 3 of the 4 fundamental gates still carry the
   original bias. Only the yield leg has been de-biased.

**Structural fix going forward**: since the daily scheduled jobs already snapshot
`StockDailyMetric` (fundamentals) and could snapshot revenue growth too, letting these
accumulate for a few months would give a *real* historical archive for all four gates,
not just yield — turning future backtests from "proxy" into genuinely point-in-time.
That's a wait-and-accumulate fix, not something buildable today.

**Update**: the "PE/PB/revenue have no historical archive" conclusion above was only
half right — see Step 5.

#### Step 5 (2026-07-08) — PE/PB/yield *do* have a real historical archive; a new valuation-timing signal

**Correction**: `www.twse.com.tw/exchangeReport/BWIBBU?stockNo=X&date=Y` and
`www.tpex.org.tw/www/zh-tw/afterTrading/peQryStock?code=X&date=Y` — per-stock,
per-month endpoints (same shape as `STOCK_DAY`) — return genuine daily PE / PB /
dividend-yield history, verified back to at least 2023. The earlier conclusion only
checked the *all-companies, latest-day* feeds (`t187ap45_L`-style); this per-stock
monthly-query family is a different endpoint class that TWSE/TPEx's own STOCK_DAY-style
reports already proved supports arbitrary historical dates. Built
`ValuationHistoryService` (`apps/backend/src/market-data/valuation-history.service.ts`)
around it — TWSE and TPEx return the PE/yield columns in a *different order*, verified
by cross-checking against the current-day snapshot endpoints before trusting either
parser. Monthly revenue growth remains snapshot-only (MOPS's historical query blocks
plain GET requests — would need proper session/POST scraping, not attempted).

**New design direction (from discussion)**: dividend yield is a poor "is this cheap"
signal because payout is a discretionary board decision — exactly the yield-trap
mechanism Step 1b/4 already found. PE ties valuation directly to earnings, so the
better signal is *this stock's own PE relative to its own historical range*, not an
absolute cutoff (different sectors have structurally different normal PE levels).
Proposed layered strategy: quality gate on revenue growth only, then split by valuation
— genuinely cheap (low PE percentile) → value buy directly; not cheap → fall back to
the support+confirmation swing approach already tested in Steps 1-4.

**First standalone test** (`apps/backend/scripts/backtest-pe-percentile.ts`,
`pnpm --filter @auto-stock/backend backtest:pe-percentile`): for a revenue-growth-only
universe (top 20 by cumulative YoY growth, no yield/PE/PB gate), signal fires when a
stock's PE transitions into the bottom 20% of everything observed for that stock so
far; measures raw 63-trading-day forward return with **no stop-loss** (deliberately
simple, mirrors how the support signal was first tested unadorned).

Result: 76 signals, 39.5% win rate, **average +1.88%, but median -4.62%**, range -33.6%
to +69.3%. The average/median split is the tell: a few big winners are pulling the mean
up while more than half the signals lose money — this signal, taken naively with no
stop-loss, carries real single-name drawdown risk (a -33.6% outcome is not something to
shrug off).

**Bigger issue, though: the universe itself is contaminated.** Ranking purely by
cumulative revenue-growth % surfaced small construction/real-estate developers (revenue
recognized on project completion, so YoY% swings wildly on a tiny prior-year base) and
small brokerages (revenue tracks market turnover, structurally volatile) — e.g. 三地開發
at a nonsensical 161,966% cumulative growth. This is a small-base statistical artifact,
not business quality, and it's the same class of mistake as the yield-trap and the
volume-direction bug: an unvalidated proxy silently let junk into the universe.

**Before trusting the PE-percentile numbers themselves**, the universe selection needs
fixing — e.g. exclude construction/real-estate and brokerage sectors (structurally
lumpy revenue), or require a minimum absolute revenue base to filter out tiny-base
distortions, or cap the growth rate at a sane ceiling — and re-run. Adding a stop-loss
to this test (matching how Step 1-4 handled the support signal) is also a needed next
step before this is comparable to those results.

#### Step 6 (2026-07-08) — margin-based universe instead of growth-rate ranking

Per discussion: don't hard-exclude whole sectors — use a more robust *ratio* metric
instead of a *growth-rate* one, since growth-rate % is what breaks on a small prior-year
base, not the underlying business quality question. Also incorporated a concern raised
directly: non-operating income (asset sales, investment gains, FX) can prop up a
company's bottom line without reflecting real core-business health — the same class of
distortion as the yield trap, just showing up in a different ratio.

Built `ProfitabilityService` (`apps/backend/src/market-data/profitability.service.ts`)
from TWSE/TPEx's quarterly income-statement feeds (`t187ap14_L` / `mopsfin_t187ap14_O`,
latest quarter only — same snapshot limitation as revenue), computing three ratios
directly from raw NT$ figures (not TWSE/TPEx's own pre-computed ratio feeds, so both
markets are derived consistently):

- **Operating margin** (營業利益 ÷ 營業收入) — core-business profitability only,
  structurally excludes non-operating items since it's computed *before* they're added.
- **Net margin** (稅後淨利 ÷ 營業收入) — bottom-line, *does* include non-operating items.
- **Non-operating share of pre-tax profit** (營業外收入及支出 ÷ (營業利益 + 營業外收支)) —
  flags (doesn't hard-exclude) when a quarter's profit is mostly one-off items rather
  than core business, e.g. a land or equity sale. Only one quarter of data is available
  (no historical archive, as established in Step 5), so this can only flag "unusual this
  quarter," not "unusual for this specific company" — a real limitation.

`backtest-pe-percentile.ts`'s universe selection changed: primary gate operating margin
> 0 (ranked by operating margin descending), revenue growth kept as a secondary
not-shrinking gate rather than the ranking key.

**Result**: universe quality improved noticeably — 2330 台積電, 6770 力積電, 2408 南亞科,
3529 力旺 (all real, recognizable semiconductor names) now make the list, versus the
prior run's construction developers and small brokerages. Re-running the same
PE-percentile test: **102 signals, 51.0% win rate (first time crossing 50%), average
+12.17%, median +0.28% (first positive median)**. Directionally the best result of the
whole roadmap so far.

**But stay skeptical of the average**: it's inflated by a few extreme small-cap
outcomes — one signal on 7610 聯友金屬-創 (a 創新板/Innovation Board stock) returned
+517.74%, verified against the raw `StockDailyBar` price history (smooth day-to-day
progression, no split/gap artifacts — a genuine ~24x rally from ~100 to 2400+ over
~8 months, not a data bug). A handful of these thin, speculative small-caps pulling
the mean far above the median means the *typical* signal outcome is much closer to
+0.28% than +12.17% — treat the average as "what happens if you get lucky on a moonshot,"
not the expected experience.

**The same small-base trap resurfaced, just in a new ratio**: the very top of the
ranked universe (能率亞洲, 鑽石投資 — operating margin >100%, industry tagged "其他")
looks like investment-holding-type companies with a tiny core-revenue base, where
*any* ratio can blow up regardless of which one is chosen. Swapping growth-rate for
margin-rate reduced but didn't eliminate the problem — the actual generalizable fix is
likely a **minimum absolute revenue floor**, independent of which ratio is used for
ranking.

**Not yet done**: a minimum-revenue floor to fully close the small-base loophole, and a
stop-loss/position-sizing layer on this signal (this test still measures raw uncapped
forward return, unlike the support signal's stop/target simulation) before it's
comparable to the Step 1-4 results or usable as an actual entry rule.

#### Step 7 (2026-07-08) — revenue floor, margin sanity cap, and stop-loss: the strongest result yet

Added `RevenueRecord.monthlyRevenue` (raw NT$-thousands figure, already in the TWSE/TPEx
feed, just not previously extracted) and gated the universe on
`monthlyRevenue >= NT$50 million/month` to close the small-base loophole. **Correction to
Step 6**: the hypothesis that 能率亞洲/鑽石投資 were tiny-revenue artifacts was wrong —
鑽石投資 has NT$693M/month revenue, not tiny at all. Their >100% operating margin has a
different cause: these are investment-holding-style companies ("鑽石**投資**" — the name
says as much) that likely book equity-method gains from investees within the operating-
income line, while their narrowly-defined "revenue" (e.g. management fees) stays small —
so *any* ratio computed against that narrow revenue figure can exceed 100%, independent
of company size. Added a direct sanity cap instead: `operatingMarginPct <= 100` (a normal
operating company's cost lines are structurally non-negative, so operating income can't
structurally exceed revenue — see the discussion thread for the full reasoning and the
narrow exceptions, like one-off expense reversals, where it technically can).

Also added a stop-loss/target simulation to `backtest-pe-percentile.ts`, mirroring
`backtest-support.ts` (4% stop / 8% target / 63-day timeout), reporting both the raw
uncapped outcome and the risk-managed outcome side by side from the same signal set.

**Revenue floor alone**: 77 signals, 63.6% win rate, average +25.42%, **median +3.34%**
(up from +0.28%) — better in every metric. **Adding the margin cap** on top: 91 signals,
63.7% win rate, median +4.27% — a further incremental improvement.

**Final result, with stop-loss/target risk management**:

| | raw (no stop-loss) | stop-loss/target managed |
| --- | --- | --- |
| signals | 91 | 91 |
| win rate | 63.7% | 56.0% |
| 7%-goal hit rate | 47.3% | **56.0%** |
| average return | +25.39% | +2.82% |
| median return | +4.27% | **+8.00%** (full target) |
| worst case | -23.51% | **-4.00%** (bounded) |

The gap between the two tells the real story: uncapped, a few moonshot small-caps (7610
at +517.74%, 7734 印能科技 averaging +116%) pull the average far above what's typical,
at the cost of real tail risk (-23.51% worst case). Capping the upside at a disciplined
8% target sacrifices those moonshots but delivers **the closest result yet to the
original 3-month/7% goal**: 56% of signals hit 7%+ within the window, with downside
bounded at -4% per trade.

**Still not resolved, carried forward**: the operating-margin/revenue-growth/revenue-
floor gates are all today's-snapshot-only (same point-in-time limitation flagged in
Steps 4-5 for yield/PE/PB) — this universe wasn't selected using what these companies'
fundamentals looked like *at each historical signal date*, only what they look like
today. Sample is still modest (91 signals, ~17 stocks). And this hasn't yet been folded
into the three-tier framework (value-buy when cheap vs. support-swing when not) proposed
earlier, nor compared against a large-cap universe the way the support signal was.

## TypeScript 7

The repo runs on TypeScript 7 (the native Go-ported compiler). TS 7.0 ships with **no
compiler API** — that lands in 7.1 — so tools that `require('typescript')`
programmatically (`ts-node`, `ts-jest`, `typescript-eslint`) can't run on it yet.

`apps/backend/package.json` works around this with the npm alias pattern the TypeScript
team recommends:

```json
"typescript": "npm:@typescript/typescript6@^6.0.2",
"@typescript/native": "npm:typescript@^7.0.2"
```

This makes `require('typescript')` resolve to the 6.0 compat package (API-compatible,
used by ts-node/ts-jest/typescript-eslint), while the `tsc` binary on PATH resolves to
the real TS7 native compiler (used for `npm run typecheck` and the production build).
`packages/shared` and `apps/frontend` don't use any TS-API-dependent tooling, so they
run plain TS7 directly.

Two things to know if you touch backend build/lint tooling:

- **`apps/backend`'s `build` script calls `tsc -p tsconfig.build.json` directly, not
  `nest build`.** `@nestjs/cli`'s one-shot compiler (`lib/compiler/compiler.js`) has a
  bug where it loads the project's TypeScript via `tsBinary` but calls
  `createProgram.call(ts, ...)` using a *different*, CLI-bundled `typescript` copy —
  under this alias setup those two diverge, and the mismatched `this` silently produces
  an emit with 0 output files (no error, exit code 0, no `dist/`). `nest start`/`--watch`
  (used for local dev) goes through a different code path (`watch-compiler.js`) that
  doesn't have this bug, so `pnpm --filter @auto-stock/backend dev` is unaffected.
- **tsconfig now needs an explicit `rootDir`** (`apps/backend/tsconfig.json` sets
  `"rootDir": "./"`, `tsconfig.build.json` overrides it to `"./src"` for the dist
  build) — TS 6/7 hard-error with `TS5011` if the common source directory is ambiguous,
  where TS 5.7 used to infer it silently.

## Other commands

```bash
pnpm build   # build all apps
pnpm lint    # lint all apps
pnpm test    # test all apps
```
