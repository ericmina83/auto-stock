/**
 * Raw shape of the TWSE/TPEx monthly revenue open-data endpoints:
 *   https://openapi.twse.com.tw/v1/opendata/t187ap05_L (listed)
 *   https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O (OTC)
 * Both return the same Chinese field names, one row per company, latest month only.
 * Note: TWSE's feed has a known encoding quirk on at least one row (a mangled key), so
 * parsing must tolerate a missing/garbled `資料年月` rather than throwing.
 */
export interface MonthlyRevenueRecord {
  資料年月?: string; // ROC yyymm, e.g. "11505" = 2026-05
  公司代號: string;
  公司名稱: string;
  '營業收入-當月營收'?: string; // this month's revenue, NT$ thousands
  '營業收入-去年同月增減(%)'?: string; // single-month YoY growth
  '累計營業收入-前期比較增減(%)'?: string; // cumulative (YTD) YoY growth — less noisy
}
