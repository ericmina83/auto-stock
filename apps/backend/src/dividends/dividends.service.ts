import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import {
  TpexExDividendPrepostRecord,
  TwseDividendDecisionRecord,
  TwseExDividendPrepostRecord,
} from './dividends.types';

const TWSE_DECISION_URL = 'https://openapi.twse.com.tw/v1/opendata/t187ap45_L';
const TWSE_PREPOST_URL =
  'https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL';
const TPEX_PREPOST_URL =
  'https://www.tpex.org.tw/openapi/v1/tpex_exright_prepost';

export interface DividendEventRecord {
  market: Market;
  code: string;
  name: string;
  fiscalYear: number;
  periodLabel: string;
  cashDividend: number | null;
  eventDate: string | null; // YYYY-MM-DD
  source: string;
}

function toNumberOrNull(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'N/A' || trimmed === '--') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Converts a ROC date (e.g. "1150311") to ISO "YYYY-MM-DD", or null if blank/unparsable. */
function rocDateToIso(rocDate: string | undefined | null): string | null {
  if (!rocDate) return null;
  const digits = rocDate.trim();
  if (digits.length < 5) return null;
  const year = Number(digits.slice(0, digits.length - 4)) + 1911;
  const month = digits.slice(digits.length - 4, digits.length - 2);
  const day = digits.slice(digits.length - 2);
  return `${year}-${month}-${day}`;
}

function quarterLabelFromIsoDate(isoDate: string): string {
  const month = Number(isoDate.slice(5, 7));
  const quarter = Math.ceil(month / 3);
  return `第${quarter}季`;
}

@Injectable()
export class DividendsService {
  private readonly logger = new Logger(DividendsService.name);

  constructor(private readonly http: HttpService) {}

  /** Per-period dividend decisions disclosed by ordinary TWSE-listed companies (full fiscal-year archive). */
  private async fetchTwseDecisions(): Promise<DividendEventRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<TwseDividendDecisionRecord[]>(TWSE_DECISION_URL),
    );
    return data.map((record) => {
      const eventDate = rocDateToIso(record['董事會（擬議）股利分派日']);
      // "股利年度" is the *earnings* year the dividend is drawn from, not the year it's
      // actually distributed (e.g. FY2025 earnings are typically resolved/paid in 2026).
      // Progress should track against the distribution year, so prefer the resolution date.
      const fiscalYear = eventDate
        ? Number(eventDate.slice(0, 4))
        : Number(record['股利年度']) + 1911;
      return {
        market: Market.TWSE,
        code: record['公司代號'],
        name: record['公司名稱'],
        fiscalYear,
        periodLabel: record['股利所屬年(季)度'],
        cashDividend: toNumberOrNull(
          record['股東配發-盈餘分配之現金股利(元/股)'],
        ),
        eventDate,
        source: 'TWSE_T187AP45',
      };
    });
  }

  /** Rolling forward window of upcoming ex-dividend dates (TWSE), used as a fallback for ETFs and
   * other instruments not covered by the t187ap45_L company-disclosure archive. */
  private async fetchTwseForward(): Promise<DividendEventRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<TwseExDividendPrepostRecord[]>(TWSE_PREPOST_URL),
    );
    return data
      .filter((record) => record.Exdividend.includes('息'))
      .map((record) => {
        const eventDate = rocDateToIso(record.Date);
        return {
          market: Market.TWSE,
          code: record.Code,
          name: record.Name,
          fiscalYear: eventDate ? Number(eventDate.slice(0, 4)) : NaN,
          periodLabel: eventDate ? quarterLabelFromIsoDate(eventDate) : '',
          cashDividend: toNumberOrNull(record.CashDividend),
          eventDate,
          source: 'TWSE_TWT48U',
        };
      })
      .filter(
        (record) => Number.isFinite(record.fiscalYear) && record.periodLabel,
      );
  }

  /** Rolling forward window of upcoming ex-dividend dates (TPEx). TPEx has no equivalent up-to-date
   * decision archive, so this is the only source for current-year TPEx dividend events. */
  private async fetchTpexForward(): Promise<DividendEventRecord[]> {
    const { data } = await firstValueFrom(
      this.http.get<TpexExDividendPrepostRecord[]>(TPEX_PREPOST_URL),
    );
    return data
      .filter((record) => record.ExRrightsExDividend.includes('息'))
      .map((record) => {
        const eventDate = rocDateToIso(record.ExRrightsExDividendDate);
        return {
          market: Market.TPEX,
          code: record.SecuritiesCompanyCode,
          name: record.CompanyName,
          fiscalYear: eventDate ? Number(eventDate.slice(0, 4)) : NaN,
          periodLabel: eventDate ? quarterLabelFromIsoDate(eventDate) : '',
          cashDividend: toNumberOrNull(record.CashDividend),
          eventDate,
          source: 'TPEX_EXRIGHT_PREPOST',
        };
      })
      .filter(
        (record) => Number.isFinite(record.fiscalYear) && record.periodLabel,
      );
  }

  /** Fetches all known dividend events, preferring the full-archive TWSE decision feed over the
   * rolling forward window when both cover the same TWSE company. */
  async fetchAll(): Promise<DividendEventRecord[]> {
    const [decisions, twseForward, tpexForward] = await Promise.all([
      this.fetchTwseDecisions().catch((error) => {
        this.logger.error(`Failed to fetch TWSE decisions: ${error.message}`);
        return [] as DividendEventRecord[];
      }),
      this.fetchTwseForward().catch((error) => {
        this.logger.error(
          `Failed to fetch TWSE forward window: ${error.message}`,
        );
        return [] as DividendEventRecord[];
      }),
      this.fetchTpexForward().catch((error) => {
        this.logger.error(
          `Failed to fetch TPEx forward window: ${error.message}`,
        );
        return [] as DividendEventRecord[];
      }),
    ]);

    const twseCoveredCodes = new Set(decisions.map((record) => record.code));
    const fallbackTwseForward = twseForward.filter(
      (record) => !twseCoveredCodes.has(record.code),
    );

    const events = [...decisions, ...fallbackTwseForward, ...tpexForward];
    this.logger.log(`Fetched ${events.length} dividend events`);
    return events;
  }
}
