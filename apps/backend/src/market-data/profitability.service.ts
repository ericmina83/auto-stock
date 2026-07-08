import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import {
  TpexIncomeStatementRecord,
  TwseIncomeStatementRecord,
} from './profitability.types';

const TWSE_INCOME_STATEMENT_URL =
  'https://openapi.twse.com.tw/v1/opendata/t187ap14_L';
const TPEX_INCOME_STATEMENT_URL =
  'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O';

/**
 * Latest-quarter profitability for a stock, computed from raw income-statement figures
 * (not TWSE/TPEx's own ratio feeds) so operating margin, net margin, and the
 * non-operating share are all derived consistently for both markets.
 */
export interface ProfitabilityRecord {
  market: Market;
  code: string;
  name: string;
  industry: string | null;
  eps: number | null;
  /** 營業利益 ÷ 營業收入 — core-business profitability, excludes non-operating items. */
  operatingMarginPct: number | null;
  /** 稅後淨利 ÷ 營業收入 — bottom-line margin, *does* include non-operating items. */
  netMarginPct: number | null;
  /**
   * 營業外收入及支出 ÷ (營業利益 + 營業外收入及支出) — how much of this quarter's
   * pre-tax profit came from non-operating items (asset sales, investment gains, FX...)
   * rather than the core business. High values are a red flag on earnings quality/
   * sustainability, e.g. a company propped up by a one-off land or equity sale.
   */
  nonOperatingSharePct: number | null;
}

function toNumberOrNull(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'N/A' || trimmed === '--') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Derives the three ratios from raw NT$ income-statement figures, shared by both markets. */
function deriveRatios(
  revenue: number | null,
  operatingIncome: number | null,
  nonOperatingIncome: number | null,
  netIncome: number | null,
): Pick<
  ProfitabilityRecord,
  'operatingMarginPct' | 'netMarginPct' | 'nonOperatingSharePct'
> {
  const operatingMarginPct =
    revenue !== null && revenue !== 0 && operatingIncome !== null
      ? (operatingIncome / revenue) * 100
      : null;
  const netMarginPct =
    revenue !== null && revenue !== 0 && netIncome !== null
      ? (netIncome / revenue) * 100
      : null;

  let nonOperatingSharePct: number | null = null;
  if (operatingIncome !== null && nonOperatingIncome !== null) {
    const preTaxProfit = operatingIncome + nonOperatingIncome;
    // guard against a near-zero or negative denominator, where the ratio is meaningless.
    if (preTaxProfit > 0) {
      nonOperatingSharePct = (nonOperatingIncome / preTaxProfit) * 100;
    }
  }

  return { operatingMarginPct, netMarginPct, nonOperatingSharePct };
}

@Injectable()
export class ProfitabilityService {
  private readonly logger = new Logger(ProfitabilityService.name);

  constructor(private readonly http: HttpService) {}

  private async fetchTwse(): Promise<ProfitabilityRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<TwseIncomeStatementRecord[]>(TWSE_INCOME_STATEMENT_URL),
    );
    return data
      .filter((row) => row['公司代號'])
      .map((row) => {
        const revenue = toNumberOrNull(row['營業收入']);
        const operatingIncome = toNumberOrNull(row['營業利益']);
        const nonOperatingIncome = toNumberOrNull(row['營業外收入及支出']);
        const netIncome = toNumberOrNull(row['稅後淨利']);
        return {
          market: Market.TWSE,
          code: row['公司代號'],
          name: row['公司名稱'],
          industry: row['產業別'] ?? null,
          eps: toNumberOrNull(row['基本每股盈餘(元)']),
          ...deriveRatios(
            revenue,
            operatingIncome,
            nonOperatingIncome,
            netIncome,
          ),
        };
      });
  }

  private async fetchTpex(): Promise<ProfitabilityRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<TpexIncomeStatementRecord[]>(TPEX_INCOME_STATEMENT_URL),
    );
    return data
      .filter((row) => row['SecuritiesCompanyCode'])
      .map((row) => {
        const revenue = toNumberOrNull(row['營業收入']);
        const operatingIncome = toNumberOrNull(row['營業利益']);
        const nonOperatingIncome = toNumberOrNull(row['營業外收入及支出']);
        const netIncome = toNumberOrNull(row['稅後淨利']);
        return {
          market: Market.TPEX,
          code: row['SecuritiesCompanyCode'],
          name: row['CompanyName'],
          industry: row['產業別'] ?? null,
          eps: toNumberOrNull(row['基本每股盈餘']),
          ...deriveRatios(
            revenue,
            operatingIncome,
            nonOperatingIncome,
            netIncome,
          ),
        };
      });
  }

  /** Latest-quarter profitability for every disclosed company, both markets. */
  async fetchAll(): Promise<ProfitabilityRecord[]> {
    const [twse, tpex] = await Promise.all([
      this.fetchTwse().catch((error) => {
        this.logger.error(
          `Failed to fetch TWSE income statements: ${error.message}`,
        );
        return [] as ProfitabilityRecord[];
      }),
      this.fetchTpex().catch((error) => {
        this.logger.error(
          `Failed to fetch TPEx income statements: ${error.message}`,
        );
        return [] as ProfitabilityRecord[];
      }),
    ]);
    this.logger.log(
      `Fetched ${twse.length} TWSE + ${tpex.length} TPEx income statements`,
    );
    return [...twse, ...tpex];
  }
}
