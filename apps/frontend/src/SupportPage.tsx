import { useEffect, useState } from 'react';
import MarketBadge from './MarketBadge';
import SupportDetailPanel from './SupportDetailPanel';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

// Prisma serializes Decimal/Date fields to strings over JSON.
interface SupportHitRow {
  date: string;
  market: string;
  code: string;
  name: string;
  currentPrice: string;
  supportPrice: string;
  strength: number;
  distancePct: string;
}

interface LatestResponse {
  date: string | null;
  hits: SupportHitRow[];
}

/** Closer to support = greener; it's the signal that the stock is testing a floor. */
function distanceClass(distancePct: number): string {
  if (distancePct <= 1.5) return 'gain-positive';
  if (distancePct <= 3) return 'card-subtext';
  return '';
}

function SupportPage() {
  const [data, setData] = useState<LatestResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<{ market: string; code: string } | null>(
    null,
  );
  const [lookupCode, setLookupCode] = useState('');
  const [lookupMarket, setLookupMarket] = useState('TWSE');

  useEffect(() => {
    fetch(`${API_BASE_URL}/support/latest`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<LatestResponse>;
      })
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  const submitLookup = (event: React.FormEvent) => {
    event.preventDefault();
    const code = lookupCode.trim();
    if (code) setSelected({ market: lookupMarket, code });
  };

  return (
    <>
      <section className="card">
        <div className="card-header">
          <h2>支撐選股</h2>
          {data && data.hits.length > 0 && (
            <span className="card-subtext">
              資料日期 {data.date} · 共 {data.hits.length} 檔正踩在支撐上
            </span>
          )}
        </div>

        <form className="form-grid" onSubmit={submitLookup}>
          <label className="field">
            市場
            <select
              value={lookupMarket}
              onChange={(e) => setLookupMarket(e.target.value)}
            >
              <option value="TWSE">TWSE</option>
              <option value="TPEX">TPEX</option>
            </select>
          </label>
          <label className="field">
            股票代號
            <input
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value)}
              placeholder="例如 2330"
            />
          </label>
          <button type="submit" className="btn btn-primary btn-sm">
            查看支撐圖
          </button>
        </form>

        {error && <p className="error-banner">讀取失敗:{error}</p>}
        {!error && !data && <p className="empty-state">載入中...</p>}
        {data && data.hits.length === 0 && (
          <p className="empty-state">
            尚無排程結果,可用上方查詢單一股票的支撐分析。
          </p>
        )}
        {data && data.hits.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>代號</th>
                  <th>名稱</th>
                  <th>市場</th>
                  <th>現價</th>
                  <th>最近支撐</th>
                  <th>距支撐 (%)</th>
                  <th>強度</th>
                </tr>
              </thead>
              <tbody>
                {data.hits.map((hit) => {
                  const isActive =
                    selected?.market === hit.market &&
                    selected?.code === hit.code;
                  return (
                    <tr
                      key={`${hit.market}-${hit.code}`}
                      onClick={() =>
                        setSelected({ market: hit.market, code: hit.code })
                      }
                      style={{
                        cursor: 'pointer',
                        background: isActive ? '#eef2ff' : undefined,
                      }}
                    >
                      <td>{hit.code}</td>
                      <td>{hit.name}</td>
                      <td>
                        <MarketBadge market={hit.market} />
                      </td>
                      <td className="num">{hit.currentPrice}</td>
                      <td className="num">{hit.supportPrice}</td>
                      <td className={`num ${distanceClass(Number(hit.distancePct))}`}>
                        {hit.distancePct}
                      </td>
                      <td>
                        <StrengthBar strength={hit.strength} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <SupportDetailPanel market={selected.market} code={selected.code} />
      )}
    </>
  );
}

/** Small inline strength meter, 0–100. */
function StrengthBar({ strength }: { strength: number }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span
        style={{
          display: 'inline-block',
          width: 60,
          height: 8,
          borderRadius: 4,
          background: '#e2e8f0',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            display: 'block',
            width: `${strength}%`,
            height: '100%',
            background: '#4f46e5',
          }}
        />
      </span>
      <span className="num">{strength}</span>
    </span>
  );
}

export default SupportPage;
