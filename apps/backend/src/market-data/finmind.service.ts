import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import {
  FinMindFinancialStatementRow,
  FinMindResponse,
  FinMindRevenueRow,
} from './finmind.types';

const FINMIND_URL = 'https://api.finmindtrade.com/api/v4/data';

/**
 * Thin client for FinMind's open data API — used only to backfill historical monthly
 * revenue and quarterly income statements, which TWSE/TPEx's own open data doesn't
 * serve (they only return the latest period; see RevenueService/ProfitabilityService).
 * Third-party, not the exchanges' own data, so a token is required for a reasonable
 * rate limit (600 req/hr with a token vs. 300/hr without — see FINMIND_API_TOKEN in
 * .env.example).
 */
@Injectable()
export class FinMindService {
  private readonly logger = new Logger(FinMindService.name);

  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  private authHeaders(): Record<string, string> {
    const token = this.config.get<string>('FINMIND_API_TOKEN');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async fetchMonthlyRevenue(
    stockId: string,
    startDate: string,
    endDate?: string,
  ): Promise<FinMindRevenueRow[]> {
    const { data } = await firstValueFrom(
      this.http.get<FinMindResponse<FinMindRevenueRow>>(FINMIND_URL, {
        params: {
          dataset: 'TaiwanStockMonthRevenue',
          data_id: stockId,
          start_date: startDate,
          ...(endDate ? { end_date: endDate } : {}),
        },
        headers: this.authHeaders(),
      }),
    );
    return data.data ?? [];
  }

  async fetchFinancialStatements(
    stockId: string,
    startDate: string,
    endDate?: string,
  ): Promise<FinMindFinancialStatementRow[]> {
    const { data } = await firstValueFrom(
      this.http.get<FinMindResponse<FinMindFinancialStatementRow>>(
        FINMIND_URL,
        {
          params: {
            dataset: 'TaiwanStockFinancialStatements',
            data_id: stockId,
            start_date: startDate,
            ...(endDate ? { end_date: endDate } : {}),
          },
          headers: this.authHeaders(),
        },
      ),
    );
    return data.data ?? [];
  }
}
