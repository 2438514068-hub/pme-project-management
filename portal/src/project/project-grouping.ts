import { R, type Project, effectiveProjectState, projectStates, projectPriorities, normalizeProjectPriority, progress } from './domain';
import { groupScalar, groupDate, groupEnum, groupRemaining, type RecordGroupField } from './record-grouping';
import { remainingDaysValue } from './schedule-countdown';
import type { SortField } from './list-sort';

export function projectGroupFields(read: (resource: string, field: string) => boolean): RecordGroupField<Project>[] {
  const fields: RecordGroupField<Project>[] = [];
  const own = (...keys: string[]) => keys.every(key => read(R.projects, key));
  const add = (field: string, label: string, kind: SortField['kind'], value: RecordGroupField<Project>['value'], permitted = own(field)) => {
    if (permitted) fields.push({ field, label, kind, value });
  };

  add('project_status', '项目状态', 'enum', (project, day) => groupEnum(effectiveProjectState(project, day), projectStates), own('project_status', 'planned_end_date'));
  for (const [field, label] of [['process_code', '制程'], ['region_code', '区域'], ['project_name', '项目名称'], ['project_no', '项目编号'], ['project_source', '项目来源'], ['project_background', '项目背景'], ['project_objective', '项目目标'], ['project_benefit', '项目收益']] as const) {
    add(field, label, 'text', project => groupScalar(project[field]));
  }
  add('priority_level', '重要紧急程度', 'enum', project => project.priority_level ? groupEnum(normalizeProjectPriority(project.priority_level), projectPriorities) : null);
  add('project_owner_id', '项目负责人', 'text', project => groupScalar(project.project_owner_id, (read('users', 'nickname') && project.project_owner?.nickname) || (read('users', 'username') && project.project_owner?.username) || '已分配（未显示姓名）'), own('project_owner_id') && (read('users', 'nickname') || read('users', 'username')));
  add('projectTypeId', '项目类型', 'text', project => {
    const type = project.project_type;
    const name = typeof type === 'string' ? type : type?.name;
    const id = project.projectTypeId ?? (typeof type === 'object' ? type?.id : type);
    return groupScalar(id ?? name, name || '未显示类型名称');
  }, own('project_type') && read('spm_project_types', 'name'));
  for (const [field, label] of [['start_date', '计划开始日期'], ['planned_end_date', '计划结束日期'], ['actual_start_date', '实际开始日期'], ['actual_end_date', '实际结束日期'], ['createdAt', '创建日期'], ['updatedAt', '更新日期']] as const) {
    add(field, label, 'date', project => groupDate(project[field]));
  }
  add('project_progress', '项目进度', 'number', project => project.project_progress == null ? null : groupScalar(progress(project.project_progress), `${progress(project.project_progress)}%`));
  add('budget_amount', '预算金额', 'number', project => project.budget_amount == null || !Number.isFinite(Number(project.budget_amount)) ? null : groupScalar(Number(project.budget_amount)));
  add('$projectRemainingDays', '剩余天数', 'number', (project, day) => groupRemaining(remainingDaysValue(project.planned_end_date, project.project_status, day)), own('planned_end_date', 'project_status'));
  return fields;
}
