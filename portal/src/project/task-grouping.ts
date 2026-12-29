import { R, type Task, effectiveTaskState, currentTaskMilestone, taskDisplayStates, priorities, taskProgress } from './domain';
import { remainingDaysValue } from './schedule-countdown';
import type { SortField } from './list-sort';
import { groupScalar as scalar, groupDate as date, groupRemaining as remaining, groupEnum as enumValue, type RecordGroupField } from './record-grouping';

export type TaskGroupField = RecordGroupField<Task>;
type ReadField = (resource: string, field: string) => boolean;

/** Group only fields that the current role is permitted to read. Values are taken from already-authorized task rows. */
export function taskGroupFields(projectScoped: boolean, read: ReadField): TaskGroupField[] {
  const fields: TaskGroupField[] = [];
  const own = (...keys: string[]) => keys.every(key => read(R.tasks, key));
  const add = (field: string, label: string, kind: SortField['kind'], value: TaskGroupField['value'], permitted = own(field)) => {
    if (permitted) fields.push({ field, label, kind, value });
  };
  add('task_status', '任务状态', 'enum', (task, day) => enumValue(effectiveTaskState(task, day), taskDisplayStates), own('task_status', 'due_date'));
  for (const [key, label] of [['process_code', '制程'], ['region_code', '区域'], ['task_name', '任务名称'], ['sample_blocker', '卡点'], ['description_text', '任务背景'], ['task_benefit', '任务收益']] as const) {
    add(key, label, 'text', task => scalar(task[key]));
  }
  add('priority_level', '重要紧急程度', 'enum', task => enumValue(task.priority_level, priorities));
  for (const [id, relation, label] of [['task_owner_id', 'task_owner', '任务负责人'], ['deputy_owner_id', 'deputy_owner', '任务负责人_副手']] as const) {
    add(id, label, 'text', task => scalar(task[id], (read('users', 'nickname') && task[relation]?.nickname) || (read('users', 'username') && task[relation]?.username) || '已分配（未显示姓名）'), own(id) && (read('users', 'nickname') || read('users', 'username')));
  }
  if (!projectScoped) {
    add('project_id', '所属项目', 'text', task => scalar(task.project_id, task.project?.project_name || '未显示项目名称'), own('project_id') && read(R.projects, 'project_name'));
    for (const [key, label] of [['process_code', '所属项目制程'], ['region_code', '所属项目区域']] as const) {
      add(`project.${key}`, label, 'text', task => scalar(task.project?.[key]), own('project_id') && read(R.projects, key));
    }
  }
  const nodeReadable = own('milestones') && read(R.milestones, 'status') && read(R.milestones, 'planned_finish_date');
  add('milestones', '当前节点', 'text', task => { const node = currentTaskMilestone(task); return node ? scalar(node.id, node.milestone_name || '未显示节点名称') : null; }, nodeReadable && read(R.milestones, 'milestone_name'));
  add('$nodeDate', '节点截止日期', 'date', task => date(currentTaskMilestone(task)?.planned_finish_date), nodeReadable);
  add('$nodeRemainingDays', '节点剩余天数', 'number', (task, day) => { const node = currentTaskMilestone(task); return remaining(remainingDaysValue(node?.planned_finish_date, node?.status, day)); }, nodeReadable);
  add('workPackageId', '工作包', 'text', task => scalar(task.workPackageId, task.work_package?.title || '未显示工作包名称'), own('workPackageId') && read('spm_work_packages', 'title'));
  for (const [key, label] of [['start_date', '计划开始日期'], ['due_date', '任务截止日期'], ['actual_start_date', '实际开始日期'], ['completed_date', '实际完成日期'], ['createdAt', '创建日期'], ['updatedAt', '更新日期']] as const) add(key, label, 'date', task => date(task[key]));
  add('task_progress', '任务进度', 'number', task => { const progress = taskProgress(task); return progress === undefined ? null : scalar(progress, `${progress}%`); });
  add('$taskRemainingDays', '任务剩余天数', 'number', (task, day) => remaining(remainingDaysValue(task.due_date, task.task_status, day)), own('due_date', 'task_status'));
  return fields;
}

