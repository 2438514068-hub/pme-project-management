import { useEffect, useRef, useState } from 'react';
import { Plus, SearchX, SlidersHorizontal, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { useRecords } from './data';
import { nameOf, R, type Id, type Milestone, type Person } from './domain';
import {
  emptyTaskFilter,
  changeTaskRuleOperator,
  isIncompleteRule,
  parseTaskFilter,
  serializeTaskFilter,
  taskFieldOperators,
  taskFilterFields,
  taskFilterOperators,
  taskFormOperatorDefaults,
  taskRuleSummary,
  type TaskFilterField,
  type TaskFilterFieldDefinition,
  type TaskFilterOperator,
  type TaskFilterRule,
  type TaskFilterState,
  type TaskFilterValue,
} from './task-query';
import { Button } from './ui';
import { SearchSelect } from './SearchSelect';

let nextRuleId = 0;
const makeRuleId = () => `draft-${++nextRuleId}`;

function firstOperator(field: TaskFilterFieldDefinition) {
  return taskFieldOperators(field)[0];
}

function newRule(field: TaskFilterFieldDefinition): TaskFilterRule {
  const operator = firstOperator(field);
  return {
    id: makeRuleId(),
    field: field.key,
    operator,
    value: taskFormOperatorDefaults(operator),
  };
}

function personLabel(person: Person) {
  return nameOf(person) === '待安排' ? String(person.id) : nameOf(person);
}

function optionLabel(value: string, field: TaskFilterFieldDefinition, options: Record<string, string>) {
  return options[value] || (field.kind === 'relation' ? `记录 #${value}` : value);
}

function RuleValueEditor({
  rule,
  definition,
  index,
  options,
  loading,
  onChange,
}: {
  rule: TaskFilterRule;
  definition: TaskFilterFieldDefinition;
  index: number;
  options: Record<string, string>;
  loading: boolean;
  onChange: (value: TaskFilterValue) => void;
}) {
  const operator = rule.operator;
  const aria = `条件 ${index + 1} 的值`;
  if (operator === 'null' || operator === 'nnull') return null;
  if (definition.kind === 'enum' || definition.kind === 'relation') {
    const selected = Array.isArray(rule.value) ? rule.value : typeof rule.value === 'string' && rule.value ? [rule.value] : [];
    const available = { ...options };
    for (const value of selected) if (!available[value]) available[value] = optionLabel(value, definition, options);
    if (operator === 'in' || operator === 'nin') {
      return (
        <div className="task-rule-value task-rule-multiple">
          <select
            multiple
            size={Math.min(5, Math.max(2, Object.keys(available).length))}
            aria-label={aria}
            value={selected}
            disabled={loading}
            onChange={event => onChange(Array.from(event.currentTarget.selectedOptions, option => option.value))}
          >
            {loading && <option disabled value="">正在加载选项…</option>}
            {Object.entries(available).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <small>按住 Ctrl 可选择多个选项</small>
        </div>
      );
    }
    return (
      <SearchSelect
        className="task-rule-value"
        aria-label={aria}
        value={typeof rule.value === 'string' ? rule.value : ''}
        disabled={loading}
        onChange={event => onChange(event.target.value)}
      >
        <option value="">{loading ? '正在加载选项…' : '请选择'}</option>
        {Object.entries(available).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </SearchSelect>
    );
  }
  const inputType = definition.kind === 'date' ? 'date' : definition.kind === 'number' ? 'number' : 'text';
  if (operator === 'between') {
    const range = Array.isArray(rule.value) ? rule.value : ['', ''];
    return (
      <div className="task-rule-value task-rule-range">
        <input
          type={inputType}
          aria-label={`${aria}（下限）`}
          placeholder="起始值"
          value={range[0] || ''}
          min={definition.kind === 'number' ? (definition.min ?? 0) : undefined}
          max={definition.kind === 'number' ? (definition.max ?? 100) : undefined}
          onChange={event => onChange([event.target.value, range[1] || ''])}
        />
        <span>至</span>
        <input
          type={inputType}
          aria-label={`${aria}（上限）`}
          placeholder="结束值"
          value={range[1] || ''}
          min={definition.kind === 'number' ? (definition.min ?? 0) : undefined}
          max={definition.kind === 'number' ? (definition.max ?? 100) : undefined}
          onChange={event => onChange([range[0] || '', event.target.value])}
        />
      </div>
    );
  }
  return (
    <input
      className="task-rule-value"
      type={inputType}
      aria-label={aria}
      placeholder={definition.kind === 'number' && definition.key === 'task_progress' ? '0–100' : definition.kind === 'date' ? '' : '输入值'}
      value={typeof rule.value === 'string' ? rule.value : ''}
      min={definition.kind === 'number' ? (definition.min ?? 0) : undefined}
      max={definition.kind === 'number' ? (definition.max ?? 100) : undefined}
      onChange={event => onChange(event.target.value)}
    />
  );
}

export function TaskFilterPanel({
  projectId,
  definitions = taskFilterFields,
  state,
  allowedFields,
  onChange,
  disabled,
}: {
  projectId?: Id;
  definitions?: readonly TaskFilterFieldDefinition[];
  state: TaskFilterState;
  allowedFields: ReadonlySet<TaskFilterField>;
  onChange: (state: TaskFilterState) => Promise<boolean>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TaskFilterState>(state);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const rulesRef = useRef<HTMLDivElement>(null);
  const scrollToAdded = useRef(false);
  useEffect(() => {
    if (!scrollToAdded.current) return;
    scrollToAdded.current = false;
    if (rulesRef.current) rulesRef.current.scrollTop = rulesRef.current.scrollHeight;
  }, [draft.rules.length]);
  const showPeople = ['task_owner_id', 'deputy_owner_id', 'project_owner_id'].some(field => allowedFields.has(field as TaskFilterField));
  const people = useRecords<Person>('users', {
    enabled: showPeople,
    allPages: true,
    size: 200,
    sort: 'username',
  });
  const milestones = useRecords<Milestone>(R.milestones, {
    enabled: allowedFields.has('milestones'),
    scope: projectId ? 'record' : 'workspace',
    allPages: true,
    size: 200,
    sort: 'planned_finish_date',
    filters: projectId ? [{ field: 'project_id', operator: 'eq', value: projectId }] : [],
  });
  const packages = useRecords<{ id: Id; title?: string }>('spm_work_packages', {
    enabled: allowedFields.has('workPackageId'),
    scope: projectId ? 'record' : 'workspace',
    allPages: true,
    size: 200,
    sort: 'order_no',
    filters: projectId ? [{ field: 'project_id', operator: 'eq', value: projectId }] : [],
  });
  const projects = useRecords<{ id: Id; project_name: string }>(R.projects, { enabled: allowedFields.has('project_id'), allPages: true, size: 200, sort: 'project_name' });
  const projectTypes = useRecords<{ id: Id; name: string }>('spm_project_types', { enabled: allowedFields.has('projectTypeId'), allPages: true, size: 200, sort: 'sort' });
  const peopleOptions = Object.fromEntries((people.data?.data || []).map(person => [String(person.id), personLabel(person)]));
  const optionsByField: Partial<Record<TaskFilterField, Record<string, string>>> = {
    task_owner_id: peopleOptions,
    deputy_owner_id: peopleOptions,
    project_owner_id: peopleOptions,
    project_id: Object.fromEntries((projects.data?.data || []).map(item => [String(item.id), item.project_name])),
    projectTypeId: Object.fromEntries((projectTypes.data?.data || []).map(item => [String(item.id), item.name])),
    milestones: Object.fromEntries((milestones.data?.data || []).map(item => [String(item.id), item.milestone_name])),
    workPackageId: Object.fromEntries((packages.data?.data || []).map(item => [String(item.id), item.title || `工作包 #${item.id}`])),
  };
  const loadingByField: Partial<Record<TaskFilterField, boolean>> = {
    task_owner_id: people.isLoading,
    deputy_owner_id: people.isLoading,
    project_owner_id: people.isLoading,
    project_id: projects.isLoading,
    projectTypeId: projectTypes.isLoading,
    milestones: milestones.isLoading,
    workPackageId: packages.isLoading,
  };
  const fields = definitions.filter(field => allowedFields.has(field.key));
  const ruleOptions = (rule: TaskFilterRule) => {
    const definition = definitions.find(field => field.key === rule.field)!;
    return optionsByField[rule.field] || definition.options || {};
  };
  const patchRule = (id: string, patch: Partial<TaskFilterRule>) => {
    setError('');
    setDraft(current => ({ ...current, rules: current.rules.map(rule => rule.id === id ? { ...rule, ...patch } : rule) }));
  };

  const addRule = () => {
    const unused = fields.find(field => !draft.rules.some(rule => rule.field === field.key));
    const field = unused || fields[0];
    if (!field) return;
    setError('');
    scrollToAdded.current = true;
    setDraft(current => ({ ...current, rules: [...current.rules, { ...newRule(field), ...(current.rules.length ? { join: current.rules[current.rules.length - 1].join || (current.match === "any" ? "or" : "and") } : {}) }] }));
  };
  const apply = async (reset = false) => {
    const next = reset ? emptyTaskFilter : draft;
    if (next.rules.some(isIncompleteRule)) {
      setError('请补全每个条件的值，或移除该条件。');
      return;
    }
    const raw = serializeTaskFilter(next, allowedFields, definitions);
    const parsed = parseTaskFilter(raw, allowedFields, definitions);
    if (next.rules.length && (!raw || parsed.invalid || parsed.state.rules.length !== next.rules.length)) {
      setError('请检查条件值、数值范围和日期。');
      return;
    }
    setSaving(true);
    try {
      if (await onChange(parsed.state)) { setDraft(parsed.state); setError(''); setOpen(false); }
      else setError('个人筛选保存失败，请重试。');
    } finally { setSaving(false); }
  };
  const clearDraft = () => {
    setDraft(emptyTaskFilter);
    setError('');
  };

  return (
    <div className="task-filter-controls">
      <Popover
        open={open}
        onOpenChange={next => {
          if (saving) return;
          setOpen(next);
          setError('');
          if (next) setDraft(state);
        }}
      >
        <PopoverTrigger render={<Button type="button" size="sm" variant="outline" disabled={disabled} className={state.rules.length ? 'list-sort-active' : undefined} />}>
          <SlidersHorizontal size={15} aria-hidden />
          <span className="toolbar-control-label">高级筛选{state.rules.length > 0 && <span className="toolbar-control-count">（{state.rules.length}）</span>}</span>
        </PopoverTrigger>
        <PopoverContent align="start" positionerClassName="record-preference-positioner" className="task-filter-popover">
          <PopoverHeader>
            <PopoverTitle>高级筛选</PopoverTitle>
            <span>应用筛选后随本人账号保存，并在其他设备同步。</span>
          </PopoverHeader>
          <fieldset disabled={saving} className="display-fields-edit">
          <p className="task-filter-hint">按顺序组合条件，后一条的“且 / 或”作用于此前所有条件的结果。</p>
          <div className="task-filter-rules" ref={rulesRef}>
            {draft.rules.map((rule, index) => {
              const definition = fields.find(field => field.key === rule.field) || definitions.find(field => field.key === rule.field)!;
              return (
                <div className="task-filter-rule" key={rule.id}>
                  <div className="task-filter-rule-main">
                    {index === 0 ? <span className="task-rule-join-label">当</span> : <div className="task-rule-join" role="group" aria-label={`条件 ${index+1} 关系`}>
                      {(['and','or'] as const).map(join => <button key={join} type="button" aria-pressed={(rule.join || (draft.match === 'any' ? 'or' : 'and')) === join} onClick={() => patchRule(rule.id, { join })}>{join === 'and' ? '且' : '或'}</button>)}
                    </div>}
                    <SearchSelect
                      aria-label={`条件 ${index + 1} 字段`}
                      value={rule.field}
                      onChange={event => {
                        const next = fields.find(field => field.key === event.target.value);
                        if (next) patchRule(rule.id, { ...newRule(next), id: rule.id, join: rule.join });
                      }}
                    >
                      {fields.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}
                    </SearchSelect>
                    <SearchSelect
                      aria-label={`条件 ${index + 1} 运算符`}
                      value={rule.operator}
                      onChange={event => {
                        const next = changeTaskRuleOperator(rule, event.target.value as TaskFilterOperator);
                        patchRule(rule.id, { operator: next.operator, value: next.value });
                      }}
                    >
                      {taskFieldOperators(definition).map(value => <option key={value} value={value}>{taskFilterOperators[definition.kind].find(item => item.value === value)?.label || value}</option>)}
                    </SearchSelect>
                    <button
                      type="button"
                      className="task-rule-remove"
                      aria-label={`删除条件 ${index + 1}`}
                      onClick={() => setDraft(current => ({ ...current, rules: current.rules.filter(item => item.id !== rule.id) }))}
                    >
                      <X size={15} aria-hidden />
                    </button>
                  </div>
                  <RuleValueEditor
                    rule={rule}
                    definition={definition}
                    index={index}
                    options={ruleOptions(rule)}
                    loading={Boolean(loadingByField[rule.field])}
                    onChange={value => patchRule(rule.id, { value })}
                  />
                </div>
              );
            })}
            {!draft.rules.length && <p className="task-filter-hint">暂无条件。可添加字段条件，也可直接使用上方搜索框进行模糊搜索。</p>}
          </div>
          {error && <p className="task-filter-error" role="alert">{error}</p>}
          <button type="button" className="task-filter-add" onClick={addRule} disabled={!fields.length || draft.rules.length >= 20}>
            <Plus size={14} aria-hidden /> 添加条件
          </button>
          <div className="task-filter-actions">
            <Button type="button" variant="ghost" size="sm" onClick={clearDraft}>清空条件</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => void apply(true)}>恢复默认筛选</Button>
            <span className="toolbar-spacer" />
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>取消</Button>
            <Button type="button" size="sm" onClick={() => void apply()}>{saving ? '同步中…' : '应用筛选'}</Button>
          </div>
          </fieldset>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function TaskAppliedFilters({
  definitions = taskFilterFields,
  state,
  resultCount,
  onChange,
  onClear,
  disabled,
}: {
  state: TaskFilterState;
  resultCount?: number;
  definitions?: readonly TaskFilterFieldDefinition[];
  onChange: (state: TaskFilterState) => void | Promise<boolean>;
  onClear: () => void;
  disabled?: boolean;
}) {
  if (!state.rules.length && resultCount === undefined) return null;
  return (
    <div className="task-applied-filters" aria-label="已应用的高级筛选">
      {state.rules.length > 0 && <div className="task-applied-chips">
        
        {state.rules.map((rule, index) => {
          const definition = definitions.find(field => field.key === rule.field)!;
          const summary = taskRuleSummary(rule, definition);
          return (
            <span className="task-applied-chip" key={rule.id}>
              {index > 0 && <span className="task-applied-match">{(rule.join || (state.match === "any" ? "or" : "and")) === "and" ? "且" : "或"}</span>}<span>{summary}</span>
              <button
                type="button"
                aria-label={`移除条件：${summary}`}
                title="移除此条件"
                disabled={disabled}
                onClick={() => onChange({ ...state, rules: state.rules.filter(item => item.id !== rule.id) })}
              >
                <X size={13} aria-hidden />
              </button>
              <span className="sr-only">条件 {index + 1}</span>
            </span>
          );
        })}
        <button type="button" className="task-applied-clear" disabled={disabled} onClick={onClear}>清除全部筛选</button>
      </div>}
      {resultCount !== undefined && <span className="task-result-count" role="status">共 {resultCount} 条符合条件</span>}
    </div>
  );
}

export function TaskNoResults({ onClear }: { onClear: () => void }) {
  return (
    <div className="page-state task-no-results" role="status">
      <SearchX size={28} aria-hidden />
      <strong>没有符合条件的任务</strong>
      <span>当前搜索或筛选条件未命中记录，请调整条件后重试。</span>
      <Button type="button" variant="outline" onClick={onClear}>清空搜索和筛选</Button>
    </div>
  );
}
