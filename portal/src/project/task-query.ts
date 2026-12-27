import type { CrudFilters } from '@refinedev/core';
import { priorities, projectPriorities, projectStates, taskDisplayStates, today } from './domain';
import { taskDisplayStateKeys, taskStateFilters, projectStateFilters } from './overview-metrics';
import { processOptions, regionOptions, workspaceScopeFilter, type WorkspaceScope } from './workspace-scope';

export type TaskFilterKind = 'text' | 'enum' | 'relation' | 'date' | 'number';
export type TaskFilterOperator =
  | 'contains'
  | 'eq'
  | 'ne'
  | 'startsWith'
  | 'endsWith'
  | 'in'
  | 'nin'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'between'
  | 'null'
  | 'nnull';

export type TaskFilterField =
  | 'name' | 'employeeNo' | 'department' | 'process' | 'region' | 'category' | 'roles' | 'tasks' | 'duty' | 'expectation' | 'remark'
  | 'task_name'
  | 'description_text'
  | 'task_benefit'
  | 'sample_blocker'
  | 'task_status'
  | 'priority_level'
  | 'process_code'
  | 'region_code'
  | 'project.process_code'
  | 'project.region_code'
  | 'task_owner_id'
  | 'deputy_owner_id'
  | 'milestones'
  | 'workPackageId'
  | 'start_date'
  | 'due_date'
  | 'actual_start_date'
  | 'completed_date'
  | 'task_progress'
  | 'project_name' | 'project_no' | 'project_status' | 'projectTypeId' | 'project_owner_id' | 'project_progress' | 'planned_end_date' | 'actual_end_date' | 'project_source' | 'project_background' | 'project_objective' | 'project_benefit' | 'project_id' | 'budget_amount';

export interface TaskFilterFieldDefinition {
  key: TaskFilterField;
  label: string;
  kind: TaskFilterKind;
  queryField: string;
  options?: Record<string, string>;
  operators?: readonly TaskFilterOperator[];
  min?: number; max?: number; scale?: number;
}

export const taskFilterFields: readonly TaskFilterFieldDefinition[] = [
  { key: 'task_name', label: '任务名称', kind: 'text', queryField: 'task_name' },
  {
    key: 'task_status',
    label: '状态',
    kind: 'enum',
    queryField: 'task_status',
    options: taskDisplayStates,
    operators: ['eq', 'ne', 'in', 'nin'],
  },
  { key: 'priority_level', label: '重要紧急程度', kind: 'enum', queryField: 'priority_level', options: priorities },
  { key: 'process_code', label: '制程', kind: 'enum', queryField: 'process_code', options: processOptions },
  { key: 'region_code', label: '区域', kind: 'enum', queryField: 'region_code', options: regionOptions },
  { key: 'description_text', label: '任务背景', kind: 'text', queryField: 'description_text' },
  { key: 'task_benefit', label: '任务收益', kind: 'text', queryField: 'task_benefit' },
  { key: 'sample_blocker', label: '卡点', kind: 'text', queryField: 'sample_blocker' },
  { key: 'task_progress', label: '进度', kind: 'number', queryField: 'task_progress' },
  { key: 'start_date', label: '计划开始', kind: 'date', queryField: 'start_date' },
  { key: 'due_date', label: '计划完成', kind: 'date', queryField: 'due_date' },
  { key: 'actual_start_date', label: '实际开始', kind: 'date', queryField: 'actual_start_date' },
  { key: 'completed_date', label: '实际完成', kind: 'date', queryField: 'completed_date' },
  { key: 'task_owner_id', label: '任务负责人', kind: 'relation', queryField: 'task_owner_id' },
  { key: 'deputy_owner_id', label: '副手', kind: 'relation', queryField: 'deputy_owner_id' },
  { key: 'milestones', label: '关联里程碑', kind: 'relation', queryField: 'milestones.id' },
  { key: 'workPackageId', label: '工作包', kind: 'relation', queryField: 'workPackageId' },
];

