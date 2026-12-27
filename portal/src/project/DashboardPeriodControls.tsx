import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { calendarDate, calendarPeriod, advanceDay, periodLabels, validDateRange, type DashboardPeriod, type DateRange } from './dashboard-metrics';

export type PeriodSelection = { kind: DashboardPeriod; anchor: string; custom: DateRange };

export function selectedDateRange(selection: PeriodSelection): DateRange | null {
  if (selection.kind === 'all') return null;
  if (selection.kind === 'custom') return selection.custom;
  return calendarPeriod(selection.kind, selection.anchor);
}

export function DashboardPeriodControls({ selection, day, onChange }: { selection: PeriodSelection; day: string; onChange: (selection: PeriodSelection) => void }) {
  const range = selectedDateRange(selection);
  const preset = selection.kind !== 'all' && selection.kind !== 'custom';
  function navigate(direction: -1 | 1) {
    if (!range || !preset) return;
    onChange({ ...selection, anchor: advanceDay(direction === -1 ? range.start : range.end, direction) });
  }

  return <div className="dashboard-time-control">
    <div className="dashboard-time-top">
      <span className="dashboard-filter-caption"><CalendarDays size={16} />统计周期</span>
      <div className="dashboard-period-tabs" role="group" aria-label="统计周期">
        {(Object.keys(periodLabels) as DashboardPeriod[]).map(kind => <button key={kind} type="button" aria-pressed={selection.kind === kind} onClick={() => onChange({ ...selection, kind })}>{periodLabels[kind]}</button>)}
      </div>
    </div>
    {preset && range && <div className="dashboard-date-navigation">
      <button type="button" aria-label="上一周期" disabled={range.start === "0000-01-01"} onClick={() => navigate(-1)}><ChevronLeft size={16} /></button>
      <label className="dashboard-anchor"><span>定位日期</span><input type="date" aria-label="定位日期" value={selection.anchor} onChange={event => { if (calendarDate(event.target.value)) onChange({ ...selection, anchor: event.target.value }); }} /></label>
      <button type="button" aria-label="下一周期" disabled={range.end === "9999-12-31"} onClick={() => navigate(1)}><ChevronRight size={16} /></button>
      <button type="button" className="dashboard-current-period" onClick={() => onChange({ ...selection, anchor: day })}>回到本期</button>
    </div>}
    {selection.kind === 'custom' && <div className="dashboard-date-navigation dashboard-custom-dates">
      <label>开始日期<input type="date" aria-label="开始日期" value={selection.custom.start} onChange={event => onChange({ ...selection, custom: { ...selection.custom, start: event.target.value } })} /></label>
      <label>结束日期<input type="date" aria-label="结束日期" value={selection.custom.end} onChange={event => onChange({ ...selection, custom: { ...selection.custom, end: event.target.value } })} /></label>
    </div>}
    {range && !validDateRange(range) && <span className="dashboard-invalid-date" role="alert">请选择有效的开始日期和结束日期，开始日期不得晚于结束日期。</span>}
  </div>;
}
