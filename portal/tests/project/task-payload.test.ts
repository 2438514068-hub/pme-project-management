import { describe, expect, it } from 'vitest';
import { buildTaskPayload, parentOptions, taskDateError } from '../../src/project/task-payload';

const base = {
  kind: 'task' as const,
  isCreate: false,
  canManage: true,
  allowed: () => true,
  dirtyFields: {},
  currentDay: '2026-12-17',
};

describe('任务和里程碑表单', () => {
  it('保留任务旧优先级码、任务负责人及副手与卡点，不提交已移除的执行人及旧关系', () => {
    const fields = {
      project_id: 1, task_name: '试制', task_status: 'todo',
      priority_level: 'medium', process_code: 'CF', region_code: 'E',
      task_owner_id: 3, deputy_owner_id: 4,
      description_text: '背景', task_benefit: '收益',
      sample_blocker: '待交付', kanban_task_status_sort: 0,
    };
    const values = {
      ...fields, owner_id: 2, sampleTeamId: '8', parentId: 5, predecessorId: 6, workPackageId: 9,
      sample_blocker: ' 待交付 ', task_progress: 77, milestone: { id: 7 }, milestones: ['7', '8'],
      task_owner: { id: 3 }, progress_evidence: [], completion_evidence: null,
    };
    expect(buildTaskPayload({ ...base, values, isCreate: true, dirtyFields: { milestones: true } })).toEqual(fields);
  });

  it('修改背景不会重写原项目、小组、旧成员、旧里程碑或附件', () => {
    const values = {
      project_id: null, sampleTeamId: null, owner_id: 4, task_owner_id: 2, deputy_owner_id: 3,
      milestone_id: 7, description_text: ' 新背景 ', progress_evidence: [{ id: 5 }],
    };
    const dirtyFields = { project_id: true, sampleTeamId: true, description_text: true };
    expect(buildTaskPayload({ ...base, values, dirtyFields })).toEqual({ description_text: '新背景' });
  });

  it('协作者仅提交许可字段；删除全部佐证传空数组、文件仅传 id', () => {
    const values = {
      task_status: 'completed', description_text: '背景', sample_blocker: '',
      actual_start_date: '2026-12-15', completed_date: '2026-12-16',
      progress_evidence: [], completion_evidence: [{ id: 9, filename: 'test.png' }],
      due_date: '2026-12-18', task_owner_id: 2, priority_level: 'high', task_progress: 55,
    };
    const dirtyFields = Object.fromEntries(Object.keys(values).map((key) => [key, true]));
    const input = { ...base, values, dirtyFields, canManage: false };
    expect(buildTaskPayload(input)).toEqual({
      task_status: 'completed', description_text: '背景', sample_blocker: null,
      actual_start_date: '2026-12-15', completed_date: '2026-12-16',
      progress_evidence: [], completion_evidence: [{ id: 9 }],
    });
    expect(buildTaskPayload({ ...input, allowed: (key) => key === 'task_status' }))
      .toEqual({ task_status: 'completed' });
  });

  it('按可写的计划完成日期更新剩余天数，不修改原表单', () => {
    const values = { due_date: '2026-12-20', remaining_days: 22 };
    const input = { ...base, values, dirtyFields: { due_date: true } };
    expect(buildTaskPayload(input)).toEqual({ due_date: values.due_date, remaining_days: 3 });
    expect(buildTaskPayload({ ...input, allowed: (key) => key !== 'remaining_days' }))
      .toEqual({ due_date: values.due_date });
    expect(buildTaskPayload({ ...input, values: { due_date: '2026-12-10' } }).remaining_days).toBe(0);
    expect(buildTaskPayload({ ...input, values: { due_date: '' } })).toEqual({ due_date: null, remaining_days: null });
    expect(values.remaining_days).toBe(22);
  });

  it('里程碑仅提交名称、状态、收益、责任人、计划与实际日期和完成佐证，忽略旧字段与关系', () => {
    const values = {
      project_id: 2, task_id: 9, milestone_name: '样机装配完成', status: 'in_progress',
      milestone_benefit: ' 缩短装配周期，提升一次合格率 ',
      owner_id: 5, planned_start_date: '2026-12-10', planned_finish_date: '2026-12-20',
      actual_start_date: '2026-12-11', actual_finish_date: '2026-12-19',
      completion_evidence: [{ id: 11, filename: '装配验收.pdf' }],
      remark: '旧备注', progress_evidence: [{ id: 8 }], milestone_progress: '50',
      forecast_finish_date: '2026-12-21', tasks: [{ id: 9 }], completion_criteria: 'legacy',
    };
    const dirtyFields = Object.fromEntries(Object.keys(values).map((key) => [key, true]));
    expect(buildTaskPayload({ ...base, kind: 'milestone', values, dirtyFields })).toEqual({
      task_id: 9, milestone_name: '样机装配完成', status: 'in_progress',
      milestone_benefit: '缩短装配周期，提升一次合格率',
      owner_id: 5, planned_start_date: '2026-12-10', planned_finish_date: '2026-12-20',
      actual_start_date: '2026-12-11', actual_finish_date: '2026-12-19',
      completion_evidence: [{ id: 11 }],
    });
  });

  it('新建里程碑始终带上所属任务与项目，忽略嵌套任务关系', () => {
    expect(buildTaskPayload({
      ...base, kind: 'milestone', isCreate: true,
      values: { task_id: 42, project_id: 2, milestone_name: '安装', tasks: [{ id: 7 }] },
      dirtyFields: { task_id: true, project_id: true, milestone_name: true, tasks: true },
    })).toEqual({ task_id: 42, project_id: 2, milestone_name: '安装' });
  });

  it.each([
    ['task', 'start_date', 'due_date', 'completed_date'],
    ['milestone', 'planned_start_date', 'planned_finish_date', 'actual_finish_date'],
  ] as const)('%s 的实际日期与计划日期各自校验，允许提前完成和只改备注', (kind, start, end, finish) => {
    const values = {
      [start]: '2026-12-10', [end]: '2026-12-12', actual_start_date: '2026-12-01', [finish]: '2026-12-02',
    };
    expect(taskDateError(kind, values, values)).toBeUndefined();
    const invalid = { ...values, [end]: '2026-12-08', [finish]: '2026-11-30' };
    expect(taskDateError(kind, invalid, { [end]: invalid[end] })).toContain('计划完成日期');
    expect(taskDateError(kind, invalid, { [finish]: invalid[finish] })).toContain('实际完成日期');
    expect(taskDateError(kind, invalid, { milestone_benefit: '补充' })).toBeUndefined();
  });

  it('父任务选项排除自身及所有已知子孙，兼容字符串和数字主键', () => {
    expect(parentOptions([
      { id: 3, parentId: 2, task_name: '孙任务' },
      { id: 1, task_name: '本任务' },
      { id: '2', parentId: '1', task_name: '子任务' },
      { id: 4, task_name: '其他任务' },
    ], '1')).toEqual({ 4: '其他任务' });
  });
});
