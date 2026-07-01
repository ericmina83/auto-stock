import { useEffect, useState } from 'react';
import MarketBadge from './MarketBadge';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const MAX_ROWS_PER_SCREEN = 10;

// Prisma serializes Decimal/Date fields to strings over JSON.
interface ScreenHitRow {
  market: string;
  code: string;
  name: string;
  metricValue: string;
}

interface RecommendationGroup {
  key: string;
  label: string;
  metricLabel: string;
  date: string | null;
  hits: ScreenHitRow[];
}

function RecommendationsPanel() {
  const [groups, setGroups] = useState<RecommendationGroup[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_BASE_URL}/screens/recommendations`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<RecommendationGroup[]>;
      })
      .then(setGroups)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return (
      <section className="card">
        <p className="error-banner">讀取失敗:{error}</p>
      </section>
    );
  }

  if (!groups) {
    return (
      <section className="card">
        <p className="empty-state">載入中...</p>
      </section>
    );
  }

  return (
    <>
      {groups.map((group) => (
        <section className="card" key={group.key}>
          <div className="card-header">
            <h2>{group.label}</h2>
            {group.hits.length > 0 && (
              <span className="card-subtext">
                資料日期 {group.date} · 共 {group.hits.length} 檔
              </span>
            )}
          </div>

          {group.hits.length === 0 && (
            <p className="empty-state">目前沒有符合條件的標的。</p>
          )}
          {group.hits.length > 0 && (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>代號</th>
                    <th>名稱</th>
                    <th>市場</th>
                    <th>{group.metricLabel}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.hits.slice(0, MAX_ROWS_PER_SCREEN).map((hit) => (
                    <tr key={`${hit.market}-${hit.code}`}>
                      <td>{hit.code}</td>
                      <td>{hit.name}</td>
                      <td>
                        <MarketBadge market={hit.market} />
                      </td>
                      <td className="num">{hit.metricValue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </>
  );
}

export default RecommendationsPanel;
