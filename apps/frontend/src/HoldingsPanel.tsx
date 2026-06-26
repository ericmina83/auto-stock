import { useEffect, useState } from 'react';
import { Market } from '@auto-stock/shared';
import type { HoldingHistoryEntry, Position } from '@auto-stock/shared';
import MarketBadge from './MarketBadge';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

interface AddLotForm {
  market: Market;
  code: string;
  shares: string;
  buyPrice: string;
  buyDate: string;
}

const emptyAddForm: AddLotForm = {
  market: Market.TWSE,
  code: '',
  shares: '',
  buyPrice: '',
  buyDate: '',
};

interface SellForm {
  market: Market;
  code: string;
  sellPrice: string;
  sellDate: string;
}

function HoldingsPanel() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [history, setHistory] = useState<HoldingHistoryEntry[]>([]);
  const [addForm, setAddForm] = useState<AddLotForm>(emptyAddForm);
  const [sellForm, setSellForm] = useState<SellForm | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPositions = () =>
    fetch(`${API_BASE_URL}/holdings`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Position[]>;
      })
      .then(setPositions)
      .catch((err) => setError(err.message));

  const loadHistory = () =>
    fetch(`${API_BASE_URL}/holdings/history`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<HoldingHistoryEntry[]>;
      })
      .then(setHistory)
      .catch((err) => setError(err.message));

  useEffect(() => {
    loadPositions();
    loadHistory();
  }, []);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/holdings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          market: addForm.market,
          code: addForm.code,
          shares: Number(addForm.shares),
          buyPrice: Number(addForm.buyPrice),
          buyDate: addForm.buyDate,
        }),
      });
      if (!res.ok)
        throw new Error((await res.json()).message ?? `HTTP ${res.status}`);
      setAddForm(emptyAddForm);
      await loadPositions();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSellSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellForm) return;
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/holdings/sell`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          market: sellForm.market,
          code: sellForm.code,
          sellPrice: Number(sellForm.sellPrice),
          sellDate: sellForm.sellDate,
        }),
      });
      if (!res.ok)
        throw new Error((await res.json()).message ?? `HTTP ${res.status}`);
      setSellForm(null);
      await Promise.all([loadPositions(), loadHistory()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="card">
      <div className="card-header">
        <h2>庫存管理</h2>
      </div>

      {error && <p className="error-banner">{error}</p>}

      <div className="subsection">
        <h3>新增買入</h3>
        <form onSubmit={handleAddSubmit} className="form-grid">
          <div className="field">
            <label>市場</label>
            <select
              value={addForm.market}
              onChange={(e) =>
                setAddForm({ ...addForm, market: e.target.value as Market })
              }
            >
              <option value={Market.TWSE}>TWSE</option>
              <option value={Market.TPEX}>TPEX</option>
            </select>
          </div>
          <div className="field">
            <label>股票代號</label>
            <input
              value={addForm.code}
              onChange={(e) => setAddForm({ ...addForm, code: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label>股數</label>
            <input
              type="number"
              value={addForm.shares}
              onChange={(e) =>
                setAddForm({ ...addForm, shares: e.target.value })
              }
              required
            />
          </div>
          <div className="field">
            <label>買入價</label>
            <input
              type="number"
              step="0.01"
              value={addForm.buyPrice}
              onChange={(e) =>
                setAddForm({ ...addForm, buyPrice: e.target.value })
              }
              required
            />
          </div>
          <div className="field">
            <label>買入日期</label>
            <input
              type="date"
              value={addForm.buyDate}
              onChange={(e) =>
                setAddForm({ ...addForm, buyDate: e.target.value })
              }
              required
            />
          </div>
          <button type="submit" className="btn btn-primary">
            新增
          </button>
        </form>
      </div>

      {sellForm && (
        <div className="sell-panel">
          <h3>
            賣出 <MarketBadge market={sellForm.market} /> {sellForm.code}
          </h3>
          <form onSubmit={handleSellSubmit} className="form-grid">
            <div className="field">
              <label>賣出價</label>
              <input
                type="number"
                step="0.01"
                value={sellForm.sellPrice}
                onChange={(e) =>
                  setSellForm({ ...sellForm, sellPrice: e.target.value })
                }
                required
              />
            </div>
            <div className="field">
              <label>賣出日期</label>
              <input
                type="date"
                value={sellForm.sellDate}
                onChange={(e) =>
                  setSellForm({ ...sellForm, sellDate: e.target.value })
                }
                required
              />
            </div>
            <button type="submit" className="btn btn-primary">
              確認賣出
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSellForm(null)}
            >
              取消
            </button>
          </form>
        </div>
      )}

      <div className="subsection">
        <h3>目前持股</h3>
        {positions.length === 0 && (
          <p className="empty-state">目前沒有持股。</p>
        )}
        {positions.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>代號</th>
                  <th>名稱</th>
                  <th>市場</th>
                  <th>股數</th>
                  <th>平均買入價</th>
                  <th>每股股息</th>
                  <th>成本殖利率 (%)</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {positions.map((position) => (
                  <tr key={`${position.market}-${position.code}`}>
                    <td>{position.code}</td>
                    <td>{position.name}</td>
                    <td>
                      <MarketBadge market={position.market} />
                    </td>
                    <td className="num">{position.shares}</td>
                    <td className="num">{position.avgBuyPrice}</td>
                    <td className="num">
                      {position.latestDividendPerShare ?? '-'}
                    </td>
                    <td className="num">{position.costYieldPercent ?? '-'}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          setSellForm({
                            market: position.market,
                            code: position.code,
                            sellPrice: '',
                            sellDate: '',
                          })
                        }
                      >
                        賣出
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="subsection">
        <h3>賣出歷史</h3>
        {history.length === 0 && (
          <p className="empty-state">目前沒有賣出記錄。</p>
        )}
        {history.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>代號</th>
                  <th>名稱</th>
                  <th>市場</th>
                  <th>股數</th>
                  <th>平均買入價</th>
                  <th>賣出價</th>
                  <th>賣出日期</th>
                  <th>已實現損益</th>
                </tr>
              </thead>
              <tbody>
                {history.map((entry, i) => (
                  <tr
                    key={`${entry.market}-${entry.code}-${entry.sellDate}-${i}`}
                  >
                    <td>{entry.code}</td>
                    <td>{entry.name}</td>
                    <td>
                      <MarketBadge market={entry.market} />
                    </td>
                    <td className="num">{entry.shares}</td>
                    <td className="num">{entry.avgBuyPrice}</td>
                    <td className="num">{entry.sellPrice}</td>
                    <td className="num">{entry.sellDate}</td>
                    <td
                      className={`num ${entry.realizedGain >= 0 ? 'gain-positive' : 'gain-negative'}`}
                    >
                      {entry.realizedGain >= 0 ? '+' : ''}
                      {entry.realizedGain}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

export default HoldingsPanel;
