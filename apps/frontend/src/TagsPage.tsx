import { useEffect, useState } from 'react';
import MarketBadge from './MarketBadge';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

interface StockTag {
  key: string;
  label: string;
  metricValue: number;
  date: string;
}

interface StockTagSummary {
  market: string;
  code: string;
  name: string;
  tags: StockTag[];
}

function TagsPage() {
  const [stocks, setStocks] = useState<StockTagSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());

  useEffect(() => {
    fetch(`${API_BASE_URL}/screens/tags/latest`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<StockTagSummary[]>;
      })
      .then((data) =>
        setStocks([...data].sort((a, b) => b.tags.length - a.tags.length)),
      )
      .catch((err) => setError(err.message));
  }, []);

  const availableTags = new Map<string, string>();
  for (const stock of stocks ?? []) {
    for (const tag of stock.tags) {
      availableTags.set(tag.key, tag.label);
    }
  }

  const toggleTag = (key: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const filteredStocks =
    selectedTags.size === 0
      ? stocks
      : (stocks ?? []).filter((stock) =>
          stock.tags.some((tag) => selectedTags.has(tag.key)),
        );

  return (
    <section className="card">
      <div className="card-header">
        <h2>個股標籤</h2>
        {filteredStocks && filteredStocks.length > 0 && (
          <span className="card-subtext">共 {filteredStocks.length} 檔</span>
        )}
      </div>

      {availableTags.size > 0 && (
        <div className="tag-filter">
          {Array.from(availableTags, ([key, label]) => (
            <label key={key} className="tag-filter-option">
              <input
                type="checkbox"
                checked={selectedTags.has(key)}
                onChange={() => toggleTag(key)}
              />
              {label}
            </label>
          ))}
        </div>
      )}

      {error && <p className="error-banner">讀取失敗:{error}</p>}
      {!error && !stocks && <p className="empty-state">載入中...</p>}
      {filteredStocks && filteredStocks.length === 0 && (
        <p className="empty-state">目前沒有符合條件的標的。</p>
      )}
      {filteredStocks && filteredStocks.length > 0 && (
        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>代號</th>
                <th>名稱</th>
                <th>市場</th>
                <th>標籤</th>
              </tr>
            </thead>
            <tbody>
              {filteredStocks.map((stock) => (
                <tr key={`${stock.market}-${stock.code}`}>
                  <td>{stock.code}</td>
                  <td>{stock.name}</td>
                  <td>
                    <MarketBadge market={stock.market} />
                  </td>
                  <td>
                    <div className="tag-list">
                      {stock.tags.map((tag) => (
                        <span key={tag.key} className="badge badge-tag">
                          {tag.label}
                        </span>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default TagsPage;
