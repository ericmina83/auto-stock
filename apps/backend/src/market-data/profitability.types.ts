/**
 * Raw shape of the TWSE/TPEx quarterly income-statement summary endpoints:
 *   https://openapi.twse.com.tw/v1/opendata/t187ap14_L (listed)
 *   https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap14_O (OTC)
 * Both return the latest disclosed quarter only, one row per company, with the same
 * underlying figures (raw NT$ amounts) even though field-name casing differs.
 */
export interface TwseIncomeStatementRecord {
  產業別?: string;
  公司代號: string;
  公司名稱: string;
  '基本每股盈餘(元)'?: string;
  營業收入?: string;
  營業利益?: string;
  營業外收入及支出?: string;
  稅後淨利?: string;
}

export interface TpexIncomeStatementRecord {
  產業別?: string;
  SecuritiesCompanyCode: string;
  CompanyName: string;
  基本每股盈餘?: string;
  營業收入?: string;
  營業利益?: string;
  營業外收入及支出?: string;
  稅後淨利?: string;
}
