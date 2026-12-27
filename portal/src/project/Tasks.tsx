import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { useLocation, useSearchParams, useOutlet, Link } from 'react-router';
import { useGetIdentity, type CrudFilters, type CrudSorting } from '@refinedev/core';
import { useAclEvaluator, useCanAccess } from '@nocobase/portal-sdk/acl';
import { AclPage, AclField } from '@/extensions/nocobase-acl';
import { TaskLocation } from './TaskLocation';
import {
  AlignLeft,
  Columns3,
  CalendarDays,
  GanttChart,
  Plus,
  ChevronLeft,
  ChevronRight,
  Flag,
  LockKeyhole,
  X,
  RotateCcw,
} from 'lucide-react';
import { useRecords } from './data';
import { TaskGantt } from './TaskGantt';
import { TaskScopes } from './TaskScopes';
import { TaskSearchBox } from './TaskSearchBox';
import { TaskAppliedFilters, TaskFilterPanel, TaskNoResults } from './TaskFilterPanel';
import { ListSortPanel } from './ListSortPanel';
import { DisplayFieldsPanel } from './DisplayFieldsPanel';
import { useDisplayFields } from './display-preferences-api';
import { useListPreferences } from './list-preferences-api';
import { defaultDisplayFields, type DisplayField } from './display-fields';
import { listSortFields, parseListSort, serializeListSort, stableListSort } from './list-sort';
import { taskGroupFields, type TaskGroupField } from './task-grouping';
import { parseGrouping, serializeGrouping, type RecordGroup } from './record-grouping';
import { RecordGroupSummary, RecordGroupToggle, useRecordGrouping } from './RecordGrouping';
import type { SortRule } from './list-sort';
import {
  buildTaskKeywordFilters,
  buildTaskRuleFilters,
  assignedTaskFilter,
  globalTaskFilterFields,
  parseTaskFilter,
  personSearchFields,
  serializeTaskFilter,
  taskFilterFields,
  taskRelationSearchFields,
  type TaskFilterField,
  type TaskSearchPermissions,
} from './task-query';
import { parseTaskDuePreset, taskDueFilters, taskDueLabels, taskStateFilters, taskDisplayStateKeys } from './overview-metrics';
import { RemainingDays } from './RemainingDays';
import { useBusinessDay } from './use-business-day';
import {
  R,
  type Task,
  type Person,
  type Id,
  type Milestone,
  effectiveTaskState,
  taskDisplayStates,
  dateLabel,
  taskOverdue,
  calendarCells,
  today,
  taskMilestones,
  currentTaskMilestone,
} from './domain';
import {
  Avatar,
  Status,
  Priority,
  PageTitle,
  SearchBox,
  Pager,
  State,
  Button,
  CanAccess,
  useOpen,
} from './ui';
import './task-list.css';

function taskHref(id: Id, projectId?: Id) {
  return projectId ? 'task/show/' + id : 'show/' + id;
}

function TaskAlerts({ task }: { task: Task }) {
  return (
    task.sample_blocker?.trim() ? (
      <AclField resource={R.tasks} action="list" field="sample_blocker">
        <span className="task-alert" title={task.sample_blocker}>卡点 · {task.sample_blocker}</span>
      </AclField>
    ) : null
  );
}

function MilestoneSummary({ task }: { task: Task }) {
  const milestones = taskMilestones(task);
  const current = currentTaskMilestone(task);
  return (
    <AclField resource={R.tasks} action="list" field="milestones">
      <AclField resource={R.milestones} action="list" field="milestone_name">
        {current ? (
          <div className="task-milestone">
            <Link className="work-link" to={`/projects/${task.project_id}?tab=tasks#milestone-${current.id}`}>
              {current.milestone_name}
            </Link>
            {milestones.length > 1 && <small className="task-milestone-count">共 {milestones.length} 个节点</small>}
          </div>
        ) : <span className="text-muted-foreground">未关联</span>}
      </AclField>
    </AclField>
  );
}

const taskListDefaults: DisplayField[] = [
  { key: 'name', label: '任务名称', locked: true },
  { key: 'owner', label: '任务负责人', defaultVisible: true },
  { key: 'deputy', label: '任务负责人副手', defaultVisible: true },
  { key: 'milestone', label: '当前节点', defaultVisible: true },
  { key: 'location', label: '制程/区域', defaultVisible: true },
  { key: 'node-date', label: '节点截止日期', defaultVisible: true },
  { key: 'node-remaining', label: '节点剩余天数', defaultVisible: true },
  { key: 'task-date', label: '任务截止日期', defaultVisible: true },
  { key: 'task-remaining', label: '任务剩余天数', defaultVisible: true },
];

