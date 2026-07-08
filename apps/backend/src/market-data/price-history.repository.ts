import { Injectable } from '@nestjs/common';
import { DailyOhlcv, Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PriceHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Cached bars for a stock on/after `from`, oldest first. */
  async findRange(
    market: Market,
    code: string,
    from: Date,
  ): Promise<DailyOhlcv[]> {
    const rows = await this.prisma.stockDailyBar.findMany({
      where: { market, code, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: Number(row.volume),
    }));
  }

  /** Upserts bars, refreshing any that already exist (e.g. the still-forming current month). */
  async upsertMany(
    market: Market,
    code: string,
    bars: DailyOhlcv[],
  ): Promise<void> {
    if (bars.length === 0) return;
    await this.prisma.$transaction(
      bars.map((bar) =>
        this.prisma.stockDailyBar.upsert({
          where: {
            date_market_code: { date: new Date(bar.date), market, code },
          },
          create: {
            date: new Date(bar.date),
            market,
            code,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: BigInt(Math.round(bar.volume)),
          },
          update: {
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: BigInt(Math.round(bar.volume)),
          },
        }),
      ),
    );
  }
}
