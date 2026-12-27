import { describe, expect, it } from 'vitest';
import type { Project, Task } from '../../src/project/domain';
import { dashboardRecords, dashboardStats, dimensionDelivery, monthlyDelivery, rateLabel, calendarPeriod, plannedInRange, periodDelivery, personnelDelivery, validDateRange, ringSegments, chartScale, UNASSIGNED_PERSON } from '../../src/project/dashboard-metrics';

const day = '2026-12-27';
const project = (id: string, fields: Partial<Project> = {}): Project => ({ id, project_name: id, priority_level: '', project_status: 'todo', project_progress: 0, ...fields });
describe('交付看板指标', () => {
  it('完成率排除取消，按时完成率排除无法判断的记录，逾期基于未结束记录', () => {
    const rows = dashboardRecords('projects', [
      project('1', { project_status: 'completed', planned_end_date: '2026-12-20', actual_end_date: '2026-12-20' }),
      project('2', { project_status: 'completed', planned_end_date: '2026-12-20', actual_end_date: '2026-12-21' }),
      project('3', { project_status: 'completed', actual_end_date: '2026-12-21' }),
      project('4', { planned_end_date: '2026-12-26' }),
      project('5', { planned_end_date: day }),
      project('6', { project_status: 'cancelled', planned_end_date: '2026-12-01' }),
    ], day);
    const stats = dashboardStats(rows, day);
    expect(stats).toMatchObject({ total: 6, eligible: 5, completionRate: 60, onTimeRate: 50, overdueRate: 50, measured: 2, delivery: { onTime: 1, late: 1, unknown: 1, open: 2, cancelled: 1 } });
  });
  it('任务指标使用真实完成日期，空分母和未来实际完成日期不伪造成功率', () => {
    const task: Task = { id: '1', project_id: '1', task_name: '任务', task_status: 'completed', priority_level: '', due_date: '2026-12-28', completed_date: '2026-12-28' };
    const stats = dashboardStats(dashboardRecords('tasks', [task], day), day);
    expect(stats).toMatchObject({ completionRate: 100, onTimeRate: null, delivery: { unknown: 1 } });
    expect(rateLabel(dashboardStats([], day).completionRate)).toBe('—');
  });
  it('计划与实际分别归月，区域对比包含未设置记录', () => {
    const rows = dashboardRecords('projects', [
      project('1', { project_status: 'completed', planned_end_date: '2026-11-30', actual_end_date: '2026-12-01', region_code: 'Q' }),
      project('2', { planned_end_date: '2026-12-30' }),
      project('3', { project_status: 'cancelled', planned_end_date: '2026-12-01', region_code: 'Q' }),
    ], day);
    const trend = monthlyDelivery(rows, day, 2);
    expect(trend.map(item => [item.key, item.planned.length, item.completed.length, item.stats.onTimeRate])).toEqual([['2026-11', 1, 0, null], ['2026-12', 1, 1, 0]]);
    expect(dimensionDelivery(rows, 'region', day).map(group => [group.label, group.stats.total])).toEqual([['Q', 2], ['未设置', 1]]);
  });
});