export const projectFilterFields: readonly TaskFilterFieldDefinition[] = [
  { key: 'project_name', label: '项目名称', kind: 'text', queryField: 'project_name' },
  { key: 'project_no', label: '项目编号', kind: 'text', queryField: 'project_no' },
  { key: 'project_status', label: '状态', kind: 'enum', queryField: 'project_status', options: projectStates, operators: ['eq','ne','in','nin'] },
  { key: 'projectTypeId', label: '项目类型', kind: 'relation', queryField: 'project_type.id' },
  { key: 'project_owner_id', label: '项目负责人', kind: 'relation', queryField: 'project_owner_id' },
  { key: 'priority_level', label: '重要紧急程度', kind: 'enum', queryField: 'priority_level', options: projectPriorities },
  { key: 'process_code', label: '制程', kind: 'enum', queryField: 'process_code', options: processOptions },
  { key: 'region_code', label: '区域', kind: 'enum', queryField: 'region_code', options: regionOptions },
  { key: 'project_progress', label: '项目进度（%）', kind: 'number', queryField: 'project_progress', min: 0, max: 100, scale: 0.01 },
  { key: 'budget_amount', label: '预算金额', kind: 'number', queryField: 'budget_amount', min: 0, max: Number.MAX_SAFE_INTEGER },
  { key: 'start_date', label: '计划开始', kind: 'date', queryField: 'start_date' },
  { key: 'planned_end_date', label: '计划结束', kind: 'date', queryField: 'planned_end_date' },
  { key: 'actual_start_date', label: '实际开始', kind: 'date', queryField: 'actual_start_date' },
  { key: 'actual_end_date', label: '实际结束', kind: 'date', queryField: 'actual_end_date' },
  { key: 'project_source', label: '项目来源', kind: 'text', queryField: 'project_source' },
  { key: 'project_background', label: '项目背景', kind: 'text', queryField: 'project_background' },
  { key: 'project_objective', label: '项目目标', kind: 'text', queryField: 'project_objective' },
  { key: 'project_benefit', label: '项目收益', kind: 'text', queryField: 'project_benefit' },
];
export const globalTaskFilterFields: readonly TaskFilterFieldDefinition[] = [
  ...taskFilterFields,
  { key: 'project_id', label: '所属项目', kind: 'relation', queryField: 'project_id' },
  { key: 'project.process_code', label: '所属项目制程', kind: 'enum', queryField: 'project.process_code', options: processOptions },
  { key: 'project.region_code', label: '所属项目区域', kind: 'enum', queryField: 'project.region_code', options: regionOptions },
];

export function scopedOverviewListLink(to: string, scope: WorkspaceScope): string {
  const [pathname, search] = to.split('?');
  if (pathname !== '/projects' && pathname !== '/tasks') return to;
  const projects = pathname === '/projects';
  const definitions = projects ? projectFilterFields : globalTaskFilterFields;
  const allowed = new Set(definitions.map(field => field.key));
  const entries = Object.entries(workspaceScopeFilter(projects ? 'spm_projects' : 'spm_project_tasks', scope));
  const params = new URLSearchParams(search);
  const key = projects ? 'pf' : 'tf';
  const rules: TaskFilterRule[] = entries.map(([field, value], index) => ({
    id: `scope-${index}`, field: field as TaskFilterField, operator: 'eq', value,
    ...(index ? { join: 'and' as const } : {}),
  }));
  const value = serializeTaskFilter({ match: 'all', rules }, allowed, definitions);
  // A metric link is a temporary filter, even when the overview scope is empty.
  params.set(key, value || '');
  return `${pathname}?${params.toString()}`;
}

