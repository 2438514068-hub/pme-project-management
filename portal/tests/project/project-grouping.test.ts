import { describe, expect, it } from 'vitest';
import type { Project } from '../../src/project/domain';
import { projectGroupFields } from '../../src/project/project-grouping';
import { groupRecords, parseGrouping, serializeGrouping } from '../../src/project/record-grouping';

const project = (id: string, fields: Partial<Project> = {}): Project => ({ id, project_name: `项目 ${id}`, project_status: 'todo', project_progress: 0, priority_level: 'important_urgent', ...fields });

describe('项目多级分组', () => {
  const fields = projectGroupFields(() => true);
  it('按制程和区域构建完整分组，保留组内排序且不遗漏记录', () => {
    const records = [project('3', { process_code: 'CF', region_code: 'Q' }), project('2', { process_code: 'CF', region_code: 'C' }), project('1', { process_code: 'CF', region_code: 'Q' }), project('4')];
    const groups = groupRecords(records, [{ field: 'process_code', order: 'asc' }, { field: 'region_code', order: 'desc' }], fields, '2026-12-27');
    expect(groups.map(item => [item.label, item.count])).toEqual([['CF', 3], ['未设置', 1]]);
    expect(groups[0].children.map(item => [item.label, item.records.map(record => record.id)])).toEqual([['Q', ['3', '1']], ['C', ['2']]]);
  });

  it('同名负责人和类型以实际记录标识区分，并正确计算剩余天数', () => {
    const records = [project('1', { project_owner_id: '11', project_owner: { id: '11', nickname: '同名' }, project_type: { id: 'a', name: '类型甲' }, planned_end_date: '2026-12-25' }), project('2', { project_owner_id: '22', project_owner: { id: '22', nickname: '同名' }, project_type: { id: 'b', name: '类型甲' }, planned_end_date: '2026-12-27' }), project('3', { project_status: 'completed', planned_end_date: '2026-12-25' })];
    for (const field of ['project_owner_id', 'projectTypeId']) {
      const groups = groupRecords(records, [{ field, order: 'asc' }], fields, '2026-12-27');
      expect(groups.map(group => group.count)).toEqual([1, 1, 1]);
      expect(groups[0].key).not.toBe(groups[1].key);
    }
    expect(groupRecords(records, [{ field: '$projectRemainingDays', order: 'asc' }], fields, '2026-12-27').map(group => group.label)).toEqual(['已逾期 2 天', '今天到期', '未设置']);
  });

  it('拒绝超出当前读取权限和跨资源的字段', () => {
    const limited = projectGroupFields((resource, field) => resource !== 'users' && field !== 'budget_amount' && field !== 'project_status');
    const raw = JSON.stringify([{ field: 'budget_amount', order: 'asc' }, { field: 'task_name', order: 'asc' }, { field: 'region_code', order: 'asc' }]);
    expect(parseGrouping(raw, limited)).toEqual({ rules: [{ field: 'region_code', order: 'asc' }], invalid: true });
    expect(limited.map(field => field.field)).not.toContain('project_owner_id');
    expect(limited.map(field => field.field)).not.toContain('$projectRemainingDays');
    expect(serializeGrouping([], fields)).toBeNull();
  });
});
