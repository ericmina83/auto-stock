import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { FinMindService } from './finmind.service';
import { MarketDataController } from './market-data.controller';
import { MarketDataRepository } from './market-data.repository';
import { MarketDataService } from './market-data.service';
import { PriceHistoryRepository } from './price-history.repository';
import { PriceHistoryService } from './price-history.service';
import { ProfitabilityHistoryRepository } from './profitability-history.repository';
import { ProfitabilityService } from './profitability.service';
import { RevenueHistoryRepository } from './revenue-history.repository';
import { RevenueService } from './revenue.service';
import { ValuationHistoryRepository } from './valuation-history.repository';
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
    RevenueHistoryRepository,
    ValuationHistoryService,
    ValuationHistoryRepository,
    ProfitabilityService,
    ProfitabilityHistoryRepository,
    FinMindService,
  ],
  exports: [
    MarketDataService,
    MarketDataRepository,
    PriceHistoryService,
    RevenueService,
    RevenueHistoryRepository,
    ValuationHistoryService,
    ProfitabilityService,
    ProfitabilityHistoryRepository,
    FinMindService,
  ],
})
export class MarketDataModule {}
