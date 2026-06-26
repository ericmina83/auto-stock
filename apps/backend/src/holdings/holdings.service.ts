import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { HoldingHistoryEntry, Market, Position } from '@auto-stock/shared';
import { MarketDataRepository } from '../market-data/market-data.repository';
import { CreateLotInput, HoldingsRepository } from './holdings.repository';

export interface AddLotDto {
  market: Market;
  code: string;
  shares: number;
  buyPrice: number;
  buyDate: string;
}

export interface SellPositionDto {
  market: Market;
  code: string;
  sellPrice: number;
  sellDate: string;
}

function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

// Prisma's generated Market type is a plain string union, not the shared enum.
function toSharedMarket(market: string): Market {
  return Market[market as keyof typeof Market];
}

@Injectable()
export class HoldingsService {
  constructor(
    private readonly holdingsRepository: HoldingsRepository,
    private readonly marketDataRepository: MarketDataRepository,
  ) {}

  async addLot(dto: AddLotDto) {
    if (!Object.values(Market).includes(dto.market)) {
      throw new BadRequestException(`Invalid market: ${dto.market}`);
    }
    if (!dto.code) {
      throw new BadRequestException('code is required');
    }
    if (!Number.isFinite(dto.shares) || dto.shares <= 0) {
      throw new BadRequestException('shares must be a positive number');
    }
    if (!Number.isFinite(dto.buyPrice) || dto.buyPrice <= 0) {
      throw new BadRequestException('buyPrice must be a positive number');
    }
    if (!dto.buyDate) {
      throw new BadRequestException('buyDate is required');
    }

    const latestMetric =
      await this.marketDataRepository.findLatestByMarketAndCode(
        dto.market,
        dto.code,
      );

    const input: CreateLotInput = {
      market: dto.market,
      code: dto.code,
      name: latestMetric?.name ?? dto.code,
      shares: dto.shares,
      buyPrice: dto.buyPrice,
      buyDate: dto.buyDate,
    };
    return this.holdingsRepository.createLot(input);
  }

  async getPositions(): Promise<Position[]> {
    const lots = await this.holdingsRepository.findActiveLots();

    const groups = new Map<string, typeof lots>();
    for (const lot of lots) {
      const key = `${lot.market}:${lot.code}`;
      const group = groups.get(key);
      if (group) {
        group.push(lot);
      } else {
        groups.set(key, [lot]);
      }
    }

    const positions: Position[] = [];
    for (const group of groups.values()) {
      const { market, code, name } = group[0];
      const totalShares = group.reduce((sum, lot) => sum + lot.shares, 0);
      const totalCost = group.reduce(
        (sum, lot) => sum + lot.shares * toNumber(lot.buyPrice),
        0,
      );
      const avgBuyPrice = totalCost / totalShares;

      const latestMetric =
        await this.marketDataRepository.findLatestByMarketAndCode(
          toSharedMarket(market),
          code,
        );
      const latestDividendPerShare =
        latestMetric?.dividendPerShare !== null &&
        latestMetric?.dividendPerShare !== undefined
          ? toNumber(latestMetric.dividendPerShare)
          : null;
      const costYieldPercent =
        latestDividendPerShare !== null
          ? Math.round((latestDividendPerShare / avgBuyPrice) * 100 * 100) / 100
          : null;

      positions.push({
        market: toSharedMarket(market),
        code,
        name,
        shares: totalShares,
        avgBuyPrice: Math.round(avgBuyPrice * 10000) / 10000,
        latestDividendPerShare,
        costYieldPercent,
      });
    }

    return positions;
  }

  async sellPosition(dto: SellPositionDto): Promise<void> {
    const activeLots = await this.holdingsRepository.findActiveLotsByPosition(
      dto.market,
      dto.code,
    );
    if (activeLots.length === 0) {
      throw new NotFoundException(
        `No active holding found for ${dto.market} ${dto.code}`,
      );
    }
    if (!Number.isFinite(dto.sellPrice) || dto.sellPrice <= 0) {
      throw new BadRequestException('sellPrice must be a positive number');
    }
    if (!dto.sellDate) {
      throw new BadRequestException('sellDate is required');
    }

    await this.holdingsRepository.markPositionSold(
      dto.market,
      dto.code,
      dto.sellPrice,
      dto.sellDate,
    );
  }

  async getHistory(): Promise<HoldingHistoryEntry[]> {
    const lots = await this.holdingsRepository.findSoldLots();

    const groups = new Map<string, typeof lots>();
    for (const lot of lots) {
      const key = `${lot.market}:${lot.code}:${lot.sellDate?.toISOString()}:${lot.sellPrice}`;
      const group = groups.get(key);
      if (group) {
        group.push(lot);
      } else {
        groups.set(key, [lot]);
      }
    }

    const history: HoldingHistoryEntry[] = [];
    for (const group of groups.values()) {
      const { market, code, name, sellPrice, sellDate } = group[0];
      const totalShares = group.reduce((sum, lot) => sum + lot.shares, 0);
      const totalCost = group.reduce(
        (sum, lot) => sum + lot.shares * toNumber(lot.buyPrice),
        0,
      );
      const avgBuyPrice = totalCost / totalShares;
      const sellPriceNum = toNumber(sellPrice);
      const realizedGain =
        Math.round((sellPriceNum - avgBuyPrice) * totalShares * 100) / 100;

      history.push({
        market: toSharedMarket(market),
        code,
        name,
        shares: totalShares,
        avgBuyPrice: Math.round(avgBuyPrice * 10000) / 10000,
        sellPrice: sellPriceNum,
        sellDate: sellDate?.toISOString().slice(0, 10) ?? '',
        realizedGain,
      });
    }

    return history;
  }
}
