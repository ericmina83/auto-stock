import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { MarketDataController } from './market-data.controller';
import { MarketDataRepository } from './market-data.repository';
import { MarketDataService } from './market-data.service';
import { PriceHistoryRepository } from './price-history.repository';
import { PriceHistoryService } from './price-history.service';
import { ProfitabilityService } from './profitability.service';
import { RevenueService } from './revenue.service';
import { ValuationHistoryService } from './valuation-history.service';

@Module({
  imports: [HttpModule],
  controllers: [MarketDataController],
  providers: [
    MarketDataService,
    MarketDataRepository,
    PriceHistoryService,
    PriceHistoryRepository,
    RevenueService,
    ValuationHistoryService,
    ProfitabilityService,
  ],
  exports: [
    MarketDataService,
    MarketDataRepository,
    PriceHistoryService,
    RevenueService,
    ValuationHistoryService,
    ProfitabilityService,
  ],
})
export class MarketDataModule {}
