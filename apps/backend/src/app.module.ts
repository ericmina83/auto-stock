import { join } from 'node:path';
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
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      // .env lives at the monorepo root (alongside docker-compose.yml), but
      // nest start/pnpm --filter run with cwd set to apps/backend — @nestjs/config's
      // default envFilePath ('.env' relative to cwd) misses it. __dirname is
      // apps/backend/src (dev, ts-node) or apps/backend/dist (prod build); both are one
      // level below apps/backend, so three levels up is always the repo root.
      envFilePath: join(__dirname, '../../../.env'),
    }),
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
