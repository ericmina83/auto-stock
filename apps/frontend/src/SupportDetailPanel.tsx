import { useEffect, useState } from 'react';
import type { SupportDetail } from '@auto-stock/shared';
import SupportChart from './SupportChart';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

const METHOD_LABELS: Record<string, string> = {
  pivot: '擺盪低點',
  ma: '均線',
  volume: '量能',
};

/**
 * Fetches and renders the support analysis for one stock: a candlestick chart with
 * support price lines, plus a legend. Reused by both the support screen and the
 * fundamentals lookup, so a queried stock shows its chart inline.
 */
function SupportDetailPanel({ market, code }: { market: string; code: string }) {
  const [detail, setDetail] = useState<SupportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDetail(null);
    setError(null);
    fetch(`${API_BASE_URL}/support/${market}/${code}`)
      .then((res) => {
        if (res.status === 404) throw new Error('歷史資料不足,無法分析支撐');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SupportDetail>;
      })
      .then(setDetail)
      .catch((err) => setError(err.message));
  }, [market, code]);

  return (
    <section className="card">
      <div className="card-header">
        <h2>
          {code} 支撐地圖
          {detail && ` · ${detail.name}`}
        </h2>
        {detail && (
          <span className="card-subtext">
            現價 {detail.currentPrice} ·{' '}
            {detail.atSupport ? '正踩在支撐上' : '離支撐尚有距離'}
          </span>
        )}
      </div>

      {error && <p className="error-banner">{error}</p>}
      {!error && !detail && <p className="empty-state">分析中...</p>}
      {detail && (
        <>
          <SupportChart detail={detail} />
          <p className="card-subtext" style={{ marginTop: 12 }}>
            支撐線越粗/越實 = 強度越高。方法:
            {Object.entries(METHOD_LABELS).map(([key, label]) => (
              <span key={key}> {key}={label}</span>
            ))}
          </p>
        </>
      )}
    </section>
  );
}

export default SupportDetailPanel;
