import { describe, it, expect } from 'vitest';
import {
  calendarCells,
  progress,
  validDates,
  safeReturn,
  dayNumber,
  isoDay,
  taskProgress,
  taskProgressLabel,
  priorities,
  taskOverdue,
  effectiveTaskState,
  effectiveProjectState,
  taskDisplayStates,
  taskLocationLabel,
  milestoneOverdue,
} from '../../src/project/domain';
describe('项目日期与路由边界', () => {
  it('日历覆盖跨月周并正确处理闰年', () => {
    const cells = calendarCells('2028-02');
    expect(cells).toHaveLength(42);
    expect(cells).toContain('2028-02-29');
    expect(new Date(cells[0] + 'T00:00:00Z').getUTCDay()).toBe(1);
    expect(isoDay(dayNumber('2028-02-29') + 1)).toBe('2028-03-01');
  });
  it('进度以 0 到 1 储存，日期允许暂留空', () => {
    expect(progress(0.375)).toBe(38);
    expect(progress(3)).toBe(100);
    expect(validDates('2026-12-10', '2026-12-09')).toBe(false);
    expect(validDates('2026-12-10', undefined)).toBe(true);
  });
  it('任务进展独立于里程碑，并兼容历史任务进度', () => {
    const base = {
      id: 1,
      task_name: '任务',
      project_id: 1,
      task_status: 'in_progress',
      priority_level: 'medium',
    };
    expect(taskProgress({ ...base, task_progress: 80, milestone: { id: 2, project_id: 1, milestone_name: '设备验收', status: 'in_progress', milestone_progress: 35 } })).toBe(80);
    expect(
      taskProgress({
        ...base,
        task_progress: 80,
        milestone: {
          id: 2,
          project_id: 1,
          milestone_name: '设备验收',
          status: 'in_progress',
          milestone_progress: null,
        },
      })
    ).toBe(80);
    expect(
      taskProgress({
        ...base,
        task_progress: 120,
        milestone: { id: 2, project_id: 1, milestone_name: '设备验收', status: 'in_progress' },
      })
    ).toBe(100);
    expect(taskProgress({ ...base, task_progress: 80, milestone_id: 2 })).toBe(80);
    expect(taskProgress({ ...base, task_progress: 40 })).toBe(40);
    expect(taskProgress({ ...base, task_status: 'completed', task_progress: 40 })).toBe(40);
  });
  it('里程碑进度不能代替任务完成状态', () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
    const yesterday = new Date(Date.parse(today + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
    const task = {
      id: 1,
      task_name: '任务',
      project_id: 1,
      task_status: 'in_progress',
      priority_level: 'medium',
      due_date: yesterday,
    };
    expect(
      taskOverdue({
        ...task,
        milestone: {
          id: 2,
          project_id: 1,
          milestone_name: '设备验收',
          status: 'in_progress',
          milestone_progress: 60,
        },
      })
    ).toBe(true);
    expect(
      taskOverdue({
        ...task,
        milestone: {
          id: 2,
          project_id: 1,
          milestone_name: '设备验收',
          status: 'in_progress',
          milestone_progress: 100,
        },
      })
    ).toBe(true);
    expect(taskOverdue({ ...task, due_date: today })).toBe(false);
    expect(taskOverdue({ ...task, task_status: 'cancelled' })).toBe(false);
    expect(taskOverdue({ ...task, task_status: 'completed' })).toBe(false);
  });
  it('保留任务四档原值，按四象限显示并区分未关联与零进展', () => {
    expect(priorities).toEqual({ urgent: '重要紧急', high: '重要不紧急', medium: '紧急不重要', low: '不紧急不重要' });
    expect(taskProgressLabel({ task_progress: 65 })).toBe('65%');
    expect(taskProgressLabel({ task_progress: null })).toBe('未填报');
    expect(taskProgressLabel({ task_progress: 0 })).toBe('0%');
  });
  it('里程碑仅按计划完成日期判定逾期，未排期和已完成除外', () => {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
    const yesterday = '2001-01-01';
    expect(milestoneOverdue({ status: 'in_progress' })).toBe(false);
    expect(milestoneOverdue({ status: 'in_progress', planned_finish_date: today })).toBe(false);
    expect(milestoneOverdue({ status: 'in_progress', planned_finish_date: yesterday })).toBe(true);
    expect(milestoneOverdue({ status: 'completed', planned_finish_date: yesterday })).toBe(false);
  });
  it('返回地址保留本地筛选但拒绝外部地址', () => {
    expect(safeReturn('/tasks?view=board#item', '/tasks')).toBe('/tasks?view=board#item');
    expect(safeReturn('//example.com', '/tasks')).toBe('/tasks');
  });
  it('任务状态由状态与上海业务日派生，逾期不落库', () => {
    expect(taskDisplayStates).toEqual({
      todo: '待开始',
      in_progress: '进行中',
      overdue: '已逾期',
      completed: '已完成',
      cancelled: '已取消',
    });
    expect(Object.keys(taskDisplayStates)).toHaveLength(5);
    expect(Object.keys(taskDisplayStates)).not.toContain('pending_review');
    expect(effectiveTaskState({ task_status: 'todo', due_date: '2026-12-20' }, '2026-12-21')).toBe('overdue');
    expect(effectiveTaskState({ task_status: 'pending_review', due_date: '2026-12-20' }, '2026-12-21')).toBe('overdue');
    expect(effectiveTaskState({ task_status: 'in_progress', due_date: '2026-12-21' }, '2026-12-21')).toBe('in_progress');
    expect(effectiveTaskState({ task_status: 'todo', due_date: null }, '2026-12-21')).toBe('todo');
    expect(effectiveTaskState({ task_status: 'completed', due_date: '2020-01-01' }, '2026-12-21')).toBe('completed');
    expect(effectiveTaskState({ task_status: 'cancelled', due_date: '2020-01-01' }, '2026-12-21')).toBe('cancelled');
  });
  it('任务制程区域只读任务自身字段，未设置不回退项目', () => {
    expect(taskLocationLabel({ process_code: 'CB', region_code: 'C' })).toBe('CB-C');
    expect(taskLocationLabel({ process_code: 'M/P', region_code: 'E' })).toBe('M/P-E');
    expect(taskLocationLabel({ process_code: null, region_code: 'C' })).toBe('未设置');
    expect(taskLocationLabel({ process_code: 'CB', region_code: '' })).toBe('未设置');
    expect(taskLocationLabel({ process_code: 'CB', region_code: null })).toBe('未设置');
  });
  it('项目状态由四态原值与上海业务日派生，已完成和已取消不显示逾期', () => {
    expect(effectiveProjectState({ project_status: 'todo', planned_end_date: '2026-12-20' }, '2026-12-21')).toBe('overdue');
    expect(effectiveProjectState({ project_status: 'in_progress', planned_end_date: '2026-12-20' }, '2026-12-21')).toBe('overdue');
    expect(effectiveProjectState({ project_status: 'in_progress', planned_end_date: '2026-12-21' }, '2026-12-21')).toBe('in_progress');
    expect(effectiveProjectState({ project_status: 'todo', planned_end_date: undefined }, '2026-12-21')).toBe('todo');
    expect(effectiveProjectState({ project_status: 'completed', planned_end_date: '2020-01-01' }, '2026-12-21')).toBe('completed');
    expect(effectiveProjectState({ project_status: 'cancelled', planned_end_date: '2020-01-01' }, '2026-12-21')).toBe('cancelled');
    expect(effectiveProjectState({ project_status: 'paused', planned_end_date: '2026-12-21' }, '2026-12-21')).toBe('todo');
  });
});
