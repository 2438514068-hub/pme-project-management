import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { chartScale, ringSegments, rateLabel, type monthlyDelivery, type DashboardRecord } from './dashboard-metrics';

type RingSegment = { count: number; color: string };

export function DashboardRing({ segments, total, label, children, className = '' }: {
  segments: RingSegment[];
  total: number;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return <div className={'dashboard-ring-visual ' + className} role="img" aria-label={label}>
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle cx="60" cy="60" r="49" fill="none" stroke="var(--app-border)" strokeWidth="14" />
      {ringSegments(segments, total).map(({ color, length, offset }, index) =>
        <circle key={index} cx="60" cy="60" r="49" fill="none" stroke={color} strokeWidth="14"
          pathLength="100" strokeDasharray={length + ' ' + (100 - length)} strokeDashoffset={-offset}
          transform="rotate(-90 60 60)" className="dashboard-ring-segment" />
      )}
    </svg>
    <div className="dashboard-ring-center">{children}</div>
  </div>;
}

export function DashboardRateChart({ kind, title, count, total, rate, note, color, onClick }: {
  kind: 'completion' | 'onTime';
  title: string;
  count: number;
  total: number;
  rate: number | null;
  note: string;
  color: string;
  onClick: () => void;
}) {
  return <button type="button" className="dashboard-rate-chart" data-dashboard-rate={kind} onClick={onClick}>
    <span className="dashboard-rate-title">{title}<ArrowUpRight size={14} aria-hidden="true" /></span>
    <DashboardRing segments={[{ count, color }]} total={total} label={title + ' ' + rateLabel(rate)}>
      <strong>{rateLabel(rate)}</strong>
    </DashboardRing>
    <small>{note}</small>
  </button>;
}

type TrendRow = ReturnType<typeof monthlyDelivery>[number];

export function DashboardTrend({ trend, rangeSelected, canMeasure, onDetail }: {
  trend: TrendRow[];
  rangeSelected: boolean;
  canMeasure: boolean;
  onDetail: (title: string, rows: DashboardRecord[]) => void;
}) {
  const max = Math.max(0, ...trend.flatMap(item => [item.planned.length, item.completed.length]));
  const scale = chartScale(max);
  const completeLabel = rangeSelected ? '已完成' : '实际完成';
  return <>
    <div className="dashboard-chart-legend">
      <span><i className="legend-planned" />计划到期</span>
      <span><i className="legend-ontime" />按时完成</span>
      <span><i className="legend-late" />超期完成</span>
      <span><i className="legend-unknown" />无法判定</span>
    </div>
    <div className="dashboard-trend-chart">
      <div className="dashboard-trend-axis" aria-hidden="true">
        {scale.ticks.map(tick => <span key={tick} style={{ top: 100 - tick / scale.max * 100 + '%' }}>{tick}</span>)}
      </div>
      <div className="dashboard-trend-scroll">
        <div className="dashboard-trend" style={{ minWidth: Math.max(250, trend.length * 58) }}>
          <div className="dashboard-chart-grid" aria-hidden="true">{scale.ticks.map(tick =>
            <i key={tick} style={{ top: 100 - tick / scale.max * 100 + '%' }} />
          )}</div>
          {trend.map(month => <div className="dashboard-month" key={month.key}>
            <div className="dashboard-bars">
              <button type="button" className="dashboard-bar-plan"
                aria-label={month.key + ' 计划到期 ' + month.planned.length}
                title={month.key + ' 计划到期 ' + month.planned.length}
                onClick={() => onDetail(month.key + ' 计划到期', month.planned)}>
                <span className="dashboard-bar-shape" style={{ height: month.planned.length / scale.max * 100 + '%' }}>
                  {month.planned.length > 0 && <span className="dashboard-bar-count">{month.planned.length}</span>}
                </span>
              </button>
              <button type="button" className="dashboard-bar-completed"
                aria-label={month.key + ' ' + completeLabel + ' ' + month.completed.length}
                title={month.key + ' ' + completeLabel + ' ' + month.completed.length + '，按时率 ' + (canMeasure ? rateLabel(month.stats.onTimeRate) : '—')}
                onClick={() => onDetail(month.key + ' ' + completeLabel, month.completed)}>
                <span className="dashboard-bar-shape" style={{ height: month.completed.length / scale.max * 100 + '%' }}>
                  {(['unknown', 'late', 'onTime'] as const).map(key => month.stats.delivery[key] > 0 &&
                    <i key={key} className={'bar-' + key.toLowerCase()} style={{ height: month.stats.delivery[key] / month.completed.length * 100 + '%' }} />
                  )}
                  {month.completed.length > 0 && <span className="dashboard-bar-count">{month.completed.length}</span>}
                </span>
              </button>
            </div>
            <div className="dashboard-month-label" title={month.key}>{month.label}</div>
            <div className="dashboard-month-rate">{canMeasure ? rateLabel(month.stats.onTimeRate) : '—'}</div>
          </div>)}
        </div>
      </div>
    </div>
    {!max && <p className="dashboard-trend-empty">当前周期暂无计划到期或实际完成记录</p>}
    <p className="dashboard-footnote">{rangeSelected ? '按计划完成日期分段，完成数及按时率按当前状态计算。' : '按计划日期及实际完成日期分别归月，柱下为当月实际完成记录的按时完成率。'}</p>
  </>;
}
