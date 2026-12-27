import { expect, it } from 'vitest';
import { taskSearch } from '../../src/project/task-search';

it('从排期进入个人任务保留甘特图和制程，清除冲突条件并重置页码', () => {
  const input = new URLSearchParams('q=试装&team=2&unassigned=1&page=4');
  const next = new URLSearchParams(taskSearch(input, 'schedule', 'mine'));
  expect(Object.fromEntries(next)).toEqual({ q: '试装', team: '2', view: 'timeline' });
  expect(input.get('page')).toBe('4');
});

it('保留手动选择的视图和派工筛选', () => {
  const input = new URLSearchParams('view=calendar&month=2026-12&unassigned=1');
  const next = new URLSearchParams(taskSearch(input, 'schedule', 'teams'));
  expect(Object.fromEntries(next)).toEqual(Object.fromEntries(input));
});

it('从排期进入个人任务时保留高级条件，并重置冲突的页码和范围', () => {
  const value = encodeURIComponent('{"v":1,"match":"all","rules":[]}');
  const input = new URLSearchParams('tf=' + value + '&page=4&unassigned=1');
  const next = new URLSearchParams(taskSearch(input, 'schedule', 'mine'));
  expect(next.get('tf')).toBe(decodeURIComponent(value));
  expect(next.get('view')).toBe('timeline');
  expect(next.has('unassigned')).toBe(false);
  expect(next.has('page')).toBe(false);
});

it('在任务范围之间切换时保留由指标卡带入的到期筛选', () => {
  const input = new URLSearchParams('due=today&view=list');
  expect(Object.fromEntries(new URLSearchParams(taskSearch(input, 'tasks', 'mine')))).toEqual({
    due: 'today',
    view: 'list',
  });
  expect(Object.fromEntries(new URLSearchParams(taskSearch(input, 'mine', 'tasks')))).toEqual({
    due: 'today',
    view: 'list',
  });
});
