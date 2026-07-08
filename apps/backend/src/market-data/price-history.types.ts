/**
 * Raw shape of the TWSE STOCK_DAY endpoint:
 *   https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=YYYYMMDD&stockNo=2330
 * It returns one calendar month of daily rows. `data` columns are, in order:
 *   [ 日期(ROC), 成交股數, 成交金額, 開盤價, 最高價, 最低價, 收盤價, 漲跌價差, 成交筆數 ]
 * with thousands separators in the numbers and a ROC date like "115/06/24".
 */
export interface TwseStockDayResponse {
  stat: string; // "OK" when data is present
  date?: string;
  title?: string;
  fields?: string[];
  data?: string[][];
}

/**
 * Raw shape of the TPEx per-stock daily endpoint:
 *   https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock?code=6488&date=YYYY/MM/DD&response=json
 * Also one month per request. `tables[0].data` columns are, in order:
 *   [ 日期(ROC), 成交仟股, 成交仟元, 開盤, 最高, 最低, 收盤, 漲跌, 成交筆數 ]
 * Note volume/amount are in *thousands* here, unlike TWSE which reports raw shares.
 */
export interface TpexTradingStockResponse {
  tables?: { data?: string[][] }[];
}
