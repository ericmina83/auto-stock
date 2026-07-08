import { Market } from './market';

/** One day of OHLCV data for a single stock. */
export interface DailyOhlcv {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number; // traded shares
}

/** Which technique contributed a price to a support level. */
export type SupportMethod = 'pivot' | 'ma' | 'volume';

/** A single support price, scored by how many independent methods agree on it. */
export interface SupportLevel {
  price: number;
  /** 0-100, relative to the strongest level found for this stock. */
  strength: number;
  /** Distinct methods that pointed at this level (confluence). */
  methods: SupportMethod[];
  /** How far the current price sits above this level, in percent. */
  distancePct: number;
}

/** Full support picture for one stock at a point in time. */
export interface SupportAnalysis {
  market: Market;
  code: string;
  name: string;
  date: string; // YYYY-MM-DD of the latest bar analysed
  currentPrice: number;
  /** Support levels at or below the current price, nearest (highest) first. */
  levels: SupportLevel[];
  /** The closest support below the current price, or null if none found. */
  nearestSupport: SupportLevel | null;
  /** True when the current price is sitting right on top of the nearest support. */
  atSupport: boolean;
}

/** Support analysis plus the raw bars it was computed from, for charting one stock. */
export interface SupportDetail extends SupportAnalysis {
  bars: DailyOhlcv[];
}
