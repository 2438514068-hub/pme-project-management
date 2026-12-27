import type { CrudFilters } from '@refinedev/core';
import type { TaskDisplayState } from './domain';
import { today } from './domain';

export type OverviewMetricTab = 'projects' | 'tasks';
export const taskDuePresets = ['overdue', 'today', 'next7'] as const;
export type TaskDuePreset = (typeof taskDuePresets)[number];

export const taskDueLabels: Record<TaskDuePreset, string> = {
  overdue: '已逾期',
  today: '今日到期',
  next7: '未来 7 天到期',
};

export const closedTaskStatuses = ['completed', 'cancelled'] as const;
export const closedProjectStatuses = ['completed', 'cancelled'] as const;
export const activeProjectStatuses = ['todo', 'in_progress'] as const;

export function parseOverviewMetricTab(value: string | null | undefined): OverviewMetricTab {
  return value === 'tasks' ? 'tasks' : 'projects';
}

export function parseTaskDuePreset(value: string | null | undefined): TaskDuePreset | null {
  return taskDuePresets.find((preset) => preset === value) ?? null;
}

function isoDay(day: number) {
  return new Date(day * 86400000).toISOString().slice(0, 10);
}

/** Dates are calendar days in the portal's Asia/Shanghai timezone, never browser-local timestamps. */
export function taskDueFilters(value: string | null | undefined, today: string): CrudFilters {
  const preset = parseTaskDuePreset(value);
  if (!preset) return [];
  const status = { field: 'task_status', operator: 'nin' as const, value: [...closedTaskStatuses] };
  if (preset === 'overdue') {
    return [status, { field: 'due_date', operator: 'lt', value: today }];
  }
  const todayNumber = Date.parse(today + 'T00:00:00Z') / 86400000;
  if (preset === 'today') {
    return [
      status,
      { field: 'due_date', operator: 'gte', value: today },
      { field: 'due_date', operator: 'lte', value: today },
    ];
  }
  return [
    status,
    { field: 'due_date', operator: 'gte', value: isoDay(todayNumber + 1) },
    { field: 'due_date', operator: 'lte', value: isoDay(todayNumber + 7) },
  ];
}

/** Server predicates that match the date-derived task state shown in the portal. */
export function taskStateFilters(
  value: string | null | undefined,
  currentDay: string,
): CrudFilters {
  const state = value;
  if (!state) return [];
  if (state === 'completed' || state === 'cancelled') {
    return [{ field: 'task_status', operator: 'eq', value: state }];
  }
  const open = { field: 'task_status', operator: 'nin' as const, value: [...closedTaskStatuses] };
  if (state === 'overdue') {
    return [open, { field: 'due_date', operator: 'lt', value: currentDay }];
  }
  if (state !== 'todo' && state !== 'in_progress') return [];
  return [
    { field: 'task_status', operator: 'eq', value: state },
    {
      operator: 'or',
      value: [
        { field: 'due_date', operator: 'gte', value: currentDay },
        { field: 'due_date', operator: 'eq', value: null },
      ],
    },
  ];
}

/** Project states use the same persisted four states and date-derived overdue state as tasks. */
export function projectStateFilters(value: string | null | undefined, currentDay: string): CrudFilters {
  if (!value) return [];
  if (value === 'completed' || value === 'cancelled') {
    return [{ field: 'project_status', operator: 'eq', value }];
  }
  const open = { field: 'project_status', operator: 'nin' as const, value: [...closedProjectStatuses] };
  if (value === 'overdue') return [open, { field: 'planned_end_date', operator: 'lt', value: currentDay }];
  if (value !== 'todo' && value !== 'in_progress') return [];
  return [
    { field: 'project_status', operator: 'eq', value },
    {
      operator: 'or',
      value: [
        { field: 'planned_end_date', operator: 'gte', value: currentDay },
        { field: 'planned_end_date', operator: 'eq', value: null },
      ],
    },
  ];
}

export const taskDisplayStateKeys: TaskDisplayState[] = [
  'todo',
  'in_progress',
  'overdue',
  'completed',
  'cancelled',
];

/** The same predicates in the NocoBase aggregate-filter shape. */
export function taskDueAggregateFilter(value: string | null | undefined, today: string): Record<string, unknown> {
  const preset = parseTaskDuePreset(value);
  if (!preset) return {};
  const open = { task_status: { $notIn: [...closedTaskStatuses] } };
  if (preset === 'overdue') return { $and: [open, { due_date: { $lt: today } }] };
  const todayNumber = Date.parse(today + 'T00:00:00Z') / 86400000;
  if (preset === 'today') {
    return {
      $and: [open, { due_date: { $gte: today } }, { due_date: { $lte: today } }],
    };
  }
  return {
    $and: [
      open,
      { due_date: { $gte: isoDay(todayNumber + 1) } },
      { due_date: { $lte: isoDay(todayNumber + 7) } },
    ],
  };
}

/** Shared by the overview count and the project list reached from that count. */
export function unassignedProjectFilters(): CrudFilters {
  return [
    { field: 'project_status', operator: 'nin', value: [...closedProjectStatuses] },
    { field: 'project_owner_id', operator: 'eq', value: null },
  ];
}

export function unassignedProjectAggregateFilter() {
  return {
    project_status: { $notIn: [...closedProjectStatuses] },
    project_owner_id: { $empty: true },
  };
}

/** The overview's “在办项目” count sums these statuses; its destination lists the same set. */
export function activeProjectFilters(currentDay = today()): CrudFilters {
  return [
    { field: 'project_status', operator: 'in', value: [...activeProjectStatuses] },
    {
      operator: 'or',
      value: [
        { field: 'planned_end_date', operator: 'gte', value: currentDay },
        { field: 'planned_end_date', operator: 'eq', value: null },
      ],
    },
  ];
}

export function overdueProjectFilters(currentDay: string): CrudFilters {
  return [
    { field: 'project_status', operator: 'nin', value: [...closedProjectStatuses] },
    { field: 'planned_end_date', operator: 'lt', value: currentDay },
  ];
}

export function overdueProjectAggregateFilter(currentDay: string): Record<string, unknown> {
  return {
    project_status: { $notIn: [...closedProjectStatuses] },
    planned_end_date: { $lt: currentDay },
  };
}

/** Projects planned to finish within 14 days (inclusive), excluding completed or cancelled ones. */
export function upcomingAcceptanceProjectFilters(today: string): CrudFilters {
  const todayNumber = Date.parse(today + 'T00:00:00Z') / 86400000;
  return [
    { field: 'project_status', operator: 'nin', value: [...closedProjectStatuses] },
    { field: 'planned_end_date', operator: 'gte', value: today },
    { field: 'planned_end_date', operator: 'lte', value: isoDay(todayNumber + 14) },
  ];
}

export function upcomingAcceptanceProjectAggregateFilter(today: string) {
  const todayNumber = Date.parse(today + 'T00:00:00Z') / 86400000;
  return {
    project_status: { $notIn: [...closedProjectStatuses] },
    planned_end_date: { $gte: today, $lte: isoDay(todayNumber + 14) },
  };
}
