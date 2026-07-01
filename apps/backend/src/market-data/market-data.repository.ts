import { Injectable } from '@nestjs/common';
import { Market, StockMetric } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MarketDataRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertMany(metrics: StockMetric[]): Promise<void> {
    await this.prisma.$transaction(
      metrics.map((metric) =>
        this.prisma.stockDailyMetric.upsert({
          where: {
            date_market_code: {
              date: new Date(metric.date),
              market: metric.market as Market,
              code: metric.code,
            },
          },
          create: {
            date: new Date(metric.date),
            market: metric.market,
            code: metric.code,
            name: metric.name,
            closePrice: metric.closePrice,
            dividendYield: metric.dividendYield,
            dividendPerShare: metric.dividendPerShare,
            peRatio: metric.peRatio,
            pbRatio: metric.pbRatio,
          },
          update: {
            name: metric.name,
            closePrice: metric.closePrice,
            dividendYield: metric.dividendYield,
            dividendPerShare: metric.dividendPerShare,
            peRatio: metric.peRatio,
            pbRatio: metric.pbRatio,
          },
        }),
      ),
    );
  }

  async findLatestByMarketAndCode(market: Market, code: string) {
    return this.prisma.stockDailyMetric.findFirst({
      where: { market, code },
      orderBy: { date: 'desc' },
    });
  }

  /** Looks up the latest snapshot for a code without requiring the caller to know its market. */
  async findLatestByCode(code: string) {
    return this.prisma.stockDailyMetric.findFirst({
      where: { code },
      orderBy: { date: 'desc' },
    });
  }

  /** Close-price history over the trailing `days` calendar days, per stock, oldest first. */
  async findRecentCloseSeries(
    days: number,
  ): Promise<Map<string, { date: string; closePrice: number }[]>> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);

    const rows = await this.prisma.stockDailyMetric.findMany({
      where: { date: { gte: cutoff }, closePrice: { not: null } },
      orderBy: { date: 'asc' },
      select: { market: true, code: true, date: true, closePrice: true },
    });

    const byStock = new Map<string, { date: string; closePrice: number }[]>();
    for (const row of rows) {
      const key = `${row.market}-${row.code}`;
      const list = byStock.get(key) ?? [];
      list.push({
        date: row.date.toISOString().slice(0, 10),
        closePrice: Number(row.closePrice),
      });
      byStock.set(key, list);
    }
    return byStock;
  }
}
