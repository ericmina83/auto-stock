import { Controller, Get, Post } from '@nestjs/common';
import { DividendsRepository } from './dividends.repository';
import { DividendsService } from './dividends.service';

@Controller('dividends')
export class DividendsController {
  constructor(
    private readonly dividendsService: DividendsService,
    private readonly dividendsRepository: DividendsRepository,
  ) {}

  @Post('refresh')
  async refresh() {
    const events = await this.dividendsService.fetchAll();
    await this.dividendsRepository.upsertMany(events);
    return { count: events.length };
  }

  @Get('progress')
  progress() {
    return this.dividendsRepository.findProgress(new Date().getFullYear());
  }
}