const operatorsFor = (kind: TaskFilterKind): TaskFilterOperator[] =>
  kind === 'text'
    ? ['contains', 'eq', 'ne', 'startsWith', 'endsWith', 'null', 'nnull']
    : kind === 'enum' || kind === 'relation'
      ? ['eq', 'ne', 'in', 'nin', 'null', 'nnull']
      : kind === 'date'
        ? ['eq', 'lt', 'lte', 'gt', 'gte', 'between', 'null', 'nnull']
        : ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'between', 'null', 'nnull'];

export function taskFieldOperators(field: Pick<TaskFilterFieldDefinition, 'kind' | 'operators'>) {
  return field.operators ? [...field.operators] : operatorsFor(field.kind);
}

export const taskFilterOperators: Record<TaskFilterKind, { value: TaskFilterOperator; label: string }[]> = {
  text: [
    { value: 'contains', label: '包含' },
    { value: 'eq', label: '等于' },
    { value: 'ne', label: '不等于' },
    { value: 'startsWith', label: '开头是' },
    { value: 'endsWith', label: '结尾是' },
    { value: 'null', label: '为空' },
    { value: 'nnull', label: '不为空' },
  ],
  enum: [
    { value: 'eq', label: '是' },
    { value: 'ne', label: '不是' },
    { value: 'in', label: '属于任一' },
    { value: 'nin', label: '不属于任一' },
    { value: 'null', label: '为空' },
    { value: 'nnull', label: '不为空' },
  ],
  relation: [
    { value: 'eq', label: '是' },
    { value: 'ne', label: '不是' },
    { value: 'in', label: '属于任一' },
    { value: 'nin', label: '不属于任一' },
    { value: 'null', label: '为空' },
    { value: 'nnull', label: '不为空' },
  ],
  date: [
    { value: 'eq', label: '等于' },
    { value: 'lt', label: '早于' },
    { value: 'lte', label: '不晚于' },
    { value: 'gt', label: '晚于' },
    { value: 'gte', label: '不早于' },
    { value: 'between', label: '介于' },
    { value: 'null', label: '为空' },
    { value: 'nnull', label: '不为空' },
  ],
  number: [
    { value: 'eq', label: '等于' },
    { value: 'ne', label: '不等于' },
    { value: 'lt', label: '小于' },
    { value: 'lte', label: '小于等于' },
    { value: 'gt', label: '大于' },
    { value: 'gte', label: '大于等于' },
    { value: 'between', label: '介于' },
    { value: 'null', label: '为空' },
    { value: 'nnull', label: '不为空' },
  ],
};

export type TaskFilterValue = string | string[] | undefined;
export interface TaskFilterRule {
  id: string;
  field: TaskFilterField;
  operator: TaskFilterOperator;
  value?: TaskFilterValue;
  join?: 'and' | 'or';
}
export interface TaskFilterState {
  match: 'all' | 'any';
  rules: TaskFilterRule[];
}

export const emptyTaskFilter: TaskFilterState = { match: 'all', rules: [] };
const MAX_RULES = 20;
const MAX_TEXT = 200;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RECORD_ID = /^[A-Za-z0-9_-]{1,80}$/;

