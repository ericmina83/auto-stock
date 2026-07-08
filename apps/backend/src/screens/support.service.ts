import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupportAnalysis, SupportDetail } from '@auto-stock/shared';
import { MarketDataService } from '../market-data/market-data.service';
import { PriceHistoryService } from '../market-data/price-history.service';
import { RevenueService } from '../market-data/revenue.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  DEFAULT_QUALITY_OPTIONS,
  QualityOptions,
  isQualityFundamental,
} from './fundamental-quality';
import { SupportHitRepository } from './support-hit.repository';
import { analyzeSupport } from './support';

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly marketData: MarketDataService,
    private readonly priceHistory: PriceHistoryService,
    private readonly revenueService: RevenueService,
    private readonly supportHits: SupportHitRepository,
    private readonly notifications: NotificationsService,
  ) {}

  private qualityOptions(): QualityOptions {
    return {
      minDividendYield: this.config.get<number>(
        'QUALITY_MIN_DIVIDEND_YIELD',
        DEFAULT_QUALITY_OPTIONS.minDividendYield,
      ),
      maxPeRatio: this.config.get<number>(
        'QUALITY_MAX_PE_RATIO',
        DEFAULT_QUALITY_OPTIONS.maxPeRatio,
      ),
      maxPbRatio: this.config.get<number>(
        'QUALITY_MAX_PB_RATIO',
        DEFAULT_QUALITY_OPTIONS.maxPbRatio,
      ),
      minRevenueGrowthPct: this.config.get<number>(
        'QUALITY_MIN_REVENUE_GROWTH_PCT',
        DEFAULT_QUALITY_OPTIONS.minRevenueGrowthPct,
      ),
    };
  }

  /**
   * Screens for quality stocks that are currently sitting on technical support.
   *
   * 1. Pull the latest daily snapshot and keep only fundamentally-sound stocks.
   * 2. Fetch OHLCV history for each survivor and run the multi-method detector.
   * 3. Keep the ones trading at/near their nearest support, strongest first.
   *
   * `months` controls how much history to analyse; `limit` caps how many stocks we
   * fetch history for, since each one costs several public-endpoint requests.
   */
  async findStocksAtSupport(
    months = 8,
    limit = 30,
  ): Promise<SupportAnalysis[]> {
    const [metrics, revenues] = await Promise.all([
      this.marketData.fetchAll(),
      this.revenueService.fetchAll(),
    ]);
    const quality = this.qualityOptions();
    const revenueByKey = new Map(
      revenues.map((r) => [`${r.market}-${r.code}`, r]),
    );

    const candidates = metrics
      .filter((metric) => {
        const revenue = revenueByKey.get(`${metric.market}-${metric.code}`);
        return isQualityFundamental(
          metric,
          revenue?.cumulativeYoyGrowthPct ?? null,
          quality,
        );
      })
      // strongest fundamentals first, so `limit` keeps the best names.
      .sort((a, b) => (b.dividendYield ?? 0) - (a.dividendYield ?? 0))
      .slice(0, limit);

    this.logger.log(
      `${candidates.length} quality candidates to analyse for support`,
    );

    const results: SupportAnalysis[] = [];
    for (const metric of candidates) {
      const bars = await this.priceHistory.fetchHistory(
        metric.market,
        metric.code,
        months,
      );
      const analysis = analyzeSupport(bars);
      if (!analysis || !analysis.atSupport) continue;

      results.push({
        market: metric.market,
        code: metric.code,
        name: metric.name,
        date: analysis.date,
        currentPrice: analysis.currentPrice,
        levels: analysis.levels,
        nearestSupport: analysis.nearestSupport,
        atSupport: analysis.atSupport,
      });
    }

    // rank by how strong the support they're sitting on is.
    results.sort(
      (a, b) =>
        (b.nearestSupport?.strength ?? 0) - (a.nearestSupport?.strength ?? 0),
    );
    this.logger.log(`${results.length} quality stocks are at support`);
    return results;
  }

  /**
   * The scheduled entry point: run the screen, persist the hits, and push a
   * notification. Returns the results for logging/inspection.
   */
  async runDailyScreen(months = 8, limit = 30): Promise<SupportAnalysis[]> {
    const results = await this.findStocksAtSupport(months, limit);
    await this.supportHits.saveHits(results);
    await this.notifications.notifySupport(results);
    return results;
  }

  /** Latest persisted "at support" results, for the API/history views. */
  async getLatest() {
    const latestDate = await this.supportHits.findLatestDate();
    if (!latestDate) return { date: null, hits: [] };
    const hits = await this.supportHits.findByDate(latestDate);
    return { date: latestDate, hits };
  }

  async getHistory(date: string) {
    const hits = await this.supportHits.findByDate(date);
    return { date, hits };
  }

  /**
   * Full support analysis for a single stock (regardless of fundamentals), plus the
   * raw bars so the frontend can chart candlesticks with support lines overlaid.
   */
  async analyzeOne(
    market: SupportAnalysis['market'],
    code: string,
    months = 8,
  ): Promise<SupportDetail | null> {
    const bars = await this.priceHistory.fetchHistory(market, code, months);
    const analysis = analyzeSupport(bars);
    if (!analysis) return null;

    const latest = await this.marketData
      .fetchAll()
      .then((all) => all.find((m) => m.market === market && m.code === code));

    return {
      market,
      code,
      name: latest?.name ?? code,
      date: analysis.date,
      currentPrice: analysis.currentPrice,
      levels: analysis.levels,
      nearestSupport: analysis.nearestSupport,
      atSupport: analysis.atSupport,
      bars,
    };
  }
}
