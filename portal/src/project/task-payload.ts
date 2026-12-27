import { serializeFileFieldValue } from '@/extensions/nocobase-file-upload/form-value';
import type { FileUploadFieldValue } from '@/extensions/nocobase-file-upload/types';
import { dayNumber, R, today, validDates, type Id, type Task } from './domain';

type Values = Record<string, unknown>;
type Kind = 'task' | 'milestone';
export const evidenceFields = ['progress_evidence', 'completion_evidence'];
export const evidenceDescriptor = (collection: string, field: string) => ({
  sourceCollection: collection,
  fieldName: field,
  fileCollection: 'spm_work_evidence_files',
  relation: 'belongsToMany' as const,
  dataSourceKey: 'main',
});

const taskCollaboratorFields = [
  'task_status', 'description_text', 'sample_blocker', 'actual_start_date', 'completed_date',
  ...evidenceFields,
];
export const isTaskCollaboratorField = (field: string) => taskCollaboratorFields.includes(field);
const taskFields = [
  'task_name', 'process_code', 'region_code', 'priority_level', 'task_benefit',
  'task_owner_id', 'deputy_owner_id',
  'start_date', 'due_date', 'remaining_days', 'kanban_task_status_sort', ...taskCollaboratorFields,
];
const milestoneFields = [
  'milestone_name', 'status', 'milestone_benefit', 'owner_id', 'task_id',
  'planned_start_date', 'planned_finish_date', 'actual_start_date', 'actual_finish_date',
  'completion_evidence',
];

export function buildTaskPayload(input: {
  kind: Kind;
  values: Values;
  dirtyFields: Values;
  isCreate: boolean;
  allowed: (field: string) => boolean;
  canManage: boolean;
  currentDay?: string;
}) {
  const { kind, values, dirtyFields, isCreate, allowed, canManage } = input;
  const task = kind === 'task';
  const payload: Values = {};
  const fields = task ? [...taskFields] : [...milestoneFields];
  if (isCreate) {
    fields.push('project_id');
  }
  for (const field of fields) {
    if (!isCreate && task && !canManage && !isTaskCollaboratorField(field)) continue;
    if (!isCreate && !dirtyFields[field]) continue;
    const value = values[field];
    if (value === undefined || !allowed(field)) continue;
    if (evidenceFields.includes(field)) {
      if (!dirtyFields[field]) continue;
      const files = serializeFileFieldValue(
        evidenceDescriptor(task ? R.tasks : R.milestones, field),
        value as FileUploadFieldValue
      );
      if (!isCreate || (Array.isArray(files) && files.length)) payload[field] = files;
      continue;
    }
    if (value !== null && typeof value !== 'string' && typeof value !== 'number') continue;
    const scalar = typeof value === 'string' ? value.trim() || null : value;
    if (scalar !== null && field === 'remaining_days') {
      payload[field] = Number(scalar);
    } else {
      payload[field] = scalar;
    }
  }
  if (task && 'due_date' in payload && allowed('remaining_days')) {
    const due = dayNumber(String(payload.due_date || ''));
    if (Number.isFinite(due)) {
      payload.remaining_days = Math.max(0, due - dayNumber(input.currentDay ?? today()));
    } else if (!isCreate) payload.remaining_days = null;
  }
  return payload;
}

// Check only the pair being edited; unrelated historical dates must not block a partial update.
export function taskDateError(kind: Kind, values: Values, payload: Values) {
  const invalid = (start: string, finish: string) =>
    (start in payload || finish in payload) &&
    !validDates(String(values[start] || '').slice(0, 10), String(values[finish] || '').slice(0, 10));
  if (kind === 'task' ? invalid('start_date', 'due_date') : invalid('planned_start_date', 'planned_finish_date'))
    return '计划完成日期应不早于计划开始时间';
  if (invalid('actual_start_date', kind === 'task' ? 'completed_date' : 'actual_finish_date'))
    return '实际完成日期应不早于实际开始日期';
}

export function parentOptions(tasks: Pick<Task, 'id' | 'parentId' | 'task_name'>[], currentId?: Id) {
  const excluded = new Set<string>();
  if (currentId != null) {
    const children = new Map<string, string[]>();
    for (const task of tasks) {
      const key = String(task.parentId);
      if (!children.has(key)) children.set(key, []);
      children.get(key)!.push(String(task.id));
    }
    excluded.add(String(currentId));
    for (const id of excluded) {
      for (const child of children.get(id) || []) excluded.add(child);
    }
  }
  return Object.fromEntries(tasks.filter((t) => !excluded.has(String(t.id))).map((t) => [String(t.id), t.task_name]));
}
