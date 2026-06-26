import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ScreensService } from '../screens/screens.service';

@Injectable()
export class DailyScreenJob {
  private readonly logger = new Logger(DailyScreenJob.name);

  constructor(private readonly screensService: ScreensService) {}

  // Runs after TWSE/TPEx publish end-of-day metrics (Asia/Taipei time).
  @Cron('0 0 18 * * 1-5', { timeZone: 'Asia/Taipei' })
  async handleCron() {
    this.logger.log('Running daily screens');
    try {
      await this.screensService.runAll();
    } catch (error) {
      this.logger.error(`Daily screen run failed: ${error}`);
    }
  }
}
