import { Injectable } from '@nestjs/common';
import { DividendProgress, Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';
import { DividendEventRecord } from './dividends.service';

/** Number of payouts expected per year, inferred from how a period is labeled. */
function expectedCountForLabel(periodLabel: string): number | null {
  if (periodLabel === '年度') return 1;
  if (periodLabel === '上半年' || periodLabel === '下半年') return 2;
  if (/^第[1-4]季$/.test(periodLabel)) return 4;
  return null;
}

@Injectable()
export class DividendsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async upsertMany(events: DividendEventRecord[]): Promise<void> {
    if (events.length === 0) return;
    await this.prisma.$transaction(
      events.map((event) =>
        this.prisma.dividendEvent.upsert({
          where: {
            market_code_fiscalYear_periodLabel: {
              market: event.market,
              code: event.code,
              fiscalYear: event.fiscalYear,
              periodLabel: event.periodLabel,
            },
          },
          create: {
            market: event.market,
            code: event.code,
            name: event.name,
            fiscalYear: event.fiscalYear,
            periodLabel: event.periodLabel,
            cashDividend: event.cashDividend,
            eventDate: event.eventDate ? new Date(event.eventDate) : null,
            source: event.source,
          },
          update: {
            name: event.name,
            cashDividend: event.cashDividend,
            eventDate: event.eventDate ? new Date(event.eventDate) : null,
            source: event.source,
          },
        }),
      ),
    );
  }

  /** Sum of disclosed cash dividends per fiscal year for every stock, oldest year first. */
  async findYearlyTotals(): Promise<
    Map<string, { fiscalYear: number; total: number }[]>
  > {
    const grouped = await this.prisma.dividendEvent.groupBy({
      by: ['market', 'code', 'fiscalYear'],
      _sum: { cashDividend: true },
    });

    const byStock = new Map<string, { fiscalYear: number; total: number }[]>();
    for (const row of grouped) {
      const key = `${row.market}-${row.code}`;
      const list = byStock.get(key) ?? [];
      list.push({
        fiscalYear: row.fiscalYear,
        total: row._sum.cashDividend ? Number(row._sum.cashDividend) : 0,
      });
      byStock.set(key, list);
    }
    for (const list of byStock.values()) {
      list.sort((a, b) => a.fiscalYear - b.fiscalYear);
    }
    return byStock;
  }

  async findProgress(fiscalYear: number): Promise<DividendProgress[]> {
    const events = await this.prisma.dividendEvent.findMany({
      where: { fiscalYear },
      orderBy: [{ code: 'asc' }, { eventDate: 'asc' }],
    });

    const byStock = new Map<string, DividendProgress>();
    for (const event of events) {
      const key = `${event.market}-${event.code}`;
      const existing = byStock.get(key);
      const period = {
        periodLabel: event.periodLabel,
        cashDividend: event.cashDividend ? Number(event.cashDividend) : null,
        eventDate: event.eventDate
          ? event.eventDate.toISOString().slice(0, 10)
          : null,
      };
      if (existing) {
        existing.periods.push(period);
      } else {
        byStock.set(key, {
          market: event.market as Market,
          code: event.code,
          name: event.name,
          fiscalYear,
          paidCount: 0,
          expectedCount: null,
          periods: [period],
        });
      }
    }

    return Array.from(byStock.values()).map((progress) => {
      const expectedCounts = progress.periods
        .map((period) => expectedCountForLabel(period.periodLabel))
        .filter((count): count is number => count !== null);
      return {
        ...progress,
        paidCount: progress.periods.length,
        expectedCount: expectedCounts.length
          ? Math.max(...expectedCounts)
          : null,
      };
    });
  }
}