const taskBoardDefaults: DisplayField[] = [
  { key: 'name', label: '任务名称', locked: true },
  { key: 'project', label: '所属项目', defaultVisible: true },
  { key: 'milestone', label: '当前节点', defaultVisible: true },
  { key: 'blocker', label: '卡点', defaultVisible: true },
  { key: 'priority', label: '重要紧急程度', defaultVisible: true },
  { key: 'location', label: '制程/区域', defaultVisible: true },
  { key: 'task-date', label: '任务截止日期', defaultVisible: true },
  { key: 'task-remaining', label: '任务剩余天数', defaultVisible: true },
  { key: 'owner', label: '任务负责人', defaultVisible: true },
  { key: 'deputy', label: '任务负责人副手', defaultVisible: true },
];

function taskDisplayFields(board: boolean, projectScoped: boolean, read: (resource: string, field: string) => boolean) {
  const defaults = board ? taskBoardDefaults : taskListDefaults;
  const extras: DisplayField[] = [
    ...taskListDefaults.map(field => ({ ...field, defaultVisible: false })),
    ...taskBoardDefaults.map(field => ({ ...field, defaultVisible: false })),
    { key: 'status', label: '状态' }, { key: 'progress', label: '任务进度' },
    { key: 'description', label: '任务背景' }, { key: 'benefit', label: '任务收益' },
    { key: 'start', label: '计划开始日期' }, { key: 'actual-start', label: '实际开始日期' }, { key: 'completed', label: '实际完成日期' },
  ];
  const checks: Record<string, string[]> = {
    owner: ['task_owner_id'], deputy: ['deputy_owner_id'], milestone: ['milestones'], location: ['process_code', 'region_code'],
    'node-date': ['milestones'], 'node-remaining': ['milestones'], 'task-date': ['due_date'], 'task-remaining': ['due_date', 'task_status'],
    project: ['project_id'], blocker: ['sample_blocker'], priority: ['priority_level'], status: ['task_status'], progress: ['task_progress'],
    description: ['description_text'], benefit: ['task_benefit'], start: ['start_date'], 'actual-start': ['actual_start_date'], completed: ['completed_date'],
  };
  const fields = [...new Map([...defaults, ...extras.filter(field => !defaults.some(item => item.key === field.key))].map(field => [field.key, field])).values()];
  return fields.filter(field => {
    if (field.locked) return true;
    if (field.key === 'project' && (projectScoped || !read(R.projects, 'project_name'))) return false;
    if (field.key === 'milestone' && !read(R.milestones, 'milestone_name')) return false;
    if (field.key === 'node-date' && !read(R.milestones, 'planned_finish_date')) return false;
    if (field.key === 'node-remaining' && (!read(R.milestones, 'planned_finish_date') || !read(R.milestones, 'status'))) return false;
    return (checks[field.key] || []).every(key => read(R.tasks, key));
  });
}

const taskColumnClasses: Record<string, [string, string]> = {
  name: ['task-col-name', 'task-name-cell'], owner: ['task-col-owner', 'task-owner-cell'], deputy: ['task-col-deputy', 'task-deputy-cell'],
  milestone: ['task-col-milestone', 'task-milestone-cell'], location: ['task-col-location', 'task-location-cell'],
  'node-date': ['task-col-node-date', 'task-node-date-cell'], 'node-remaining': ['task-col-node-remaining', 'task-node-remaining-cell'],
  'task-date': ['task-col-task-date', 'task-date-cell'], 'task-remaining': ['task-col-task-remaining', 'task-remaining-cell'],
};

