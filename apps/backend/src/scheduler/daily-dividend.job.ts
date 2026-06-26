import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DividendsRepository } from '../dividends/dividends.repository';
import { DividendsService } from '../dividends/dividends.service';

@Injectable()
export class DailyDividendJob {
  private readonly logger = new Logger(DailyDividendJob.name);

  constructor(
    private readonly dividendsService: DividendsService,
    private readonly dividendsRepository: DividendsRepository,
  ) {}

  // Runs alongside the daily screens, after TWSE/TPEx publish end-of-day data.
  @Cron('0 30 18 * * 1-5', { timeZone: 'Asia/Taipei' })
  async handleCron() {
    this.logger.log('Refreshing dividend events');
    try {
      const events = await this.dividendsService.fetchAll();
      await this.dividendsRepository.upsertMany(events);
      this.logger.log(`Upserted ${events.length} dividend events`);
    } catch (error) {
      this.logger.error(`Daily dividend refresh failed: ${error}`);
    }
  }
}