describe('统计周期及人员绩效', () => {
  it('按上海日历周一至周日、闰年月份、季度和年度确定闭区间', () => {
    expect(calendarPeriod('week', '2026-12-27')).toEqual({ start: '2026-12-21', end: '2026-12-27' });
    expect(calendarPeriod('week', '2026-12-28')).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(calendarPeriod('month', '2028-02-12')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(calendarPeriod('quarter', '2026-11-04')).toEqual({ start: '2026-10-01', end: '2026-12-31' });
    expect(calendarPeriod('year', '2026-01-01')).toEqual({ start: '2026-01-01', end: '2026-12-31' });
    expect(validDateRange({ start: '2026-02-30', end: '2026-03-01' })).toBe(false);
    expect(validDateRange({ start: '2026-12-28', end: '2026-12-27' })).toBe(false);
  });

  it('期间按计划日期归属，已取消排除分母，期后完成仍计入对应计划批次', () => {
    const rows = dashboardRecords('projects', [
      project('a', { project_status: 'completed', planned_end_date: '2026-11-01', actual_end_date: '2026-12-01' }),
      project('b', { planned_end_date: '2026-11-30' }),
      project('c', { project_status: 'cancelled', planned_end_date: '2026-11-15' }),
      project('d', { project_status: 'completed', planned_end_date: '2026-12-01', actual_end_date: '2026-12-01' }),
      project('e'),
    ], day);
    const range = calendarPeriod('month', '2026-11-07');
    const filtered = plannedInRange(rows, range);
    expect(filtered.map(row => row.id)).toEqual(['a','b','c']);
    expect(dashboardStats(filtered, day)).toMatchObject({ eligible: 2, completionRate: 50, onTimeRate: 0, overdueRate: 100 });
    const trend = periodDelivery(filtered, range, day);
    expect(trend.flatMap(bucket => bucket.planned).map(row => row.id)).toEqual(['a','b']);
    expect(trend.flatMap(bucket => bucket.completed).map(row => row.id)).toEqual(['a']);
    expect(plannedInRange(rows, { start: '2026-12-28', end: '2026-12-27' })).toEqual([]);
  });

  it('负责人和副手分开统计、同名不同账号不合并、未分配单独归组', () => {
    const task = (id: string, fields: Partial<Task>): Task => ({ id, task_name: id, task_status: 'todo', project_id: 'p', priority_level: '', ...fields });
    const rows = dashboardRecords('tasks', [
      task('1', { task_owner_id: '10', task_owner: { id: '10', nickname: '同名' }, deputy_owner_id: '11', deputy_owner: { id: '11', nickname: '同名' }, task_status: 'completed', due_date: day, completed_date: day }),
      task('2', { task_owner_id: '11', task_owner: { id: '11', nickname: '同名' }, due_date: '2026-12-01' }),
      task('3', {}),
    ], day);
    const owner = personnelDelivery(rows, 'owner', day);
    expect(owner.map(group => [group.id, group.records.map(row => row.id)])).toEqual([['11',['2']],['10',['1']],[UNASSIGNED_PERSON,['3']]]);
    expect(owner[0].label).not.toBe(owner[1].label);
    expect(owner[1].stats.onTimeRate).toBe(100);
    const deputy = personnelDelivery(rows, 'deputy', day);
    expect(deputy.map(group => [group.id, group.records.map(row => row.id)])).toEqual([['11',['1']],[UNASSIGNED_PERSON,['2','3']]]);
  });

  it('年度与跨年自定义趋势覆盖每条计划记录且分桶不重复', () => {
    const rows = dashboardRecords('projects', [
      project('1', { planned_end_date: '2025-12-31' }), project('2', { planned_end_date: '2026-01-01' }),
      project('3', { planned_end_date: '2026-12-31' }),
    ], day);
    const annual = periodDelivery(rows, calendarPeriod('year', day), day);
    expect(annual).toHaveLength(12);
    expect(annual.flatMap(bucket => bucket.planned).map(row => row.id)).toEqual(['2','3']);
    const custom = periodDelivery(rows, { start: '2025-12-30', end: '2026-01-02' }, day);
    expect(custom).toHaveLength(4);
    expect(custom.flatMap(bucket => bucket.planned).map(row => row.id)).toEqual(['1','2']);
  });
});

describe('看板图表几何', () => {
  it('圆环按有效分母计算弧长，零值和空分母不绘制假弧', () => {
    const segments = [{ count: 0, color: '#aaa' }, { count: 2, color: '#bbb' }, { count: 3, color: '#ccc' }];
    expect(ringSegments(segments, 5)).toEqual([{ color: '#bbb', offset: 0, length: 40 }, { color: '#ccc', offset: 40, length: 60 }]);
    expect(ringSegments([{ count: 0, color: '#aaa' }], 5)).toEqual([]);
    expect(ringSegments(segments, 0)).toEqual([]);
    expect(ringSegments([{ count: 5, color: '#aaa' }], 5)).toEqual([{ color: '#aaa', offset: 0, length: 100 }]);
  });
  it('趋势轴从零开始且使用整数刻度，覆盖所有计划数与完成数', () => {
    expect(chartScale(0)).toEqual({ max: 1, ticks: [1, 0] });
    expect(chartScale(7)).toEqual({ max: 8, ticks: [8, 6, 4, 2, 0] });
    for (const maximum of [1, 3, 12, 125, 1501]) {
      const scale = chartScale(maximum);
      expect(scale.max).toBeGreaterThanOrEqual(maximum);
      expect(scale.ticks.at(-1)).toBe(0);
      expect(scale.ticks.every(Number.isInteger)).toBe(true);
    }
  });
});
