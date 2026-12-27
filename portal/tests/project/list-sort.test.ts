import { describe, expect, it } from 'vitest';
import { listSortFields, parseListSort, requiresLoadedSort, serializeListSort, sortLoadedRecords, stableListSort } from '../../src/project/list-sort';
import { R, type Task } from '../../src/project/domain';
import { ganttRows } from '../../src/project/gantt-domain';
import { taskSearch } from '../../src/project/task-search';

describe('多级排序', () => {
  it('按权限和页面范围提供合法字段，并保留优先级与方向', () => {
    const fields = listSortFields(R.tasks, false, (resource, field) => field !== 'task_progress' && !(resource === R.projects && field === 'region_code'));
    expect(fields.map(field => field.field)).toContain('project.process_code');
    expect(fields.map(field => field.field)).not.toContain('project.region_code');
    expect(fields.map(field => field.field)).not.toContain('task_progress');
    const rules = [{ field: 'process_code', order: 'asc' as const }, { field: 'task_name', order: 'desc' as const }];
    expect(parseListSort(serializeListSort(rules, fields), fields)).toEqual({ rules, invalid: false });
    expect(stableListSort(rules)).toEqual([...rules, { field: 'id', order: 'asc' }]);
    expect(listSortFields(R.tasks, true, () => true).some(field => field.field === 'project.process_code')).toBe(false);
  });

  it('篡改参数、重复字段及无权限字段均不会进入服务端排序', () => {
    const fields = listSortFields(R.projects, false, (_, field) => field !== 'budget_amount');
    const raw = JSON.stringify([{ field: 'project_name', order: 'desc' }, { field: 'project_name', order: 'asc' }, { field: 'budget_amount', order: 'asc' }, { field: 'users.password', order: 'desc' }, { field: 'region_code', order: 'invalid' }]);
    expect(parseListSort(raw, fields)).toEqual({ rules: [{ field: 'project_name', order: 'desc' }], invalid: true });
    expect(parseListSort('{', fields)).toEqual({ rules: [], invalid: true });
    expect(serializeListSort([], fields)).toBe('');
  });

  it('任务切换范围保留排序，清除分页', () => {
    const params = new URLSearchParams({ ts: '[{"field":"task_name","order":"desc"}]', page: '3', view: 'list' });
    const next = new URLSearchParams(taskSearch(params, 'tasks', 'mine'));
    expect(next.get('ts')).toBe(params.get('ts'));
    expect(next.has('page')).toBe(false);
  });

  it('甘特图保留服务器返回的同级任务顺序和父子层级', () => {
    const tasks = [
      { id: '3', project_id: 'p', parentId: '1', task_name: 'child', start_date: '2026-01-01' },
      { id: '2', project_id: 'p', task_name: 'second', start_date: '2026-02-01' },
      { id: '1', project_id: 'p', task_name: 'first', start_date: '2026-01-01' },
    ] as Task[];
    expect(ganttRows(tasks, new Set(), undefined, true).filter(row => row.kind === 'task').map(row => row.task.id)).toEqual(['2', '1', '3']);
    expect(ganttRows(tasks, new Set()).filter(row => row.kind === 'task').map(row => row.task.id)).toEqual(['1', '3', '2']);
  });

  it('按实际剩余天数排序，完成或缺失日期始终排在最后，支持次级条件', () => {
    const rows = [
      { id: '1', task_name: 'A', due_date: '2026-12-26', task_status: 'completed' },
      { id: '2', task_name: 'B', due_date: '2026-12-26', task_status: 'todo' },
      { id: '3', task_name: 'C', due_date: '2026-12-22', task_status: 'in_progress' },
      { id: '4', task_name: 'D', due_date: '2026-12-24', task_status: 'todo' },
      { id: '5', task_name: 'E', task_status: 'todo' },
      { id: '6', task_name: 'F', due_date: '2026-12-26', task_status: 'todo' },
    ];
    const rules = [{ field: '$taskRemainingDays', order: 'asc' as const }, { field: 'task_name', order: 'desc' as const }];
    expect(requiresLoadedSort(rules)).toBe(true);
    expect(sortLoadedRecords(rows, rules, '2026-12-24').map(row => row.id)).toEqual(['3', '4', '6', '2', '5', '1']);
    expect(sortLoadedRecords(rows, [{ ...rules[0], order: 'desc' }], '2026-12-24').map(row => row.id)).toEqual(['2', '6', '4', '3', '1', '5']);
    expect(listSortFields(R.tasks, false, (_, field) => field !== 'task_status').some(field => field.field === '$taskRemainingDays')).toBe(false);
    expect(listSortFields(R.tasks, false, (_, field) => field !== 'planned_finish_date').some(field => field.field === '$nodeRemainingDays')).toBe(false);
  });

  it('项目及当前节点的剩余天数和关联字段采用已加载的可读值', () => {
    const projects = [{ id: '1', planned_end_date: '2026-12-26', project_status: 'todo' }, { id: '2', planned_end_date: '2026-12-22', project_status: 'todo' }];
    expect(sortLoadedRecords(projects, [{ field: '$projectRemainingDays', order: 'asc' }], '2026-12-24').map(row => row.id)).toEqual(['2', '1']);
    const tasks = [{ id: '1', project: { project_name: 'B' }, milestones: [{ id: 'm1', status: 'in_progress', planned_finish_date: '2026-12-29' }, { id: 'm2', status: 'todo', planned_finish_date: '2026-12-22' }] }, { id: '2', project: { project_name: 'A' }, milestones: [{ id: 'm3', status: 'todo', planned_finish_date: '2026-12-24' }] }];
    expect(sortLoadedRecords(tasks, [{ field: '$nodeRemainingDays', order: 'asc' }], '2026-12-24').map(row => row.id)).toEqual(['2', '1']);
    expect(sortLoadedRecords(tasks, [{ field: 'project.project_name', order: 'asc' }]).map(row => row.id)).toEqual(['2', '1']);
  });
});