function validDate(value: string) {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Convert an untrusted URL rule to the only shapes this editor can submit. */
function normalizeRule(rule: Omit<TaskFilterRule, 'id'>, allowed: ReadonlySet<TaskFilterField>, definitions: readonly TaskFilterFieldDefinition[] = taskFilterFields) {
  const field = definitions.find(field => field.key === rule.field);
  if (!field || !allowed.has(field.key)) return null;
  const kind = field.kind;
  const operator = rule.operator;
  if (!taskFieldOperators(field).includes(operator)) return null;
  if (operator === 'null' || operator === 'nnull') {
    return { field: field.key, operator, value: undefined } satisfies Omit<TaskFilterRule, 'id'>;
  }
  const raw = operator === 'between' || operator === 'in' || operator === 'nin' ? rule.value : normalizeScalar(rule.value);
  if (operator === 'in' || operator === 'nin') {
    if (!Array.isArray(raw) || !raw.length || raw.length > 100) return null;
    const values: string[] = [];
    for (const item of raw) {
      const value = normalizeScalar(item);
      if (!value || values.includes(value)) return null;
      if (kind === 'enum' && !Object.hasOwn(field.options || {}, value)) return null;
      if (kind === 'relation' && !RECORD_ID.test(value)) return null;
      values.push(value);
    }
    return { field: field.key, operator, value: values } satisfies Omit<TaskFilterRule, 'id'>;
  }
  if (operator === 'between') {
    if (!Array.isArray(raw) || raw.length !== 2) return null;
    const [from, to] = raw.map(normalizeScalar);
    if (!from || !to) return null;
    if (kind === 'date') {
      if (!validDate(from) || !validDate(to) || from > to) return null;
    } else {
      const low = Number(from), high = Number(to);
      if (!Number.isFinite(low) || !Number.isFinite(high) || low > high || low < (field.min ?? 0) || high > (field.max ?? 100)) return null;
    }
    return { field: field.key, operator, value: [from, to] } satisfies Omit<TaskFilterRule, 'id'>;
  }
  const value = raw;
  if (typeof value !== 'string' || !value) return null;
  if (kind === 'enum' && !Object.hasOwn(field.options || {}, value)) return null;
  if (kind === 'relation' && !RECORD_ID.test(value)) return null;
  if (kind === 'date' && !validDate(value)) return null;
  if (kind === 'number') {
    const number = Number(value);
    if (!Number.isFinite(number) || number < (field.min ?? 0) || number > (field.max ?? 100)) return null;
  }
  return { field: field.key, operator, value } satisfies Omit<TaskFilterRule, 'id'>;
}

function normalizeScalar(value: unknown) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text && text.length <= MAX_TEXT ? text : undefined;
}

export interface ParsedTaskFilter {
  state: TaskFilterState;
  invalid: boolean;
}

/** Invalid/expired URL rules never reach the server. Valid sibling rules remain usable. */
export function parseTaskFilter(
  raw: string | null,
  allowed: ReadonlySet<TaskFilterField> = new Set(taskFilterFields.map(field => field.key)),
  definitions: readonly TaskFilterFieldDefinition[] = taskFilterFields,
): ParsedTaskFilter {
  if (!raw) return { state: emptyTaskFilter, invalid: false };
  if (raw.length > 20000) return { state: emptyTaskFilter, invalid: true };
  let decoded: unknown;
  try {
    decoded = JSON.parse(raw);
  } catch {
    return { state: emptyTaskFilter, invalid: true };
  }
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return { state: emptyTaskFilter, invalid: true };
  }
  const input = decoded as Record<string, unknown>;
  if ((input.v !== 1 && input.v !== 2) || !Array.isArray(input.rules) || !['all', 'any'].includes(String(input.match)) || (input.v === 2 && !input.rules.length)) {
    return { state: emptyTaskFilter, invalid: true };
  }
  let invalid = input.rules.length > MAX_RULES;
  const rules: TaskFilterRule[] = [];
  const seen = new Set<string>();
  for (const candidate of input.rules.slice(0, MAX_RULES)) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      invalid = true;
      continue;
    }
    const rawRule = candidate as Record<string, unknown>;
    const normalized = normalizeRule({
      field: rawRule.field as TaskFilterField,
      operator: rawRule.operator as TaskFilterOperator,
      value: rawRule.value as TaskFilterValue,
    }, allowed, definitions);
    if (!normalized) {
      invalid = true;
      continue;
    }
    const join = input.v === 2 ? rawRule.join : undefined;
    if (input.v === 2 && rules.length && join !== 'and' && join !== 'or') { invalid = true; continue; }
    const signature = JSON.stringify([normalized.field, normalized.operator, normalized.value, join]);
    if (input.v === 1 && seen.has(signature)) continue;
    seen.add(signature);
    rules.push({ id: `rule-${rules.length + 1}`, ...normalized, ...(input.v === 2 && rules.length ? { join: join as "and" | "or" } : {}) });
  }
  return { state: { match: input.match as 'all' | 'any', rules }, invalid };
}

