export type Values = Record<string, unknown>;
export const LEAD_ROLE = 'r_sample_project_lead';
export const MEMBER_ROLE = 'r_sample_project_member';

export class TeamError extends Error {
  constructor(
    public readonly code: string,
    public readonly status = 400,
  ) {
    super(code);
  }
}
export function idOf(value: unknown): string {
  const id = typeof value === 'number' || typeof value === 'string' ? String(value) : '';
  if (!/^[1-9]\d*$/.test(id)) throw new TeamError('Invalid record identifier');
  return id;
}
export function valuesOf(value: unknown): Values {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TeamError('A single record is required');
  return value as Values;
}
export function idsOf(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 500) throw new TeamError('Invalid member list');
  return [...new Set(value.map(idOf))];
}
export function teamInput(value: unknown) {
  const data = valuesOf(value);
  const title = typeof data.title === 'string' ? data.title.trim() : '';
  if (!title || title.length > 120) throw new TeamError('Group name must contain 1 to 120 characters');
  const memberIds = idsOf(data.memberIds);
  const delegateIds = idsOf(data.delegateIds);
  const leaderId = data.leaderId ? idOf(data.leaderId) : null;
  if ((leaderId && !memberIds.includes(leaderId)) || delegateIds.some((id) => !memberIds.includes(id))) {
    throw new TeamError('The leader and delegates must be group members');
  }
  if (leaderId && delegateIds.includes(leaderId)) throw new TeamError('The leader cannot also be a delegate');
  return { title, memberIds, delegateIds, leaderId };
}
export function assertColumns(values: Values, columns: readonly string[]) {
  if (Object.keys(values).some((key) => !columns.includes(key)))
    throw new TeamError('This field cannot be changed', 403);
}
const PROJECT_PRIORITIES = new Set([
  'important_urgent',
  'important_not_urgent',
  'urgent_not_important',
  'not_important_not_urgent',
]);
export const WORK_STATUSES = new Set(['todo', 'in_progress', 'completed', 'cancelled']);
export function hasEvidenceReferences(value: unknown): boolean {
  return Array.isArray(value) && value.some((file) => Boolean(file && typeof file === 'object' && idOf((file as Values).id)));
}
const PROJECT_PROCESSES = new Set(['PME', 'CF', 'CB', 'M/P']);
const PROJECT_REGIONS = new Set(['C', 'E', 'N', 'Q']);
export function validateTaskLocation(values: Values) {
  if (!PROJECT_PROCESSES.has(String(values.process_code ?? '')) || !PROJECT_REGIONS.has(String(values.region_code ?? '')))
    throw new TeamError('Task process and region are required');
}
export function validateProjectValues(values: Values, previous: Values = {}) {
  if (
    values.project_progress != null &&
    ((typeof values.project_progress !== 'string' && typeof values.project_progress !== 'number') ||
      String(values.project_progress).trim() === '' ||
      !Number.isFinite(Number(values.project_progress)) ||
      Number(values.project_progress) < 0 ||
      Number(values.project_progress) > 1)
  )
    throw new TeamError('Invalid progress value');
  if (values.priority_level != null && !PROJECT_PRIORITIES.has(String(values.priority_level)))
    throw new TeamError('This field cannot be changed');
  if (values.project_status != null && !WORK_STATUSES.has(String(values.project_status)))
    throw new TeamError('This field cannot be changed');
  if (values.process_code != null && !PROJECT_PROCESSES.has(String(values.process_code)))
    throw new TeamError('This field cannot be changed');
  if (values.region_code != null && !PROJECT_REGIONS.has(String(values.region_code)))
    throw new TeamError('This field cannot be changed');
  validateDates({ ...previous, ...values }, [
    ['start_date', 'planned_end_date'],
    ['actual_start_date', 'actual_end_date'],
  ], values);
  if ('completion_evidence' in values) validateEvidenceReferences(values.completion_evidence);
}
export function validateProjectCompletion(values: Values) {
  if (
    values.project_status === 'completed' &&
    (!String(values.actual_end_date ?? '').trim() || !hasEvidenceReferences(values.completion_evidence))
  )
    throw new TeamError('Completion requires an actual end date and at least one completion evidence file');
}
function validateEvidenceReferences(value: unknown) {
  const files = value;
  if (!Array.isArray(files) || files.length > 10) throw new TeamError('Invalid evidence references');
  for (const file of files) {
    const ref = valuesOf(file);
    assertColumns(ref, ['id']);
    idOf(ref.id);
  }
}
function validateDates(values: Values, pairs: [string, string][], changes: Values = values) {
  for (const [startField, endField] of pairs) {
    if (!(startField in changes || endField in changes)) continue;
    const start = values[startField],
      end = values[endField];
    for (const date of [start, end]) {
      if (date == null || date === '') continue;
      if (
        typeof date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      )
        throw new TeamError('Invalid project date');
    }
    if (start && end && String(end) < String(start))
      throw new TeamError('The end date must not precede the start date');
  }
}
export const EVIDENCE_FIELDS = ['progress_evidence', 'completion_evidence'];
export const EVIDENCE_FILES = 'spm_work_evidence_files';

