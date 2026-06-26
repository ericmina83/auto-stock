import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { MarketDataRepository } from './market-data.repository';

@Controller('market-data')
export class MarketDataController {
  constructor(private readonly marketDataRepository: MarketDataRepository) {}

  @Get(':code/latest')
  async latest(@Param('code') code: string) {
    const metric = await this.marketDataRepository.findLatestByCode(code);
    if (!metric) {
      throw new NotFoundException(`No market data found for code ${code}`);
    }
    return metric;
  }
}
