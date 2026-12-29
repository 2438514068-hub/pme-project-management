import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PROJECT_COLUMNS,
  TASK_COLUMNS,
  TeamError,
  assertColumns,
  normalizeProjectType,
  validateTaskLocation,
  validateProjectValues,
  validateWorkValues,
} from '../policy';

test('project write whitelist matches the editable project model without organization and protected fields', () => {
  assertColumns(
    {
      projectTypeId: 3,
      project_source: 'internal',
      project_name: 'Project',
      project_owner_id: 5,
      project_status: 'in_progress',
      priority_level: 'important_not_urgent',
      project_progress: 0.5,
      start_date: '2026-01-01',
      planned_end_date: '2026-03-01',
      actual_start_date: '2026-01-03',
      actual_end_date: null,
      process_code: 'P1',
      region_code: 'R1',
      project_background: 'Background',
      project_objective: 'Objective',
      project_benefit: 'Benefit',
      sample_criteria: 'Criteria',
    },
    PROJECT_COLUMNS,
  );
  for (const protectedField of [
    'sampleTeamId',
    'owningDepartmentId',
    'project_type',
    'remark',
    'requestId',
    'sample_blocker',
    'sample_value',
    'sample_forecast',
    'sample_feedback',
    'archived',
  ]) {
    assert.throws(() => assertColumns({ [protectedField]: 'x' }, PROJECT_COLUMNS), TeamError, protectedField);
  }
});

test('project dates validate planned and actual pairs while allowing early starts and missing historical starts', () => {
  validateProjectValues({ start_date: '2026-01-02', planned_end_date: '2026-01-02' });
  validateProjectValues({ actual_start_date: '2026-01-01', actual_end_date: '2026-01-02' });
  validateProjectValues({ actual_end_date: '2026-01-02' });
  validateProjectValues({ start_date: '2028-02-29', actual_start_date: '2028-02-27' });
  for (const actual_start_date of ['2026-02-29', '2026-13-04', 'yesterday', false])
    assert.throws(() => validateProjectValues({ actual_start_date }), TeamError);
  assert.throws(() => validateProjectValues({ start_date: '2026-01-02', planned_end_date: '2026-01-01' }), TeamError);
  assert.throws(
    () => validateProjectValues({ actual_start_date: '2026-01-02', actual_end_date: '2026-01-01' }),
    TeamError,
  );
});

test('project progress uses a 0 to 1 range and priority accepts the four stored codes', () => {
  for (const project_progress of [0, 0.5, 1]) validateProjectValues({ project_progress });
  for (const project_progress of [-0.01, 1.01, 'invalid', false, ' '])
    assert.throws(() => validateProjectValues({ project_progress }), TeamError);
  for (const priority_level of [
    'important_urgent',
    'important_not_urgent',
    'urgent_not_important',
    'not_important_not_urgent',
  ])
    validateProjectValues({ priority_level });
  for (const priority_level of ['urgent', 'high', 'medium', 'low'])
    assert.throws(() => validateProjectValues({ priority_level }), TeamError);
  assert.throws(() => validateProjectValues({ priority_level: 'critical' }), TeamError);
});

test('partial project date changes validate against saved dates without blocking unrelated updates', () => {
  const saved = { actual_start_date: '2026-01-05', actual_end_date: '2026-01-10' };
  assert.throws(() => validateProjectValues({ actual_end_date: '2026-01-04' }, saved), TeamError);
  assert.throws(() => validateProjectValues({ actual_start_date: '2026-01-11' }, saved), TeamError);
  validateProjectValues({ actual_end_date: '2026-01-06' }, saved);
  validateProjectValues({ actual_end_date: null }, saved);
  validateProjectValues({ project_name: '历史项目' }, { actual_start_date: '2026-01-10', actual_end_date: '2026-01-05' });
});

test('project_type association inputs normalize to the scalar projectTypeId', () => {
  assert.deepEqual(normalizeProjectType({ project_type: '12', project_name: 'A' }), {
    projectTypeId: '12',
    project_name: 'A',
  });
  assert.deepEqual(normalizeProjectType({ project_type: { id: 13 } }), { projectTypeId: '13' });
  assert.deepEqual(normalizeProjectType({ project_type: null }), { projectTypeId: null });
  assert.throws(() => normalizeProjectType({ project_type: { id: 'bad' } }), TeamError);
  assert.throws(() => normalizeProjectType({ project_type: '12', projectTypeId: '13' }), TeamError);
});