function taskDisplayValue(t: Task, key: string, currentDay: string) {
  switch (key) {
    case 'owner': return <AclField resource={R.tasks} action="list" field="task_owner_id"><Avatar person={t.task_owner} /></AclField>;
    case 'deputy': return <AclField resource={R.tasks} action="list" field="deputy_owner_id"><Avatar person={t.deputy_owner} /></AclField>;
    case 'milestone': return <MilestoneSummary task={t} />;
    case 'location': return <TaskLocation task={t} action="list" />;
    case 'node-date': case 'node-remaining': {
      const node = currentTaskMilestone(t);
      return node ? <AclField resource={R.tasks} action="list" field="milestones"><AclField resource={R.milestones} action="list" field="planned_finish_date">{key === 'node-date' ? dateLabel(node.planned_finish_date) : <RemainingDays plannedDate={node.planned_finish_date} status={node.status} currentDay={currentDay} />}</AclField></AclField> : '—';
    }
    case 'task-date': return <AclField resource={R.tasks} action="list" field="due_date"><span className={taskOverdue(t) ? 'overdue' : ''}>{dateLabel(t.due_date)}</span></AclField>;
    case 'task-remaining': return <AclField resource={R.tasks} action="list" field="due_date"><RemainingDays plannedDate={t.due_date} status={t.task_status} currentDay={currentDay} /></AclField>;
    case 'project': return <CanAccess resource={R.projects} action="get" id={t.project_id} field="project_name"><Link to={'/projects/' + t.project_id} className="muted-link">{t.project?.project_name || '—'}</Link></CanAccess>;
    case 'blocker': return t.sample_blocker || '—';
    case 'priority': return t.priority_level ? <Priority value={t.priority_level} /> : '—';
    case 'status': return <Status value={t.task_status} dueDate={t.due_date} />;
    case 'progress': return t.task_progress == null ? '—' : String(t.task_progress) + '%';
    case 'description': return t.description_text || '—';
    case 'benefit': return t.task_benefit || '—';
    case 'start': return dateLabel(t.start_date);
    case 'actual-start': return dateLabel(t.actual_start_date);
    case 'completed': return dateLabel(t.completed_date);
    default: return null;
  }
}

