import { Module } from '@nestjs/common';
import { DividendsModule } from '../dividends/dividends.module';
import { ScreensModule } from '../screens/screens.module';
import { DailyDividendJob } from './daily-dividend.job';
import { DailyScreenJob } from './daily-screen.job';

@Module({
  imports: [ScreensModule, DividendsModule],
  providers: [DailyScreenJob, DailyDividendJob],
})
export class SchedulerModule {}
