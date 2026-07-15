import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { DailyOhlcv, Market } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import { PriceHistoryRepository } from './price-history.repository';
import {
  TpexTradingStockResponse,
  TwseStockDayResponse,
} from './price-history.types';

/** "YYYY-MM" key for a date, used to reason about which months are cached. */
function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

const TWSE_STOCK_DAY_URL = 'https://www.twse.com.tw/exchangeReport/STOCK_DAY';
const TPEX_TRADING_STOCK_URL =
  'https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock';

// TWSE silently rate-limits rapid sequential requests (observed: blocks after ~25
// stocks' worth of back-to-back month fetches with no delay between them). This
// paces month-level requests *within* a single stock's history fetch — a full
// fetchHistory() call for an uncached stock can issue dozens of these in a row, so
// per-stock delay alone (e.g. a caller's own REQUEST_DELAY_MS) isn't enough.
const MONTH_FETCH_DELAY_MS = 300;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Strips thousands separators and parses, returning NaN for blanks/placeholders. */
function parseNumber(value: string | undefined): number {
  if (!value) return NaN;
  const cleaned = value.replace(/,/g, '').trim();
  if (cleaned === '' || cleaned === '--' || cleaned === 'X') return NaN;
  return Number(cleaned);
}

/** ROC dates like "115/06/24" → ISO "2026-06-24" (used by both TWSE and TPEx). */
function rocSlashDateToIso(rocDate: string): string {
  const [y, m, d] = rocDate.trim().split('/');
  return `${Number(y) + 1911}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/**
 * Turns one daily row into a bar, or null when it can't be parsed. Both TWSE and
 * TPEx share the column order [date, volume, amount, open, high, low, close, ...];
 * `volumeScale` normalises TPEx's thousand-share volume back to raw shares.
 */
function parseRow(row: string[], volumeScale: number): DailyOhlcv | null {
  const [date, volume, , open, high, low, close] = row;
  const bar: DailyOhlcv = {
    date: rocSlashDateToIso(date),
    open: parseNumber(open),
    high: parseNumber(high),
    low: parseNumber(low),
    close: parseNumber(close),
    volume: parseNumber(volume) * volumeScale,
  };
  const priced = [bar.open, bar.high, bar.low, bar.close];
  if (priced.some((n) => !Number.isFinite(n) || n <= 0)) return null;
  if (!Number.isFinite(bar.volume)) bar.volume = 0;
  return bar;
}

@Injectable()
export class PriceHistoryService {
  private readonly logger = new Logger(PriceHistoryService.name);

  constructor(
    private readonly http: HttpService,
    private readonly repository: PriceHistoryRepository,
  ) {}

  /** First-of-month dates for the last `months` months, oldest first. */
  private monthFirsts(months: number): Date[] {
    const now = new Date();
    const dates: Date[] = [];
    for (let i = months - 1; i >= 0; i--) {
      dates.push(new Date(now.getFullYear(), now.getMonth() - i, 1));
    }
    return dates;
  }

  private async fetchTwseMonth(
    code: string,
    month: Date,
  ): Promise<DailyOhlcv[]> {
    const stamp = `${month.getFullYear()}${String(month.getMonth() + 1).padStart(2, '0')}01`;
    const { data } = await firstValueFrom(
      this.http.get<TwseStockDayResponse>(TWSE_STOCK_DAY_URL, {
        params: { response: 'json', date: stamp, stockNo: code },
      }),
    );
    if (data.stat !== 'OK' || !data.data) return [];
    // TWSE volume (成交股數) is already in raw shares.
    return data.data
      .map((row) => parseRow(row, 1))
      .filter((bar): bar is DailyOhlcv => bar !== null);
  }

  private async fetchTpexMonth(
    code: string,
    month: Date,
  ): Promise<DailyOhlcv[]> {
    const stamp = `${month.getFullYear()}/${String(month.getMonth() + 1).padStart(2, '0')}/01`;
    const { data } = await firstValueFrom(
      this.http.get<TpexTradingStockResponse>(TPEX_TRADING_STOCK_URL, {
        params: { code, date: stamp, response: 'json' },
      }),
    );
    const rows = data.tables?.[0]?.data;
    if (!rows) return [];
    // TPEx volume (成交仟股) is in thousands of shares → scale up to raw shares.
    return rows
      .map((row) => parseRow(row, 1000))
      .filter((bar): bar is DailyOhlcv => bar !== null);
  }

  /**
   * Daily OHLCV history for a stock over the last `months` months, oldest first.
   *
   * Served from the StockDailyBar cache where possible: only months missing from
   * the cache — plus the current month, which is still forming — are refetched
   * from the public endpoint. Both exchanges serve one month per request, walked
   * sequentially with a delay between requests (`MONTH_FETCH_DELAY_MS`) to stay
   * gentle on them — sequential alone isn't enough; TWSE rate-limits a burst of
   * back-to-back requests even without concurrency. Newly fetched bars are written
   * back.
   */
  async fetchHistory(
    market: Market,
    code: string,
    months = 8,
  ): Promise<DailyOhlcv[]> {
    const monthFirsts = this.monthFirsts(months);
    const fromDate = monthFirsts[0];
    const cached = await this.repository.findRange(market, code, fromDate);
    const cachedMonths = new Set(cached.map((bar) => bar.date.slice(0, 7)));
    const currentMonth = monthKey(monthFirsts[monthFirsts.length - 1]);

    const fetchMonth =
      market === Market.TWSE
        ? (m: Date) => this.fetchTwseMonth(code, m)
        : (m: Date) => this.fetchTpexMonth(code, m);

    // refetch any month we don't have, and always the current (incomplete) one.
    const monthsToFetch = monthFirsts.filter((m) => {
      const key = monthKey(m);
      return key === currentMonth || !cachedMonths.has(key);
    });

    const fetched: DailyOhlcv[] = [];
    for (const [index, month] of monthsToFetch.entries()) {
      if (index > 0) await sleep(MONTH_FETCH_DELAY_MS);
      try {
        fetched.push(...(await fetchMonth(month)));
      } catch (error) {
        this.logger.warn(
          `Price history fetch failed for ${market} ${code} @ ${monthKey(month)}: ${(error as Error).message}`,
        );
      }
    }
    await this.repository.upsertMany(market, code, fetched);

    // merge cache + freshly fetched, de-duplicate by date, sort oldest first.
    const byDate = new Map(cached.map((bar) => [bar.date, bar]));
    for (const bar of fetched) byDate.set(bar.date, bar);
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
}
