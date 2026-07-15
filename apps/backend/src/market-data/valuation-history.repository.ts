import { Injectable } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';
import { DailyValuation } from './valuation-history.service';

@Injectable()
export class ValuationHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Cached valuations for a stock on/after `from`, oldest first. */
  async findRange(
    market: Market,
    code: string,
    from: Date,
  ): Promise<DailyValuation[]> {
    const rows = await this.prisma.stockDailyValuation.findMany({
      where: { market, code, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      peRatio: row.peRatio === null ? null : Number(row.peRatio),
      pbRatio: row.pbRatio === null ? null : Number(row.pbRatio),
      dividendYield:
        row.dividendYield === null ? null : Number(row.dividendYield),
    }));
  }

  /** Upserts valuations, refreshing any that already exist (e.g. the still-forming
   * current month). */
  async upsertMany(
    market: Market,
    code: string,
    valuations: DailyValuation[],
  ): Promise<void> {
    if (valuations.length === 0) return;
    await this.prisma.$transaction(
      valuations.map((v) =>
        this.prisma.stockDailyValuation.upsert({
          where: {
            date_market_code: { date: new Date(v.date), market, code },
          },
          create: {
            date: new Date(v.date),
            market,
            code,
            peRatio: v.peRatio,
            pbRatio: v.pbRatio,
            dividendYield: v.dividendYield,
          },
          update: {
            peRatio: v.peRatio,
            pbRatio: v.pbRatio,
            dividendYield: v.dividendYield,
          },
        }),
      ),
    );
  }
}
