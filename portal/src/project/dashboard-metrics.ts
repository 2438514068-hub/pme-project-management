import { effectiveProjectState, effectiveTaskState, type Project, type Task, type TaskDisplayState, type Person } from './domain';
import { taskDisplayStateKeys, type OverviewMetricTab } from './overview-metrics';

export type DashboardRecord = {
  id: string;
  name: string;
  state: TaskDisplayState;
  planned: string | null;
  actual: string | null;
  process: string;
  region: string;
  archived: boolean;
  ownerId: string | null;
  ownerName: string;
  deputyId: string | null;
  deputyName: string;
};

export function calendarDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date ? date : null;
}

function personId(value: unknown): string | null {
  return value == null || String(value).trim() === '' ? null : String(value);
}

function personName(person: Person | undefined, permissions: { nickname: boolean; username: boolean }): string {
  return (permissions.nickname && person?.nickname) || (permissions.username && person?.username) || '';
}

export function dashboardRecords(kind: OverviewMetricTab, source: (Project | Task)[], day: string, namePermissions = { nickname: true, username: true }): DashboardRecord[] {
  return source.map(row => {
    const project = kind === 'projects' ? row as Project : null;
    const task = kind === 'tasks' ? row as Task : null;
    return {
      id: String(row.id),
      name: project?.project_name || task?.task_name || '未命名记录',
      state: project ? effectiveProjectState(project, day) : effectiveTaskState(task!, day),
      planned: calendarDate(project?.planned_end_date ?? task?.due_date),
      actual: calendarDate(project?.actual_end_date ?? task?.completed_date),
      process: row.process_code || '未设置',
      region: row.region_code || '未设置',
      archived: Boolean(project?.archived),
      ownerId: personId(project?.project_owner_id ?? task?.task_owner_id),
      ownerName: personName(project?.project_owner ?? task?.task_owner, namePermissions),
      deputyId: personId(task?.deputy_owner_id),
      deputyName: personName(task?.deputy_owner, namePermissions),
    };
  });
}

export type DeliveryClass = 'onTime' | 'late' | 'unknown' | 'open' | 'cancelled';
export function deliveryClass(row: DashboardRecord, day: string): DeliveryClass {
  if (row.state === 'cancelled') return 'cancelled';
  if (row.state !== 'completed') return 'open';
  if (!row.planned || !row.actual || row.actual > day) return 'unknown';
  return row.actual <= row.planned ? 'onTime' : 'late';
}

export function percentage(numerator: number, denominator: number): number | null {
  return denominator ? Math.round(numerator / denominator * 1000) / 10 : null;
}
export const rateLabel = (rate: number | null) => rate === null ? '—' : rate.toFixed(1) + '%';

export function dashboardStats(rows: DashboardRecord[], day: string) {
  const states = Object.fromEntries(taskDisplayStateKeys.map(state => [state, 0])) as Record<TaskDisplayState, number>;
  const delivery: Record<DeliveryClass, number> = { onTime: 0, late: 0, unknown: 0, open: 0, cancelled: 0 };
  for (const row of rows) {
    states[row.state]++;
    delivery[deliveryClass(row, day)]++;
  }
  const eligible = rows.length - states.cancelled;
  const measured = delivery.onTime + delivery.late;
  return {
    total: rows.length, states, delivery, eligible, measured,
    completionRate: percentage(states.completed, eligible),
    onTimeRate: percentage(delivery.onTime, measured),
    overdueRate: percentage(states.overdue, delivery.open),
  };
}

export function advanceDay(day: string, days: number) {
  return isoDate(new Date(Date.parse(day + 'T00:00:00Z') + days * 86400000));
}

export function monthlyDelivery(rows: DashboardRecord[], day: string, months: number) {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return Array.from({ length: months }, (_, index) => {
    const key = new Date(Date.UTC(year, month - months + index, 1)).toISOString().slice(0, 7);
    const planned = rows.filter(row => row.state !== 'cancelled' && row.planned?.startsWith(key));
    const completed = rows.filter(row => row.state === 'completed' && row.actual && row.actual <= day && row.actual.startsWith(key));
    const stats = dashboardStats(completed, day);
    return { key, label: key.slice(2).replace('-', '/'), planned, completed, stats };
  });
}

export function dimensionDelivery(rows: DashboardRecord[], dimension: 'process' | 'region', day: string) {
  const groups = new Map<string, DashboardRecord[]>();
  for (const row of rows) {
    const value = row[dimension];
    const group = groups.get(value);
    if (group) group.push(row); else groups.set(value, [row]);
  }
  return [...groups].map(([label, records]) => ({ label, records, stats: dashboardStats(records, day) }))
    .sort((a, b) => b.stats.total - a.stats.total || a.label.localeCompare(b.label, 'zh-CN'));
}

export type DashboardPeriod = 'all' | 'week' | 'month' | 'quarter' | 'year' | 'custom';
export type DateRange = { start: string; end: string };
export const periodLabels: Record<DashboardPeriod, string> = {
  all: '全部时间', week: '周', month: '月', quarter: '季度', year: '年度', custom: '自定义',
};
function utcDate(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}
function isoDate(date: Date) {
  if (date.getUTCFullYear() < 0) return '0000-01-01';
  if (date.getUTCFullYear() > 9999) return '9999-12-31';
  return date.toISOString().slice(0, 10);
}

