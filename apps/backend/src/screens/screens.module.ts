import { Module } from '@nestjs/common';
import { DividendsModule } from '../dividends/dividends.module';
import { MarketDataModule } from '../market-data/market-data.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { SCREEN_STRATEGIES } from './screens.constants';
import { ScreensController } from './screens.controller';
import { ScreensRepository } from './screens.repository';
import { ScreensService } from './screens.service';
import { DividendQualityStrategy } from './strategies/dividend-quality.strategy';
import { SupportController } from './support.controller';
import { SupportHitRepository } from './support-hit.repository';
import { SupportService } from './support.service';
import { HighDividendYieldStrategy } from './strategies/high-dividend-yield.strategy';
import { LowPeRatioStrategy } from './strategies/low-pe-ratio.strategy';
import { PriceMomentumStrategy } from './strategies/price-momentum.strategy';

@Module({
  imports: [MarketDataModule, DividendsModule, NotificationsModule],
  controllers: [ScreensController, SupportController],
  providers: [
    ScreensService,
    ScreensRepository,
    SupportService,
    SupportHitRepository,
    HighDividendYieldStrategy,
    LowPeRatioStrategy,
    DividendQualityStrategy,
    PriceMomentumStrategy,
    {
      provide: SCREEN_STRATEGIES,
      useFactory: (
        highDividendYield: HighDividendYieldStrategy,
        lowPeRatio: LowPeRatioStrategy,
        dividendQuality: DividendQualityStrategy,
        priceMomentum: PriceMomentumStrategy,
      ) => [highDividendYield, lowPeRatio, dividendQuality, priceMomentum],
      inject: [
        HighDividendYieldStrategy,
        LowPeRatioStrategy,
        DividendQualityStrategy,
        PriceMomentumStrategy,
      ],
    },
  ],
  exports: [ScreensService, SupportService],
})
export class ScreensModule {}
