import { Fragment, type ReactNode } from 'react';
import { useOutlet, useSearchParams, useLocation, Link } from 'react-router';
import { LayoutGrid, List, Plus, ChevronRight, Download, Archive, RotateCcw } from 'lucide-react';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import { TaskAppliedFilters, TaskFilterPanel } from './TaskFilterPanel';
import { ListSortPanel } from './ListSortPanel';
import { DisplayFieldsPanel } from './DisplayFieldsPanel';
import { useDisplayFields } from './display-preferences-api';
import { useListPreferences } from './list-preferences-api';
import { defaultDisplayFields, upgradeDefaultDisplayFields, type DisplayField } from './display-fields';
import { listSortFields, parseListSort, serializeListSort, stableListSort } from './list-sort';
import { projectGroupFields } from './project-grouping';
import { parseGrouping, serializeGrouping, type RecordGroup } from './record-grouping';
import { RecordGroupSummary, RecordGroupToggle, useRecordGrouping } from './RecordGrouping';
import { buildTaskRuleFilters, parseTaskFilter, projectFilterFields, serializeTaskFilter, type TaskFilterField, type TaskFilterState } from './task-query';
import './task-list.css';
import { AclField, AclPage } from '@/extensions/nocobase-acl';
import { useRecords } from './data';
import {
  activeProjectFilters,
  projectStateFilters,
  unassignedProjectFilters,
  upcomingAcceptanceProjectFilters,
} from './overview-metrics';
import {
  R,
  type Project,
  projectStates,
  projectPriorityLabel,
  dateLabel,
  effectiveProjectState,
  progress,
} from './domain';
import { RemainingDays } from './RemainingDays';
import { remainingDaysValue } from './schedule-countdown';
import { useBusinessDay } from './use-business-day';
import {
  Avatar,
  Status,
  Progress,
  Priority,
  PageTitle,
  SearchBox,

  Pager,
  State,
  Button,
  CanAccess,
  useOpen,
} from './ui';

function projectTypeName(project: Project) {
  const type = project.project_type;
  return typeof type === 'string' ? type : type?.name;
}

function projectContext(p: Project) {
  return [
    projectTypeName(p),
    p.process_code && '制程 ' + p.process_code,
    p.region_code && '区域 ' + p.region_code,
  ]
    .filter(Boolean)
    .join(' · ');
}

function ProjectDeadline({ project, currentDay }: { project: Project; currentDay: string }) {
  const { actual_end_date, planned_end_date } = project;
  const overdue = effectiveProjectState(project, currentDay) === 'overdue';
  return (
    <span className="project-deadline">
      <span className={overdue ? 'overdue' : ''}>
        {actual_end_date ? '实际 ' : '计划 '}
        {dateLabel(actual_end_date || planned_end_date)}
      </span>
    </span>
  );
}