test('task write whitelist includes the requested task fields and preserves the execution blocker', () => {
  assertColumns(
    {
      task_name: 'Task',
      task_status: 'in_progress',
      process_code: 'PME',
      region_code: 'C',
      priority_level: 'high',
      description_text: 'Background and progress',
      task_benefit: 'Benefit',
      project_id: 1,
      task_owner_id: 7,
      deputy_owner_id: 4,
      parentId: 5,
      predecessorId: 6,
      start_date: '2026-01-01',
      due_date: '2026-01-10',
      actual_start_date: '2026-01-02',
      completed_date: null,
      remaining_days: 4,
      kanban_task_status_sort: 20,
      task_progress: 0.5,
      progress_evidence: [],
      completion_evidence: [],
      sample_blocker: 'Waiting for review',
    },
    TASK_COLUMNS,
  );
  for (const protectedField of [
    'createdAt',
    'createdById',
    'updatedAt',
    'updatedById',
    'comments',
    'sampleTeamId',
    'owningDepartmentId',
  ]) {
    assert.throws(() => assertColumns({ [protectedField]: 'x' }, TASK_COLUMNS), TeamError, protectedField);
  }
  assert.ok(TASK_COLUMNS.includes('sample_blocker'));
  assert.ok(!TASK_COLUMNS.includes('milestone_id' as never));
  assert.ok(!TASK_COLUMNS.includes('owner_id' as never));
  assert.throws(() => validateWorkValues('task', {}, { owner_id: 3 }), TeamError);
});

test('milestone ownership replaces task-side references while legacy milestone progress stays readable', () => {
  for (const milestones of [[{ id: 1 }], []])
    assert.throws(() => validateWorkValues('task', {}, { milestones }), TeamError);
  assert.throws(() => validateWorkValues('task', {}, { milestone_id: 1 }), TeamError);
  validateWorkValues('milestone', {}, { task_id: 9 });
  assert.throws(() => validateWorkValues('milestone', {}, { task_id: null }), TeamError);
  validateWorkValues('milestone', {}, { milestone_progress: 75 });
  for (const milestone_progress of [101, -1, false, ''])
    assert.throws(() => validateWorkValues('milestone', {}, { milestone_progress }), TeamError);
  validateWorkValues('milestone', {}, { milestone_progress: 'Progress\nwith details' });
});

test('milestone benefit text is editable and unknown legacy fields stay rejected', () => {
  validateWorkValues('milestone', {}, { milestone_benefit: '缩短交付周期\n提升一次合格率' });
  assert.throws(() => validateWorkValues('milestone', {}, { completion_criteria: 'legacy' }), TeamError);
});

test('work date pairs allow early delivery, validate partial edits and leave historic values on blocker edits', () => {
  const old = { planned_start_date: '2026-03-10', actual_start_date: '2026-02-27' };
  validateWorkValues('milestone', old, { actual_finish_date: '2026-03-01', milestone_progress: '100' });
  for (const change of [
    { planned_finish_date: '2026-03-09' },
    { actual_finish_date: '2026-02-26' },
    { actual_start_date: '2026-02-29' },
    { milestone_progress: 101 },
    { milestone_progress: false },
  ])
    assert.throws(() => validateWorkValues('milestone', old, change), TeamError);
  const taskOld = { process_code: 'CB', region_code: 'C' };
  validateWorkValues('task', { ...taskOld, start_date: '2026-03-11', due_date: '2026-03-10' }, { sample_blocker: 'Review' });
  assert.throws(() => validateWorkValues('task', old, { completed_date: '2026-02-26' }), TeamError);
  assert.throws(() => validateWorkValues('task', taskOld, { priority_level: 'important_urgent' }), TeamError);
});

test('task process and region are required and restricted to supported values', () => {
  for (const values of [
    {},
    { process_code: 'CB' },
    { region_code: 'C' },
    { process_code: '', region_code: 'C' },
    { process_code: 'CB', region_code: null },
    { process_code: 'UNKNOWN', region_code: 'C' },
    { process_code: 'CB', region_code: 'Z' },
  ])
    assert.throws(() => validateTaskLocation(values), TeamError);
  for (const [process_code, region_code] of [
    ['PME', 'C'],
    ['CF', 'E'],
    ['CB', 'N'],
    ['M/P', 'Q'],
  ])
    validateTaskLocation({ process_code, region_code });
  for (const [process_code, region_code] of [
    [null, null],
    ['CB', ''],
    ['bad', 'Z'],
  ])
    assert.throws(() => validateWorkValues('task', { process_code, region_code }, { task_name: 'Changed' }), TeamError);
  validateWorkValues('milestone', {}, { milestone_progress: 50 });
});

test('evidence accepts only uploaded file references and explicit empty lists', () => {
  validateWorkValues('task', { process_code: 'CB', region_code: 'C' }, { progress_evidence: [{ id: '123' }], completion_evidence: [] });
  for (const invalid of [null, {}, [1], [{ id: 1, title: 'Changed' }], [{ id: -1 }], Array(11).fill({ id: 1 })])
    assert.throws(() => validateWorkValues('milestone', {}, { completion_evidence: invalid }), TeamError);
});