/** Only applied, normalized rules are serialized. Empty drafts never enter the URL. */
export function serializeTaskFilter(
  state: TaskFilterState,
  allowed: ReadonlySet<TaskFilterField> = new Set(taskFilterFields.map(field => field.key)),
  definitions: readonly TaskFilterFieldDefinition[] = taskFilterFields,
): string | null {
  const rules = state.rules.flatMap(rule => {
    const normalized = normalizeRule(rule, allowed, definitions);
    return normalized ? [{ field: normalized.field, operator: normalized.operator, ...(normalized.value === undefined ? {} : { value: normalized.value }) }] : [];
  });
  if (!rules.length || rules.length > MAX_RULES) return null;
  if (state.rules.some(rule => rule.join)) {
    return JSON.stringify({ v: 2, match: state.match, rules: rules.map((rule, index) => ({ ...rule, ...(index ? { join: state.rules[index].join || (state.match === 'any' ? 'or' : 'and') } : {}) })) });
  }
  return JSON.stringify({ v: 1, match: state.match, rules });
}

export function isIncompleteRule(rule: Pick<TaskFilterRule, 'operator' | 'value'>) {
  if (rule.operator === 'null' || rule.operator === 'nnull') return false;
  if (rule.operator === 'between') return !Array.isArray(rule.value) || rule.value.length !== 2 || rule.value.some(value => !value.trim());
  if (rule.operator === 'in' || rule.operator === 'nin') return !Array.isArray(rule.value) || !rule.value.length;
  return typeof rule.value !== 'string' || !rule.value.trim();
}

export function taskFormOperatorDefaults(operator: TaskFilterOperator): TaskFilterValue {
  if (operator === 'null' || operator === 'nnull') return undefined;
  if (operator === 'between') return ['', ''];
  if (operator === 'in' || operator === 'nin') return [];
  return '';
}

export function changeTaskRuleOperator(
  rule: TaskFilterRule,
  operator: TaskFilterOperator,
): TaskFilterRule {
  const wasList = rule.operator === 'in' || rule.operator === 'nin';
  const isList = operator === 'in' || operator === 'nin';
  const wasRange = rule.operator === 'between';
  const isRange = operator === 'between';
  let value: TaskFilterValue;
  if (operator === 'null' || operator === 'nnull') value = undefined;
  else if (isRange) {
    value = wasRange && Array.isArray(rule.value)
      ? rule.value
      : wasList && Array.isArray(rule.value)
        ? [rule.value[0] || '', '']
        : typeof rule.value === 'string' && rule.value ? [rule.value, ''] : ['', ''];
  } else if (isList) {
    value = wasList && Array.isArray(rule.value)
      ? rule.value
      : typeof rule.value === 'string' && rule.value ? [rule.value] : [];
  } else {
    value = wasList && Array.isArray(rule.value) ? rule.value[0] || '' : wasRange && Array.isArray(rule.value) ? rule.value[0] || '' : typeof rule.value === 'string' ? rule.value : '';
  }
  return { ...rule, operator, value };
}

export function taskRuleSummary(
  rule: TaskFilterRule,
  definition: TaskFilterFieldDefinition,
  options: Record<string, string> = definition.options || {},
) {
  const operator = taskFieldOperators(definition).map(value => taskFilterOperators[definition.kind].find(item => item.value === value)).find(item => item?.value === rule.operator)?.label || rule.operator;
  if (rule.operator === 'null' || rule.operator === 'nnull') return `${definition.label} ${operator}`;
  const unit = definition.kind === 'number' && ['task_progress','project_progress'].includes(definition.key) ? '%' : '';
  const label = (value: string) => {
    const text = options[value] || (definition.kind === 'relation' ? `记录 #${value}` : value);
    return text + unit;
  };
  if (Array.isArray(rule.value)) {
    if (rule.operator === 'between') return `${definition.label} ${operator} ${label(rule.value[0] || '')} 至 ${label(rule.value[1] || '')}`;
    return `${definition.label} ${operator} ${rule.value.map(label).join('、')}`;
  }
  return `${definition.label} ${operator} ${label(rule.value || '')}`;
}

