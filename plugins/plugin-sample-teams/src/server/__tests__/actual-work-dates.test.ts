import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shanghaiWorkDay, synchronizeActualWorkDates } from '../actual-work-dates';
import { TeamError } from '../policy';

const day = '2026-12-28';
test('starting work fills the actual start date and keeps a manually recorded date', () => {
  assert.deepEqual(synchronizeActualWorkDates('project',{project_status:'todo'},{project_status:'in_progress'},day),{project_status:'in_progress',actual_start_date:day});
  assert.deepEqual(synchronizeActualWorkDates('task',{task_status:'todo'},{task_status:'in_progress',actual_start_date:'2026-12-25'},day),{task_status:'in_progress',actual_start_date:'2026-12-25'});
});
test('completion fills missing dates, manual end dates infer completion', () => {
  assert.deepEqual(synchronizeActualWorkDates('task',{task_status:'todo'},{task_status:'completed'},day),{task_status:'completed',actual_start_date:day,completed_date:day});
  assert.deepEqual(synchronizeActualWorkDates('project',{project_status:'todo'},{actual_end_date:'2026-12-23'},day),{actual_end_date:'2026-12-23',actual_start_date:'2026-12-23',project_status:'completed',project_progress:1});
});
test('manual start date marks work as in progress and cancellation does not invent completion dates', () => {
  assert.deepEqual(synchronizeActualWorkDates('task',{task_status:'todo'},{actual_start_date:'2026-12-25'},day),{actual_start_date:'2026-12-25',task_status:'in_progress'});
  assert.deepEqual(synchronizeActualWorkDates('task',{task_status:'in_progress',actual_start_date:'2026-12-25'},{task_status:'cancelled'},day),{task_status:'cancelled'});
});
test('explicit reset clears actual dates, contradictory status/date input is rejected', () => {
  assert.deepEqual(synchronizeActualWorkDates('project',{project_status:'in_progress',actual_start_date:'2026-12-25'},{project_status:'todo'},day),{project_status:'todo',actual_start_date:null});
  assert.throws(()=>synchronizeActualWorkDates('task',{task_status:'todo'},{task_status:'in_progress',completed_date:day},day),TeamError);
  assert.throws(()=>synchronizeActualWorkDates('project',{project_status:'todo'},{actual_start_date:'2026-12-29'},day),TeamError);
});
test('completed date correction and unrelated legacy updates preserve existing values', () => {
  assert.deepEqual(synchronizeActualWorkDates('task',{task_status:'completed',actual_start_date:'2026-12-18',completed_date:'2026-12-22'},{completed_date:'2026-12-23'},day),{completed_date:'2026-12-23'});
  assert.deepEqual(synchronizeActualWorkDates('project',{project_status:'in_progress',actual_start_date:null},{project_name:'项目'},day),{project_name:'项目'});
  assert.equal(shanghaiWorkDay(new Date('2026-12-27T16:05:00Z')),day);
});
