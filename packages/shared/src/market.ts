export enum Market {
  TWSE = 'TWSE',
  TPEX = 'TPEX',
}

export interface StockMetric {
  date: string; // YYYY-MM-DD
  market: Market;
  code: string;
  name: string;
  closePrice: number | null;
  dividendYield: number | null;
  dividendPerShare: number | null;
  peRatio: number | null;
  pbRatio: number | null;
}