/** Map a displayed task state to server predicates. A status is never null in the editor because it is derived. */
function taskStatusRuleFilter(rule: TaskFilterRule, currentDay: string): CrudFilters[number] {
  const states = taskDisplayStateKeys.filter(state => {
    const selected = Array.isArray(rule.value) ? rule.value : [rule.value];
    return rule.operator === 'eq' || rule.operator === 'in' ? selected.includes(state) : !selected.includes(state);
  });
  if (!states.length) return { field: rule.field, operator: 'eq', value: '__no_matching_display_state__' };
  const alternatives: CrudFilters = states.map(state => {
    const predicates = rule.field === 'project_status' ? projectStateFilters(state, currentDay) : taskStateFilters(state, currentDay);
    return predicates.length === 1 ? predicates[0] : { operator: 'and' as const, value: predicates };
  });
  return alternatives.length === 1 ? alternatives[0] : { operator: 'or', value: alternatives };
}

/** Map the editor's semantic operators to CrudFilters for NocoBase's data provider. */
export function buildTaskRuleFilters(state: TaskFilterState, currentDay = today(), definitions: readonly TaskFilterFieldDefinition[] = taskFilterFields): CrudFilters {
  const filters: CrudFilters = [];
  for (const rule of state.rules) {
    const field = definitions.find(field => field.key === rule.field);
    if (!field || !taskFieldOperators(field).includes(rule.operator) || isIncompleteRule(rule)) continue;
    if (field.key === 'task_status' || field.key === 'project_status') {
      filters.push(taskStatusRuleFilter(rule, currentDay));
      continue;
    }
    const operator = rule.operator === 'startsWith' ? 'startswith' : rule.operator === 'endsWith' ? 'endswith' : rule.operator;
    if (operator === 'null' || operator === 'nnull') {
      filters.push({ field: field.queryField, operator, value: true });
    } else if (operator === 'between') {
      const values = (rule.value as string[]).map(value => field.kind === 'number' ? Number(value) * (field.scale ?? 1) : value.trim());
      if (field.kind === 'number') filters.push({ field: field.queryField, operator, value: values });
      else filters.push({ field: field.queryField, operator, value: values.map(value => String(value).trim()) });
    } else if (operator === 'eq' || operator === 'ne' || operator === 'lt' || operator === 'lte' || operator === 'gt' || operator === 'gte') {
      filters.push({ field: field.queryField, operator, value: field.kind === 'number' ? Number(rule.value) * (field.scale ?? 1) : rule.value });
    } else {
      filters.push({ field: field.queryField, operator, value: rule.value });
    }
  }
  // Per-row connectors apply to the accumulated expression, in display order.
  if (state.rules.some(rule => rule.join) && filters.length > 1) {
    const expression = filters.slice(1).reduce<CrudFilters[number]>((left, right, index) => ({
      operator: state.rules[index + 1].join || (state.match === 'any' ? 'or' : 'and'),
      value: [left, right],
    }), filters[0]);
    return [expression];
  }
  // NocoBase evaluates a top-level filter array with AND. "任一满足" must explicitly group its rules.
  return state.match === 'any' && filters.length > 1
    ? [{ operator: 'or' as const, value: filters }]
    : filters;
}

export const taskSearchTextFields = [
  'task_name', 'description_text', 'task_benefit', 'sample_blocker',
] as const satisfies readonly TaskFilterField[];

