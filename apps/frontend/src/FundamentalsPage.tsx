import { useState } from 'react';
import type { FormEvent } from 'react';
import MarketBadge from './MarketBadge';
import SupportDetailPanel from './SupportDetailPanel';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

// Prisma serializes Decimal/Date fields to strings over JSON.
interface FundamentalsSnapshot {
  date: string;
  market: string;
  code: string;
  name: string;
  closePrice: string | null;
  dividendYield: string | null;
  dividendPerShare: string | null;
  peRatio: string | null;
  pbRatio: string | null;
}

function FundamentalsPage() {
  const [code, setCode] = useState('');
  const [data, setData] = useState<FundamentalsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = code.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    setData(null);
    fetch(`${API_BASE_URL}/market-data/${trimmed}/latest`)
      .then((res) => {
        if (!res.ok)
          throw new Error(
            res.status === 404 ? '查無此代號' : `HTTP ${res.status}`,
          );
        return res.json() as Promise<FundamentalsSnapshot>;
      })
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  return (
    <>
    <section className="card">
      <div className="card-header">
        <h2>查詢基本面</h2>
      </div>

      <form onSubmit={handleSubmit} className="form-grid">
        <div className="field">
          <label htmlFor="fundamentals-code">股票代號</label>
          <input
            id="fundamentals-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="例如 2330"
          />
        </div>
        <button type="submit" className="btn btn-primary">
          查詢
        </button>
      </form>

      {loading && <p className="empty-state">查詢中...</p>}
      {error && <p className="error-banner">{error}</p>}

      {data && (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>代號</th>
                <th>名稱</th>
                <th>市場</th>
                <th>收盤價</th>
                <th>殖利率 (%)</th>
                <th>每股股息</th>
                <th>PE</th>
                <th>PB</th>
                <th>資料日期</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{data.code}</td>
                <td>{data.name}</td>
                <td>
                  <MarketBadge market={data.market} />
                </td>
                <td className="num">{data.closePrice ?? '－'}</td>
                <td className="num">{data.dividendYield ?? '－'}</td>
                <td className="num">{data.dividendPerShare ?? '－'}</td>
                <td className="num">{data.peRatio ?? '－'}</td>
                <td className="num">{data.pbRatio ?? '－'}</td>
                <td>{data.date.slice(0, 10)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>

    {data && <SupportDetailPanel market={data.market} code={data.code} />}
    </>
  );
}

export default FundamentalsPage;