export function TaskTable({ tasks, projectId, fields, visible, groupRules, groupFields }: { tasks: Task[]; projectId?: Id; fields: DisplayField[]; visible: string[]; groupRules: SortRule[]; groupFields: TaskGroupField[] }) {
  const open = useOpen();
  const currentDay = useBusinessDay();
  const defaultLayout = JSON.stringify(visible) === JSON.stringify(defaultDisplayFields(taskListDefaults));
  const { groups, collapsed, toggle, expandAll, collapseAll } = useRecordGrouping(tasks, groupRules, groupFields, currentDay, String(projectId ?? 'tasks'));
  const row = (t: Task) => <tr key={t.id}>{visible.map(key => <td key={key} className={taskColumnClasses[key]?.[1] || 'task-display-cell'} data-field-label={fields.find(field => field.key === key)?.label}>
    {key === 'name' ? <>
      <AclField resource={R.tasks} action="list" field="task_name"><CanAccess resource={R.tasks} action="get" id={t.id} fallback={t.task_name}><button className="record-title" onClick={() => open(taskHref(t.id, projectId))}>{t.task_name}</button></CanAccess></AclField>
      {defaultLayout && !projectId && t.project?.project_name && taskDisplayValue(t, 'project', currentDay)}
      {defaultLayout && <TaskAlerts task={t} />}
    </> : taskDisplayValue(t, key, currentDay)}
  </td>)}</tr>;
  function groupRows(items: RecordGroup<Task>[], depth = 0): ReactNode {
    return items.map(group => {
      const expanded = !collapsed.has(group.key);
      return <Fragment key={group.key}>
        <tr className="task-group-row record-group-row" data-group-depth={depth}><td colSpan={visible.length}>
          <RecordGroupToggle group={group} depth={depth} expanded={expanded} onToggle={() => toggle(group.key)} />
        </td></tr>
        {expanded && (group.children.length ? groupRows(group.children, depth + 1) : group.records.map(row))}
      </Fragment>;
    });
  }
  const grouped = groupRules.length > 0;
  return <div className={grouped ? 'task-table-frame task-table-frame-grouped' : 'task-table-frame'}>
    {grouped && <RecordGroupSummary labels={groupRules.map(rule => groupFields.find(field => field.field === rule.field)?.label || rule.field)} groupCount={groups.length} recordCount={tasks.length} noun="任务" expandAll={expandAll} collapseAll={collapseAll} />}
    <div className="data-table-wrap task-table-wrap">
    <table className={'data-table task-table' + (defaultLayout ? '' : ' task-table-custom')} style={defaultLayout ? undefined : { '--custom-table-width': Math.max(360, visible.length * 125) + 'px' } as CSSProperties}>
      <colgroup>{visible.map(key => <col key={key} className={defaultLayout ? taskColumnClasses[key]?.[0] : undefined} />)}</colgroup>
      <thead><tr>{visible.map(key => <th key={key} scope="col">{fields.find(field => field.key === key)?.label}</th>)}</tr></thead>
      <tbody>{groupRules.length ? groupRows(groups) : tasks.map(row)}</tbody>
    </table>
    </div></div>;
}
function BoardColumn({
  status,
  filters,
  projectId,
  sorters,
  displayFields,
  visibleFields,
  onDrop,
}: {
  status: string;
  filters: CrudFilters;
  projectId?: Id;
  sorters: CrudSorting;
  displayFields: DisplayField[];
  visibleFields: string[];
  onDrop: (id: Id, status: string) => void;
}) {
  const [page, setPage] = useState(1),
    [hover, setHover] = useState(false),
    open = useOpen();
  const currentDay = useBusinessDay();
  const query = useRecords<Task>(R.tasks, {
    scope: projectId ? 'record' : 'workspace',
    size: 12,
    page,
    filters: [...filters, ...taskStateFilters(status, currentDay)],
    sort: 'kanban_task_status_sort',
    sorters: stableListSort(sorters.length ? sorters : [{ field: 'kanban_task_status_sort', order: 'asc' }]),
    sortDay: currentDay,
    appends: [
      'project',
      'task_owner',
      'deputy_owner',
      'milestones',
    ],
  });
  return (
    <section
      className={'board-column ' + (hover ? 'drop-target' : '')}
      onDragOver={(e) => {
        e.preventDefault();
        setHover(true);
      }}
      onDragLeave={() => setHover(false)}
      onDrop={(e) => {
        e.preventDefault();
        setHover(false);
        const id = e.dataTransfer.getData('application/sample-task');
        if (id) onDrop(id, status);
      }}
    >
      <header>
        <Status value={status} />
        <span>{query.data?.total || 0}</span>
      </header>
      <State loading={query.isLoading} error={query.error} retry={() => query.refetch()}>
        {query.data?.data.map((t) => (
          <BoardCard
            task={t}
            key={t.id}
            showProject={!projectId}
            currentDay={currentDay}
            onOpen={() => open(taskHref(t.id, projectId))}
            fields={displayFields}
            visible={visibleFields}
          />
        ))}
      </State>
      {!query.data?.data.length && !query.isLoading && <p className="board-empty">此状态暂无任务</p>}
      {(query.data?.total || 0) > 12 && (
        <Pager page={page} size={12} total={query.data?.total || 0} onChange={setPage} />
      )}
    </section>
  );
}
function BoardCard({
  task: t,
  showProject,
  currentDay,
  onOpen,
  fields,
  visible,
}: {
  task: Task;
  showProject: boolean;
  currentDay: string;
  onOpen: () => void;
  fields: DisplayField[];
  visible: string[];
}) {
  const defaults = defaultDisplayFields(taskBoardDefaults.filter(field => showProject || field.key !== 'project'));
  const defaultLayout = JSON.stringify(visible) === JSON.stringify(defaults);
  return (
    <article className="board-card">
      <AclField resource={R.tasks} action="list" field="task_name"><button className="board-card-title" onClick={onOpen}>
        {t.task_name}
      </button></AclField>
      {defaultLayout ? <>
      {showProject && t.project?.project_name && (
        <CanAccess resource={R.projects} action="get" id={t.project_id} field="project_name">
          <span className="board-project">{t.project.project_name}</span>
        </CanAccess>
      )}
      {taskMilestones(t).length > 0 && <MilestoneSummary task={t} />}
      <TaskAlerts task={t} />
      <div className="board-tags">
        <Priority value={t.priority_level} />
        <span><TaskLocation task={t} action="list" /></span>
      </div>
      <footer>
        <div className="board-card-deadline">
          <AclField resource={R.tasks} action="list" field="due_date">
            <span className={taskOverdue(t) ? 'overdue' : ''}>{dateLabel(t.due_date)}</span>
          </AclField>
          <AclField resource={R.tasks} action="list" field="due_date">
            <RemainingDays plannedDate={t.due_date} status={t.task_status} currentDay={currentDay} />
          </AclField>
        </div>
        <div className="board-people">
          <AclField resource={R.tasks} action="list" field="task_owner_id">
            <Avatar person={t.task_owner} />
          </AclField>
          {t.deputy_owner && (
            <AclField resource={R.tasks} action="list" field="deputy_owner_id">
              <Avatar person={t.deputy_owner} />
            </AclField>
          )}
        </div>
      </footer>
      </> : <div className="display-card-fields">{visible.filter(key => key !== 'name').map(key => <div key={key}><small>{fields.find(field => field.key === key)?.label}</small><div>{taskDisplayValue(t, key, currentDay)}</div></div>)}</div>}
    </article>
  );
}
function Calendar({
  tasks,
  milestones,
  month,
  projectId,
}: {
  tasks: Task[];
  milestones: Milestone[];
  month: string;
  projectId?: Id;
}) {
  const open = useOpen();
  return (
    <div className="calendar-scroll">
      <div className="calendar-grid">
        {['一', '二', '三', '四', '五', '六', '日'].map((d) => (
          <div className="calendar-weekday" key={d}>
            周{d}
          </div>
        ))}
        {calendarCells(month).map((day) => (
          <div
            key={day}
            className={
              'calendar-day ' +
              (!day.startsWith(month) ? 'other-month ' : '') +
              (day === today() ? 'is-today' : '')
            }
          >
            <time>{Number(day.slice(-2))}</time>
            {tasks
              .filter((t) => (t.due_date || t.start_date)?.slice(0, 10) === day)
              .map((t) => (
                <button
                  key={t.id}
                  onClick={() => open(taskHref(t.id, projectId))}
                  className={'calendar-task task-' + effectiveTaskState(t)}
                  title={t.task_name}
                >
                  <i />
                  {t.task_name}
                </button>
              ))}
            {milestones
              .filter((m) => (m.planned_finish_date || '').slice(0, 10) === day)
              .map((m) => (
                <Link
                  key={'m-' + String(m.id)}
                  to={`/projects/${projectId || m.project_id}?tab=tasks#milestone-${m.id}`}
                  title={'里程碑：' + m.milestone_name + '（计划 ' + dateLabel(m.planned_finish_date) + '）'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                    margin: '2px 4px',
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: '#fff7e6',
                    border: '1px solid #ffd591',
                    color: '#ad6800',
                    fontSize: 11,
                    textDecoration: 'none',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <Flag size={10} />
                  {m.milestone_name}
                </Link>
              ))}
          </div>
        ))}
      </div>
    </div>
  );
}
export function TaskCollection({
  projectId,
  mine = false,
}: {
  projectId?: Id;
  mine?: boolean;
}) {
  const [params, setParams] = useSearchParams(),
    { data: user } = useGetIdentity<Person>(),
    loc = useLocation(),
    open = useOpen(),
    can = useAclEvaluator();
  let preference = 'list';
  try {
    preference =
      JSON.parse(localStorage.getItem('sample-project-preferences:' + user?.id) || '{}').taskView || 'list';
  } catch {
    /* Use the default view when stored preferences are invalid. */
  }
  const mode = params.get('view') || (loc.pathname.startsWith('/schedule') ? 'timeline' : preference),
    search = params.get('q') || '',
    status = params.get('status') || '',
    priority = params.get('priority') || '',
    page = Math.max(1, parseInt(params.get('page') || '1', 10) || 1),
    month = params.get('month') || today().slice(0, 7),
    onlyUnassigned = !mine && params.get('unassigned') === '1',
    due = parseTaskDuePreset(params.get('due'));
  const set = (key: string, value: string) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      if (key !== 'page') p.delete('page');
      return p;
    });
  const listPreference = useListPreferences(projectId ? `project-tasks:${String(projectId)}` : 'task-center', 'tf', 'ts');
  const filterKeys = ['q', 'status', 'priority', 'unassigned', 'due', 'team'];
  const clearTaskFilters = () => void listPreference.save({ filter: null }, filterKeys);
  const restoreDefaults = () => void listPreference.save({ filter: null, sort: null, group: null }, filterKeys);
  const currentDay = useBusinessDay();
  const statusFilters = taskStateFilters(status, currentDay);
  const definitions = projectId ? taskFilterFields : globalTaskFilterFields;
  const allowedFields = new Set<TaskFilterField>(
    definitions
      .filter(field => field.key.startsWith('project.')
        ? can({ resource: R.tasks, action: 'list', field: 'project_id' }) && can({ resource: R.projects, action: 'list', field: field.key.slice('project.'.length) })
        : can({ resource: R.tasks, action: 'list', field: field.key }))
      .map(field => field.key),
  );
  const advancedFilter = parseTaskFilter(listPreference.filter, allowedFields, definitions);
  const sortFields = listSortFields(R.tasks, Boolean(projectId), (resource, field) => can({ resource, action: 'list', field }));
  const sorting = parseListSort(listPreference.sort, sortFields);
  const groupFields = taskGroupFields(Boolean(projectId), (resource, field) => can({ resource, action: 'list', field }));
  const grouping = parseGrouping(listPreference.group, groupFields);
  const groupedList = mode === 'list' && grouping.rules.length > 0;
  const displayFields = taskDisplayFields(mode === 'board', Boolean(projectId), (resource, field) => can({ resource, action: 'list', field }));
  const display = useDisplayFields(`${projectId ? 'project-tasks' : 'task-center'}-${mode === 'board' ? 'board' : 'list'}`, displayFields, mode === 'list' || mode === 'board');
  const readableTaskFields = new Set<string>(taskFilterFields.map(field => field.key).filter(field => can({ resource: R.tasks, action: 'list', field })));
  const readableRelatedFields = new Set<string>();
  for (const field of personSearchFields) {
    if (can({ resource: 'users', action: 'list', field })) readableRelatedFields.add(`users.${field}`);
  }
  for (const relation of taskRelationSearchFields) {
    if (relation.resource === 'users') continue;
    const relatedFields = relation.resource === R.milestones ? ['milestone_name'] : ['title'];
    for (const field of relatedFields) {
      if (can({ resource: relation.resource, action: 'list', field })) readableRelatedFields.add(`${relation.resource}.${field}`);
    }
  }
  const searchPermissions: TaskSearchPermissions = {
    taskFields: readableTaskFields,
    related: readableRelatedFields,
  };
  const advancedFilters: CrudFilters = buildTaskRuleFilters(advancedFilter.state, currentDay, definitions);
  const keywordFilters: CrudFilters = projectId
    ? buildTaskKeywordFilters(search, searchPermissions)
    : search
      ? [{ field: 'task_name', operator: 'contains', value: search }]
      : [];
  const filters: CrudFilters = [
    ...keywordFilters,
    ...advancedFilters,
    ...(priority ? [{ field: 'priority_level', operator: 'eq' as const, value: priority }] : []),
    ...(mine ? assignedTaskFilter(String(user?.id ?? -1)) : []),
    ...taskDueFilters(due, today()),
    ...(onlyUnassigned
      ? [
          { field: 'task_owner_id', operator: 'eq' as const, value: null },
          { field: 'task_status', operator: 'nin' as const, value: ['completed', 'cancelled'] },
        ]
      : []),
  ];
  const cells = calendarCells(month);
  const projectFilter: CrudFilters = projectId ? [{ field: 'project_id', operator: 'eq', value: projectId }] : [];
  const scope = projectId ? 'record' : 'workspace';
  const activeTaskFilters = Boolean(
    search || status || priority || onlyUnassigned || due || advancedFilter.state.rules.length,
  );
  const list = useRecords<Task>(R.tasks, {
    scope,
    page,
    allPages: mode === 'calendar' || groupedList,
    size: groupedList ? 200 : mode === 'calendar' ? 100 : 30,
    enabled: !listPreference.loading && mode !== 'board' && mode !== 'timeline',
    sort: 'due_date',
    sorters: stableListSort(sorting.rules.length ? sorting.rules : [{ field: 'due_date', order: 'asc' }]),
    sortDay: currentDay,
    appends: [
      'project',
      'task_owner',
      'deputy_owner',
      'milestones',
      ...(groupedList && grouping.rules.some(rule => rule.field === 'workPackageId') ? ['work_package'] : []),
    ],
    filters: [
      ...projectFilter,
      ...filters,
      ...statusFilters,
      ...(mode === 'calendar'
        ? [
            { field: 'due_date', operator: 'gte' as const, value: cells[0] },
            { field: 'due_date', operator: 'lte' as const, value: cells[41] },
          ]
        : []),
    ],
  });
  const boardSummary = useRecords<Task>(R.tasks, {
    scope,
    enabled: !listPreference.loading && mode === 'board',
    size: 1,
    sort: 'due_date',
    filters: [
      ...projectFilter,
      ...filters,
      ...statusFilters,
    ],
  });
  const availableProjects = useRecords(R.projects, {
    enabled: !projectId,
    size: 1,
    fields: ['id'],
  });
  const milestoneQuery = useRecords<Milestone>(R.milestones, {
    scope,
    enabled: !listPreference.loading && mode === 'calendar',
    allPages: true,
    size: 200,
    appends: ['project'],
    sort: 'planned_finish_date',
    filters: [
      ...projectFilter,
      ...(mine ? [{ field: 'owner_id', operator: 'eq' as const, value: user?.id || -1 }] : []),
      { field: 'planned_finish_date', operator: 'gte', value: cells[0] },
      { field: 'planned_finish_date', operator: 'lte', value: cells[41] },
    ],
  });
  const canUpdate = useCanAccess({ resource: R.tasks, action: 'update' });
  const tasks = list.data?.data || [];
  const resultCount = mode === 'timeline' ? undefined : mode === 'board' ? boardSummary.data?.total : list.data?.total;
  const advancedValue = (next: typeof advancedFilter.state) => listPreference.save({ filter: serializeTaskFilter(next, allowedFields, definitions) });
  return (
    <>
      <div className="task-view-tabs">
        {[
          { key: 'list', label: '列表', Icon: AlignLeft },
          { key: 'board', label: '看板', Icon: Columns3 },
          { key: 'calendar', label: '日历', Icon: CalendarDays },
          { key: 'timeline', label: '甘特图', Icon: GanttChart },
        ].map((v) => (
          <button key={v.key} className={mode === v.key ? 'active' : ''} aria-pressed={mode === v.key} onClick={() => set('view', v.key)}>
            <v.Icon size={16} />
            {v.label}
          </button>
        ))}
      </div>
      <div className="toolbar record-toolbar task-record-toolbar">
        <div className="record-toolbar-search">
        {projectId ? (
          <TaskSearchBox value={search} onChange={(v) => set('q', v)} />
        ) : (
          <SearchBox value={search} onChange={(v) => set('q', v)} placeholder="搜索任务" />
        )}
        </div>
        <div className="record-toolbar-controls" role="group" aria-label="任务列表设置">
        {(
          <TaskFilterPanel
            projectId={projectId}
            definitions={definitions}
            state={advancedFilter.state}
            allowedFields={allowedFields}
            onChange={advancedValue}
            disabled={!listPreference.ready || listPreference.saving}
          />
        )}
        <ListSortPanel fields={sortFields} rules={sorting.rules} onChange={rules => listPreference.save({ sort: serializeListSort(rules, sortFields) || null })} disabled={!listPreference.ready || listPreference.saving} hint={mode === 'board' ? '在同一状态列内排序。' : mode === 'calendar' ? '在同一天内排序。' : mode === 'timeline' ? '保留项目和父子任务层级，在同级任务内排序。' : undefined} />
        {mode === 'list' && <ListSortPanel mode="group" fields={groupFields} rules={grouping.rules} onChange={rules => listPreference.save({ group: serializeGrouping(rules, groupFields) })} disabled={!listPreference.ready || listPreference.saving} />}
        {(mode === 'list' || mode === 'board') && <DisplayFieldsPanel key={`${projectId ? 'project-tasks' : 'task-center'}-${mode}`} fields={displayFields} visible={display.visible} onChange={display.save} disabled={!display.ready} syncError={display.error} onRetry={display.retry} />}
        </div>
        <div className="record-toolbar-actions">
        <Button type="button" size="sm" variant="outline" title="恢复默认筛选、排序和分组" disabled={!listPreference.ready || listPreference.saving} onClick={restoreDefaults}><RotateCcw size={14} />恢复默认</Button>
        {mode !== 'timeline' && (projectId || Boolean(availableProjects.data?.data.length)) && (
          <CanAccess
            resource={projectId ? R.projects : R.tasks}
            action={projectId ? 'update' : 'create'}
            id={projectId}
          >
            <CanAccess resource={R.tasks} action="create">
              <Button size="sm" onClick={() => open('/dispatch?tab=tasks&create=1')}>
                <Plus size={15} />
                新建任务
              </Button>
            </CanAccess>
          </CanAccess>
        )}
        </div>
      </div>
      {listPreference.temporary && <div className="task-filter-hint">当前使用链接筛选或排序。<button type="button" className="task-applied-clear" onClick={listPreference.useSaved}>使用个人配置</button></div>}
      {listPreference.error && <p className="task-filter-notice" role="alert">个人列表设置同步失败，<button type="button" className="task-applied-clear" onClick={listPreference.retry}>点击重试</button></p>}
      {advancedFilter.invalid && (
        <p className="task-filter-notice" role="alert">部分筛选条件已失效或无法识别，未执行这些条件。请重新设置筛选。</p>
      )}
      {sorting.invalid && <p className="task-filter-notice" role="alert">部分排序字段已失效或无权使用，请重新设置排序。</p>}
      {mode === 'list' && grouping.invalid && <p className="task-filter-notice" role="alert">部分分组字段已失效或无权使用，请重新设置分组。</p>}
      {(status || priority || onlyUnassigned) && <div className="task-applied-filters" aria-label="已应用的快捷条件"><div className="task-applied-chips">
        {status && <span className="task-applied-chip">状态：{taskDisplayStates[status as keyof typeof taskDisplayStates] || status}<button aria-label="清除状态" onClick={()=>set('status','')}><X size={13}/></button></span>}
        {priority && <span className="task-applied-chip">优先级：{priority}<button aria-label="清除优先级" onClick={()=>set('priority','')}><X size={13}/></button></span>}
        {onlyUnassigned && <span className="task-applied-chip">负责人待安排<button aria-label="清除负责人待安排" onClick={()=>set('unassigned','')}><X size={13}/></button></span>}
      </div></div>}
      {due && (
        <div className="task-applied-filters" aria-label="已应用的到期筛选">
          <div className="task-applied-chips">
            <span className="task-applied-chip">
              {taskDueLabels[due]}
              <button
                type="button"
                aria-label={`清除到期筛选：${taskDueLabels[due]}`}
                title="清除到期筛选"
                onClick={() => set('due', '')}
              >
                <X size={13} aria-hidden />
              </button>
            </span>
          </div>
        </div>
      )}
      {(
        <TaskAppliedFilters
          state={advancedFilter.state}
          definitions={definitions}
          resultCount={activeTaskFilters && !groupedList && mode !== 'timeline' && !list.isLoading && !boardSummary.isLoading ? resultCount : undefined}
          onChange={advancedValue}
          onClear={clearTaskFilters}
          disabled={!listPreference.ready || listPreference.saving}
        />
      )}
      {mode === 'calendar' && (
        <div className="calendar-toolbar">
          <Button
            size="icon"
            variant="outline"
            aria-label="上一月"
            onClick={() => {
              const d = new Date(month + '-01T00:00:00Z');
              d.setUTCMonth(d.getUTCMonth() - 1);
              set('month', d.toISOString().slice(0, 7));
            }}
          >
            <ChevronLeft size={16} />
          </Button>
          <h2>{month.replace('-', ' 年 ')} 月</h2>
          <Button
            size="icon"
            variant="outline"
            aria-label="下一月"
            onClick={() => {
              const d = new Date(month + '-01T00:00:00Z');
              d.setUTCMonth(d.getUTCMonth() + 1);
              set('month', d.toISOString().slice(0, 7));
            }}
          >
            <ChevronRight size={16} />
          </Button>
          <Button variant="ghost" onClick={() => set('month', today().slice(0, 7))}>
            本月
          </Button>
          <span>按截止日期显示任务；橙色旗帜为里程碑</span>
        </div>
      )}
      {listPreference.loading ? <State loading /> : mode === 'timeline' ? (
        <TaskGantt
          projectId={projectId}
          sorters={sorting.rules}
          filters={[
            ...filters,
            ...statusFilters,
          ]}
        />
      ) : mode === 'board' ? (
        boardSummary.isLoading ? (
          <State loading />
        ) : boardSummary.error ? (
          <State error={boardSummary.error} retry={() => void boardSummary.refetch()} />
        ) : activeTaskFilters && !boardSummary.data?.total ? (
          <TaskNoResults onClear={clearTaskFilters} />
        ) : (
        <>
          <div className="kanban-board">
            {taskDisplayStateKeys
              .filter((s) => !status || s === status)
              .map((s) => (
                <BoardColumn
                  key={s + JSON.stringify([filters, sorting.rules])}
                  status={s}
                  filters={[...projectFilter, ...filters]}
                  projectId={projectId}
                  sorters={sorting.rules}
                  displayFields={displayFields}
                  visibleFields={display.visible}
                  onDrop={() => undefined}
                />
              ))}
          </div>
          {!canUpdate && (
            <p className="muted-note">
              <LockKeyhole size={13} />
              当前角色可以查看任务状态。
            </p>
          )}
        </>
        )
      ) : (
        <State
          loading={list.isLoading || (mode === 'calendar' && milestoneQuery.isLoading)}
          error={list.error || (mode === 'calendar' ? milestoneQuery.error : null)}
          empty={mode !== 'calendar' && !tasks.length && !activeTaskFilters}
          retry={() => {
            void list.refetch();
            if (mode === 'calendar') void milestoneQuery.refetch();
          }}
        >
          {activeTaskFilters && !tasks.length ? (
            <TaskNoResults onClear={clearTaskFilters} />
          ) : mode === 'calendar' ? (
            <Calendar
              tasks={tasks}
              milestones={milestoneQuery.data?.data || []}
              month={month}
              projectId={projectId}
            />
          ) : (
            <TaskTable tasks={tasks} projectId={projectId} fields={displayFields} visible={display.visible} groupRules={grouping.rules} groupFields={groupFields} />
          )}
          {mode !== 'calendar' && !groupedList && tasks.length > 0 && <Pager
            page={page}
            total={list.data?.total || 0}
            size={30}
            onChange={(v) => set('page', String(v))}
          />}
        </State>
      )}
    </>
  );
}
export default function Tasks() {
  const path = useLocation().pathname;
  const nested = useOutlet();
  const mine = path.startsWith('/mine'),
    schedule = path.startsWith('/schedule');
  return (
    <AclPage allOf={[{ resource: R.tasks, action: 'list' }]}>
      <div inert={Boolean(nested)}>
        <PageTitle title={mine ? '我的任务' : schedule ? '项目排期' : '任务'} />
        <TaskScopes />
        <TaskCollection mine={mine} />
      </div>
      {nested}
    </AclPage>
  );
}


