import { Injectable } from '@nestjs/common';
import { HoldingStatus, Market } from '@auto-stock/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface CreateLotInput {
  market: Market;
  code: string;
  name: string;
  shares: number;
  buyPrice: number;
  buyDate: string;
}

@Injectable()
export class HoldingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  createLot(data: CreateLotInput) {
    return this.prisma.holdingLot.create({
      data: {
        market: data.market,
        code: data.code,
        name: data.name,
        shares: data.shares,
        buyPrice: data.buyPrice,
        buyDate: new Date(data.buyDate),
        status: HoldingStatus.ACTIVE,
      },
    });
  }

  findActiveLots() {
    return this.prisma.holdingLot.findMany({
      where: { status: HoldingStatus.ACTIVE },
      orderBy: [{ market: 'asc' }, { code: 'asc' }],
    });
  }

  findActiveLotsByPosition(market: Market, code: string) {
    return this.prisma.holdingLot.findMany({
      where: { market, code, status: HoldingStatus.ACTIVE },
    });
  }

  async markPositionSold(
    market: Market,
    code: string,
    sellPrice: number,
    sellDate: string,
  ) {
    return this.prisma.holdingLot.updateMany({
      where: { market, code, status: HoldingStatus.ACTIVE },
      data: {
        status: HoldingStatus.SOLD,
        sellPrice,
        sellDate: new Date(sellDate),
      },
    });
  }

  findSoldLots() {
    return this.prisma.holdingLot.findMany({
      where: { status: HoldingStatus.SOLD },
      orderBy: { sellDate: 'desc' },
    });
  }
}
