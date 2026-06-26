import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { DividendsController } from './dividends.controller';
import { DividendsRepository } from './dividends.repository';
import { DividendsService } from './dividends.service';

@Module({
  imports: [HttpModule],
  controllers: [DividendsController],
  providers: [DividendsService, DividendsRepository],
  exports: [DividendsService, DividendsRepository],
})
export class DividendsModule {}
