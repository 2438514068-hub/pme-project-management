import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listPreferenceInput } from '../list-preferences';
import { TeamError } from '../policy';

const filter = JSON.stringify({ v: 2, match: 'all', rules: [
  { field: 'task_name', operator: 'contains', value: '样品' },
  { field: 'region_code', operator: 'eq', value: 'Q', join: 'or' },
] });
const sort = JSON.stringify([{ field: '$taskRemainingDays', order: 'asc' }, { field: 'task_name', order: 'desc' }]);

test('list preference validates mixed conditions and ordering, and supports independent updates or a combined reset', () => {
  assert.deepEqual(listPreferenceInput('save', { scope: 'task-center', filter, sort }), { scope: 'task-center', filter, sort });
  assert.deepEqual(listPreferenceInput('save', { scope: 'project-tasks:123', filter: null }), { scope: 'project-tasks:123', filter: null });
  assert.deepEqual(listPreferenceInput('save', { scope: 'projects', filter: null, sort: null }), { scope: 'projects', filter: null, sort: null });
  assert.throws(() => listPreferenceInput('save', { scope: 'projects', filter }), TeamError);
});

test('invalid owners, scopes, fields, operators and oversized or malformed configs are rejected', () => {
  for (const input of [
    { scope: 'task-center', userId: '2', filter }, { scope: 'task-center', user_id: '2', sort },
    { scope: 'project-tasks:2 OR 1=1', filter }, { scope: 'unknown', filter },
    { scope: 'task-center', sort: '[{"field":"users.password","order":"asc"}]' },
    { scope: 'task-center', sort: '[{"field":"task_name","order":"invalid"}]' },
    { scope: 'task-center', filter: '{"v":1,"match":"all","rules":[{"field":"task_name","operator":"$sql","value":"x"}]}' },
    { scope: 'task-center', filter: 'x'.repeat(20001) }, { scope: 'task-center', filter: {} },
    { scope: 'task-center' }, { scope: 'project-tasks:2', filter: '{"v":1,"match":"all","rules":[{"field":"project_id","operator":"eq","value":"3"}]}' },
  ]) assert.throws(() => listPreferenceInput('save', input), TeamError);
});

test('task grouping is limited to three permitted unique fields and resets independently', () => {
  const group = JSON.stringify([{ field: 'process_code', order: 'asc' }, { field: 'task_owner_id', order: 'desc' }]);
  assert.deepEqual(listPreferenceInput('save', { scope: 'task-center', group }), { scope: 'task-center', group });
  assert.deepEqual(listPreferenceInput('save', { scope: 'project-tasks:123', group: null }), { scope: 'project-tasks:123', group: null });
  const projectGroup = JSON.stringify([{ field: 'region_code', order: 'asc' }, { field: 'project_owner_id', order: 'desc' }, { field: '$projectRemainingDays', order: 'asc' }]);
  assert.deepEqual(listPreferenceInput('save', { scope: 'projects', group: projectGroup }), { scope: 'projects', group: projectGroup });
  assert.deepEqual(listPreferenceInput('save', { scope: 'projects', group: null }), { scope: 'projects', group: null });
  assert.throws(() => listPreferenceInput('save', { scope: 'projects', group }), TeamError);
  assert.throws(() => listPreferenceInput('save', { scope: 'task-center', group: projectGroup }), TeamError);
  assert.throws(() => listPreferenceInput('save', { scope: 'project-tasks:123', group: '[{"field":"project_id","order":"asc"}]' }), TeamError);
  assert.throws(() => listPreferenceInput('save', { scope: 'task-center', group: '[{"field":"users.password","order":"asc"}]' }), TeamError);
  assert.throws(() => listPreferenceInput('save', { scope: 'task-center', group: JSON.stringify(Array(4).fill({ field: 'region_code', order: 'asc' })) }), TeamError);
});
