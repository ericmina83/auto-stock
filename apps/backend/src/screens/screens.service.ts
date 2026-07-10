import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  Market,
  ScreenHitCandidate,
  StockTagSummary,
} from '@auto-stock/shared';
import { MarketDataRepository } from '../market-data/market-data.repository';
import { MarketDataService } from '../market-data/market-data.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SCREEN_STRATEGIES } from './screens.constants';
import { ScreenStrategy } from './screen-strategy.interface';
import { ScreensRepository } from './screens.repository';

@Injectable()
export class ScreensService {
  private readonly logger = new Logger(ScreensService.name);

  constructor(
    private readonly marketDataService: MarketDataService,
    private readonly marketDataRepository: MarketDataRepository,
    private readonly screensRepository: ScreensRepository,
    private readonly notifications: NotificationsService,
    @Inject(SCREEN_STRATEGIES) private readonly strategies: ScreenStrategy[],
  ) {}

  private getStrategy(key: string): ScreenStrategy {
    const strategy = this.strategies.find((s) => s.key === key);
    if (!strategy) {
      throw new NotFoundException(`Unknown screen: ${key}`);
    }
    return strategy;
  }

  /** Fetches fresh market data, runs every registered screen, persists and notifies. */
  async runAll(): Promise<Record<string, ScreenHitCandidate[]>> {
    const metrics = await this.marketDataService.fetchAll();
    await this.marketDataRepository.upsertMany(metrics);

    const results: Record<string, ScreenHitCandidate[]> = {};
    for (const strategy of this.strategies) {
      const hits = await strategy.run(metrics);
      await this.screensRepository.saveHits(hits);
      results[strategy.key] = hits;
      this.logger.log(`Screen "${strategy.key}" matched ${hits.length} stocks`);
      await this.notifications.notify(strategy.key, hits);
    }
    return results;
  }

  /** Runs a single screen on demand, e.g. for manual API testing. */
  async runOne(key: string): Promise<ScreenHitCandidate[]> {
    const strategy = this.getStrategy(key);
    const metrics = await this.marketDataService.fetchAll();
    await this.marketDataRepository.upsertMany(metrics);
    const hits = await strategy.run(metrics);
    await this.screensRepository.saveHits(hits);
    await this.notifications.notify(strategy.key, hits);
    return hits;
  }

  async getLatest(key: string) {
    this.getStrategy(key);
    const latestDate = await this.screensRepository.findLatestDate(key);
    if (!latestDate) return { date: null, hits: [] };
    const hits = await this.screensRepository.findByKeyAndDate(key, latestDate);
    return { date: latestDate, hits };
  }

  async getHistory(key: string, date: string) {
    this.getStrategy(key);
    const hits = await this.screensRepository.findByKeyAndDate(key, date);
    return { date, hits };
  }

  /** Aggregates each strategy's latest hits into a per-stock list of matched tags. */
  async getLatestTags(): Promise<StockTagSummary[]> {
    const stocks = new Map<string, StockTagSummary>();

    for (const strategy of this.strategies) {
      const latestDate = await this.screensRepository.findLatestDate(
        strategy.key,
      );
      if (!latestDate) continue;
      const hits = await this.screensRepository.findByKeyAndDate(
        strategy.key,
        latestDate,
      );

      for (const hit of hits) {
        const mapKey = `${hit.market}-${hit.code}`;
        const entry: StockTagSummary = stocks.get(mapKey) ?? {
          market: hit.market as unknown as Market,
          code: hit.code,
          name: hit.name,
          tags: [],
        };
        entry.tags.push({
          key: strategy.key,
          label: strategy.label,
          metricValue: Number(hit.metricValue),
          date: latestDate,
        });
        stocks.set(mapKey, entry);
      }
    }

    return Array.from(stocks.values());
  }

  /** Latest hits for every registered strategy, for the dashboard's recommendations panel. */
  async getAllLatest() {
    return Promise.all(
      this.strategies.map(async (strategy) => {
        const { date, hits } = await this.getLatest(strategy.key);
        return {
          key: strategy.key,
          label: strategy.label,
          metricLabel: strategy.metricLabel,
          date,
          hits,
        };
      }),
    );
  }
}
