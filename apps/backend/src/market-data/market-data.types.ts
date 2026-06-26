export interface TwseBwibbuRecord {
  Date: string;
  Code: string;
  Name: string;
  ClosePrice: string;
  DividendYield: string;
  PEratio: string;
  PBratio: string;
}

export interface TpexPeRatioRecord {
  Date: string;
  SecuritiesCompanyCode: string;
  CompanyName: string;
  ClosePrice?: string;
  PriceEarningRatio: string;
  DividendPerShare: string;
  YieldRatio: string;
  PriceBookRatio: string;
}
