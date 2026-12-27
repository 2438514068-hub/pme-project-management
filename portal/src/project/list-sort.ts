import type { CrudSorting } from '@refinedev/core';
import { R, currentTaskMilestone, today, type Task } from './domain';
import { projectFilterFields, taskFilterFields, globalTaskFilterFields } from './task-query';
import { remainingDaysValue } from './schedule-countdown';

export type SortField = { field: string; label: string; kind: 'text' | 'number' | 'date' | 'enum' };
export type SortRule = { field: string; order: 'asc' | 'desc' };
export const MAX_SORT_RULES = 12;

type ReadField = (resource: string, field: string) => boolean;

export function listSortFields(resource: string, projectScoped: boolean, read: ReadField): SortField[] {
  const definitions = resource === R.projects ? projectFilterFields : projectScoped ? taskFilterFields : globalTaskFilterFields;
  const fields: SortField[] = [];
  for (const definition of definitions) {
    if (definition.kind === 'relation') continue;
    const related = definition.key.startsWith('project.');
    if (related ? !read(R.tasks, 'project_id') || !read(R.projects, definition.key.slice(8)) : !read(resource, definition.key)) continue;
    fields.push({ field: definition.queryField, label: definition.label, kind: definition.kind });
  }
  if (resource === R.projects && read(resource, 'planned_end_date') && read(resource, 'project_status')) {
    fields.push({ field: '$projectRemainingDays', label: '剩余天数', kind: 'number' });
  }
  if (resource === R.tasks && read(resource, 'due_date') && read(resource, 'task_status')) {
    fields.push({ field: '$taskRemainingDays', label: '任务剩余天数', kind: 'number' });
  }
  if (resource === R.tasks && read(resource, 'milestones') && read(R.milestones, 'planned_finish_date') && read(R.milestones, 'status')) {
    fields.push({ field: '$nodeRemainingDays', label: '节点剩余天数', kind: 'number' });
  }
  if (resource === R.projects && read(resource, 'project_type') && read('spm_project_types', 'name')) {
    fields.push({ field: 'project_type.name', label: '项目类型', kind: 'text' });
  }
  if (resource === R.tasks && !projectScoped && read(resource, 'project_id') && read(R.projects, 'project_name')) {
    fields.push({ field: 'project.project_name', label: '所属项目', kind: 'text' });
  }
  for (const [field, label] of resource === R.projects
    ? [['project_owner', '项目负责人']]
    : [['task_owner', '任务负责人'], ['deputy_owner', '副手']]) {
    if (read(resource, `${field}_id`) && read('users', 'nickname')) fields.push({ field: `${field}.nickname`, label: `${label}（昵称）`, kind: 'text' });
  }
  for (const [field, label] of [['createdAt', '创建时间'], ['updatedAt', '最后更新时间']]) {
    if (read(resource, field)) fields.push({ field, label, kind: 'date' });
  }
  return fields;
}

export function parseListSort(raw: string | null, fields: readonly SortField[]) {
  const rules: SortRule[] = [];
  if (!raw) return { rules, invalid: false };
  if (raw.length > 5000) return { rules, invalid: true };
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { return { rules, invalid: true }; }
  if (!Array.isArray(decoded)) return { rules, invalid: true };
  let invalid = decoded.length > MAX_SORT_RULES;
  for (const candidate of decoded.slice(0, MAX_SORT_RULES)) {
    if (!candidate || !fields.some(field => field.field === candidate.field) || !['asc', 'desc'].includes(candidate.order) || rules.some(rule => rule.field === candidate.field)) {
      invalid = true;
      continue;
    }
    rules.push({ field: candidate.field, order: candidate.order });
  }
  return { rules, invalid };
}

export function serializeListSort(rules: SortRule[], fields: readonly SortField[]): string {
  const parsed = parseListSort(JSON.stringify(rules), fields);
  return parsed.rules.length ? JSON.stringify(parsed.rules) : '';
}

export function stableListSort(sorters: CrudSorting): CrudSorting {
  return sorters.some(sorter => sorter.field === 'id') ? sorters : [...sorters, { field: 'id', order: 'asc' }];
}

/** NocoBase's relation sort cannot resolve some model aliases. Derived fields also need the displayed values. */
export function requiresLoadedSort(sorters: CrudSorting): boolean {
  return sorters.some(sorter => sorter.field.includes('.') || sorter.field.startsWith('$'));
}

const numberFields = new Set(['project_progress', 'task_progress', 'budget_amount']);
const collator = new Intl.Collator('zh-CN', { sensitivity: 'base', numeric: true });

function sortValue(record: Record<string, unknown>, field: string, day: string): unknown {
  if (field === '$projectRemainingDays') return remainingDaysValue(record.planned_end_date as string | undefined, record.project_status as string | undefined, day);
  if (field === '$taskRemainingDays') return remainingDaysValue(record.due_date as string | undefined, record.task_status as string | undefined, day);
  if (field === '$nodeRemainingDays') {
    const milestone = currentTaskMilestone(record as unknown as Task);
    return remainingDaysValue(milestone?.planned_finish_date, milestone?.status, day);
  }
  return field.split('.').reduce<unknown>((value, key) => value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined, record);
}

export function sortLoadedRecords<T extends object>(records: T[], sorters: CrudSorting, day = today()): T[] {
  const rules = stableListSort(sorters);
  const rows = records.map(record => ({ record, values: rules.map(rule => sortValue(record as Record<string, unknown>, rule.field, day)) }));
  rows.sort((left, right) => {
    for (const [index, rule] of rules.entries()) {
      const a = left.values[index], b = right.values[index];
      const emptyA = a == null || a === '', emptyB = b == null || b === '';
      if (emptyA || emptyB) { if (emptyA !== emptyB) return emptyA ? 1 : -1; continue; }
      const compare = rule.field.startsWith('$') || numberFields.has(rule.field)
        ? Number(a) - Number(b)
        : collator.compare(String(a), String(b));
      if (compare) return rule.order === 'asc' ? compare : -compare;
    }
    return 0;
  });
  return rows.map(row => row.record);
}
