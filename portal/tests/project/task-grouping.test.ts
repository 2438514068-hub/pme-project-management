import { describe, expect, it } from 'vitest';
import { taskGroupFields } from '../../src/project/task-grouping';
import { groupRecords, parseGrouping, serializeGrouping, recordGroupKeys } from '../../src/project/record-grouping';
import { R, type Task } from '../../src/project/domain';

function task(id: string, values: Partial<Task> = {}): Task {
  return { id, task_name: `任务 ${id}`, project_id: '1', task_status: 'todo', priority_level: 'high', ...values };
}

describe('任务多级分组', () => {
  const fields = taskGroupFields(false, () => true);
  it('按多个字段组装完整树，不重复任务，组内保持原排序，未设置始终最后', () => {
    const tasks = [task('3', { region_code: 'Q', process_code: 'CF' }), task('2', { region_code: 'C', process_code: 'CF' }), task('1', { region_code: 'Q', process_code: 'CF' }), task('4'), task('5', { region_code: 'Q', process_code: 'PME' })];
    const groups = groupRecords(tasks, [{ field: 'region_code', order: 'desc' }, { field: 'process_code', order: 'asc' }], fields, '2026-12-26');
    expect(groups.map(group => [group.label, group.count])).toEqual([['Q', 3], ['C', 1], ['未设置', 1]]);
    expect(groups[0].children.map(group => [group.label, group.records.map(task => task.id)])).toEqual([['CF', ['3', '1']], ['PME', ['5']]]);
    expect(new Set(recordGroupKeys(groups)).size).toBe(recordGroupKeys(groups).length);
    expect(groups.flatMap(group => group.children.flatMap(child => child.records.map(task => task.id))).sort()).toEqual(['1', '2', '3', '4', '5']);
  });

  it('同名负责人按实际人员标识分组，动态状态和剩余天数与表格一致', () => {
    const tasks = [task('1', { task_owner_id: '11', task_owner: { id: '11', nickname: '同名' }, due_date: '2026-12-25' }), task('2', { task_owner_id: '22', task_owner: { id: '22', nickname: '同名' }, due_date: '2026-12-26' }), task('3', { task_status: 'completed', due_date: '2026-12-25' })];
    const owners = groupRecords(tasks, [{ field: 'task_owner_id', order: 'asc' }], fields, '2026-12-26');
    expect(owners.map(group => group.count)).toEqual([1, 1, 1]);
    expect(owners[0].key).not.toBe(owners[1].key);
    expect(groupRecords(tasks, [{ field: '$taskRemainingDays', order: 'asc' }], fields, '2026-12-26').map(group => group.label)).toEqual(['已逾期 1 天', '今天到期', '未设置']);
    expect(groupRecords(tasks, [{ field: 'task_status', order: 'asc' }], fields, '2026-12-26').map(group => group.label)).toContain('已逾期');
  });

  it('仅允许读取权限内的字段且最多三级，不执行被篡改的分组', () => {
    const limited = taskGroupFields(true, (resource, field) => resource !== 'users' && field !== 'region_code' && resource !== R.milestones);
    expect(limited.map(field => field.field)).not.toContain('task_owner_id');
    expect(limited.map(field => field.field)).not.toContain('project_id');
    expect(limited.map(field => field.field)).not.toContain('$nodeRemainingDays');
    const raw = JSON.stringify([{ field: 'process_code', order: 'asc' }, { field: 'region_code', order: 'asc' }, { field: 'users.password', order: 'desc' }, { field: 'task_name', order: 'asc' }]);
    expect(parseGrouping(raw, limited)).toEqual({ rules: [{ field: 'process_code', order: 'asc' }], invalid: true });
    expect(serializeGrouping([], limited)).toBeNull();
  });
});
