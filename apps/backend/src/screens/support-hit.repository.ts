import { Injectable } from '@nestjs/common';
import { SupportAnalysis } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class SupportHitRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Persists the "at support" results for a run, keyed by date + stock. */
  async saveHits(analyses: SupportAnalysis[]): Promise<void> {
    const withSupport = analyses.filter((a) => a.nearestSupport !== null);
    if (withSupport.length === 0) return;
    await this.prisma.$transaction(
      withSupport.map((a) =>
        this.prisma.supportHit.upsert({
          where: {
            date_market_code: {
              date: new Date(a.date),
              market: a.market,
              code: a.code,
            },
          },
          create: {
            date: new Date(a.date),
            market: a.market,
            code: a.code,
            name: a.name,
            currentPrice: a.currentPrice,
            supportPrice: a.nearestSupport!.price,
            strength: a.nearestSupport!.strength,
            distancePct: a.nearestSupport!.distancePct,
          },
          update: {
            name: a.name,
            currentPrice: a.currentPrice,
            supportPrice: a.nearestSupport!.price,
            strength: a.nearestSupport!.strength,
            distancePct: a.nearestSupport!.distancePct,
          },
        }),
      ),
    );
  }

  async findByDate(date: string) {
    return this.prisma.supportHit.findMany({
      where: { date: new Date(date) },
      orderBy: { strength: 'desc' },
    });
  }

  async findLatestDate(): Promise<string | null> {
    const latest = await this.prisma.supportHit.findFirst({
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    return latest ? latest.date.toISOString().slice(0, 10) : null;
  }
}
