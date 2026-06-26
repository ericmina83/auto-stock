import { Injectable } from '@nestjs/common';
import { ScreenHitCandidate } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ScreensRepository {
  constructor(private readonly prisma: PrismaService) {}

  async saveHits(hits: ScreenHitCandidate[]): Promise<void> {
    if (hits.length === 0) return;
    await this.prisma.$transaction(
      hits.map((hit) =>
        this.prisma.screenHit.upsert({
          where: {
            date_screenKey_market_code: {
              date: new Date(hit.date),
              screenKey: hit.screenKey,
              market: hit.market,
              code: hit.code,
            },
          },
          create: {
            date: new Date(hit.date),
            screenKey: hit.screenKey,
            market: hit.market,
            code: hit.code,
            name: hit.name,
            metricValue: hit.metricValue,
          },
          update: {
            name: hit.name,
            metricValue: hit.metricValue,
          },
        }),
      ),
    );
  }

  async findByKeyAndDate(screenKey: string, date: string) {
    return this.prisma.screenHit.findMany({
      where: { screenKey, date: new Date(date) },
      orderBy: { metricValue: 'desc' },
    });
  }

  async findLatestDate(screenKey: string): Promise<string | null> {
    const latest = await this.prisma.screenHit.findFirst({
      where: { screenKey },
      orderBy: { date: 'desc' },
      select: { date: true },
    });
    return latest ? latest.date.toISOString().slice(0, 10) : null;
  }
}