export function milestoneRelationsReady(db: import('@nocobase/database').Database): boolean {
  const tasks = db.getCollection('spm_project_tasks');
  const milestones = db.getCollection('spm_project_milestones');
  const forward = tasks?.getField('milestones')?.options;
  const reverse = milestones?.getField('task')?.options;
  return Boolean(
    forward?.type === 'hasMany' &&
    forward.target === 'spm_project_milestones' &&
    forward.foreignKey === 'task_id' &&
    forward.sourceKey === 'id' &&
    forward.targetKey === 'id' &&
    reverse?.type === 'belongsTo' &&
    reverse.target === 'spm_project_tasks' &&
    reverse.foreignKey === 'task_id' &&
    reverse.targetKey === 'id',
  );
}

// Distinct field names alone do not isolate two belongsToMany associations.
export function evidenceReady(db: import('@nocobase/database').Database): boolean {
  if (db.getCollection(EVIDENCE_FILES)?.options.template !== 'file') return false;
  const projectEvidence = db.getCollection('spm_projects')?.getField('completion_evidence')?.options;
  const projectReady =
    projectEvidence?.type === 'belongsToMany' &&
    projectEvidence.target === EVIDENCE_FILES &&
    projectEvidence.through === 'spm_project_completion_evidence' &&
    projectEvidence.foreignKey === 'source_id' &&
    projectEvidence.otherKey === 'attachment_id';
  if (!projectReady) return false;
  return ['task', 'milestone'].every((kind) => {
    const source = db.getCollection(`spm_project_${kind}s`);
    return EVIDENCE_FIELDS.every((name) => {
      const field = source?.getField(name)?.options;
      return (
        field?.type === 'belongsToMany' &&
        field.target === EVIDENCE_FILES &&
        field.through === `spm_${kind}_${name}` &&
        field.foreignKey === 'source_id' &&
        field.otherKey === 'attachment_id'
      );
    });
  });
}
export function validateWorkValues(kind: 'task' | 'milestone', old: Values, changes: Values) {
  const task = kind === 'task';
  assertColumns(changes, task ? TASK_COLUMNS : MILESTONE_COLUMNS);
  if (task) validateTaskLocation({ ...old, ...changes });
  if (!task && 'task_id' in changes) idOf(changes.task_id);
  validateDates(
    { ...old, ...changes },
    [
      task ? ['start_date', 'due_date'] : ['planned_start_date', 'planned_finish_date'],
      ['actual_start_date', task ? 'completed_date' : 'actual_finish_date'],
    ],
    changes,
  );
  if (!task && changes.milestone_progress != null) {
    const progress = changes.milestone_progress;
    const validNumber = typeof progress === 'number' && Number.isFinite(progress) && progress >= 0 && progress <= 100;
    const validText = typeof progress === 'string' && progress.trim().length > 0;
    if (!validNumber && !validText) throw new TeamError('Invalid progress value');
  }
  const progress = changes.task_progress;
  if (
    progress != null &&
    (!['number', 'string'].includes(typeof progress) ||
      !String(progress).trim() ||
      !Number.isFinite(Number(progress)) ||
      Number(progress) < 0 ||
      Number(progress) > 100)
  )
    throw new TeamError('Invalid progress value');
  if (
    task &&
    changes.priority_level != null &&
    !['urgent', 'high', 'medium', 'low'].includes(String(changes.priority_level))
  )
    throw new TeamError('This field cannot be changed');
  for (const field of EVIDENCE_FIELDS) {
    if (!(field in changes)) continue;
    validateEvidenceReferences(changes[field]);
  }
}
export function normalizeProjectType(values: Values): Values {
  if (!('project_type' in values)) return values;
  if ('projectTypeId' in values) throw new TeamError('This field cannot be changed', 403);
  const projectType = values.project_type;
  const normalized = { ...values };
  normalized.projectTypeId =
    projectType == null
      ? null
      : projectType && typeof projectType === 'object' && !Array.isArray(projectType)
        ? idOf((projectType as Values).id)
        : idOf(projectType);
  delete normalized.project_type;
  return normalized;
}
export const PROJECT_COLUMNS = [
  'projectTypeId',
  'project_source',
  'project_name',
  'project_owner_id',
  'project_status',
  'priority_level',
  'project_progress',
  'start_date',
  'actual_start_date',
  'planned_end_date',
  'actual_end_date',
  'process_code',
  'region_code',
  'project_background',
  'project_objective',
  'project_benefit',
  'sample_criteria',
  'completion_evidence',
] as const;
export const TASK_COLUMNS = [
  'kanban_task_status_sort',
  'workPackageId',
  'predecessorId',
  'task_progress',
  'task_name',
  'project_id',
  'task_owner_id',
  'deputy_owner_id',
  'parentId',
  'task_status',
  'priority_level',
  'process_code',
  'region_code',
  'start_date',
  'due_date',
  'actual_start_date',
  'completed_date',
  'description_text',
  'task_benefit',
  'remaining_days',
  'progress_evidence',
  'completion_evidence',
  'sample_blocker',
] as const;
export const MILESTONE_COLUMNS = [
  'project_id',
  'task_id',
  'milestone_name',
  'milestone_benefit',
  'planned_start_date',
  'planned_finish_date',
  'actual_start_date',
  'actual_finish_date',
  'owner_id',
  'milestone_progress',
  'progress_evidence',
  'completion_evidence',
  'status',
  'remark',
] as const;
