import { Injectable } from '@nestjs/common';
import { Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface ProfitabilityHistoryPoint {
  date: string; // quarter-end date, YYYY-MM-DD
  operatingMarginPct: number | null;
  netMarginPct: number | null;
  nonOperatingSharePct: number | null;
}

@Injectable()
export class ProfitabilityHistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findRange(
    market: Market,
    code: string,
    from: Date,
  ): Promise<ProfitabilityHistoryPoint[]> {
    const rows = await this.prisma.profitabilityHistory.findMany({
      where: { market, code, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    return rows.map((row) => ({
      date: row.date.toISOString().slice(0, 10),
      operatingMarginPct:
        row.operatingMarginPct === null ? null : Number(row.operatingMarginPct),
      netMarginPct: row.netMarginPct === null ? null : Number(row.netMarginPct),
      nonOperatingSharePct:
        row.nonOperatingSharePct === null
          ? null
          : Number(row.nonOperatingSharePct),
    }));
  }

  async upsertMany(
    market: Market,
    code: string,
    points: ProfitabilityHistoryPoint[],
  ): Promise<void> {
    if (points.length === 0) return;
    await this.prisma.$transaction(
      points.map((p) =>
        this.prisma.profitabilityHistory.upsert({
          where: {
            date_market_code: { date: new Date(p.date), market, code },
          },
          create: {
            date: new Date(p.date),
            market,
            code,
            operatingMarginPct: p.operatingMarginPct,
            netMarginPct: p.netMarginPct,
            nonOperatingSharePct: p.nonOperatingSharePct,
          },
          update: {
            operatingMarginPct: p.operatingMarginPct,
            netMarginPct: p.netMarginPct,
            nonOperatingSharePct: p.nonOperatingSharePct,
          },
        }),
      ),
    );
  }
}
