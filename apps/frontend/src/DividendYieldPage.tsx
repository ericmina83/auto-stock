import { useEffect, useState } from 'react';
import MarketBadge from './MarketBadge';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const SCREEN_KEY = 'high-dividend-yield';

// Prisma serializes Decimal/Date fields to strings over JSON.
interface ScreenHitRow {
  market: string;
  code: string;
  name: string;
  metricValue: string;
}

interface LatestResponse {
  date: string | null;
  hits: ScreenHitRow[];
}

interface DividendPeriod {
  periodLabel: string;
  cashDividend: number | null;
  eventDate: string | null;
}

interface DividendProgress {
  market: string;
  code: string;
  name: string;
  fiscalYear: number;
  paidCount: number;
  expectedCount: number | null;
  periods: DividendPeriod[];
}

function DividendYieldPage() {
  const [data, setData] = useState<LatestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<DividendProgress[] | null>(null);

  useEffect(() => {
    fetch(`${API_BASE_URL}/screens/${SCREEN_KEY}/latest`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<LatestResponse>;
      })
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    fetch(`${API_BASE_URL}/dividends/progress`)
      .then((res) =>
        res.ok ? (res.json() as Promise<DividendProgress[]>) : [],
      )
      .then(setProgress)
      .catch(() => setProgress([]));
  }, []);

  const progressByCode = new Map(
    (progress ?? []).map((p) => [`${p.market}-${p.code}`, p]),
  );

  return (
    <section className="card">
      <div className="card-header">
        <h2>殖利率列表(≥5%)</h2>
        {data && data.hits.length > 0 && (
          <span className="card-subtext">
            資料日期 {data.date} · 共 {data.hits.length} 檔
          </span>
        )}
      </div>

      {error && <p className="error-banner">讀取失敗:{error}</p>}
      {!error && !data && <p className="empty-state">載入中...</p>}
      {data && data.hits.length === 0 && (
        <p className="empty-state">目前沒有符合條件的標的。</p>
      )}
      {data && data.hits.length > 0 && (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>代號</th>
                <th>名稱</th>
                <th>市場</th>
                <th>殖利率 (%)</th>
                <th>今年配息進度</th>
                <th>最近一次配息日</th>
              </tr>
            </thead>
            <tbody>
              {data.hits.map((hit) => {
                const hitProgress = progressByCode.get(
                  `${hit.market}-${hit.code}`,
                );
                const lastPeriod = hitProgress?.periods.at(-1);
                return (
                  <tr key={`${hit.market}-${hit.code}`}>
                    <td>{hit.code}</td>
                    <td>{hit.name}</td>
                    <td>
                      <MarketBadge market={hit.market} />
                    </td>
                    <td className="num">{hit.metricValue}</td>
                    <td className="num">
                      {!progress
                        ? '...'
                        : hitProgress
                          ? `${hitProgress.paidCount}/${hitProgress.expectedCount ?? '未知'}`
                          : '－'}
                    </td>
                    <td>{lastPeriod?.eventDate ?? '－'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default DividendYieldPage;
