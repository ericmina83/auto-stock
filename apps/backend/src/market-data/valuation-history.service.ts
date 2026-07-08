import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import {
  TpexPeHistoryResponse,
  TwseBwibbuHistoryResponse,
} from './valuation-history.types';

const TWSE_BWIBBU_URL = 'https://www.twse.com.tw/exchangeReport/BWIBBU';
const TPEX_PE_QRY_URL =
  'https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryStock';

/** One day's trailing PE / PB / dividend yield for a stock, as TWSE/TPEx calculated it
 * at the time — not reconstructed by us, so it reflects whatever EPS/book value was
 * known as of that date. */
export interface DailyValuation {
  date: string; // YYYY-MM-DD
  peRatio: number | null;
  pbRatio: number | null;
  dividendYield: number | null;
}

function toNumberOrNull(value: string | number | undefined): number | null {
  if (value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'N/A' || trimmed === '--') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** TWSE's BWIBBU history date column is CJK-formatted: "115年06月01日" → "2026-06-01". */
function rocCjkDateToIso(date: string): string | null {
  const match = /^(\d+)年(\d+)月(\d+)日$/.exec(date.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  return `${Number(y) + 1911}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/** TPEx's peQryStock date column is slash-separated: "115/06/01" → "2026-06-01". */
function rocSlashDateToIso(date: string): string | null {
  const parts = String(date).trim().split('/');
  if (parts.length !== 3) return null;
  const [y, m, d] = parts;
  return `${Number(y) + 1911}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

@Injectable()
export class ValuationHistoryService {
  private readonly logger = new Logger(ValuationHistoryService.name);

  constructor(private readonly http: HttpService) {}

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
  ): Promise<DailyValuation[]> {
    const stamp = `${month.getFullYear()}${String(month.getMonth() + 1).padStart(2, '0')}01`;
    const { data } = await firstValueFrom(
      this.http.get<TwseBwibbuHistoryResponse>(TWSE_BWIBBU_URL, {
        params: { response: 'json', date: stamp, stockNo: code },
      }),
    );
    if (data.stat !== 'OK' || !data.data) return [];
    // fields: [日期, 殖利率(%), 股利年度, 本益比, 股價淨值比, 財報年/季]
    return data.data
      .map((row) => {
        const [rawDate, yield_, , pe, pb] = row;
        const date = rocCjkDateToIso(rawDate);
        if (!date) return null;
        return {
          date,
          dividendYield: toNumberOrNull(yield_),
          peRatio: toNumberOrNull(pe),
          pbRatio: toNumberOrNull(pb),
        };
      })
      .filter((v): v is DailyValuation => v !== null);
  }

  private async fetchTpexMonth(
    code: string,
    month: Date,
  ): Promise<DailyValuation[]> {
    const stamp = `${month.getFullYear()}/${String(month.getMonth() + 1).padStart(2, '0')}/01`;
    const { data } = await firstValueFrom(
      this.http.get<TpexPeHistoryResponse>(TPEX_PE_QRY_URL, {
        params: { code, date: stamp, response: 'json' },
      }),
    );
    const rows = data.tables?.[0]?.data;
    if (!rows) return [];
    // columns: [日期, 本益比, 殖利率(%), 股利年度, 股價淨值比, 財報年季]
    return rows
      .map((row) => {
        const [rawDate, pe, yield_, , pb] = row;
        const date = rocSlashDateToIso(String(rawDate));
        if (!date) return null;
        return {
          date,
          dividendYield: toNumberOrNull(yield_),
          peRatio: toNumberOrNull(pe),
          pbRatio: toNumberOrNull(pb),
        };
      })
      .filter((v): v is DailyValuation => v !== null);
  }

  /**
   * Daily historical PE / PB / dividend yield for a stock over the last `months`
   * months, oldest first — TWSE/TPEx's own calculation as of each date, not a
   * reconstruction. This is what makes a genuinely point-in-time valuation-based
   * signal (e.g. "PE is in the bottom 20% of its own 2-year range") possible, unlike
   * the current-snapshot-only feeds used for the live quality gate.
   */
  async fetchHistory(
    market: Market,
    code: string,
    months = 24,
  ): Promise<DailyValuation[]> {
    const fetchMonth =
      market === Market.TWSE
        ? (m: Date) => this.fetchTwseMonth(code, m)
        : (m: Date) => this.fetchTpexMonth(code, m);

    const values: DailyValuation[] = [];
    for (const month of this.monthFirsts(months)) {
      try {
        values.push(...(await fetchMonth(month)));
      } catch (error) {
        this.logger.warn(
          `Valuation history fetch failed for ${market} ${code} @ ${month.toISOString().slice(0, 7)}: ${(error as Error).message}`,
        );
      }
    }

    const byDate = new Map(values.map((v) => [v.date, v]));
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
}
