import { normalizeProjectPriority } from './domain';
import { serializeFileFieldValue } from '@/extensions/nocobase-file-upload/form-value';
import type { FileUploadFieldValue } from '@/extensions/nocobase-file-upload/types';

// Scalar fields accepted by spm_projects (project_type is represented by `projectTypeId`).
export const projectPayloadFields = [
  'project_name',
  'projectTypeId',
  'process_code',
  'region_code',
  'project_source',
  'project_owner_id',
  'order_id',
  'requestId',
  'project_status',
  'priority_level',
  'start_date',
  'planned_end_date',
  'actual_start_date',
  'actual_end_date',
  'budget_amount',
  'project_background',
  'project_objective',
  'project_benefit',
  'sample_criteria',
] as const;

/** Fields that must never be sent when updating a project. */
export const removedProjectFields = [
  'sample_feedback',
  'sampleFeedback',
  'remark',
  'sample_value',
  'sample_blocker',
  'sample_forecast',
  'customer',
  'customer_id',
  'sample_team',
  'sampleTeamId',
  'owning_department',
  'owningDepartmentId',
] as const;

export function buildProjectPayload(input: {
  values: Record<string, unknown>;
  dirtyFields: Record<string, unknown>;
  isCreate: boolean;
  allowed: (field: string) => boolean;
}): Record<string, unknown> {
  const { values, dirtyFields, isCreate, allowed } = input;
  const payload: Record<string, unknown> = {};
  const shouldWrite = (field: string) => allowed(field) && (isCreate || Boolean(dirtyFields[field]));
  for (const field of projectPayloadFields) {
    if (!shouldWrite(field)) continue;
    const value = values[field];
    if (field === 'priority_level') {
      payload[field] = normalizeProjectPriority(value);
      continue;
    }
    payload[field] = typeof value === 'string' ? value.trim() || null : value ?? null;
  }
  if (shouldWrite('archived')) payload.archived = Boolean(values.archived);
  if (shouldWrite('completion_evidence')) {
    payload.completion_evidence = serializeFileFieldValue(
      {
        sourceCollection: 'spm_projects',
        fieldName: 'completion_evidence',
        fileCollection: 'spm_work_evidence_files',
        relation: 'belongsToMany',
        dataSourceKey: 'main',
      },
      values.completion_evidence as FileUploadFieldValue,
    );
  }
  if (shouldWrite('project_progress'))
    payload.project_progress = Number(values.project_progress || 0) / 100;
  return payload;
}
