import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
} from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { SupportService } from './support.service';

@Controller('support')
export class SupportController {
  constructor(private readonly supportService: SupportService) {}

  /** Quality stocks currently sitting on support. e.g. GET /support?months=8&limit=30 */
  @Get()
  atSupport(
    @Query('months') months?: string,
    @Query('limit') limit?: string,
  ) {
    return this.supportService.findStocksAtSupport(
      months ? Number(months) : undefined,
      limit ? Number(limit) : undefined,
    );
  }

  /** Latest persisted screen results (from the scheduled run). */
  @Get('latest')
  latest() {
    return this.supportService.getLatest();
  }

  /** Persisted screen results for a specific date. e.g. GET /support/history?date=2026-07-08 */
  @Get('history')
  history(@Query('date') date: string) {
    return this.supportService.getHistory(date);
  }

  /** Support analysis for a single stock. e.g. GET /support/TWSE/2330 */
  @Get(':market/:code')
  async one(
    @Param('market') market: string,
    @Param('code') code: string,
    @Query('months') months?: string,
  ) {
    const parsedMarket = market.toUpperCase() as Market;
    const analysis = await this.supportService.analyzeOne(
      parsedMarket,
      code,
      months ? Number(months) : undefined,
    );
    if (!analysis) {
      throw new NotFoundException(
        `Not enough price history to analyse ${market} ${code}`,
      );
    }
    return analysis;
  }
}
