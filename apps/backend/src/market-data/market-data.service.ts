import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { Market, StockMetric } from '@auto-stock/shared';
import { firstValueFrom } from 'rxjs';
import { TpexPeRatioRecord, TwseBwibbuRecord } from './market-data.types';

const TWSE_BWIBBU_URL =
  'https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_d';
const TPEX_PERATIO_URL =
  'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_peratio_analysis';

function toNumberOrNull(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'N/A' || trimmed === '--') return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/** TWSE BWIBBU_d returns plain Gregorian YYYYMMDD (e.g. 20260624). */
function twseDateToIso(date: string): string {
  const digits = date.trim();
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

/** TPEx openapi returns ROC format Y...MMDD (e.g. 1150624 = 2026-06-24). */
function tpexDateToIso(rocDate: string): string {
  const digits = rocDate.trim();
  const year = Number(digits.slice(0, digits.length - 4)) + 1911;
  const month = digits.slice(digits.length - 4, digits.length - 2);
  const day = digits.slice(digits.length - 2);
  return `${year}-${month}-${day}`;
}

@Injectable()
export class MarketDataService {
  private readonly logger = new Logger(MarketDataService.name);

  constructor(private readonly http: HttpService) {}

  async fetchTwse(): Promise<StockMetric[]> {
    const { data } = await firstValueFrom(
      this.http.get<TwseBwibbuRecord[]>(TWSE_BWIBBU_URL),
    );
    return data.map((record) => {
      const closePrice = toNumberOrNull(record.ClosePrice);
      const dividendYield = toNumberOrNull(record.DividendYield);
      return {
        date: twseDateToIso(record.Date),
        market: Market.TWSE,
        code: record.Code,
        name: record.Name,
        closePrice,
        dividendYield,
        // TWSE doesn't publish the per-share dividend amount directly.
        dividendPerShare:
          closePrice !== null && dividendYield !== null
            ? Math.round(((closePrice * dividendYield) / 100) * 10000) / 10000
            : null,
        peRatio: toNumberOrNull(record.PEratio),
        pbRatio: toNumberOrNull(record.PBratio),
      };
    });
  }

  async fetchTpex(): Promise<StockMetric[]> {
    const { data } = await firstValueFrom(
      this.http.get<TpexPeRatioRecord[]>(TPEX_PERATIO_URL),
    );
    return data.map((record) => ({
      date: tpexDateToIso(record.Date),
      market: Market.TPEX,
      code: record.SecuritiesCompanyCode,
      name: record.CompanyName,
      closePrice: toNumberOrNull(record.ClosePrice),
      dividendYield: toNumberOrNull(record.YieldRatio),
      dividendPerShare: toNumberOrNull(record.DividendPerShare),
      peRatio: toNumberOrNull(record.PriceEarningRatio),
      pbRatio: toNumberOrNull(record.PriceBookRatio),
    }));
  }

  async fetchAll(): Promise<StockMetric[]> {
    const [twse, tpex] = await Promise.all([
      this.fetchTwse().catch((error) => {
        this.logger.error(`Failed to fetch TWSE metrics: ${error.message}`);
        return [] as StockMetric[];
      }),
      this.fetchTpex().catch((error) => {
        this.logger.error(`Failed to fetch TPEx metrics: ${error.message}`);
        return [] as StockMetric[];
      }),
    ]);
    this.logger.log(
      `Fetched ${twse.length} TWSE metrics and ${tpex.length} TPEx metrics`,
    );
    return [...twse, ...tpex];
  }
}
