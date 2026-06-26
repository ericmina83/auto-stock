import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market-data.module';
import { HoldingsController } from './holdings.controller';
import { HoldingsRepository } from './holdings.repository';
import { HoldingsService } from './holdings.service';

@Module({
  imports: [MarketDataModule],
  controllers: [HoldingsController],
  providers: [HoldingsService, HoldingsRepository],
  exports: [HoldingsService],
})
export class HoldingsModule {}
