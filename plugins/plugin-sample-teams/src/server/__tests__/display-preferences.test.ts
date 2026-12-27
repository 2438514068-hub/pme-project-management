import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayPreferenceInput } from '../display-preferences';
import { TeamError } from '../policy';

test('display preference input is limited to supported views and field keys, with the record name fixed', () => {
  assert.deepEqual(displayPreferenceInput('save', { view: 'projects-list', fields: ['progress', 'name', 'progress', 'remaining'] }), {
    view: 'projects-list', fields: ['name', 'progress', 'remaining'],
  });
  assert.deepEqual(displayPreferenceInput('read', { view: 'task-center-board' }), { view: 'task-center-board', fields: null });
  assert.throws(() => displayPreferenceInput('save', { view: 'project-tasks-list', fields: ['project'] }), TeamError);
  assert.throws(() => displayPreferenceInput('save', { view: 'projects-list', fields: ['users.password'] }), TeamError);
  assert.throws(() => displayPreferenceInput('save', { view: 'unknown', fields: [] }), TeamError);
  assert.throws(() => displayPreferenceInput('save', { view: 'projects-list', fields: Array(100).fill('name') }), TeamError);
  assert.throws(() => displayPreferenceInput('save', { view: 'projects-list', fields: { name: true } }), TeamError);
});

test('preference requests cannot specify the owner, arbitrary filters or other attributes', () => {
  for (const extra of [{ userId: '2' }, { user_id: '2' }, { filterByTk: '2' }, { filter: { user_id: '2' } }, { accountId: '2' }]) {
    assert.throws(() => displayPreferenceInput('save', { view: 'projects-list', fields: ['name'], ...extra }), TeamError);
    assert.throws(() => displayPreferenceInput('read', { view: 'projects-list', ...extra }), TeamError);
  }
});
