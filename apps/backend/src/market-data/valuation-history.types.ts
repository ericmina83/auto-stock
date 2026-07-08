/**
 * Raw shape of the TWSE per-stock monthly PE/yield/PB endpoint:
 *   https://www.twse.com.tw/exchangeReport/BWIBBU?response=json&date=YYYYMMDD&stockNo=2330
 * One calendar month per request (same pattern as STOCK_DAY). `data` columns, per the
 * `fields` array, are: [日期, 殖利率(%), 股利年度, 本益比, 股價淨值比, 財報年/季], with
 * the date formatted as "115年06月01日" (CJK, not slash-separated like STOCK_DAY).
 */
export interface TwseBwibbuHistoryResponse {
  stat: string;
  fields?: string[];
  data?: string[][];
}

/**
 * Raw shape of the TPEx per-stock monthly PE/yield/PB endpoint:
 *   https://www.tpex.org.tw/www/zh-tw/afterTrading/peQryStock?code=6488&date=YYYY/MM/01&response=json
 * `tables[0].data` columns are [日期, 本益比, 殖利率(%), 股利年度, 股價淨值比, 財報年季] —
 * note the PE/yield column order is swapped relative to TWSE's response.
 */
export interface TpexPeHistoryResponse {
  tables?: { data?: (string | number)[][] }[];
}
