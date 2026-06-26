import { Market } from './market';

export interface ScreenHitCandidate {
  screenKey: string;
  date: string; // YYYY-MM-DD
  market: Market;
  code: string;
  name: string;
  metricValue: number;
}
