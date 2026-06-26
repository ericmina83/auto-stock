/** TWSE t187ap45_L: 上市公司股利分派決議情形, retains every disclosed period within a fiscal year. */
export interface TwseDividendDecisionRecord {
  公司代號: string;
  公司名稱: string;
  股利年度: string; // ROC year
  '股利所屬年(季)度': string; // "年度" | "上半年" | "下半年" | "第N季"
  '董事會（擬議）股利分派日': string; // ROC date YYYMMDD
  '股東配發-盈餘分配之現金股利(元/股)': string;
}

/** TWSE TWT48U_ALL: 上市股票除權除息預告表, a rolling forward window of upcoming ex-dividend events. */
export interface TwseExDividendPrepostRecord {
  Date: string; // ROC date YYYMMDD
  Code: string;
  Name: string;
  Exdividend: string; // "息" | "權" | "權息"
  CashDividend: string;
}

/** TPEx tpex_exright_prepost: 上櫃股票除權除息預告表, equivalent rolling forward window. */
export interface TpexExDividendPrepostRecord {
  ExRrightsExDividendDate: string; // ROC date YYYMMDD
  SecuritiesCompanyCode: string;
  CompanyName: string;
  ExRrightsExDividend: string; // "除息" | "除權" | "除權息"
  CashDividend: string;
}
