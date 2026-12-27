import { describe, expect, it } from 'vitest';
import {
  activeProjectFilters,
  activeProjectStatuses,
  parseOverviewMetricTab,
  parseTaskDuePreset,
  projectStateFilters,
  taskDueAggregateFilter,
  taskDueFilters,
  taskStateFilters,
  taskDisplayStateKeys,
  unassignedProjectAggregateFilter,
  unassignedProjectFilters,
  upcomingAcceptanceProjectAggregateFilter,
  upcomingAcceptanceProjectFilters,
} from '../../src/project/overview-metrics';

describe('工作概览指标卡', () => {
  it('默认显示项目指标，只有明确选择 tasks 才显示任务指标', () => {
    expect(parseOverviewMetricTab(null)).toBe('projects');
    expect(parseOverviewMetricTab('')).toBe('projects');
    expect(parseOverviewMetricTab('projects')).toBe('projects');
    expect(parseOverviewMetricTab('tasks')).toBe('tasks');
    expect(parseOverviewMetricTab('unknown')).toBe('projects');
  });

  it('只接受已知的到期筛选并忽略非法值', () => {
    expect(parseTaskDuePreset('overdue')).toBe('overdue');
    expect(parseTaskDuePreset('today')).toBe('today');
    expect(parseTaskDuePreset('next7')).toBe('next7');
    expect(parseTaskDuePreset('completed')).toBeNull();
    expect(parseTaskDuePreset('2026-12-20')).toBeNull();
    expect(parseTaskDuePreset(null)).toBeNull();
    expect(taskDueFilters('completed', '2026-12-20')).toEqual([]);
  });

  it('逾期排除了已完成和已取消，并且严格早于今天', () => {
    expect(taskDueFilters('overdue', '2026-12-20')).toEqual([
      { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'due_date', operator: 'lt', value: '2026-12-20' },
    ]);
  });

  it('今日到期只包含今天的未完成、未取消任务', () => {
    expect(taskDueFilters('today', '2026-12-20')).toEqual([
      { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'due_date', operator: 'gte', value: '2026-12-20' },
      { field: 'due_date', operator: 'lte', value: '2026-12-20' },
    ]);
  });

  it('未来 7 天从明天起算至第 7 天，不包含今天，并正确跨月跨年', () => {
    expect(taskDueFilters('next7', '2026-12-20')).toEqual([
      { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'due_date', operator: 'gte', value: '2026-12-21' },
      { field: 'due_date', operator: 'lte', value: '2026-12-27' },
    ]);
    expect(taskDueFilters('next7', '2026-12-28').slice(1)).toEqual([
      { field: 'due_date', operator: 'gte', value: '2026-12-29' },
      { field: 'due_date', operator: 'lte', value: '2027-01-04' },
    ]);
  });

  it('待安排负责人只统计和列出未完成、未取消且没有负责人的项目', () => {
    expect(unassignedProjectFilters()).toEqual([
      { field: 'project_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'project_owner_id', operator: 'eq', value: null },
    ]);
    expect(unassignedProjectAggregateFilter()).toEqual({
      project_status: { $notIn: ['completed', 'cancelled'] },
      project_owner_id: { $empty: true },
    });
  });

  it('在办项目只列出未过期且未结束的项目', () => {
    expect(activeProjectFilters('2026-12-21')).toEqual([
      { field: 'project_status', operator: 'in', value: ['todo', 'in_progress'] },
      {
        operator: 'or',
        value: [
          { field: 'planned_end_date', operator: 'gte', value: '2026-12-21' },
          { field: 'planned_end_date', operator: 'eq', value: null },
        ],
      },
    ]);
    expect(activeProjectStatuses).toEqual(['todo', 'in_progress']);
  });

  it('近期预计验收按今天起 14 天闭区间统计并列出，排除已结束项目', () => {
    expect(upcomingAcceptanceProjectFilters('2026-12-20')).toEqual([
      { field: 'project_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'planned_end_date', operator: 'gte', value: '2026-12-20' },
      { field: 'planned_end_date', operator: 'lte', value: '2027-01-03' },
    ]);
    expect(upcomingAcceptanceProjectAggregateFilter('2026-12-27')).toEqual({
      project_status: { $notIn: ['completed', 'cancelled'] },
      planned_end_date: { $gte: '2026-12-27', $lte: '2027-01-10' },
    });
  });

  it('指标计数与可点击列表使用相同的到期边界和状态排除规则', () => {
    const open = { task_status: { $notIn: ['completed', 'cancelled'] } };
    expect(taskDueAggregateFilter('overdue', '2026-12-20')).toEqual({
      $and: [open, { due_date: { $lt: '2026-12-20' } }],
    });
    expect(taskDueAggregateFilter('today', '2026-12-20')).toEqual({
      $and: [open, { due_date: { $gte: '2026-12-20' } }, { due_date: { $lte: '2026-12-20' } }],
    });
    expect(taskDueAggregateFilter('next7', '2026-12-28')).toEqual({
      $and: [open, { due_date: { $gte: '2026-12-29' } }, { due_date: { $lte: '2027-01-04' } }],
    });
    expect(taskDueAggregateFilter('invalid', '2026-12-20')).toEqual({});
  });
  it('任务状态筛选使用与页面一致的日期派生口径', () => {
    expect(taskDisplayStateKeys).toEqual(['todo', 'in_progress', 'overdue', 'completed', 'cancelled']);
    expect(taskStateFilters('overdue', '2026-12-21')).toEqual([
      { field: 'task_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'due_date', operator: 'lt', value: '2026-12-21' },
    ]);
    expect(taskStateFilters('completed', '2026-12-21')).toEqual([
      { field: 'task_status', operator: 'eq', value: 'completed' },
    ]);
    expect(taskStateFilters('todo', '2026-12-21')).toEqual([
      { field: 'task_status', operator: 'eq', value: 'todo' },
      {
        operator: 'or',
        value: [
          { field: 'due_date', operator: 'gte', value: '2026-12-21' },
          { field: 'due_date', operator: 'eq', value: null },
        ],
      },
    ]);
    expect(taskStateFilters('in_progress', '2026-12-21')).toEqual([
      { field: 'task_status', operator: 'eq', value: 'in_progress' },
      {
        operator: 'or',
        value: [
          { field: 'due_date', operator: 'gte', value: '2026-12-21' },
          { field: 'due_date', operator: 'eq', value: null },
        ],
      },
    ]);
    expect(taskStateFilters('pending_review', '2026-12-21')).toEqual([]);
    expect(taskStateFilters(null, '2026-12-21')).toEqual([]);
  });

  it('项目状态与任务使用相同的四态入库、逾期派生口径', () => {
    expect(projectStateFilters('overdue', '2026-12-21')).toEqual([
      { field: 'project_status', operator: 'nin', value: ['completed', 'cancelled'] },
      { field: 'planned_end_date', operator: 'lt', value: '2026-12-21' },
    ]);
    expect(projectStateFilters('in_progress', '2026-12-21')).toEqual([
      { field: 'project_status', operator: 'eq', value: 'in_progress' },
      {
        operator: 'or',
        value: [
          { field: 'planned_end_date', operator: 'gte', value: '2026-12-21' },
          { field: 'planned_end_date', operator: 'eq', value: null },
        ],
      },
    ]);
    expect(projectStateFilters('completed', '2026-12-21')).toEqual([
      { field: 'project_status', operator: 'eq', value: 'completed' },
    ]);
    expect(projectStateFilters('delayed', '2026-12-21')).toEqual([]);
  });
});