function downloadCsv(rows: Project[], currentDay: string, actualDates: { start: boolean; end: boolean }) {
  const header = [
    '项目编号',
    '项目名称',
    '项目类型',
    '制程',
    '区域',
    '项目背景',
    '项目目标',
    '项目收益',
    '进度',
    '状态',
    '负责人',
    '计划开始日期',
    '计划结束日期',
    ...(actualDates.start ? ['实际开始日期'] : []),
    ...(actualDates.end ? ['实际结束日期'] : []),
    '剩余天数',
    '重要紧急程度',
    '预算',
  ];
  const lines = rows.map((p) => {
    const remaining = remainingDaysValue(p.planned_end_date, p.project_status, currentDay);
    return [
      p.project_no || '',
      p.project_name,
      projectTypeName(p) || '',
      p.process_code || '',
      p.region_code || '',
      p.project_background || '',
      p.project_objective || '',
      p.project_benefit || '',
      p.project_progress == null ? '' : progress(p.project_progress) + '%',
      projectStates[effectiveProjectState(p, currentDay)],
      p.project_owner?.nickname || p.project_owner?.username || '',
      dateLabel(p.start_date),
      dateLabel(p.planned_end_date),
      ...(actualDates.start ? [p.actual_start_date ? dateLabel(p.actual_start_date) : ''] : []),
      ...(actualDates.end ? [p.actual_end_date ? dateLabel(p.actual_end_date) : ''] : []),
      remaining == null ? '' : String(remaining),
      p.priority_level ? projectPriorityLabel(p.priority_level) : '',
      p.budget_amount == null ? '' : String(p.budget_amount),
    ]
      .map((v) => '"' + String(v).replace(/"/g, '""') + '"')
      .join(',');
  });
  const text = '\ufeff' + [header.join(','), ...lines].join('\r\n');
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '项目台账-' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function ProjectList() {
  const [params, setParams] = useSearchParams(),
    open = useOpen();
  const currentDay = useBusinessDay();
  const can = useAclEvaluator();
  const preference = useListPreferences('projects', 'pf', 'ps');
  const allowedFields = new Set<TaskFilterField>(projectFilterFields.filter(field => can({resource:R.projects,action:"list",field:field.key==="projectTypeId"?"project_type":field.key})).map(field=>field.key));
  const advanced = parseTaskFilter(preference.filter, allowedFields, projectFilterFields);
  const sortFields = listSortFields(R.projects, false, (resource, field) => can({ resource, action: 'list', field }));
  const sorting = parseListSort(preference.sort, sortFields);
  const groupFields = projectGroupFields((resource, field) => can({ resource, action: 'list', field }));
  const grouping = parseGrouping(preference.group, groupFields);
  const grouped = grouping.rules.length > 0;
  const filterKeys = ['q', 'status', 'type', 'group', 'due', 'owner'];
  const updateAdvanced = (next: TaskFilterState) => preference.save({ filter: serializeTaskFilter(next, allowedFields, projectFilterFields) });
  const clearAdvanced = () => void preference.save({ filter: null }, filterKeys);
  const restoreDefaults = () => void preference.save({ filter: null, sort: null, group: null }, [...filterKeys, 'archived']);
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1),
    status = params.get('status') || '',
    typeId = params.get('type') || '',
    search = params.get('q') || '',
    archived = params.get('archived') === '1',
    activeOnly = params.get('group') === 'active',
    upcomingOnly = params.get('due') === 'next14',
    unassignedOnly = params.get('owner') === 'unassigned',
    layout = params.get('view') === 'list' ? 'list' : 'grid';
  const set = (key: string, value: string) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      if (key !== 'page') p.delete('page');
      return p;
    });
  const readable = (...fields: string[]) => fields.every(field => can({ resource: R.projects, action: 'list', field }));
  const listDefaults: DisplayField[] = [
    { key: 'name', label: '项目', locked: true },
    { key: 'status', label: '状态', defaultVisible: true },
    { key: 'owner', label: '项目PM', defaultVisible: true },
    { key: 'progress', label: '进度', defaultVisible: true },
    { key: 'start', label: '计划开始日期', defaultVisible: true },
    { key: 'plannedEnd', label: '计划结束日期', defaultVisible: true },
    { key: 'actualStart', label: '实际开始日期', defaultVisible: true },
    { key: 'actualEnd', label: '实际结束日期', defaultVisible: true },
    { key: 'remaining', label: '剩余天数', defaultVisible: true },
    { key: 'priority', label: '重要紧急程度', defaultVisible: true },
  ];
  const cardDefaults: DisplayField[] = [
    { key: 'name', label: '项目名称', locked: true },
    { key: 'status', label: '状态', defaultVisible: true },
    { key: 'priority', label: '重要紧急程度', defaultVisible: true },
    { key: 'location', label: '制程/区域', defaultVisible: true },
    { key: 'objective', label: '项目目标', defaultVisible: true },
    { key: 'progress', label: '进度', defaultVisible: true },
    { key: 'owner', label: '项目PM', defaultVisible: true },
    { key: 'number', label: '项目编号', defaultVisible: true },
    { key: 'start', label: '计划开始日期', defaultVisible: true },
    { key: 'plannedEnd', label: '计划结束日期', defaultVisible: true },
    { key: 'actualStart', label: '实际开始日期', defaultVisible: true },
    { key: 'actualEnd', label: '实际结束日期', defaultVisible: true },
    { key: 'remaining', label: '剩余天数', defaultVisible: true },
  ];
  const extraFields: DisplayField[] = [
    { key: 'deputy', label: '项目PM_副手' },
    { key: 'number', label: '项目编号' }, { key: 'location', label: '制程/区域' },
    { key: 'type', label: '项目类型' }, { key: 'source', label: '项目来源' },
    { key: 'objective', label: '项目目标' }, { key: 'background', label: '项目背景' },
    { key: 'benefit', label: '项目收益' }, { key: 'budget', label: '预算金额' },
    { key: 'end', label: '结束日期（计划/实际）' },
  ];
  const permissions: Record<string, string[]> = {
    deputy: ['project_deputy_owner_id'],
    status: ['project_status'], owner: ['project_owner_id'], progress: ['project_progress'], end: ['planned_end_date', 'actual_end_date'], remaining: ['planned_end_date', 'project_status'], priority: ['priority_level'],
    number: ['project_no'], location: ['process_code', 'region_code'], type: ['project_type'], source: ['project_source'], objective: ['project_objective'], background: ['project_background'], benefit: ['project_benefit'], budget: ['budget_amount'], start: ['start_date'], plannedEnd: ['planned_end_date'], actualStart: ['actual_start_date'], actualEnd: ['actual_end_date'],
  };
  const defaults = layout === 'grid' ? cardDefaults : listDefaults;
  const displayFields = [...defaults, ...extraFields.filter(field => !defaults.some(item => item.key === field.key))].filter(field => field.locked || (readable(...(permissions[field.key] || [])) && (field.key !== 'type' || can({ resource: 'spm_project_types', action: 'list', field: 'name' }))));
  const personalDisplay = useDisplayFields(`projects-${layout}`, displayFields);
  const priorDefaults = layout === 'grid'
    ? ['name', 'status', 'priority', 'location', 'objective', 'progress', 'owner', 'number', 'end', 'remaining']
    : ['name', 'status', 'owner', 'progress', 'end', 'remaining', 'priority'];
  const display = { ...personalDisplay, visible: upgradeDefaultDisplayFields(personalDisplay.visible, displayFields, priorDefaults) };
  const defaultCard = JSON.stringify(display.visible) === JSON.stringify(defaultDisplayFields(cardDefaults));
  const fieldValue = (p: Project, key: string) => {
    switch (key) {
      case 'status': return <Status type="project" value={p.project_status} plannedEnd={p.planned_end_date} />;
      case 'owner': return <Avatar person={p.project_owner} />;
      case 'deputy': return <Avatar person={p.project_deputy_owner} />;
      case 'progress': return p.project_progress == null ? '未填报' : <Progress value={p.project_progress} />;
      case 'end': return <ProjectDeadline project={p} currentDay={currentDay} />;
      case 'remaining': return <RemainingDays plannedDate={p.planned_end_date} status={p.project_status} currentDay={currentDay} />;
      case 'priority': return p.priority_level ? <Priority value={p.priority_level} kind="project" /> : '—';
      case 'number': return p.project_no || '—';
      case 'location': return projectContext(p) || '—';
      case 'type': return typeof p.project_type === 'object' ? p.project_type?.name || '—' : p.project_type || '—';
      case 'source': return p.project_source || '—';
      case 'objective': return p.project_objective || '—';
      case 'background': return p.project_background || '—';
      case 'benefit': return p.project_benefit || '—';
      case 'budget': return p.budget_amount == null ? '—' : String(p.budget_amount);
      case 'start': return dateLabel(p.start_date);
      case 'plannedEnd': return <span className={effectiveProjectState(p, currentDay) === 'overdue' ? 'overdue' : ''}>{dateLabel(p.planned_end_date)}</span>;
      case 'actualStart': return p.actual_start_date ? dateLabel(p.actual_start_date) : '未填写';
      case 'actualEnd': return p.actual_end_date ? dateLabel(p.actual_end_date) : '未填写';
      default: return null;
    }
  };
  const query = useRecords<Project>(R.projects, {
    enabled: !preference.loading,
    page,
    allPages: grouped,
    size: grouped ? 200 : 12,
    sort: '-updatedAt',
    sorters: stableListSort(sorting.rules.length ? sorting.rules : [{ field: 'updatedAt', order: 'desc' }]),
    sortDay: currentDay,
    appends: ['project_owner', 'project_deputy_owner', 'project_type'],
    filters: [
      ...projectStateFilters(status, currentDay),
      ...buildTaskRuleFilters(advanced.state,currentDay,projectFilterFields),
      ...(typeId ? [{ field: 'project_type.id', operator: 'eq' as const, value: typeId }] : []),
      archived
        ? { field: 'archived', operator: 'eq' as const, value: true }
        : { field: 'archived', operator: 'ne' as const, value: true },
      ...(activeOnly ? activeProjectFilters(currentDay) : []),
      ...(upcomingOnly ? upcomingAcceptanceProjectFilters(currentDay) : []),
      ...(unassignedOnly ? unassignedProjectFilters() : []),
      ...(search
        ? [
            {
              operator: 'or' as const,
              value: [
                { field: 'project_name', operator: 'contains' as const, value: search },
                { field: 'project_no', operator: 'contains' as const, value: search },
              ],
            },
          ]
        : []),
    ],
  });
  const items = query.data?.data || [];
  const { groups, collapsed, toggle, expandAll, collapseAll } = useRecordGrouping(items, grouping.rules, groupFields, currentDay, 'projects');
  const groupSummary = grouped && <RecordGroupSummary
    labels={grouping.rules.map(rule => groupFields.find(field => field.field === rule.field)?.label || rule.field)}
    groupCount={groups.length} recordCount={items.length} noun="项目" expandAll={expandAll} collapseAll={collapseAll}
  />;
  const renderCard = (p: Project) => (
    <Link key={p.id} to={String(p.id)} className="project-card">
      {defaultCard ? <>
        <div className="project-card-top">
          <Status type="project" value={p.project_status} plannedEnd={p.planned_end_date} />
          {p.priority_level && <Priority value={p.priority_level} kind="project" />}
          <ChevronRight size={16} />
        </div>
        <h2 title={p.project_name}>{p.project_name}</h2>
        {projectContext(p) && <small className="project-context">{projectContext(p)}</small>}
        {p.project_objective && <p>{p.project_objective}</p>}
        {p.project_progress != null && <Progress value={p.project_progress} />}
        <div className="project-card-meta mt-auto">
          <Avatar person={p.project_owner} />
          {p.project_no && <span className="project-code">{p.project_no}</span>}
        </div>
        <footer>
          <div className="project-card-dates">
            {(['start', 'plannedEnd', 'actualStart', 'actualEnd'] as const).map(key => <div key={key}><span>{cardDefaults.find(field => field.key === key)?.label}</span><strong>{fieldValue(p, key)}</strong></div>)}
          </div>
          <AclField resource={R.projects} action="list" field="planned_end_date">
            <RemainingDays plannedDate={p.planned_end_date} status={p.project_status} currentDay={currentDay} />
          </AclField>
        </footer>
      </> : <>
        <div className="display-card-title"><h2 title={p.project_name}>{p.project_name}</h2><ChevronRight size={16}/></div>
        <div className="display-card-fields">{display.visible.filter(key => key !== 'name').map(key => <div key={key}><small>{displayFields.find(field => field.key === key)?.label}</small><div>{fieldValue(p, key)}</div></div>)}</div>
      </>}
    </Link>
  );
  const defaultList = JSON.stringify(display.visible) === JSON.stringify(defaultDisplayFields(listDefaults));
  const renderRow = (p: Project) => <tr key={p.id} className="project-record-row">
    {display.visible.map(key => <td key={key} className={key === 'name' ? 'project-record-name' : key === 'remaining' ? 'project-remaining-cell' : undefined} data-field-label={displayFields.find(field => field.key === key)?.label}>
      {key === 'name' ? <>
        <Link className="record-title" to={String(p.id)}>{p.project_name}</Link>
        {defaultList && <small>{[readable('project_no') && p.project_no, readable('process_code', 'region_code') && projectContext(p)].filter(Boolean).join(' · ')}</small>}
      </> : fieldValue(p, key)}
    </td>)}
  </tr>;
  function renderGroupRows(nodes: RecordGroup<Project>[], depth = 0): ReactNode {
    return nodes.map(group => {
      const expanded = !collapsed.has(group.key);
      return <Fragment key={group.key}>
        <tr className="project-group-row record-group-row" data-group-depth={depth}><td colSpan={display.visible.length}>
          <RecordGroupToggle group={group} depth={depth} expanded={expanded} onToggle={() => toggle(group.key)} />
        </td></tr>
        {expanded && (group.children.length ? renderGroupRows(group.children, depth + 1) : group.records.map(renderRow))}
      </Fragment>;
    });
  }
  function renderGroupCards(nodes: RecordGroup<Project>[], depth = 0): ReactNode {
    return nodes.map(group => {
      const expanded = !collapsed.has(group.key);
      return <Fragment key={group.key}>
        <div className="project-card-group record-group-row" data-group-depth={depth}>
          <RecordGroupToggle group={group} depth={depth} expanded={expanded} onToggle={() => toggle(group.key)} />
        </div>
        {expanded && (group.children.length ? renderGroupCards(group.children, depth + 1) : <div className="project-grid project-group-grid">{group.records.map(renderCard)}</div>)}
      </Fragment>;
    });
  }
  return (
    <>
      <PageTitle
        title={
          archived
            ? '已归档项目'
            : upcomingOnly
              ? '近期预计验收'
              : activeOnly
                ? '在办项目'
                : unassignedOnly
                  ? '待安排负责人'
                  : '项目'
        }
        subtitle={
          upcomingOnly
            ? '未来 14 天内计划验收且尚未结束的项目'
            : activeOnly
              ? '未完成且未取消的项目'
              : unassignedOnly
                ? '未完成、未取消且尚未指派负责人的项目'
                : undefined
        }
      >
        <Button variant="outline" disabled={!items.length} onClick={() => downloadCsv(items, currentDay, { start: readable('actual_start_date'), end: readable('actual_end_date') })}>
          <Download size={15} />
          导出台账
        </Button>
        <CanAccess resource={R.projects} action="create">
          <Button onClick={() => open('/dispatch?tab=projects&create=1')}>
            <Plus size={16} />
            新建项目
          </Button>
        </CanAccess>
      </PageTitle>
      <div className="toolbar record-toolbar project-record-toolbar">
        <div className="record-toolbar-search">
        <SearchBox value={search} onChange={(v) => set('q', v)} />
        </div>
        <div className="record-toolbar-controls" role="group" aria-label="项目列表设置">
        <TaskFilterPanel state={advanced.state} allowedFields={allowedFields} definitions={projectFilterFields} onChange={updateAdvanced} disabled={!preference.ready || preference.saving} />
        <ListSortPanel fields={sortFields} rules={sorting.rules} onChange={rules => preference.save({ sort: serializeListSort(rules, sortFields) || null })} disabled={!preference.ready || preference.saving} />
        <ListSortPanel mode="group" groupNoun="项目" fields={groupFields} rules={grouping.rules} onChange={rules => preference.save({ group: serializeGrouping(rules, groupFields) })} disabled={!preference.ready || preference.saving} />
        <DisplayFieldsPanel key={layout} fields={displayFields} visible={display.visible} onChange={display.save} disabled={!display.ready} syncError={display.error} onRetry={display.retry} />
        </div>
        <div className="record-toolbar-actions">
        <Button
          size="sm"
          variant={archived ? 'default' : 'outline'}
          aria-pressed={archived}
          onClick={() => set('archived', archived ? '' : '1')}
        >
          <Archive size={15} />
          {archived ? '返回未归档' : '查看已归档'}
        </Button>
        <Button type="button" size="sm" variant="outline" title="恢复默认筛选、排序和分组" disabled={!preference.ready || preference.saving} onClick={restoreDefaults}><RotateCcw size={14} />恢复默认</Button>
        <div className="view-switch">
          <button
            aria-label="项目卡片"
            aria-pressed={layout === 'grid'}
            className={layout === 'grid' ? 'selected' : ''}
            onClick={() => set('view', 'grid')}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            aria-label="项目列表"
            aria-pressed={layout === 'list'}
            className={layout === 'list' ? 'selected' : ''}
            onClick={() => set('view', 'list')}
          >
            <List size={16} />
          </button>
        </div>
        </div>
      </div>
      {preference.temporary && <div className="task-filter-hint">当前使用链接筛选或排序。<button type="button" className="task-applied-clear" onClick={preference.useSaved}>使用个人配置</button></div>}
      {preference.error && <p className="task-filter-notice" role="alert">个人列表设置同步失败，<button type="button" className="task-applied-clear" onClick={preference.retry}>点击重试</button></p>}
      {advanced.invalid && <p className="task-filter-notice" role="alert">部分高级筛选条件已失效，请重新设置。</p>}
      {sorting.invalid && <p className="task-filter-notice" role="alert">部分排序字段已失效或无权使用，请重新设置排序。</p>}
      {grouping.invalid && <p className="task-filter-notice" role="alert">部分分组字段已失效或无权使用，请重新设置分组。</p>}
      <TaskAppliedFilters state={advanced.state} definitions={projectFilterFields} resultCount={advanced.state.rules.length && !grouped && !query.isLoading ? query.data?.total : undefined} onChange={updateAdvanced} onClear={clearAdvanced} disabled={!preference.ready || preference.saving} />
      {(status || typeId) && <div className="task-applied-filters"><div className="task-applied-chips">{status && <span className="task-applied-chip">状态：{projectStates[status as keyof typeof projectStates] || status}<button aria-label="清除状态" onClick={()=>set("status","")}>×</button></span>}{typeId && <span className="task-applied-chip">指定项目类型<button aria-label="清除项目类型" onClick={()=>set("type","")}>×</button></span>}</div></div>}
      <State
        loading={preference.loading || query.isLoading}
        error={query.error}
        empty={!items.length}
        retry={() => query.refetch()}
      >
        {layout === 'grid' ? grouped ? (
          <div className="task-table-frame-grouped project-grouped-cards">
            {groupSummary}
            {renderGroupCards(groups)}
          </div>
        ) : <div className="project-grid">{items.map(renderCard)}</div> : (
          <div className={grouped ? 'task-table-frame-grouped project-table-frame' : 'project-table-frame'}>
            {groupSummary}
            <div className="data-table-wrap project-table-wrap">
              <table className="data-table project-record-table">
                <thead><tr>{display.visible.map(key => <th key={key} scope="col">{displayFields.find(field => field.key === key)?.label}</th>)}</tr></thead>
                <tbody>{grouped ? renderGroupRows(groups) : items.map(renderRow)}</tbody>
              </table>
            </div>
          </div>
        )}
        {!grouped && <Pager page={page} total={query.data?.total || 0} size={12} onChange={v => set('page', String(v))} />}
      </State>
    </>
  );
}

export default function Projects() {
  const outlet = useOutlet(),
    location = useLocation();
  const detail = /^\/projects\/(?!create)[^/]+/.test(location.pathname);
  return (
    <AclPage allOf={[{ resource: R.projects, action: 'list' }]}>
      {detail ? (
        outlet
      ) : (
        <>
          <div inert={Boolean(outlet)}>
            <ProjectList />
          </div>
          {outlet}
        </>
      )}
    </AclPage>
  );
}

