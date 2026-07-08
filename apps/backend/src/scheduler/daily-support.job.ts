import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupportService } from '../screens/support.service';

@Injectable()
export class DailySupportJob {
  private readonly logger = new Logger(DailySupportJob.name);

  constructor(private readonly supportService: SupportService) {}

  // Runs a little after the daily screens, once end-of-day prices are settled (Asia/Taipei).
  @Cron('0 30 18 * * 1-5', { timeZone: 'Asia/Taipei' })
  async handleCron() {
    this.logger.log('Running daily quality-at-support screen');
    try {
      const hits = await this.supportService.runDailyScreen();
      this.logger.log(`Quality-at-support screen found ${hits.length} stocks`);
    } catch (error) {
      this.logger.error(`Quality-at-support run failed: ${error}`);
    }
  }
}
