import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import { MonthlyRevenueRecord } from './revenue.types';

const TWSE_REVENUE_URL = 'https://openapi.twse.com.tw/v1/opendata/t187ap05_L';
const TPEX_REVENUE_URL =
  'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O';

export interface RevenueRecord {
  market: Market;
  code: string;
  name: string;
  yearMonth: string; // YYYY-MM
  /** This month's revenue, NT$ thousands — used as a scale floor to exclude
   * tiny-base companies whose growth/margin ratios blow up on a near-zero denominator. */
  monthlyRevenue: number | null;
  yoyGrowthPct: number | null;
  cumulativeYoyGrowthPct: number | null;
}

function toNumberOrNull(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'N/A' || trimmed === '--') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** ROC "yyymm" (e.g. "11505") → ISO "YYYY-MM", or null if missing/malformed. */
function rocYearMonthToIso(rocYearMonth: string | undefined): string | null {
  if (!rocYearMonth || rocYearMonth.length < 5) return null;
  const month = rocYearMonth.slice(-2);
  const year = Number(rocYearMonth.slice(0, -2)) + 1911;
  return `${year}-${month}`;
}

function parseRecord(
  market: Market,
  row: MonthlyRevenueRecord,
): RevenueRecord | null {
  const yearMonth = rocYearMonthToIso(row['資料年月']);
  if (!yearMonth || !row['公司代號']) return null;
  return {
    market,
    code: row['公司代號'],
    name: row['公司名稱'],
    yearMonth,
    monthlyRevenue: toNumberOrNull(row['營業收入-當月營收']),
    yoyGrowthPct: toNumberOrNull(row['營業收入-去年同月增減(%)']),
    cumulativeYoyGrowthPct: toNumberOrNull(row['累計營業收入-前期比較增減(%)']),
  };
}

/**
 * Monthly operating revenue growth, published once a month by MOPS. Used as a
 * fundamentals signal distinct from price/dividend data: a company whose revenue is
 * genuinely shrinking is a red flag regardless of how attractive its yield looks,
 * whereas a company with healthy revenue growth that merely dipped in price is exactly
 * the kind of stock the support screen should treat as a buying opportunity, not a risk.
 */
@Injectable()
export class RevenueService {
  private readonly logger = new Logger(RevenueService.name);

  constructor(private readonly http: HttpService) {}

  private async fetchTwse(): Promise<RevenueRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<MonthlyRevenueRecord[]>(TWSE_REVENUE_URL),
    );
    return data
      .map((row) => parseRecord(Market.TWSE, row))
      .filter((record): record is RevenueRecord => record !== null);
  }

  private async fetchTpex(): Promise<RevenueRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<MonthlyRevenueRecord[]>(TPEX_REVENUE_URL),
    );
    return data
      .map((row) => parseRecord(Market.TPEX, row))
      .filter((record): record is RevenueRecord => record !== null);
  }

  async fetchAll(): Promise<RevenueRecord[]> {
    const [twse, tpex] = await Promise.all([
      this.fetchTwse().catch((error) => {
        this.logger.error(`Failed to fetch TWSE revenue: ${error.message}`);
        return [] as RevenueRecord[];
      }),
      this.fetchTpex().catch((error) => {
        this.logger.error(`Failed to fetch TPEx revenue: ${error.message}`);
        return [] as RevenueRecord[];
      }),
    ]);
    this.logger.log(
      `Fetched ${twse.length} TWSE + ${tpex.length} TPEx monthly revenue records`,
    );
    return [...twse, ...tpex];
  }
}