export function calendarPeriod(period: Exclude<DashboardPeriod, 'all' | 'custom'>, anchor: string): DateRange {
  const date = new Date(anchor + 'T00:00:00Z');
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (period === 'week') {
    const start = advanceDay(anchor, -((date.getUTCDay() + 6) % 7));
    return { start, end: advanceDay(start, 6) };
  }
  const first = period === 'year' ? 0 : period === 'quarter' ? Math.floor(month / 3) * 3 : month;
  const length = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
  return { start: isoDate(utcDate(year, first, 1)), end: isoDate(utcDate(year, first + length, 0)) };
}

export function validDateRange(range: DateRange): boolean {
  return calendarDate(range.start) === range.start && calendarDate(range.end) === range.end && range.start <= range.end;
}

export function plannedInRange(rows: DashboardRecord[], range: DateRange | null): DashboardRecord[] {
  if (!range) return rows;
  if (!validDateRange(range)) return [];
  return rows.filter(row => row.planned && row.planned >= range.start && row.planned <= range.end);
}

/** Every selected period is a planned-delivery cohort. Its status is evaluated on the current business day. */
export function periodDelivery(rows: DashboardRecord[], range: DateRange, day: string) {
  if (!validDateRange(range)) return [];
  const days = (Date.parse(range.end) - Date.parse(range.start)) / 86400000 + 1;
  const unit = days <= 14 ? 'day' : days <= 90 ? 'week' : days <= 400 ? 'month' : days <= 1100 ? 'quarter' : 'year';
  const yearStep = Math.max(1, Math.ceil(days / 365 / 12));
  const result: ReturnType<typeof monthlyDelivery> = [];
  for (let start = range.start; start <= range.end;) {
    let end: string;
    let label: string;
    if (unit === 'day' || unit === 'week') {
      end = advanceDay(start, unit === 'day' ? 0 : 6);
      label = start.slice(5).replace('-', '/');
    } else {
      const date = new Date(start + 'T00:00:00Z');
      const year = date.getUTCFullYear(), month = date.getUTCMonth();
      if (unit === 'year') {
        end = year + yearStep > 9999 ? range.end : isoDate(utcDate(year + yearStep, 0, 0));
        label = yearStep === 1 ? String(year) : year + '–' + (year + yearStep - 1);
      } else if (unit === 'quarter') {
        end = isoDate(utcDate(year, Math.floor(month / 3) * 3 + 3, 0));
        label = String(year).slice(2) + ' Q' + (Math.floor(month / 3) + 1);
      } else {
        end = isoDate(utcDate(year, month + 1, 0));
        label = start.slice(2, 7).replace('-', '/');
      }
    }
    if (end > range.end) end = range.end;
    const planned = plannedInRange(rows, { start, end }).filter(row => row.state !== 'cancelled');
    const completed = planned.filter(row => row.state === 'completed');
    result.push({ key: start === end ? start : start + ' 至 ' + end, label, planned, completed, stats: dashboardStats(completed, day) });
    if (end === range.end) break;
    start = advanceDay(end, 1);
  }
  return result;
}

export type PersonnelAttribution = 'owner' | 'deputy';
export const UNASSIGNED_PERSON = '__unassigned__';
export function personnelDelivery(rows: DashboardRecord[], attribution: PersonnelAttribution, day: string) {
  const groups = new Map<string, { name: string; records: DashboardRecord[] }>();
  for (const row of rows) {
    const id = (attribution === 'owner' ? row.ownerId : row.deputyId) ?? UNASSIGNED_PERSON;
    const name = id === UNASSIGNED_PERSON ? '未分配' : (attribution === 'owner' ? row.ownerName : row.deputyName) || '账号 ' + id;
    const group = groups.get(id);
    if (group) group.records.push(row);
    else groups.set(id, { name, records: [row] });
  }
  const duplicateNames = new Map<string, number>();
  for (const group of groups.values()) duplicateNames.set(group.name, (duplicateNames.get(group.name) || 0) + 1);
  return [...groups].map(([id, group]) => ({
    id,
    label: (duplicateNames.get(group.name) || 0) > 1 ? group.name + ' · ' + id : group.name,
    records: group.records,
    stats: dashboardStats(group.records, day),
  })).sort((a, b) => Number(a.id === UNASSIGNED_PERSON) - Number(b.id === UNASSIGNED_PERSON) || b.stats.states.overdue - a.stats.states.overdue || b.stats.eligible - a.stats.eligible || a.label.localeCompare(b.label, 'zh-CN'));
}
/** Normalize chart arcs to the same denominator used by the displayed rate. */
export function ringSegments(segments: { count: number; color: string }[], total: number) {
  if (!Number.isFinite(total) || total <= 0) return [];
  let offset = 0;
  return segments.flatMap(segment => {
    if (!Number.isFinite(segment.count) || segment.count <= 0 || offset >= 100) return [];
    const length = Math.min(100 - offset, segment.count / total * 100);
    const arc = { color: segment.color, offset, length };
    offset += length;
    return [arc];
  });
}

/** Integer tick marks with a common zero baseline for both delivery series. */
export function chartScale(maximum: number) {
  const value = Math.max(1, Math.ceil(maximum));
  const roughStep = value / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const step = Math.max(1, ([1, 2, 5, 10].find(n => n * magnitude >= roughStep) ?? 10) * magnitude);
  const max = Math.ceil(value / step) * step;
  return { max, ticks: Array.from({ length: Math.round(max / step) + 1 }, (_, index) => max - index * step) };
}
