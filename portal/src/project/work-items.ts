import { taskMilestones, type Id, type Task } from './domain';
import type { ProjectRequest } from './w1';

function percent(value?: number | null) {
  if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) return '未填报';
  return `${Math.min(100, Math.max(0, Number(value)))}%`;
}

export function progressLabels(task: Pick<Task, 'task_progress' | 'milestones'>) {
  const milestones = taskMilestones(task);
  const current =
    milestones.find((m) => m.status === 'in_progress') ??
    milestones.find((m) => m.status !== 'completed') ??
    milestones[milestones.length - 1];
  const progress = current?.milestone_progress;
  const milestone = typeof progress === 'string' ? progress.trim() || '未填报' : percent(progress);
  return { execution: percent(task.task_progress), milestone };
}

export function samePerson(id: Id | null | undefined, me: string) {
  return Boolean(me && id != null && String(id) === me);
}

export function approvalQueue(row: Pick<ProjectRequest, 'status' | 'currentApproverId' | 'current_approver'>, me: string) {
  if (!me || row.status !== 'submitted') return 'none';
  const id = row.currentApproverId ?? row.current_approver?.id;
  if (id == null || id === '') return 'shared';
  return samePerson(id, me) ? 'mine' : 'other';
}
