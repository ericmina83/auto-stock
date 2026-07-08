import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  LineStyle,
  createChart,
  type Time,
} from 'lightweight-charts';
import type { SupportDetail } from '@auto-stock/shared';

/** Indigo whose opacity tracks support strength — stronger levels read as more solid. */
function strengthColor(strength: number): string {
  const alpha = 0.35 + (strength / 100) * 0.6; // 0.35–0.95
  return `rgba(79, 70, 229, ${alpha.toFixed(2)})`;
}

function strengthWidth(strength: number): 1 | 2 | 3 {
  if (strength >= 66) return 3;
  if (strength >= 33) return 2;
  return 1;
}

/** Candlestick chart of the last months with each support level drawn as a price line. */
function SupportChart({ detail }: { detail: SupportDetail }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      height: 380,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#334155',
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: '#f1f5f9' },
      },
      rightPriceScale: { borderColor: '#e2e8f0' },
      timeScale: { borderColor: '#e2e8f0' },
    });

    // Taiwan convention: red = up, green = down.
    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#e4572e',
      downColor: '#16a34a',
      wickUpColor: '#e4572e',
      wickDownColor: '#16a34a',
      borderVisible: false,
    });
    series.setData(
      detail.bars.map((bar) => ({
        time: bar.date as Time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      })),
    );

    for (const level of detail.levels) {
      series.createPriceLine({
        price: level.price,
        color: strengthColor(level.strength),
        lineWidth: strengthWidth(level.strength),
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: `${level.strength} · ${level.methods.join('/')}`,
      });
    }

    chart.timeScale().fitContent();

    const resize = () => chart.applyOptions({ width: container.clientWidth });
    resize();
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      chart.remove();
    };
  }, [detail]);

  return <div ref={containerRef} style={{ width: '100%' }} />;
}

export default SupportChart;
