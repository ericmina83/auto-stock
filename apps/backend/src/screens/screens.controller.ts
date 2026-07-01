import { Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ScreensService } from './screens.service';

@Controller('screens')
export class ScreensController {
  constructor(private readonly screensService: ScreensService) {}

  @Post(':key/run')
  run(@Param('key') key: string) {
    return this.screensService.runOne(key);
  }

  @Get('tags/latest')
  latestTags() {
    return this.screensService.getLatestTags();
  }

  @Get('recommendations')
  recommendations() {
    return this.screensService.getAllLatest();
  }

  @Get(':key/latest')
  latest(@Param('key') key: string) {
    return this.screensService.getLatest(key);
  }

  @Get(':key/history')
  history(@Param('key') key: string, @Query('date') date: string) {
    return this.screensService.getHistory(key, date);
  }
}
