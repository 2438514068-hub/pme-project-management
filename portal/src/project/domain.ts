export type Id = string | number;
export interface Person {
  id: Id;
  nickname?: string;
  username?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
}
export interface Project {
  id: Id;
  project_name: string;
  project_type?: string | { id?: Id; name?: string } | null;
  projectTypeId?: Id | null;
  project_source?: string;
  project_no?: string;
  archived?: boolean;
  project_status: string;
  priority_level: string;
  project_progress: number;
  start_date?: string;
  planned_end_date?: string;
  actual_start_date?: string;
  actual_end_date?: string;
  process_code?: string;
  region_code?: string;
  project_background?: string;
  project_objective?: string;
  project_benefit?: string;
  sample_criteria?: string;
  completion_evidence?: import('@/extensions/nocobase-file-upload/types').NocoBaseFileRecord[];
  project_owner_id?: Id | null;
  project_owner?: Person;
  project_deputy_owner_id?: Id | null;
  project_deputy_owner?: Person;
  order_id?: Id | null;
  order?: { id?: Id; order_no?: string; title?: string };
  requestId?: Id | null;
  request?: { id?: Id; request_no?: string; title?: string };
  members?: unknown[];
  budget_amount?: number;
  createdAt?: string;
  createdBy?: Person;
  updatedAt?: string;
  updatedBy?: Person;
}
export interface Task {
  id: Id;
  task_name: string;
  workPackageId?: Id | null;
  predecessorId?: Id | null;
  predecessor?: Task;
  parent?: Task;
  work_package?: { title?: string };
  kanban_task_status_sort?: number;
  task_owner_id?: Id | null;
  task_owner?: Person;
  task_progress?: number | null;
  project_id: Id;
  project?: Project;
  task_status: string;
  priority_level: string;
  start_date?: string;
  due_date?: string;
  completed_date?: string;
  actual_start_date?: string;
  process_code?: string;
  region_code?: string;
  deputy_owner_id?: Id | null;
  deputy_owner?: Person;
  task_benefit?: string;
  remaining_days?: number;
  progress_evidence?: import('@/extensions/nocobase-file-upload/types').NocoBaseFileRecord[];
  completion_evidence?: import('@/extensions/nocobase-file-upload/types').NocoBaseFileRecord[];
  milestone_id?: Id | null;
  milestone?: Milestone;
  /** New relation shape. Older API responses may still provide milestone_id/milestone. */
  milestones?: Milestone[];
  parentId?: Id | null;
  description_text?: string;
  sample_blocker?: string;
  createdBy?: Person;
  updatedBy?: Person;
  createdAt?: string;
  updatedAt?: string;
}
export interface Milestone {
  id: Id;
  project_id: Id;
  project?: Project;
  task_id?: Id | null;
  task?: Task;
  tasks?: Task[];
  milestone_name: string;
  planned_finish_date?: string;
  actual_start_date?: string;
  createdAt?: string;
  createdBy?: Person;
  updatedAt?: string;
  updatedBy?: Person;
  actual_finish_date?: string;
  owner_id?: Id;
  owner?: Person;
  completion_criteria?: string;
  milestone_background?: string;
  milestone_progress?: number | string | null;
  milestone_benefit?: string;
  planned_start_date?: string;
  status: string;
  progress_evidence?: import('@/extensions/nocobase-file-upload/types').NocoBaseFileRecord[];
  completion_evidence?: import('@/extensions/nocobase-file-upload/types').NocoBaseFileRecord[];
  remark?: string;
}
export interface ProgressSnapshot {
  id: Id;
  project_id: Id;
  snapshot_date?: string;
  progress?: number;
  note?: string;
}
export interface Member {
  id: Id;
  project_id: Id;
  employee_id: Id;
  employee?: Person;
  project_role?: string;
  role_type?: string;
  join_date?: string;
  leave_date?: string;
  remark?: string;
}
export interface Comment {
  id: Id;
  task_id: Id;
  content: string;
  createdAt?: string;
  createdBy?: Person;
}
export const R = {
  projects: 'spm_projects',
  tasks: 'spm_project_tasks',
  milestones: 'spm_project_milestones',
  members: 'spm_project_members',
  comments: 'spm_task_comments',
} as const;
export const workStates = {
  todo: '待开始',
  in_progress: '进行中',
  completed: '已完成',
  cancelled: '已取消',
} as const;
export const displayStates = {
  todo: '待开始',
  in_progress: '进行中',
  overdue: '已逾期',
  completed: '已完成',
  cancelled: '已取消',
} as const;
export const projectStates = displayStates;
export const taskStates = workStates;
export const taskDisplayStates = displayStates;
export type TaskDisplayState = keyof typeof taskDisplayStates;
export type WorkState = keyof typeof workStates;
// Project priority uses its own four-quadrant keys. Task priority keeps `priorities`.
export const projectPriorities = {
  important_urgent: '重要紧急',
  important_not_urgent: '重要不紧急',
  urgent_not_important: '紧急不重要',
  not_important_not_urgent: '不紧急不重要',
};
export const priorities = {
  urgent: projectPriorities.important_urgent,
  high: projectPriorities.important_not_urgent,
  medium: projectPriorities.urgent_not_important,
  low: projectPriorities.not_important_not_urgent,
};
export type ProjectPriorityKey = keyof typeof projectPriorities;
export const defaultProjectPriority: ProjectPriorityKey = 'urgent_not_important';
const legacyProjectPriorities: Record<string, ProjectPriorityKey> = {
  urgent: 'important_urgent',
  high: 'important_not_urgent',
  medium: 'urgent_not_important',
  low: 'not_important_not_urgent',
};
export function normalizeProjectPriority(value: unknown): ProjectPriorityKey {
  if (typeof value === 'string') {
    if (Object.prototype.hasOwnProperty.call(projectPriorities, value))
      return value as ProjectPriorityKey;
    if (Object.prototype.hasOwnProperty.call(legacyProjectPriorities, value))
      return legacyProjectPriorities[value];
  }
  return defaultProjectPriority;
}
export const projectPriorityLabel = (value: unknown) =>
  projectPriorities[normalizeProjectPriority(value)];