// These are the built-in users collection attributes exposed by the Portal API.
export const personSearchFields = ['nickname', 'username', 'email', 'phone'] as const;
export const taskRelationSearchFields = [
  { field: 'task_owner', resource: 'users', path: 'task_owner' },
  { field: 'deputy_owner', resource: 'users', path: 'deputy_owner' },
  { field: 'milestones', resource: 'spm_project_milestones', path: 'milestones' },
  { field: 'work_package', resource: 'spm_work_packages', path: 'work_package' },
] as const;

export function keywordTerms(keyword: string) {
  return [...new Set(keyword.trim().split(/\s+/).filter(Boolean))].slice(0, 20);
}

/** A personal task scope includes both the task owner and the deputy. */
export function assignedTaskFilter(me: string): CrudFilters {
  return [
    {
      operator: 'or',
      value: [
        { field: 'task_owner_id', operator: 'eq', value: me },
        { field: 'deputy_owner_id', operator: 'eq', value: me },
      ],
    },
  ];
}

export interface TaskSearchPermissions {
  taskFields: ReadonlySet<string>;
  related: ReadonlySet<string>;
}

/** Each term is ORed across readable fields; separate terms are ANDed. */
export function buildTaskKeywordFilters(keyword: string, permissions: TaskSearchPermissions, currentDay = today()): CrudFilters {
  const terms = keywordTerms(keyword);
  if (!terms.length) return [];
  return terms.flatMap<TaskKeywordFilter>(term => {
    const alternatives: CrudFilters = [];
    const readable = (field: string) => permissions.taskFields.has(field);
    const add = (field: string, operator: 'contains' | 'eq', value: string) => {
      alternatives.push({ field, operator, value });
    };
    for (const field of taskSearchTextFields) if (readable(field)) add(field, 'contains', term);
    if (readable('task_status')) {
      for (const [value, label] of Object.entries(taskDisplayStates)) {
        if (!value.toLowerCase().includes(term.toLowerCase()) && !label.includes(term)) continue;
        const predicates = taskStateFilters(value, currentDay);
        alternatives.push(predicates.length === 1 ? predicates[0] : { operator: 'and' as const, value: predicates });
      }
    }
    if (readable('priority_level')) {
      for (const [value, label] of Object.entries(priorities)) if (value.toLowerCase().includes(term.toLowerCase()) || label.includes(term)) add('priority_level', 'eq', value);
    }
    if (readable('process_code')) for (const [value, label] of Object.entries(processOptions)) if (value.toLowerCase().includes(term.toLowerCase()) || label.includes(term)) add('process_code', 'eq', value);
    if (readable('region_code')) for (const [value, label] of Object.entries(regionOptions)) if (value.toLowerCase().includes(term.toLowerCase()) || label.includes(term)) add('region_code', 'eq', value);
    const related = (resource: string, field: string) => permissions.related.has(`${resource}.${field}`);
    const people: Array<[string, string]> = [['task_owner', 'task_owner_id'], ['deputy_owner', 'deputy_owner_id']];
    for (const [relation, fk] of people) {
      if (!readable(fk)) continue;
      for (const field of personSearchFields) if (related('users', field)) add(`${relation}.${field}`, 'contains', term);
    }
    if (readable('milestones') && related('spm_project_milestones', 'milestone_name')) add('milestones.milestone_name', 'contains', term);
    if (readable('workPackageId') && related('spm_work_packages', 'title')) add('work_package.title', 'contains', term);
    return alternatives.length ? [{ operator: 'or' as const, value: alternatives }] : [];
  });
}

type TaskKeywordFilter = { operator: 'or'; value: CrudFilters };

/** A rule can be shown only when its own field and (for search) related fields are readable. */
export function canEditTaskFieldGroup(can: (request: { resource?: string; action?: string; field?: string }) => boolean, field: TaskFilterField) {
  return can({ resource: 'spm_project_tasks', action: 'list', field });
}


