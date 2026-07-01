import { Market } from './market';

export interface ScreenHitCandidate {
  screenKey: string;
  date: string; // YYYY-MM-DD
  market: Market;
  code: string;
  name: string;
  metricValue: number;
}

export interface StockTag {
  key: string;
  label: string;
  metricValue: number;
  date: string; // YYYY-MM-DD
}

export interface StockTagSummary {
  market: Market;
  code: string;
  name: string;
  tags: StockTag[];
}
