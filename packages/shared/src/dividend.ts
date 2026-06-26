import { Market } from './market';

export interface DividendPeriod {
  periodLabel: string; // e.g. "年度" | "上半年" | "下半年" | "第1季".."第4季"
  cashDividend: number | null;
  eventDate: string | null; // YYYY-MM-DD
}

export interface DividendProgress {
  market: Market;
  code: string;
  name: string;
  fiscalYear: number;
  paidCount: number;
  expectedCount: number | null; // null when frequency can't be inferred yet
  periods: DividendPeriod[];
}
