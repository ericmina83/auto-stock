import { Injectable } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface RevenueHistoryPoint {
  date: string; // YYYY-MM-01
  monthlyRevenue: number;
  yoyGrowthPct: number | null;
  cumulativeYoyGrowthPct: number | null;
}

@Injectable()
export class RevenueHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findRange(
    market: Market,
    code: string,
    from: Date,
  ): Promise<RevenueHistoryPoint[]> {
    const rows = await this.prisma.revenueHistory.findMany({
      where: { market, code, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      monthlyRevenue: Number(row.monthlyRevenue),
      yoyGrowthPct: row.yoyGrowthPct === null ? null : Number(row.yoyGrowthPct),
      cumulativeYoyGrowthPct:
        row.cumulativeYoyGrowthPct === null
          ? null
          : Number(row.cumulativeYoyGrowthPct),
    }));
  }

  async upsertMany(
    market: Market,
    code: string,
    points: RevenueHistoryPoint[],
  ): Promise<void> {
    if (points.length === 0) return;
    await this.prisma.$transaction(
      points.map((p) =>
        this.prisma.revenueHistory.upsert({
          where: {
            date_market_code: { date: new Date(p.date), market, code },
          },
          create: {
            date: new Date(p.date),
            market,
            code,
            monthlyRevenue: p.monthlyRevenue,
            yoyGrowthPct: p.yoyGrowthPct,
            cumulativeYoyGrowthPct: p.cumulativeYoyGrowthPct,
          },
          update: {
            monthlyRevenue: p.monthlyRevenue,
            yoyGrowthPct: p.yoyGrowthPct,
            cumulativeYoyGrowthPct: p.cumulativeYoyGrowthPct,
          },
        }),
      ),
    );
  }
}
