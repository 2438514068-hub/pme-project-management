import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { chartScale, ringSegments, rateLabel, type monthlyDelivery, type DashboardRecord } from './dashboard-metrics';

type RingSegment = { count: number; color: string };
type StatusSegment = RingSegment & { key: string; title: string };

export function DashboardRing({ segments, total, label, children, className = '' }: {
  segments: RingSegment[];
  total: number;
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return <div className={'dashboard-ring-visual ' + className} role="img" aria-label={label}>
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <circle cx="60" cy="60" r="49" fill="none" stroke="var(--dashboard-track)" strokeWidth="14" />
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
      <small>{total > 0 ? count + ' / ' + total : '暂无有效数据'}</small>
    </DashboardRing>
    <span className="dashboard-rate-note"><i style={{background:color}} />{note}</span>
  </button>;
}

/** Distribute labels on each side so even small adjacent wedges remain readable. */
function statusLabels(segments: StatusSegment[], total: number) {
  const active = segments.filter(segment => segment.count > 0);
  const labels = ringSegments(active, total).map((arc, index) => {
    const angle = (arc.offset + arc.length / 2) * Math.PI / 50 - Math.PI / 2;
    const x = 170 + Math.cos(angle) * 72;
    const y = 108 + Math.sin(angle) * 72;
    return {...arc, ...active[index], x, y, side: x < 170 ? -1 : 1, labelY:y};
  });
  for (const side of [-1, 1]) {
    const group = labels.filter(label => label.side === side).sort((a,b) => a.y-b.y);
    let previous = 0;
    for (const item of group) {
      item.labelY = Math.max(22, item.y, previous + 28);
      previous = item.labelY;
    }
    let next = 218;
    for (const item of group.slice().reverse()) {
      item.labelY = Math.min(190, item.labelY, next - 28);
      next = item.labelY;
    }
  }
  return labels;
}

export function DashboardStatusChart({segments,total,noun,onDetail}: {
  segments: StatusSegment[];
  total: number;
  noun: string;
  onDetail: (key: string) => void;
}) {
  const labels = statusLabels(segments,total);
  const percent = (count: number) => total ? rateLabel(count / total * 100) : '—';
  return <div className="dashboard-distribution">
    <svg className="dashboard-status-visual dashboard-donut" viewBox="0 0 340 218" role="img" aria-label={noun+'状态分布，合计 '+total}>
      <circle cx="170" cy="108" r="63" fill="none" stroke="var(--dashboard-track)" strokeWidth="18" />
      {labels.map(item => <circle key={item.key} cx="170" cy="108" r="63" fill="none" stroke={item.color} strokeWidth="18" className="dashboard-ring-segment"
        pathLength="100" strokeDasharray={item.length+' '+(100-item.length)} strokeDashoffset={-item.offset} transform="rotate(-90 170 108)" />)}
      <text x="170" y="108" textAnchor="middle" className="dashboard-status-total">{total.toLocaleString('zh-CN')}</text>
      <text x="170" y="125" textAnchor="middle" className="dashboard-status-caption">{noun}总数</text>
      {labels.map(item => {
        const outside = item.side < 0 ? 81 : 259;
        const elbow = item.side < 0 ? 91 : 249;
        const textAnchor = item.side < 0 ? 'end' : 'start';
        const textX = item.side < 0 ? 76 : 264;
        const value = item.count + ' · ' + percent(item.count);
        return <g key={item.key} className="dashboard-status-label" data-status={item.key}>
          <path d={`M ${item.x} ${item.y} L ${elbow} ${item.labelY} H ${outside}`} fill="none" stroke={item.color} strokeWidth="1.25" />
          <circle cx={item.x} cy={item.y} r="2.5" fill={item.color} />
          <text x={textX} y={item.labelY-3} textAnchor={textAnchor} className="dashboard-status-label-title">{item.title}</text>
          <text x={textX} y={item.labelY+12} textAnchor={textAnchor} textLength={value.length > 12 ? 72 : undefined} lengthAdjust="spacingAndGlyphs" className="dashboard-status-label-value">{value}</text>
        </g>;
      })}
    </svg>
    <div className="dashboard-state-list">{segments.map(segment => <button key={segment.key} type="button" aria-label={segment.title+' '+segment.count+' 项，占比 '+percent(segment.count)} onClick={() => onDetail(segment.key)}>
      <i style={{background:segment.color}}/><span>{segment.title}</span><strong>{segment.count}</strong><small>{percent(segment.count)}</small>
    </button>)}</div>
  </div>;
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
      <span><i className="legend-completed" />{completeLabel}</span>
      <span><i className="legend-ontime" />按时完成</span>
      <span><i className="legend-late" />超期完成</span>
      <span><i className="legend-unknown" />无法判定</span>
    </div>
    <div className="dashboard-trend-chart">
      <div className="dashboard-trend-axis" aria-hidden="true">
        {scale.ticks.map(tick => <span key={tick} style={{ top: 100 - tick / scale.max * 100 + '%' }}>{tick}</span>)}
      </div>
      <div className="dashboard-trend-scroll">
        <div className="dashboard-trend" style={{ minWidth: Math.max(270, trend.length * 91) }}>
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
                  <span className="dashboard-bar-count">{month.planned.length}</span>
                </span>
              </button>
              <button type="button" className="dashboard-bar-completed"
                aria-label={month.key + ' ' + completeLabel + ' ' + month.completed.length}
                title={month.key + ' ' + completeLabel + ' ' + month.completed.length + '，按时率 ' + (canMeasure ? rateLabel(month.stats.onTimeRate) : '—')}
                onClick={() => onDetail(month.key + ' ' + completeLabel, month.completed)}>
                <span className="dashboard-bar-shape" style={{ height: month.completed.length / scale.max * 100 + '%' }}>
                  {(['unknown', 'late', 'onTime'] as const).map(key => month.stats.delivery[key] > 0 &&
                    <i key={key} className={'bar-' + key.toLowerCase()} style={{ height: month.stats.delivery[key] / month.completed.length * 100 + '%' }}>
                      {month.stats.delivery[key] / scale.max >= 0.13 && <span className="dashboard-stack-value">{month.stats.delivery[key]}</span>}
                    </i>
                  )}
                  <span className="dashboard-bar-count">{month.completed.length}</span>
                </span>
              </button>
            </div>
            <div className="dashboard-month-label" title={month.key}>{month.label}</div>
            <div className="dashboard-month-rate">按时率 {canMeasure ? rateLabel(month.stats.onTimeRate) : '—'}</div>
            <div className="dashboard-month-breakdown" aria-label={month.key+' 交付分类'}>
              {(['onTime','late','unknown'] as const).map((key,index) => <span key={key} title={['按时完成','超期完成','无法判定'][index] + ' ' + month.stats.delivery[key]}><i className={'bar-'+key.toLowerCase()}/>{month.stats.delivery[key]}</span>)}
            </div>
          </div>)}
        </div>
      </div>
    </div>
    {!max && <p className="dashboard-trend-empty">当前周期暂无计划到期或实际完成记录</p>}
    <p className="dashboard-footnote">{rangeSelected ? '按计划完成日期分段，完成数及按时率按当前状态计算。' : '按计划日期及实际完成日期分别归月，柱下为当月实际完成记录的按时完成率。'}</p>
  </>;
}
