import { Body, Controller, Get, Post } from '@nestjs/common';
import { HoldingsService } from './holdings.service';
import type { AddLotDto, SellPositionDto } from './holdings.service';

@Controller('holdings')
export class HoldingsController {
  constructor(private readonly holdingsService: HoldingsService) {}

  @Post()
  addLot(@Body() dto: AddLotDto) {
    return this.holdingsService.addLot(dto);
  }

  @Get()
  getPositions() {
    return this.holdingsService.getPositions();
  }

  @Post('sell')
  sellPosition(@Body() dto: SellPositionDto) {
    return this.holdingsService.sellPosition(dto);
  }

  @Get('history')
  getHistory() {
    return this.holdingsService.getHistory();
  }
}
