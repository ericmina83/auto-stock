import { useEffect, useState } from 'react';
import type { HoldingHistoryEntry, Position } from '@auto-stock/shared';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const SCREEN_KEY = 'high-dividend-yield';

function StatsBar() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [history, setHistory] = useState<HoldingHistoryEntry[]>([]);
  const [screenHitCount, setScreenHitCount] = useState<number | null>(null);

  useEffect(() => {
    fetch(`${API_BASE_URL}/holdings`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setPositions)
      .catch(() => setPositions([]));
    fetch(`${API_BASE_URL}/holdings/history`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setHistory)
      .catch(() => setHistory([]));
    fetch(`${API_BASE_URL}/screens/${SCREEN_KEY}/latest`)
      .then((res) => (res.ok ? res.json() : { hits: [] }))
      .then((data: { hits: unknown[] }) => setScreenHitCount(data.hits.length))
      .catch(() => setScreenHitCount(null));
  }, []);

  const totalCost = positions.reduce(
    (sum, p) => sum + p.avgBuyPrice * p.shares,
    0,
  );
  const totalRealizedGain = history.reduce((sum, h) => sum + h.realizedGain, 0);

  const stats = [
    {
      label: '高殖利率標的',
      value: screenHitCount === null ? '-' : `${screenHitCount} 檔`,
    },
    { label: '目前持股', value: `${positions.length} 檔` },
    { label: '持股總成本', value: Math.round(totalCost).toLocaleString() },
    {
      label: '已實現損益',
      value: `${totalRealizedGain >= 0 ? '+' : ''}${Math.round(totalRealizedGain).toLocaleString()}`,
      tone: totalRealizedGain >= 0 ? 'positive' : 'negative',
    },
  ];

  return (
    <div className="stats-grid">
      {stats.map((stat) => (
        <div className="stat-card" key={stat.label}>
          <span className="stat-label">{stat.label}</span>
          <span
            className={
              stat.tone === 'positive'
                ? 'stat-value gain-positive'
                : stat.tone === 'negative'
                  ? 'stat-value gain-negative'
                  : 'stat-value'
            }
          >
            {stat.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export default StatsBar;