export const milestoneStates = {
  planned: '已计划',
  in_progress: '进行中',
  completed: '已完成',
};
const businessDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
export const today = (now = new Date()) => businessDayFormatter.format(now);
export const dayNumber = (date?: string) =>
  date ? Date.parse(date.slice(0, 10) + 'T00:00:00Z') / 86400000 : NaN;
export const isoDay = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);
export const dateLabel = (date?: string | null) => (date ? date.slice(0, 10).replaceAll('-', '.') : '未安排');
export const nameOf = (person?: Person) =>
  person?.nickname || person?.fullName || person?.firstName || person?.username || '待安排';
export const taskLocationLabel = (task: Pick<Task, 'process_code' | 'region_code'>) => {
  const process = task.process_code?.trim();
  const region = task.region_code?.trim();
  return process && region ? `${process}-${region}` : '未设置';
};
export const progress = (value?: number) => Math.max(0, Math.min(100, Math.round(Number(value || 0) * 100)));
export const taskProgress = (task: Pick<Task, 'task_progress'>) => {
  return task.task_progress != null && Number.isFinite(Number(task.task_progress))
    ? Math.max(0, Math.min(100, Number(task.task_progress)))
    : undefined;
};
export function taskMilestones(task: Pick<Task, 'milestones'>) {
  return task.milestones ?? [];
}
/** Pick one stable primary node: active work first, then upcoming work, then settled work. */
export function currentTaskMilestone(task: Pick<Task, 'milestones'>) {
  const rank = (status?: string) =>
    status === 'in_progress' ? 0 : status === 'completed' || status === 'cancelled' ? 2 : 1;
  return [...taskMilestones(task)].sort((left, right) => {
    const leftRank = rank(left.status);
    const rightRank = rank(right.status);
    if (leftRank !== rightRank) return leftRank - rightRank;
    const leftDate = left.planned_finish_date?.slice(0, 10) || '';
    const rightDate = right.planned_finish_date?.slice(0, 10) || '';
    if (leftDate !== rightDate) {
      if (!leftDate) return 1;
      if (!rightDate) return -1;
      return leftRank === 2 ? rightDate.localeCompare(leftDate) : leftDate.localeCompare(rightDate);
    }
    return String(left.id).localeCompare(String(right.id), undefined, { numeric: true });
  })[0];
}
export const late = (date: string | undefined, status: string) =>
  Boolean(date && date.slice(0, 10) < today() && !['completed', 'cancelled'].includes(status));

/** Derive the displayed state without writing a date-dependent value into task_status. */
export function effectiveTaskState(
  task: Pick<Task, 'task_status' | 'due_date'>,
  currentDay = today(),
): TaskDisplayState {
  if (task.task_status === 'completed' || task.task_status === 'cancelled') return task.task_status;
  const base = task.task_status === 'in_progress' ? 'in_progress' : 'todo';
  return task.due_date && task.due_date.slice(0, 10) < currentDay ? 'overdue' : base;
}

export const taskOverdue = (task: Pick<Task, 'task_status' | 'due_date'>, currentDay = today()) =>
  effectiveTaskState(task, currentDay) === 'overdue';

/** Projects and tasks share the same stored states and overdue calculation. */
export function effectiveProjectState(
  project: Pick<Project, 'project_status' | 'planned_end_date'>,
  currentDay = today(),
): TaskDisplayState {
  if (project.project_status === 'completed' || project.project_status === 'cancelled') return project.project_status;
  if (project.planned_end_date && project.planned_end_date.slice(0, 10) < currentDay) return 'overdue';
  return project.project_status === 'in_progress' ? 'in_progress' : 'todo';
}

export const projectOverdue = (project: Pick<Project, 'project_status' | 'planned_end_date'>, currentDay = today()) =>
  effectiveProjectState(project, currentDay) === 'overdue';

export const milestoneOverdue = (milestone: Pick<Milestone, 'status' | 'planned_finish_date'>) =>
  late(milestone.planned_finish_date, milestone.status);
export function taskProgressLabel(task: Pick<Task, 'task_progress'>) {
  if (task.task_progress == null || !Number.isFinite(Number(task.task_progress))) return '未填报';
  return `${Math.max(0, Math.min(100, Number(task.task_progress)))}%`;
}
export function scheduleDays(start?: string, end?: string) {
  return Math.max(1, dayNumber(end) - dayNumber(start) + 1) || 1;
}
export function validDates(start?: string, end?: string) {
  return !start || !end || start <= end;
}
export function safeReturn(value: unknown, fallback: string) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : fallback;
}
export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : '操作未完成，请重试';
}
export function calendarCells(month: string) {
  const first = dayNumber(month + '-01');
  const weekday = (new Date(first * 86400000).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => isoDay(first - weekday + i));
}
