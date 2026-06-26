import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { validateEnv } from './config/env.validation';
import { DividendsModule } from './dividends/dividends.module';
import { HoldingsModule } from './holdings/holdings.module';
import { MarketDataModule } from './market-data/market-data.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { SchedulerModule } from './scheduler/scheduler.module';
import { ScreensModule } from './screens/screens.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ScheduleModule.forRoot(),
    PrismaModule,
    MarketDataModule,
    NotificationsModule,
    ScreensModule,
    SchedulerModule,
    HoldingsModule,
    DividendsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
