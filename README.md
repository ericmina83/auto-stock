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

#### Step 8 (2026-07-11) — out-of-sample check: the signal holds, the stop-loss doesn't

Steps 1-7 tuned every parameter (revenue floor, margin cap, PE percentile threshold,
4%/8% stop/target) against the same rolling ~24-month window — the classic
curve-fitting risk flagged since Step 3. Widened `backtest-pe-percentile.ts`'s fetch
window to 36 months and split the same universe/formula/parameters into two
non-overlapping periods: the most recent 18 months (closest to what Steps 1-7 actually
tuned against) vs. everything older than that (never seen during tuning) — see the
script's own doc comment for the exact mechanics.

| | full 36mo (129 signals) | recent 18mo (78, ≈ Step 1-7's window) | out-of-sample, 18mo+ ago (51, never tuned on) |
| --- | --- | --- | --- |
| raw win rate | 65.1% | 60.3% | **72.5%** |
| raw median return | +13.40% | +10.42% | **+16.41%** |
| stop/target win rate | 48.1% | 53.8% | **39.2%** |
| stop/target median | -4.00% | **+8.00%** (full target) | **-4.00%** (full stop) |

**The raw (uncapped) numbers generalize well — actually better out-of-sample than on the
recent window** (72.5% win / +16.41% median vs. 60.3% / +10.42%). That's the encouraging
result: the entry signal itself (this stock's PE dropping into its own bottom-20%
percentile, inside a profitable/growing/real-revenue universe) is not curve-fit to the
recent window — it holds up on data Steps 1-7 never touched.

**The stop-loss/target discipline is a different story.** The recent window's median
outcome is a full +8% target hit; the out-of-sample window's median outcome is a full
-4% stop-out — a flip, not just "a bit worse." Since the *raw* return for the same
underlying trades stayed positive across both windows, this isn't the signal failing —
it's the fixed 4% stop being tight enough that, in the older period specifically, price
dipped past -4% before eventually recovering into a real gain, getting stopped out of
trades that would have worked. The 4%/8% pair was carried over from
`backtest-support.ts` "for comparability" (Step 5's framing) rather than derived from
this signal's own volatility — Step 8 is the first evidence that choice doesn't
generalize.

**Reframes the priority of an existing TODO item**: "volatility-adjusted stop-loss
(e.g. ATR-based)" was already on the backlog as a nice-to-have; this result is direct
evidence it's the actual blocker, not the entry signal. **Next**: re-run with a wider
and/or volatility-scaled stop (e.g. ATR-multiple, or simply widening past 4%) before
concluding anything further about the risk-managed return — the raw signal has already
cleared its out-of-sample bar.

Caveats: samples are still modest post-split (78 / 51) and, per the point-in-time
caveat above, the universe is still today's snapshot in both windows — Step 8 tests
temporal robustness of the *entry/exit rule* given a fixed universe, not a fully
point-in-time-correct backtest.

#### Step 9 (2026-07-11) — averaging down beats the fixed stop, and generalizes far better

Direct response to Step 8, from discussion: the quality gate already selects for
fundamentally sound businesses, so per Step 1b's own framing ("a falling price in a
genuinely healthy business is a buying opportunity, not a risk"), a post-entry dip
arguably calls for adding to the position at a better price rather than cutting it —
and stop/target levels should be measured off the *blended average cost*, not the
original entry price. Added a third outcome to `backtest-pe-percentile.ts`, alongside
the existing raw and fixed-stop variants: dollar-cost-average one equal-sized unit
each time price drops 4% below the current blended cost (capped at 2 adds — 3 units
max, so a losing name can't be averaged into indefinitely), take profit at 8% above
blended cost, bail out entirely only at 12% below blended cost once both adds are used
up. See the script's `ADD_TRIGGER_PCT`/`MAX_ADDS`/`HARD_STOP_PCT` constants for exact
mechanics.

| | recent 18mo (78 signals) | out-of-sample, 18mo+ ago (51 signals) |
| --- | --- | --- |
| fixed-stop win rate | 53.8% | **37.3%** (collapsed) |
| fixed-stop median | +8.00% (full target) | **-4.00%** (full stop) |
| averaging win rate | 76.9% | **74.5%** (barely moved) |
| averaging median | +8.00% (full target) | **+8.00%** (full target, unchanged) |

**Averaging down doesn't just outperform the fixed stop — it's dramatically more
stable across the exact split where the fixed stop fell apart.** Recent-window win
rate and out-of-sample win rate differ by less than 3 points (76.9% → 74.5%); the
median return is identical (+8.00%) in both. This is direct confirmation of Step 8's
diagnosis: the entry signal was never the problem, a stop measured against a single
entry price was — giving the position room to average into a better cost basis (still
bounded, still exiting at a defined bailout level) absorbs exactly the kind of
volatility that was whipsawing the fixed-stop version out of eventually-winning
trades. Full 36-month combined: 76.0% win rate, 74.4% hit the 7% goal, median +8.00%,
worst case -12.00% (the bounded bailout level), and the position only ended up
averaging at all in ~53-63% of signals (`平均加碼次數` / `有加碼過的訊號比例` in the
script output) — meaning over a third of winning trades never even needed a second
unit.

**Capital-at-risk caveat, worth being explicit about**: unlike the fixed-stop scheme
where every trade risks the same 1-unit amount, position size here varies 1x-3x
depending on how many adds actually fired — a trade that used both adds has 3x the
capital of one that never added, and its -12% bailout is on that larger base, not the
original 1-unit stake. The percentage-return stats above are correct per-trade, but
don't by themselves capture *portfolio-level* dollar exposure — a name that keeps
getting added into is claiming a growing share of total capital, which is exactly what
the still-outstanding "portfolio-level risk rules" TODO item (diversify across ~5-8
names, basket-level max-drawdown circuit breaker) needs to bound before this is safe
to size for real money. Other carried-forward caveats: samples remain modest (78/51),
and — same limitation as every step since Step 4 — the quality gate is still today's
snapshot, so there's no point-in-time re-check of fundamentals before each add (an add
always assumes the original entry's quality gate still holds today).

**Next**: fold this into the portfolio-level risk rules (position-size caps that
account for the 1x-3x variability above) before treating it as ready to wire into a
real feature.

#### Step 10 (2026-07-11) — a concurrent-names cap costs deal flow, not quality

Direct follow-up to Step 9's capital-at-risk caveat and the original "diversify across
~5-8 names" item from the 4-step plan. Added `simulateConcurrency` to
`backtest-pe-percentile.ts`: walks all 130 signals in chronological order, skipping one
if its name already has an open averaging position or 6 (`MAX_CONCURRENT_NAMES`, the
middle of the 5-8 range) positions are already open elsewhere. This bounds how many
names can be growing a position at once — a real constraint, since Step 9 showed a
single name's position can be up to 3x its base size — but does **not** model shared
capital or a portfolio equity curve; see the script's top doc comment for why that's a
separate, larger piece of work still open on TODO.md.

**Result: of 130 signals, 75 were taken and 55 skipped (name already held, or cap
full) — and the taken subset's performance is statistically indistinguishable from the
unconstrained Step 9 numbers**: 76.0% win rate (unconstrained: 76.0%), median +8.00%
(unconstrained: +8.00%), worst case -12.00% (unconstrained: -12.00%). The cap doesn't
degrade trade quality at all — it just means roughly 42% of signals get left on the
table due to timing collisions (either the same name already had an open position, or
6 other names did). That's a real cost in absolute deal flow, but not a cost in
per-trade edge, which is the reassuring reading: **diversifying across 6 concurrent
names looks close to free** from a return-quality standpoint, at least over this
36-month/20-stock sample.

**Still open, carried forward**: this only answers "how much deal flow survives the
cap," not "what does the portfolio's actual equity curve and max-drawdown look like"
— that needs day-by-day mark-to-market across all open positions simultaneously, a
materially different simulation than anything in this script so far. That, plus the
position-size-variability caveat from Step 9, are what "portfolio-level risk rules" on
TODO.md still needs to cover before any of this is production-ready.

#### Step 11 (2026-07-12) — the account-level return is nowhere near 7%, and the circuit breaker doesn't help

Built the day-by-day portfolio equity curve Step 10 flagged as still missing.
`simulateAveraging` now also returns a per-day `trace` (shares held / capital invested
while a position is open), and `simulatePortfolioEquityCurve` walks every trading day
across the whole universe, marking all open positions to market to compute total
equity (`TOTAL_CAPITAL` + realized P&L + unrealized P&L of open positions —
`TOTAL_CAPITAL` is sized as a fully-reserved ceiling, `MAX_CONCURRENT_NAMES` times
`MAX_ADDS`-plus-one times `UNIT_SIZE`, enough for every concurrent position to use
every add simultaneously). Tracks the running peak and drawdown from it; a circuit
breaker trips past `DRAWDOWN_TRIP_PCT` (10%, blocking new entries only — open
positions are unaffected) and resumes once drawdown recovers to within
`DRAWDOWN_RESUME_PCT` (4%, a narrower hysteresis band). See the script's top doc
comment for the full mechanics and a same-day look-ahead approximation worth knowing
about before treating this as production-ready.

**Finding 1 — the breaker doesn't reduce drawdown at all.** Ran the same 150-signal
universe with and without the breaker (concurrency cap still applied to both, as the
baseline): max drawdown was **-11.73% in both cases, identical to two decimal
places.** The breaker tripped once, but by the time equity had fallen far enough to
trip it, the drawdown was already being driven by positions that were *already open*
— and the breaker only blocks new entries, it can't rescue or exit positions already
in flight. The only measurable effect was cost: taken signals dropped from 83 to 46
(dominated by the long recovery window before drawdown climbs back within
`DRAWDOWN_RESUME_PCT`, during which *all* new entries are blocked, not just ones in
already-open names). **In this backtest, the breaker as designed is a pure cost with
no protective benefit** — worth stating plainly rather than assuming a circuit breaker
must be helping just because it's there. A breaker that also tightens or exits
existing positions, not just blocks new ones, would be a materially different (and
untested) mechanism.

**Finding 2 — and this is the bigger one: the *account-level* 3-month return is
nowhere close to the per-trade numbers.** Every prior step reported per-*trade* stats
(a single position's own return on its own capital). Step 11 adds
`reportRollingPortfolioReturns`: the account equity's own rolling
`FORWARD_HOLD_DAYS`-day return, computed from every day in the curve — the direct
answer to "did the whole account grow 7% in any 3-month window," not "did this one
trade."

| | no breaker | with breaker |
| --- | --- | --- |
| rolling 3-month windows | 651 | 651 |
| account grew > 0% | 60.5% | 39.3% |
| **account grew ≥ 7%** | **3.2%** | **0.3%** |
| average 3-month account return | +0.84% | +0.32% |
| median | +0.74% | 0.00% |
| worst / best | -8.29% / +11.99% | -8.29% / +9.28% |

Compare to Step 9/10's per-trade numbers (~70-77% of *trades* hit the 7% target) — the
account-level hit rate is two orders of magnitude lower. **This is capital dilution,
not a signal problem**: `TOTAL_CAPITAL` reserves enough to let every one of
`MAX_CONCURRENT_NAMES` positions use every `MAX_ADDS` add simultaneously, but that
worst case rarely happens in practice (average adds used has hovered around ~1, and
concurrent positions are usually well under 6) — so a large share of `TOTAL_CAPITAL`
sits idle as unused buffer most of the time, earning 0%, while only the deployed
fraction captures the strong per-trade returns. A single trade returning +8% on its
own `UNIT_SIZE` only moves total account equity by a small fraction
(`UNIT_SIZE`/`TOTAL_CAPITAL` ≈ 5.6%), diluting sharp individual wins into a much
gentler account-level curve. The breaker makes this materially worse on top (fewer
trades taken, same idle-capital drag), which is the same story as Finding 1 from a
different angle.

**Caveats, worth being explicit about**: the 651 rolling windows overlap almost
entirely (window *i* and *i+1* share all but one day), so this is not 651 independent
trials — read it as "the shape of what a 3-month holding period looked like," not N
independent samples. `reportRollingPortfolioReturns`'s doc comment covers this. Also
inherits every earlier limitation (today's-snapshot universe, modest sample size).

**Not yet answered**: whether `TOTAL_CAPITAL`'s "fully-reserved ceiling" sizing is
unrealistically conservative — a real allocator might size positions larger relative
to typical (not worst-case) utilization, accepting occasional capital-constrained
skips in exchange for less idle cash. That's a capital-efficiency question distinct
from anything tested so far, and the most direct lever available for closing the gap
between the strong per-trade numbers and the weak account-level ones.

#### Step 12 (2026-07-12) — support-level-based add spacing: a wash on average, stronger out-of-sample

From discussion: replaces the fixed `ADD_TRIGGER_PCT` (every 4% below blended cost)
with add levels grounded in real technical structure. `computeAddLevels` reuses
`analyzeSupport` (built for the support signal, in `src/screens/support.ts` — not
previously used by this script) over price history up to and including entry — no
look-ahead — to find a support level at least `ADD_TRIGGER_PCT × MAX_ADDS` (8%) below
entry price, then evenly divides the entry-to-support distance into `MAX_ADDS` fixed
price levels (e.g. entry 50, support 40, 2 adds → 45 and 40). Falls back to the
original avgCost-relative fixed-percentage spacing when no support is found far enough
below entry, so the change is isolated to signals where a real support level actually
exists. Deliberately tested alone, without also changing entry-side confirmation (a
separate, not-yet-built TODO item), so results are attributable to this one mechanism
— same reasoning as Step 2 before Step 3 layered on volume confirmation.

**Support was found (not fallback) for 73.3% of signals** (110/150; ranged 71-89%
across the recent/out-of-sample subsets) — most signals actually used the new
mechanism, not the old one, so the results below reflect it meaningfully rather than
being mostly fallback in disguise.

| | fixed 4% spacing (Step 9-11) | support-level spacing (Step 12) |
| --- | --- | --- |
| full 36mo win rate / 7%-hit rate | 76.7% / 72.0% | 76.0% / 73.3% |
| recent 18mo win rate | 76.9% | 72.4% |
| **out-of-sample win rate** | 74.5% | **81.0%** |

**Aggregate result is a wash** — full-period win rate and hit-goal rate are within
noise of the fixed-percentage version (76.0% vs 76.7%, 73.3% vs 72.0%). But the
**out-of-sample number is the strongest of any variant tested so far** (81.0% win
rate, 81.0% hit-goal, median still a full +8.00% target), and — like Step 9's
averaging vs. the original fixed stop — it's *higher* than the recent-window number,
not lower, reinforcing that this isn't curve-fit to recent history. Grounding add
spacing in each stock's own technical structure instead of an arbitrary percentage
looks at least as robust as the fixed-percentage version, possibly more so, though the
recent/out-of-sample split (87/63 signals) is still a modest sample — read the
out-of-sample improvement as encouraging, not conclusive.

**Next, per the agreed sequencing**: layer on entry-side technical confirmation
(support proximity and/or 量縮) as its own separate test — TODO.md has the item — so
any further change is attributable to that mechanism alone, not conflated with this
one. The "search further back in history when no nearby support is found" refinement
(also on TODO.md) stays deferred — a 73.3% support-found rate means the fixed-percentage
fallback isn't dominating the result, so this isn't an urgent gap to close yet.

#### Step 13 (2026-07-12) — entry-side trend-regime confirmation: loosening the gate is what worked

From discussion: layer a trend filter on top of the PE-percentile entry, using the
same moving-average building block as `support.ts`. `classifyTrend` labels every day
bull/bear/consolidation from MA20/60/120 ordering plus MA20's slope.

**First cut was too strict to trust.** Required "consolidating *after* a real recent
downtrend" (currently consolidating, and at least 10 of the prior 40 days classified
bear) — buying the stabilization after a real decline, not mid-freefall or an
already-recovered rally. Only 20.7% of signals passed (150 → 31), and the result was
inconclusive at that sample size: full-period win rate barely moved (76.0% → 77.4%,
+1.4pp — noise), the recent-window subset actually got *worse* (72.4% → 66.7%), and
only the smallest, thinnest out-of-sample slice (n=16) looked meaningfully better
(81.0% → 87.5%) — exactly the subset where a single trade's outcome swings the
percentage by several points. Not enough to trust.

**Loosened per discussion to simply excluding entries where the stock is *currently*
in a downtrend** (bull or consolidation both pass; only bear is excluded) — and this
is where the win showed up:

| | unfiltered (Step 12) | avoid-bear only |
| --- | --- | --- |
| signals retained | 150 | 115 (76.7%) |
| full-period win / 7%-hit | 76.0% / 73.3% | 76.5% / 74.8% |
| recent 18mo win rate | 72.4% | 70.4% |
| **out-of-sample win rate** | 81.0% | **86.4%** (n=44) |

Full-period and recent-window numbers are within noise of the unfiltered baseline —
avoiding bear-market entries doesn't meaningfully change the typical case. But the
out-of-sample number improves meaningfully (81.0% → 86.4%) at a real sample size
(n=44, not n=16), median still a full +8.00% target hit, worst case still bounded at
-12.00%. Retaining 76.7% of signals (vs. 20.7% for the strict version) keeps this
statistically usable rather than anecdotal.

**Takeaway for future entry-confirmation attempts**: the strict, narrowly-specific
filter (a particular sequence of regime transitions) cut too deep to trust; the loose,
broadly-applicable filter (excluding one clearly-bad regime) kept enough sample to
show a real, attributable improvement. Worth remembering before reaching for another
narrow filter next time — broad-but-directionally-correct beat narrow-but-precise
here.

### Universe: TWSE only

**Decision (2026-07-12): the universe is now TWSE (上市) only — TPEX (上櫃) stocks are
excluded entirely, before any quality gate runs.** Reasoning from discussion: TPEX
names are thinner-traded with wider bid-ask spreads, so a backtest's simulated fill
price (the day's close, or a touched stop/target level) is less trustworthy as
something actually executable for TPEX names than for TWSE's more liquid main board.
This is a standing decision for `backtest-pe-percentile.ts`'s universe selection, not
a one-off experiment — it hasn't been re-applied to `backtest-support.ts` or the live
`ScreensService`/`SupportService` yet.

Checked this wouldn't be needlessly restrictive first: market-wide, 76.0% of all
TWSE+TPEX stocks with valid PE data (1,114 of 1,466) already have PE < 50, so an
absolute-PE ceiling (a separate, still-open idea from discussion — see TODO.md) isn't
choked off by TWSE-only; the two are independent, compatible decisions.

### Point-in-time fundamentals: FinMind backfill

**Every backtest step through Step 13 shares the same limitation, flagged since
Step 4: the fundamentals quality gate (operating margin, revenue growth) only ever
had *today's* snapshot to work with** — `RevenueService`/`ProfitabilityService` call
TWSE/TPEx's own open data, which serves only the latest disclosed period, no history.
A signal from 18 months ago was tested using whatever the universe's fundamentals
happen to be *today*, not what they actually were at that historical date — a stock
that's improved since would be wrongly included; one that's since deteriorated would
be wrongly excluded, even though a point-in-time-correct backtest should have judged
each signal by what was knowable *then*.

**Closed via FinMind (2026-07-12/13)**, a third-party open-data project — not
TWSE/TPEx's own official feeds, which were confirmed back in Step 5 to block plain-GET
historical queries (session/referer required). Verified against a real API call
before writing any parsing code (see the `type` field mapping below — the docs didn't
fully enumerate it): `TaiwanStockMonthRevenue` gives raw monthly revenue (no
pre-computed growth rate, unlike TWSE's own feed — computed ourselves from the raw
series, matching the same day/month pairing TWSE's own YoY disclosure follows) and
`TaiwanStockFinancialStatements` gives long-format quarterly line items, matched on
`type` (`Revenue`, `OperatingIncome`, `TotalNonoperatingIncomeAndExpense`,
`IncomeAfterTaxes`) into the exact same ratio formulas `profitability.service.ts`
already used for the live feed, so historical and live figures are computed
consistently.

New tables `RevenueHistory` / `ProfitabilityHistory` (mirroring `StockDailyBar`'s
caching shape), populated by `scripts/backfill-fundamentals-history.ts` — a one-time,
resumable backfill (skips a stock entirely if it already has data, so an interruption
doesn't cost re-spending FinMind's rate limit) rate-limited to ~580 req/hr (under
FinMind's 600/hr token limit; see `FINMIND_API_TOKEN` in `.env.example`). Scope: all
1,078 TWSE-listed stocks (not just today's quality-gated candidates, since which
stocks pass the gate changes over time), ~5 years back. **Result: 1,078/1,078
succeeded** (5 transient connection resets on the first pass, all succeeded on an
immediate resumed re-run) — 60 months of revenue and ~19 quarters of financial
statements per stock. Spot-checked against 2330's live snapshot (operating margin
58.1% for the latest quarter, matching exactly) before trusting the pipeline.

**Not yet done — this only builds the archive, it doesn't use it yet**:
`backtest-pe-percentile.ts`'s universe selection still calls the live,
latest-only `RevenueService`/`ProfitabilityService`, not the new
`RevenueHistoryRepository`/`ProfitabilityHistoryRepository`. Wiring that in — so each
historical signal is judged by the fundamentals that actually existed *at that
date*, not today's — is the single biggest remaining validity gap left across the
whole roadmap, and the natural next step before drawing any further conclusions from
this backtest. Also: the backfill is a one-time script, not a recurring job, so the
archive will need periodic re-runs (or a scheduled job) to stay current — see
TODO.md.

#### Step 15 (2026-07-13) — point-in-time fundamentals: ~27% of signals were never real, but it barely moves the numbers

Used the FinMind archive: every generated signal is now additionally re-checked
against `RevenueHistory`/`ProfitabilityHistory` *as of its own signal date*, applying
the exact same quality-gate formula universe selection uses (operating margin >0 and
≤100, revenue not shrinking, monthly revenue floor). This is a deliberately partial
fix — universe *selection* (which 20 names get walked at all) still ranks by today's
margin, so a name that would have qualified 18 months ago but doesn't today is still
never tested; only the *signal*-level check is point-in-time correct. Closing the
selection-level gap needs cross-sectional re-ranking of the whole ~1,078-stock
universe at every historical date — a materially bigger undertaking, still open on
TODO.md.

**100% of signals had a historical record to check against** (the backfill's ~5-year
depth comfortably covers the 36-month window) — of those, only **72.6-72.9%** would
have actually passed the quality gate on their own signal date:

| | full (117→85) | recent 18mo (58→42) | out-of-sample (59→43) |
| --- | --- | --- | --- |
| unfiltered win / 7%-hit | 73.5% / 62.4% | 72.4% / 60.3% | 74.6% / 64.4% |
| point-in-time-gated win / 7%-hit | 72.9% / 62.4% | 71.4% / 57.1% | 74.4% / 67.4% |

**About 27% of the signals every prior step counted were "fake" by point-in-time
standards** — the stock only looks like it met the quality bar today, not when the
signal actually fired. That's a real methodological gap, worth taking seriously. But
**removing them barely moves any number** — every figure above shifts by 1-3 points,
within noise at these sample sizes. Read this as reassuring, not as "the bias didn't
matter": the fake and real signals happened to perform similarly *in this specific
universe/sample*, so Steps 8-14's conclusions hold up better than the raw "27% aren't
real" number might suggest — but it doesn't retroactively prove the selection-level
gap is harmless in general, just that it wasn't distorting results here.

#### Step 16 (2026-07-13) — absolute PE ceiling: cheap insurance, no measurable effect either way

From discussion: `力旺`/`聯友金屬-創`-style names (Step 12's finding — PE has *never*
dipped below ~55-100 for these) still pass the percentile check ("cheap for this
stock") while being objectively expensive. Added `PE_ABSOLUTE_CEILING = 50` — `isCheap`
now requires *both* the percentile check *and* PE ≤ 50 (an AND, not a replacement:
dropping the percentile leg in favor of "PE≤50 alone" was considered and rejected in
discussion — that loses the entry-*timing* premise this whole roadmap has tested since
Step 1, collapsing the signal into "any reasonably-valued quality stock, timing
irrelevant," a fundamentally different strategy). 50 sits close to the semiconductor
sector's own median PE (45.6, checked live) — not an arbitrarily tight cutoff.

**Methodology note, caught before trusting the first result**: universe selection is a
live, today's-snapshot call, so comparing a ceiling-enabled run against an
*already-recorded* ceiling-disabled run (a different day, different universe) would
confound the ceiling's effect with ordinary day-to-day universe drift — the first
version of this comparison looked like a ~2pp win-rate regression, which turned out to
be exactly that confound. Fixed by making `findSignals` take `peCeiling` as a
parameter and calling it twice per stock, from the same fetched data, same day, same
universe — the same controlled-comparison approach Step 11 used for the drawdown
breaker.

**Controlled result**: 155 → 150 signals (**-3.2%** — only 5 signals removed, all from
`聯友金屬-創`/`藥華藥`), win rate 69.7% → 69.3%, 7%-hit rate 57.4% → 56.7%, average
return +3.12% → +3.09%. Essentially no change. Not because the ceiling doesn't work —
the removed signals themselves weren't unusually bad (聯友金屬-創's 3 removed signals
averaged a full +8.00%) — but because this particular sample didn't happen to catch a
case where an always-expensive name was dragging results down. **Worth keeping
anyway**: it's a near-zero-cost safeguard against a logically indefensible signal
category (calling PE 90-100 "cheap"), even on a run where it doesn't move the topline
numbers — the value is in the strategy's logic being sound, not contingent on this
particular sample proving it mattered.

#### Step 17 (2026-07-13/14) — universe expansion to 500, and a TWSE rate-limiting bug that invalidated the first attempt

From discussion: raised `UNIVERSE_LIMIT` from 20 to 500 (a computational ceiling, not
a quality claim) to get a large-enough sample to trust results instead of the ~15-20
stocks Steps 5-16 ran against. The first run against 491 qualifying stocks came back
with only 25 stocks actually producing data — the other 466 returned "0 days" of
valuation history. Root cause: TWSE silently blocks rapid sequential live requests
after roughly 25 stocks' worth of calls, and
`NestFactory.createApplicationContext(AppModule, { logger: false })` swallows the
internal error/warning logs that would otherwise have surfaced this immediately — so
the run looked like it completed successfully while actually failing for ~95% of the
universe. **Not yet fixed**: needs (a) real pacing between month-level requests (not
just the existing per-stock `REQUEST_DELAY_MS`) so the query pattern doesn't resemble
a DDoS against TWSE, and (b) re-enabled error visibility so a failure like this is
caught immediately instead of silently. Both are open — see TODO.md. Until this lands,
`UNIVERSE_LIMIT = 500` is set but every backtest run in practice still only produces
data for the same ~20-25 stocks that were already cached from Steps 5-16.

#### Step 18 (2026-07-14) — entry mechanism redesign: PE≤50 as a valuation gate, technical analysis for timing

Motivated by a concrete miss: 2330 (台積電) never generated a single signal across the
entire 3-year backtest window despite falling to its own 28.9th percentile PE (18.04,
on 2025-04-22) — a real, sizeable dip that the strict 20th-percentile-of-own-history
trigger (Steps 5-16) missed entirely, because 2330's PE range is narrower than
smaller/cheaper names, so a rank-based cutoff calibrated across the whole universe was
too strict for a stock like this one. Rebuilt around the user's framing from
discussion: **PE≤50 is a stock-picking condition**, like the operating-margin/revenue-
growth quality gates ("is the price sane at all"), not a timing trigger — **once
PE≤50 is satisfied, entry timing is handed off entirely to technical analysis**:
`analyzeSupport`'s `atSupport` (price is actually sitting on a real support level,
reused from the support screener) AND `classifyTrend` not being bear (Step 13's check,
now baked directly into signal generation instead of a post-hoc filtered report).
`PE_PERCENTILE_THRESHOLD` is retired as an entry trigger (still computed/stored on
each signal for reference, no longer gates anything).

Verified with a targeted single-stock check (2330 only, live-fetched, so it doesn't
re-trigger Step 17's rate-limit issue): 2330 now generates **62 signals** over the
same 36-month window, versus zero before. Ironically, the exact date that motivated
the redesign (2025-04-22) *still* doesn't fire — `classifyTrend` reads that specific
day as `bear` (the broader tariff-driven crash the stock was still in at that moment),
so `notBear` blocks it even with PE and support both satisfied — but nearby dates
within the same dip window do fire (2025-03-17 and 2025-05-09, both within ~5% of the
2025-04-22 low), so the dip window as a whole is now captured even though that single
day isn't.

Run against the same ~20-stock universe used through Step 16 (Step 17's rate-limit
issue means a wider run isn't possible yet):

- **Signal volume roughly quadrupled**: 150 (Step 16) → 564 signals (PE≤50) / 624
  signals (no PE ceiling) across 19 stocks. This is the design working as specified,
  not a bug — a broad valuation gate plus a support-touch trigger fires far more often
  than a narrow percentile-rank trigger, since price revisits a support level much
  more frequently than it revisits the bottom 20% of its own multi-year PE history.
- **Per-trade quality held**: 70.9% win rate, 8.00% median return, 63.8% target-hit
  rate (averaging-into-position variant) — all close to Step 16's numbers (69.3% /
  8.00% / 56.7%), not diluted by the extra volume.
- **Account-level progress, still short of the goal**: rolling 3-month ≥7% hit rate
  improved from 3.2% (Step 11, without breaker) to **8.0%**; non-overlapping quarters
  are still 0/11 at ≥7%, but several are now much closer misses (+6.05%, +5.57%,
  +4.48%, +4.38%) than before. Max drawdown -11.10%, in line with prior runs (-11.73%
  in Step 11).
- **PE ceiling's effect, re-confirmed at higher volume**: 624 → 564 signals (-9.6%)
  when adding PE≤50, win rate essentially unchanged (69.7% → 70.9%) — consistent with
  Step 16's "cheap insurance, no real cost" conclusion.

**Not yet done**: re-running the full ~500-stock universe with this entry mechanism —
blocked on the Step 17 rate-limiting fix, so this result is still on the same
~20-stock universe as Steps 5-16, not yet the wider sample Step 17 was meant to
unlock.

#### Step 19 (2026-07-14) — TWSE rate-limiting fixed, and the full ~491-stock universe run Step 17 couldn't complete

Closes out Step 17. Two code fixes, both required per the user's explicit standing
instructions (don't just wait for the block to lift — fix the pacing so the request
pattern doesn't look like a DDoS against TWSE in the first place):

1. **Real pacing between month-level requests.** The actual bug: `ValuationHistoryService`
   and `PriceHistoryService`'s internal fetch loops walked each month sequentially but
   with *zero delay* between requests — the per-stock `REQUEST_DELAY_MS` in the backtest
   script only paced between stocks, not between the up-to-36 month requests a single
   uncached stock triggers. Added `MONTH_FETCH_DELAY_MS = 300` inside both services.
2. **Re-enabled error visibility.** The three research scripts bootstrapped their Nest
   application context with `logger: false`, which silenced the `this.logger.warn` calls
   these services already made on fetch failure — this is *why* Step 17's failure looked
   like a clean run instead of an obvious error. Changed to `logger: ['error', 'warn']`.

**Validated in stages, not assumed**: a controlled 60-stock run (comfortably past the
~25-stock point that broke before) came back with zero fetch failures before committing
to the full run — same "test small before scaling" discipline as every prior step.

**Full run result**: all 491 TWSE stocks in the qualifying universe fetched successfully
— **zero fetch failures**, confirming the fix. Only 7 stocks were skipped, and for a
legitimate reason (genuinely short listing history, 35-114 days of valuation data, not
rate-limiting). This is the run Step 17 was meant to produce:

- **13,443 raw signals** (PE≤50) across the full universe, vs. 564 on the ~20-stock
  subset — confirms Step 18's per-trade numbers hold at scale: 71.0% win rate, 8.00%
  median return, 66.1% target-hit rate, barely moved from the smaller run.
- **PE ceiling re-confirmed at real scale**: 15,990 (no ceiling) → 13,443 (PE≤50),
  -15.9% of signals removed (a bigger cut than the -9.6% seen on 20 stocks — expensive
  names are more common across the full universe), win rate essentially unchanged
  (70.8% → 71.0%). Same conclusion as Steps 16/18, now on real data instead of a
  20-stock proxy.
- **Deal flow, not signal scarcity, is now the binding constraint**: with `MAX_CONCURRENT_NAMES
  = 6`, only 163-189 of the 13,443 signals actually get taken (same collision logic as
  Step 10) — the diversification cap now does real work, since there's finally enough
  candidate signals competing for the 6 slots.
- **Max drawdown improved**: -9.11%, versus -11.10% to -11.73% on the narrower
  universes (Steps 11/18) — more names to diversify across genuinely reduces drawdown,
  as expected. The circuit breaker triggered **zero times** this run (drawdown never
  reached its 10% trip point), so breaker-on and breaker-off results are identical.
- **Account-level return, the closest yet to the 7% goal**: rolling 3-month ≥7% hit
  rate is **12.1%** — up from 8.0% (Step 18, 20 stocks) and 3.2% (Step 11, original
  universe). Average rolling 3-month return 2.94% (median 2.85%), best window +11.19%.
  Non-overlapping quarters are still 0/11 at ≥7%, but three separate quarters are now
  real near-misses — +6.92% (2024-03~06), +6.80% (2024-12~2025-03), +6.59%
  (2025-12~2026-04) — spread across different periods, not clustered in one recent bull
  run, which is the same "not just a bull-market artifact" check Step 11 originally ran
  for individual trades, now holding at the account level too.

**Bottom line**: universe expansion (Step 17) plus the support/trend-gated entry
mechanism (Step 18), now actually measured together for the first time, meaningfully
closes the gap to the 7%/quarter goal without hurting per-trade quality — but hasn't
closed it. `TOTAL_CAPITAL`'s fully-reserved sizing (see the capital-efficiency item in
TODO.md) remains the most direct unexplored lever for the remaining gap, now more
clearly the bottleneck since deal flow is no longer the constraint at this scale.

#### Step 20 (2026-07-14) — capital efficiency, and what's actually behind the timeout exits

Two threads from discussion, both empirical follow-ups to Step 19's "capital sizing is
the bottleneck" conclusion.

**1. Made `TOTAL_CAPITAL` a real constraint, not just a reporting denominator.**
`simulatePortfolioEquityCurve` previously gated new positions only by
`MAX_CONCURRENT_NAMES`/one-per-name — `TOTAL_CAPITAL` was purely the % return
denominator, never actually enforced. Added a real check: a new position only opens if
`deployedCapital + UNIT_SIZE` still fits under a `workingCapital` budget (now a
parameter, defaulting to `TOTAL_CAPITAL`), so a smaller-capital scenario can actually
be simulated rather than just relabeled. Ran a controlled same-run comparison (same
13,504 signals, same day's data) across 100% / 75% / 50% / 33% / 25% of `TOTAL_CAPITAL`.

**Important caveat, caught before trusting the low-capital results**: *adds* to an
already-open position are still priced into each signal's own `avgTrace`, computed
independently by `simulateAveraging` with no knowledge of portfolio-level capital — so
they aren't blocked by the new check, only new entries are. Added an explicit overshoot
detector to quantify how much this matters:

| Working capital | Days deployed capital exceeds budget | Worst overshoot |
| --- | --- | --- |
| 100% (180,000) | 0% | — |
| 75% (140,000) | 0.6% | 14.3% |
| 50% (90,000) | 28.0% | 66.7% |
| 33% (60,000) | 39.2% | 166.7% |
| 25% (50,000) | 43.8% | 100% |

At 75% the approximation is negligible; at 50% and below it isn't — the simulation is
silently spending more than the stated budget on a large fraction of days, so those
results can't be trusted as stated. Properly testing below 75% needs adds to be
capital-gated too (moving the add decision into the portfolio-level day-by-day loop
instead of each signal's isolated pre-computed trace) — a real architecture change, not
done yet (see TODO.md).

**The one clean result, at 75% (NT$140,000)**: rolling 3-month ≥7% hit rate improved
**12.1% → 18.4%**, average account return 2.94% → 3.46%, at the cost of max drawdown
worsening -9.11% → -13.44% (a real cost, not an overshoot artifact — overshoot only
touched 0.6% of days here). Confirms the capital-efficiency lever works in the
direction expected, on the one data point solid enough to trust.

**Actual fund utilization, measured directly** (not the "1/3" figure reasoned about by
hand in discussion): average 46.2%, median 50.0%, **never once reached 100%** even at
the full `TOTAL_CAPITAL` baseline (peak 88.9%), and 17.1% of trading days had zero
capital deployed at all. Better than the naive hand-calculation assumed (adds pull
utilization above the no-add 1/3 floor), but still confirms real idle capital.

**2. What's actually behind the 15.2% of signals that time out.** Broke down exit
reason (target/stop/timeout) by the entry-side trend classification:

| Exit reason | Share | Avg return | Avg adds | Entry trend |
| --- | --- | --- | --- | --- |
| target | 66.1% | +8.00% | 0.48 | consolidation 64% / bull 36% |
| stop | 18.7% | -12.00% | 1.56 | consolidation 66% / bull 34% |
| timeout | 15.2% | -1.75% | 1.17 | **consolidation 80% / bull 20%** |

Timeout exits are disproportionately consolidation entries (80%, vs. 64-66% for the
other two outcomes) — confirms a box-consolidation (箱型整理) pattern: price sits in a
range after entry, never decisively breaks either the +8% target or the -12% stop
within the 63-day hold, and gets closed out at whatever price day 63 happens to be
(average -1.75%, a mild loss, not a disaster). Not "entered at the top" (that would
show up as `stop`, which resolves faster) — entered in a directionless range that
stayed directionless. Also notable: `stop` exits average 1.56 adds (highest of the
three) — losers are typically the ones that got averaged into the most before finally
giving up, not first-touch failures.

**Case study, from discussion**: is there a concrete example of "PE≤50, genuinely good
point-in-time fundamentals, still lost money"? Added `trendRegimeAtExit` (trend
re-classified on the position's own exit date — unlike the entry-side field, this *can*
be bear, since nothing re-checks trend mid-hold) and a report filtered to signals that
passed the point-in-time fundamentals gate yet still hit the hard stop. See TODO.md for
the concrete cases this surfaced and the follow-up items it motivated (long/short-term
trend split, resistance-aware exits, mid-hold fundamentals monitoring).

#### Step 21 (2026-07-14) — the fundamentals-good-but-stopped-out case study, and two more capital experiments

**Case study result**: of 1,796 signals that passed the point-in-time fundamentals gate
yet still hit the hard stop, only **29.0%** had actually turned bear by their exit date
— meaning 71% of these losses happened while the trend classification stayed
bull/consolidation the whole way through. Charted the three strongest examples (highest
point-in-time revenue growth among the losers) — 台汽電, 遠雄, 百達-KY — as a price
chart: [artifact](https://claude.ai/code/artifact/0ada0e3b-b994-4b28-83d4-f835b9c64628).
All three share the same shape: a sharp, high-volume run-up in the days/weeks
*immediately before* the signal fired, then a fast reversal that blew through the -12%
stop within 3-11 trading days (台汽電: +68% over the prior 2 months, stopped out in 4
days; 遠雄: entered on ~5x normal volume, stopped out in 11 days including a same-side
add on the way down). This isn't "fundamentals were fine but the trend quietly turned"
— it's "bought right after an already-extended, volatile rally that reversed." A
long-term trend filter would likely still read these as bullish at entry (the run-up
itself drags a long-window average up), so "hold through it because the long-term
trend is still bullish" isn't obviously the fix for this specific pattern and needs
testing, not assuming — see TODO.md's new "recent extension filter" item, the more
directly-targeted hypothesis this case study motivated. Also worth flagging: several of
the highest revenue-growth figures among these losers (600-1,278% YoY) are plausible
small-base artifacts, not necessarily real business strength — a caution already noted
elsewhere in this codebase about revenue-growth-% distortion.

**Two more capital-allocation experiments, from discussion**, both run as a controlled
comparison against the Step 20 75%-capital (NT$140,000) baseline:

1. **Capital-gate the add decision** (skip an add entirely if capital's already spoken
   for, instead of the Step 20 approximation where adds silently ignored the budget).
   Required a real rewrite — `simulatePortfolioWithGatedAdds` re-simulates every
   position day-by-day with live capital awareness, rather than reusing each signal's
   isolated pre-computed trace. Result: max drawdown improved -13.44% → **-11.01%**,
   at a real cost to the ≥7% hit rate (18.4% → 16.3%). A genuine risk/return trade-off,
   not a free win — and a small-sample one, since only 6 adds were actually blocked
   across 186 positions at this capital level.
2. **More, smaller-sized concurrent names** (12 × NT$5,000 instead of 6 × NT$10,000,
   same worst-case total capital). Result: signals taken nearly doubled (186 → 376),
   ≥7% hit rate rose further to **22.3%**, but drawdown worsened more (-16.81%).
   Combining both changes didn't help beyond the 12-names change alone — same hit rate,
   *worse* drawdown (-17.74%) — capital-gating rarely binds once capital is already
   spread across 12 names, so stacking it added cost without benefit in this sample.

Neither change is a clear "better" choice over the other — both are real risk/return
dials. 12-names looks like the more promising lever of the two on this sample (bigger
hit-rate gain per unit of extra drawdown), but this hasn't been stress-tested beyond
one working-capital level.

#### Step 22 (2026-07-14) — box-consolidation gate: cancelled, over-restrictive

From discussion, after the Step 21 case study: a composite entry gate modeling the
user's own box-consolidation method (a real box above a post-high pullback, confirmed
by 價漲量增/價跌量縮 volume, alongside a genuinely long-window trend classification
distinct from the existing medium-term one, plus a minimum slope-steepness
requirement). All conditions AND'ed together. **Cancelled** — pass rate was 0.4%
(57/13,504 signals), and the tiny surviving subset didn't even show better quality
(68.4% win rate vs. the ~70-71% baseline, though n=57 is too small to trust either
way). Same lesson Step 13 already learned once: stacking conditions with AND collapses
sample size fast, and the broad filter tends to beat the narrow, precise one. Code
fully removed rather than left half-working.

#### Step 22 continued — RSI ceiling and close-strength: one weak, one inverted

Two narrower, individually-tested replacements for the cancelled box gate: an RSI(14)
ceiling (reject entries with RSI ≥ 70, "already overbought") and a same-day
close-strength check (require the entry day's candle to close in the upper half of its
range, "buyers already confirmed the bounce"). Tested independently, not combined —
and checked for consistency across all three report windows (full period, recent
18mo, out-of-sample), not just one:

- **RSI ceiling**: direction flips between windows (kept group better in 2 of 3
  windows, worse in the out-of-sample window) — noise-level, no real effect.
- **Close-strength**: consistent across all three windows, but **inverted** — the
  excluded group (closed in the *lower* half of its range, "still falling") beat the
  kept group in every single window. Read: since entry already requires `atSupport`,
  a weak close at support plausibly marks genuine climactic selling (a flush), and
  waiting for same-day confirmation just buys the bounce after it's started, at a
  worse price.

#### Step 23 (2026-07-14) — four more entry-timing candidates, all tagged independently

Broader "research a good entry strategy" ask, informed directly by Step 22's
close-strength inversion. Two deliberately opposite volume hypotheses (does a volume
*spike* mark capitulation, or does volume *contracting* mark selling exhaustion — 量縮,
from the original entry-confirmation backlog) and two classic oscillator reversal
reads never tried before (RSI actually recovering off an oversold low — a different
read than Step 22's ceiling — and a KD golden cross from oversold). All four tagged
only, never combined with each other. First run (superseded by Step 24 below) found
essentially no differentiation for any of the four.

#### Step 24 (2026-07-14) — EOD-only execution: a foundational fix, not a new filter

**The user's real constraint, now a standing rule** (see `MEMORY.md`-equivalent
project memory): they hold a day job and cannot watch the market intraday. Every
decision happens after close, using only that day's daily bar — then they place a
pre-set order (a specific price and quantity) for the *next* session. No same-day
reaction is ever possible.

This exposed a real bug: every signal through Step 23 was generated using day T's own
close (correct — that's genuinely EOD-computable) but then *entered* at that same
day T's close, which requires knowing T's closing price while T is still tradeable —
not achievable under the user's actual workflow. Fixed by modeling a real pre-set
limit order: the setup is recognized using data through T's close, the order is placed
at T's close as the limit price, and it only fills on T+1 — at T+1's open if that gaps
below the limit (a better fill), otherwise at the limit price itself if T+1's low
reaches it, otherwise **the order simply never fills and no signal is generated for
that setup at all**. `findSignals` now tracks `entryDate` (T+1, when the trade
actually opens) separately from `signalDate` (T, when the setup was recognized) —
capital/concurrency bookkeeping in the portfolio-level simulations now keys off
`entryDate`, since that's when a position genuinely opens.

**Real, meaningful impact — this was not a no-op fix**:

- Signal count: 13,443 → **11,241** (-16.4%) — roughly one in six setups' limit order
  never actually fills once execution is modeled realistically.
- Per-trade quality dipped slightly: win rate 71.0% → 69.3%, average return 2.79% →
  2.44%, median unchanged at 8.00% (target hits are still target hits). Plausible
  reason: a limit order only fills when T+1's low actually reaches T's close, which
  selects somewhat toward setups where the price kept falling further overnight —
  a real cost of realistic execution, not a bug to chase away.
- **Account-level result, surprisingly, improved**: rolling 3-month ≥7% hit rate
  12.1% → **19.2%** (100% capital, no breaker), and — a first in this entire
  roadmap — one non-overlapping quarter actually **hit +13.27%** (2024-03~06),
  clearing the goal outright for the first time.
- **But at a real cost**: max drawdown deepened substantially, -9.11% → **-18.76%**
  (natural, no breaker) — the circuit breaker actually did something for the first
  time in this project (-18.76% → -13.69% with it enabled), unlike every prior run
  where drawdown never got deep enough for it to matter.

**Step 23's four candidates, re-tested under the corrected model**: same result as the
first pass — volume spike, volume contraction (量縮), RSI-recovering-from-oversold,
and KD golden cross all show no meaningful, consistent edge (present-vs-absent groups
within ~1pp of each other on win rate, across all three windows for every candidate).
None are being adopted.

**Not yet done**: Step 19-20's capital-allocation experiments (75% capital, 12-names,
capital-gated adds) were all run against the *old*, since-fixed execution model — they
should be re-verified under this corrected one before trusting their specific numbers
again, since both signal population and per-trade returns shifted here. Tracked in
TODO.md.

#### Step 25 (2026-07-14) — a fitted multi-factor model: no combinable signal found either

From discussion: since every technical candidate tested alone (Steps 21-23) came back
weak, would combining all of them into one *weighted* score (not another hard AND
gate — the box-gate mistake) find signal that no single indicator could show alone?
Built the real thing, not another hand-tuned formula: ordinary linear regression
(gradient descent, L2-regularized) predicting `avgReturnPct` from all ten features
tested so far — fundamentals (margin, revenue growth), PE cheapness, and all six
technical reads (RSI ceiling/recovery, close-strength, run-up, volume spike/
contraction, KD cross). Fit strictly on the older out-of-sample window (4,402 signals,
never touched by any earlier tuning), then validated against the untouched recent
18-month window — reusing the project's existing out-of-sample split as a genuine
train/test boundary, not inventing a new one.

**Result: no real fit, and the out-of-sample check confirms it isn't just bad luck.**
Training R² = **0.004** — essentially zero explained variance even on the data the
model was fit to, before ever touching the held-out window. Out-of-sample validation
makes this unambiguous: split the recent-18-month signals by model score, the
**top-scoring half performed worse** than the bottom half (67.1% win rate / 2.01%
average return vs. 69.8% / 2.73%) — the model isn't just unhelpful, its ranking is
inverted. `signalScore` (used live to break ties when multiple signals compete for a
concurrent-name slot) was wired to prefer this fitted score, then **reverted** once the
validation came back negative — using it live would have actively hurt results, not
just failed to help. The model-fitting code stays in the script as a diagnostic
(`reportCombinedScoreModel`), just disconnected from any real decision.

**Directly answers the "should we just throw more indicators / a fancier ML model at
this" question from discussion**: no — not next. A linear model already found nothing
combinable in these ten features (R²≈0.004 is noise-level, not "weak but real").
Moving to a more complex model (random forest, gradient boosting) on the *same*
feature set would very likely overfit harder, not find real structure a linear model
missed — model complexity doesn't compensate for features that carry no combinable
information in the first place. If this is revisited, the higher-value move is
genuinely *new* data the strategy has never used (e.g. TODO.md's still-open
institutional-flow item — 外資/投信買賣超 — a different source entirely, not another
technical read derived from the same daily OHLCV), not a fancier model on the same
inputs.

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
