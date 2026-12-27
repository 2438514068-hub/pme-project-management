import { describe, it, expect } from 'vitest';
import {
  emptyWorkspaceScope,
  normalizeWorkspaceScope,
  processOptions,
  regionOptions,
  workspaceScopeFilter,
  usesAdvancedListFilters,
} from '../../src/project/workspace-scope';
import { globalTaskFilterFields, projectFilterFields, parseTaskFilter, scopedOverviewListLink, buildTaskRuleFilters } from '../../src/project/task-query';

describe('顶端数据范围筛选（制程 / 区域）', () => {
  it('项目、任务、我的任务及排期页面统一使用高级筛选', () => {
    for (const route of ['/projects', '/projects/123', '/tasks', '/tasks/show/123', '/mine', '/schedule']) {
      expect(usesAdvancedListFilters(route)).toBe(true);
    }
    for (const route of ['/overview', '/workbench', '/dispatch', '/projects-other']) {
      expect(usesAdvancedListFilters(route)).toBe(false);
    }
  });

  it('工作概览跳转时保留指标条件，将范围转换为可见的高级筛选', () => {
    const scope = { processCode: 'CF', regionCode: 'Q' };
    for (const [route, key, fields, expected] of [
      ['/projects', 'pf', projectFilterFields, ['process_code', 'region_code']],
      ['/tasks', 'tf', globalTaskFilterFields, ['project.process_code', 'project.region_code']],
    ] as const) {
      const link = new URL(scopedOverviewListLink(`${route}?status=completed`, scope), 'http://localhost');
      expect(link.searchParams.get('status')).toBe('completed');
      const parsed = parseTaskFilter(link.searchParams.get(key), new Set(fields.map(field => field.key)), fields);
      expect(parsed.invalid).toBe(false);
      expect(parsed.state.rules.map(rule => rule.field)).toEqual(expected);
      expect(parsed.state.rules[1].join).toBe('and');
      expect(buildTaskRuleFilters(parsed.state, '2026-12-24', fields)).toEqual([{ operator: 'and', value: expected.map((field, index) => ({ field, operator: 'eq', value: index ? 'Q' : 'CF' })) }]);
    }
    expect(scopedOverviewListLink('/projects/123', scope)).toBe('/projects/123');
    expect(scopedOverviewListLink('/tasks', emptyWorkspaceScope)).toBe('/tasks?tf=');
  });
  it('选项与项目表单的制程、派工区域一致', () => {
    expect(processOptions).toEqual({ PME: 'PME', CF: 'CF', CB: 'CB', 'M/P': 'M/P' });
    expect(regionOptions).toEqual({ C: 'C', E: 'E', N: 'N', Q: 'Q' });
  });

  it('只接受合法选项，清理旧版部门/小组存储或非法值', () => {
    expect(normalizeWorkspaceScope({ departmentId: '1', groupId: '2' })).toEqual(emptyWorkspaceScope);
    expect(normalizeWorkspaceScope(null)).toEqual(emptyWorkspaceScope);
    expect(normalizeWorkspaceScope({ processCode: 'CB', regionCode: 'C' })).toEqual({
      processCode: 'CB',
      regionCode: 'C',
    });
    expect(normalizeWorkspaceScope({ processCode: 'toString', regionCode: 'Z' })).toEqual(emptyWorkspaceScope);
    expect(normalizeWorkspaceScope({ processCode: 1, regionCode: ['C'] })).toEqual(emptyWorkspaceScope);
  });

  it('项目按自身字段过滤，任务及其子表按所属项目过滤', () => {
    const scope = { processCode: 'CB', regionCode: 'C' };
    expect(workspaceScopeFilter('spm_projects', scope)).toEqual({ process_code: 'CB', region_code: 'C' });
    for (const resource of [
      'spm_project_tasks',
      'spm_project_milestones',
      'spm_project_stages',
      'spm_work_packages',
      'spm_deliverables',
      'spm_project_risks',
      'spm_project_members',
      'spm_project_kpis',
      'spm_change_logs',
      'spm_change_requests',
    ]) {
      expect(workspaceScopeFilter(resource, scope)).toEqual({
        'project.process_code': 'CB',
        'project.region_code': 'C',
      });
    }
  });

  it('仅选一项时只带该项条件，清空后不带条件，未知资源不受影响', () => {
    expect(workspaceScopeFilter('spm_projects', { processCode: 'M/P', regionCode: '' })).toEqual({
      process_code: 'M/P',
    });
    expect(workspaceScopeFilter('spm_project_tasks', { processCode: '', regionCode: 'N' })).toEqual({
      'project.region_code': 'N',
    });
    expect(workspaceScopeFilter('spm_projects', emptyWorkspaceScope)).toEqual({});
    expect(workspaceScopeFilter('spm_kpis', { processCode: 'CB', regionCode: 'C' })).toEqual({});
    expect(workspaceScopeFilter('spm_project_progress_snapshots', { processCode: 'CB', regionCode: 'C' })).toEqual({});
  });
});
