import { Module } from '@nestjs/common';
import { MarketDataModule } from '../market-data/market-data.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SCREEN_STRATEGIES } from './screens.constants';
import { ScreensController } from './screens.controller';
import { ScreensRepository } from './screens.repository';
import { ScreensService } from './screens.service';
import { HighDividendYieldStrategy } from './strategies/high-dividend-yield.strategy';

@Module({
  imports: [MarketDataModule, NotificationsModule],
  controllers: [ScreensController],
  providers: [
    ScreensService,
    ScreensRepository,
    HighDividendYieldStrategy,
    {
      provide: SCREEN_STRATEGIES,
      useFactory: (highDividendYield: HighDividendYieldStrategy) => [
        highDividendYield,
      ],
      inject: [HighDividendYieldStrategy],
    },
  ],
  exports: [ScreensService],
})
export class ScreensModule {}
