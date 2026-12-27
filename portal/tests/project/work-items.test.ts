import { expect, it } from 'vitest';
import { approvalQueue, progressLabels, samePerson } from '../../src/project/work-items';

it('任务执行进度独立于里程碑', () => {
  const milestone = { id: 5, milestone_name: '安装', project_id: 2, status: 'in_progress', milestone_progress: 100 };
  expect(progressLabels({ milestones: [milestone], task_progress: 35 })).toEqual({ execution: '35%', milestone: '100%' });
  expect(progressLabels({ milestones: [milestone] }).execution).toBe('未填报');
});
it('区分零进度与未填报，未关联时仍保留执行进度', () => {
  expect(progressLabels({ task_progress: 0 })).toEqual({ execution: '0%', milestone: '未填报' });
  expect(progressLabels({ task_progress: 45 }).execution).toBe('45%');
});
it('仅本人被指派的已提交申请计入个人待审', () => {
  expect(approvalQueue({ status: 'submitted', currentApproverId: 7 }, '7')).toBe('mine');
  expect(approvalQueue({ status: 'submitted', currentApproverId: 8 }, '7')).toBe('other');
  expect(approvalQueue({ status: 'approved', currentApproverId: 7 }, '7')).toBe('none');
});
it('共享申请与身份尚未加载分别处理', () => {
  expect(approvalQueue({ status: 'submitted' }, '7')).toBe('shared');
  expect(approvalQueue({ status: 'submitted' }, '')).toBe('none');
  expect(samePerson(undefined, '')).toBe(false);
  expect(samePerson(7, '7')).toBe(true);
});

it('保留里程碑多行进展文本', () => {
  expect(progressLabels({
    milestones: [{ id: 5, milestone_name: '安装', project_id: 2, status: 'in_progress', milestone_progress: '完成安装\n等待验收' }],
  }).milestone).toBe('完成安装\n等待验收');
});
