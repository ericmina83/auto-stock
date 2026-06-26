import { Market } from './market';

export enum HoldingStatus {
  ACTIVE = 'ACTIVE',
  SOLD = 'SOLD',
}

export interface Position {
  market: Market;
  code: string;
  name: string;
  shares: number;
  avgBuyPrice: number;
  latestDividendPerShare: number | null;
  costYieldPercent: number | null;
}

export interface HoldingHistoryEntry {
  market: Market;
  code: string;
  name: string;
  shares: number;
  avgBuyPrice: number;
  sellPrice: number;
  sellDate: string;
  realizedGain: number;
}
