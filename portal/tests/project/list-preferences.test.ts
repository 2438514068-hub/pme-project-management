import { describe, expect, it } from 'vitest';
import { effectiveListConfiguration } from '../../src/project/list-preferences-api';
import { taskSearch } from '../../src/project/task-search';

describe('账号筛选排序设置与临时链接', () => {
  const saved = { filter: '{"v":1,"match":"all","rules":[{"field":"task_name","operator":"contains","value":"个人条件"}]}', sort: '[{"field":"due_date","order":"asc"}]' };
  it('直接进入列表恢复账号设置，空配置恢复默认', () => {
    expect(effectiveListConfiguration(new URLSearchParams(), 'tf', 'ts', saved)).toEqual(saved);
    expect(effectiveListConfiguration(new URLSearchParams(), 'tf', 'ts')).toEqual({ filter: null, sort: null });
  });
  it('临时链接只覆盖指定配置，不修改账号原配置', () => {
    expect(effectiveListConfiguration(new URLSearchParams('tf='), 'tf', 'ts', saved)).toEqual({ filter: null, sort: saved.sort });
    const link = new URLSearchParams({ tf: 'temporary', ts: 'temporary-sort' });
    expect(effectiveListConfiguration(link, 'tf', 'ts', saved)).toEqual({ filter: 'temporary', sort: 'temporary-sort' });
    expect(saved.filter).toContain('个人条件');
  });
  it('临时空筛选在任务范围切换时仍然保留', () => {
    expect(new URLSearchParams(taskSearch(new URLSearchParams('tf=&page=3'), 'tasks', 'mine')).has('tf')).toBe(true);
  });
});
