import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { MarketDataController } from './market-data.controller';
import { MarketDataRepository } from './market-data.repository';
import { MarketDataService } from './market-data.service';

@Module({
  imports: [HttpModule],
  controllers: [MarketDataController],
  providers: [MarketDataService, MarketDataRepository],
  exports: [MarketDataService, MarketDataRepository],
})
export class MarketDataModule {}
