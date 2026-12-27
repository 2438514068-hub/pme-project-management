import { useLocation, useParams, useSearchParams, useOutlet, Link } from 'react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { useCanAccess } from '@nocobase/portal-sdk/acl';
import { getFileName, getFileUrl } from '@/extensions/nocobase-file-upload/file-url';
import { useGetIdentity } from '@refinedev/core';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from '@/components/ui/alert-dialog';
import {
  Pencil,
  Plus,
  Flag,
  ArrowLeft,
  Archive,
  BookOpen,
  ExternalLink,
} from 'lucide-react';
import { AclPage, AclRegion, AclField } from '@/extensions/nocobase-acl';
import { NocoBaseErrorBoundary } from '@/extensions/nocobase-error-boundary';
import { useRecord, useRecords, useWrite } from './data';
import {
  R,
  type Project,
  type Task,
  type Milestone,
  type ProgressSnapshot,
  type Member,
  dateLabel,
  progress,
  today,
  milestoneOverdue,
  taskOverdue,
  effectiveProjectState,
} from './domain';
import { Avatar, Status, Priority, Progress, State, Button, CanAccess, useOpen, Section } from './ui';
import { TaskCollection } from './Tasks';
import { ChangeRequestsPanel } from './ChangeRequests';
import { ProjectAI } from './ProjectAI';
import { ProjectSystem } from './system/ProjectSystem';
import { S } from './system/types';
import { Stakeholders, useStakeholderAccess } from './Stakeholders';
import { RemainingDays } from './RemainingDays';
import { useBusinessDay } from './use-business-day';

const projectSections = [
  { key: 'overview', label: '项目概况' },
  { key: 'tasks', label: '项目任务' },
  { key: 'risks', label: '风险登记册' },
  { key: 'changeRequests', label: '变更与记录' },
  { key: 'documents', label: '文档库' },
  { key: 'kpis', label: 'KPI贡献' },
  { key: 'stakeholders', label: '干系人管理' },
];

const taskViews = [
  { key: 'tasks', label: '任务', resource: R.tasks },
  { key: 'milestones', label: '里程碑', resource: R.milestones },
  { key: 'structure', label: '阶段与工作包', resource: S.stages },
];

export default function ProjectDetail() {
  const { projectId } = useParams();
  return (
    <AclPage allOf={[{ resource: R.projects, action: 'get', id: projectId }]}>
      <Detail />
    </AclPage>
  );
}
function Detail() {
  const { hash } = useLocation();
  const { projectId } = useParams(),
    [params, setParams] = useSearchParams(),
    nested = useOutlet(),
    open = useOpen();
  const projectsWrite = useWrite(R.projects);
  const identity = useGetIdentity<{ id?: string | number }>(),
    myMembership = useRecords<Member>(R.members, {
      scope: 'record',
      size: 100,
      filters: [{ field: 'project_id', operator: 'eq', value: projectId }],
    });
  const query = useRecord<Project>(R.projects, projectId, [
    'project_owner',
    'project_type',
    'order',
    'request',
    'completion_evidence',
  ]);
  const p = query.data?.data;
  const stakeholderAccess = useStakeholderAccess(p?.id);
  const legacyMemberTab = params.get('tab') === 'members';
  const requestedTab = legacyMemberTab ? 'stakeholders' : params.get('tab');
  useEffect(() => {
    if (legacyMemberTab) setParams(current => { const next = new URLSearchParams(current); next.set('tab', 'stakeholders'); return next; }, { replace: true });
  }, [legacyMemberTab, setParams]);
  const tab = [...projectSections, ...taskViews].find(({ key }) => key === requestedTab)?.key || 'overview';
  const section = taskViews.some((view) => view.key === tab) ? 'tasks' : tab;
  const taskView = tab === 'tasks' && hash.startsWith('#milestone-') ? 'milestones' : tab;
  const isArchived = p?.archived;
  const projectType = typeof p?.project_type === 'string' ? p.project_type : p?.project_type?.name;
  const context = [
    p?.project_no,
    p?.process_code && '制程 ' + p.process_code,
    p?.region_code && '区域 ' + p.region_code,
  ]
    .filter(Boolean)
    .join(' · ');
  const myRole = (() => {
    const mine = (myMembership.data?.data || []).find(
      (m) => String(m.employee_id) === String(identity.data?.id)
    ) as unknown as { role_type?: string } | undefined;
    return mine?.role_type;
  })();
  const readOnly = myRole === 'viewer';
  return (
    <State loading={query.isLoading} error={query.error} retry={() => query.refetch()}>
      {p && (
        <div inert={Boolean(nested)}>
          <Link className="back-link" to="/projects">
            <ArrowLeft size={14} />
            全部项目
          </Link>
          <div className="project-heading">
            <span className="project-letter large">{p.project_name.slice(0, 1)}</span>
            <div>
              {context && <small>{context}</small>}
              <h1>{p.project_name}</h1>
              <div>
                <Status value={p.project_status} type="project" plannedEnd={p.planned_end_date} />
                {p.priority_level && <Priority value={p.priority_level} kind="project" />}
                {isArchived && <span className="archived-chip">已归档</span>}
              </div>
            </div>
            <div className="title-actions">
              {readOnly ? (
                <span
                  style={{
                    padding: '2px 10px',
                    borderRadius: 12,
                    background: '#f5f5f5',
                    color: '#8c8c8c',
                    fontSize: 12,
                  }}
                >
                  观察者 · 只读
                </span>
              ) : isArchived ? (
                <CanAccess resource={R.projects} action="update" id={p.id}>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      await projectsWrite.mutateAsync({ id: p.id, values: { archived: false } });
                    }}
                  >
                    <Archive size={14} />
                    取消归档
                  </Button>
                </CanAccess>
              ) : (
                <CanAccess resource={R.projects} action="update" id={p.id}>
                  <Button variant="outline" size="sm" onClick={() => open('edit')}>
                    <Pencil size={14} />
                    编辑项目
                  </Button>
                  {!['completed', 'cancelled'].includes(p.project_status) && (
                    <Button size="sm" onClick={() => open('acceptance')}>
                      <Archive size={15} />
                      登记完成
                    </Button>
                  )}
                </CanAccess>
              )}
            </div>
          </div>
          <div className="project-nav-tabs">
            {projectSections.filter(t => t.key !== 'stakeholders' || stakeholderAccess.data || requestedTab === 'stakeholders').map((t) => (
              <button
                key={t.key}
                className={section === t.key ? 'active' : ''}
                aria-pressed={section === t.key}
                onClick={() => taskView !== t.key && setParams({ tab: t.key })}
              >
                {t.label}
              </button>
            ))}
          </div>
          {section === 'tasks' && (
            <nav className="pme-switch" aria-label="项目任务视图">
              {taskViews.map((view) => (
                <CanAccess key={view.key} resource={view.resource} action="list">
                  <Link
                    to={'?tab=' + view.key}
                    className={taskView === view.key ? 'active' : ''}
                    aria-current={taskView === view.key ? 'page' : undefined}
                  >
                    {view.label}
                  </Link>
                </CanAccess>
              ))}
            </nav>
          )}
          {tab === 'overview' && (
            <section className="panel delivery-strip" aria-label="交付概况">
              <div>
                <AclField resource={R.projects} action="get" field="project_owner">
                  <span>项目负责人</span>
                  <Avatar person={p.project_owner} />
                </AclField>
              </div>
              <div>
                <AclField resource={R.projects} action="get" field="project_progress">
                  <span>项目进度</span>
                  {p.project_progress == null ? '未填报' : <Progress value={p.project_progress} />}
                </AclField>
              </div>
              <ProjectDates project={p} />
            </section>
          )}
          {tab === 'overview' && (
            <div className="project-detail-grid">
              <div>
                <DeliveryGoals project={p} />
                <AclRegion resource={R.milestones} action="list">
                  <MilestoneList project={p} compact />
                </AclRegion>
                <TeamCollaboration project={p} />
                <AclRegion resource="spm_project_progress_snapshots" action="list">
                  <ProgressSnapshots project={p} />
                </AclRegion>
              </div>
              <aside>
                <section className="panel project-facts">
                  <h2>项目属性</h2>
                  {projectType && (
                    <div>
                      <span>项目类型</span>
                      <strong>{projectType}</strong>
                    </div>
                  )}
                  {p.project_source && (
                    <div>
                      <span>项目来源</span>
                      <strong>{p.project_source}</strong>
                    </div>
                  )}
                  {p.budget_amount != null && Number.isFinite(Number(p.budget_amount)) && (
                    <AclField resource={R.projects} action="get" field="budget_amount">
                      <div>
                        <span>预算金额</span>
                        <strong>{Number(p.budget_amount).toLocaleString('zh-CN')}</strong>
                      </div>
                    </AclField>
                  )}
                  {p.updatedAt && (
                    <div>
                      <span>最近更新</span>
                      <strong>{dateLabel(p.updatedAt)}</strong>
                    </div>
                  )}
                </section>
                <section className="panel project-ai-panel">
                  <h2>项目辅助</h2>
                  <NocoBaseErrorBoundary variant="region">
                    <ProjectAI project={p} />
                  </NocoBaseErrorBoundary>
                </section>
              </aside>
            </div>
          )}
          {tab === 'changeRequests' && <ChangeCenter project={p} />}
          {taskView === 'tasks' && (
            <AclRegion resource={R.tasks} action="list" fallback="forbidden">
              <TaskCollection projectId={p.id} />
            </AclRegion>
          )}
          {taskView === 'milestones' && (
            <AclRegion resource={R.milestones} action="list" fallback="forbidden">
              <MilestoneList project={p} />
            </AclRegion>
          )}
          {['structure', 'kpis', 'risks'].includes(tab) && <ProjectSystem project={p} tab={tab} />}
          {tab === 'documents' && (
            <AclRegion resource="spm_deliverables" action="list" fallback="forbidden">
              <DeliverablesPanel project={p} />
            </AclRegion>
          )}
          {tab === 'stakeholders' && (stakeholderAccess.data ? <Stakeholders project={p} /> : <State loading={stakeholderAccess.isLoading} error={stakeholderAccess.error} retry={() => stakeholderAccess.refetch()} />)}
        </div>
      )}
      {nested}
    </State>
  );
}
function ProjectDates({ project: p }: { project: Project }) {
  const currentDay = useBusinessDay();
  const hasActual = Boolean(p.actual_start_date || p.actual_end_date);
  const overdue = effectiveProjectState(p, currentDay) === 'overdue';
  const plannedEnd = (
    <AclField resource={R.projects} action="get" field="planned_end_date">
      <strong className={overdue ? 'overdue' : ''}>
        {dateLabel(p.planned_end_date)}
      </strong>
      <RemainingDays
        plannedDate={p.planned_end_date}
        status={p.project_status}
        currentDay={currentDay}
        className="ml-2"
      />
    </AclField>
  );
  return (
    <>
      <div>
        <span>{hasActual ? '计划起止' : '计划开始'}</span>
        <div className="flex flex-wrap items-center gap-2">
          <AclField resource={R.projects} action="get" field="start_date">
            <strong>{dateLabel(p.start_date)}</strong>
          </AclField>
          {hasActual && <>至 {plannedEnd}</>}
        </div>
      </div>
      {hasActual ? (
        <div>
          <span>
            {p.actual_start_date && p.actual_end_date
              ? '实际起止'
              : p.actual_start_date
                ? '实际开始'
                : '实际结束'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {p.actual_start_date && (
              <AclField resource={R.projects} action="get" field="actual_start_date">
                <strong>{dateLabel(p.actual_start_date)}</strong>
              </AclField>
            )}
            {p.actual_start_date && p.actual_end_date && '至'}
            {p.actual_end_date && (
              <AclField resource={R.projects} action="get" field="actual_end_date">
                <strong>{dateLabel(p.actual_end_date)}</strong>
              </AclField>
            )}
          </div>
        </div>
      ) : (
        <div>
          <span>计划结束</span>
          {plannedEnd}
        </div>
      )}
    </>
  );
}

const goalFields = [
  { field: 'project_objective', label: '项目目标' },
  { field: 'project_benefit', label: '项目收益' },
  { field: 'sample_criteria', label: '验收标准' },
] as const;

function DeliveryGoals({ project }: { project: Project }) {
  const visible = goalFields.filter(({ field }) => project[field]?.trim());
  if (!visible.length && !project.project_background?.trim()) return null;
  return (
    <Section title="目标与验收">
      {visible.map(({ field, label }) => (
        <AclField key={field} resource={R.projects} action="get" field={field}>
          <div className={field === 'project_objective' ? 'prose-field project-aim' : 'prose-field'}>
            <span>{label}</span>
            <p>{project[field]}</p>
          </div>
        </AclField>
      ))}
      {project.project_background?.trim() && (
        <AclField resource={R.projects} action="get" field="project_background">
          <details className="prose-field project-context-details" open={!visible.length}>
            <summary>项目背景</summary>
            <p>{project.project_background}</p>
          </details>
        </AclField>
      )}
    </Section>
  );
}

function MilestoneField({
  field,
  label,
  children,
  wide,
}: {
  field: keyof Milestone;
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <AclField resource={R.milestones} action="list" field={field}>
      <div className={wide ? 'col-span-full min-w-0' : 'min-w-0'}>
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">{children ?? '—'}</dd>
      </div>
    </AclField>
  );
}

function MilestoneList({ project, compact = false }: { project: Project; compact?: boolean }) {
  const projectId = project.id;
  const { hash, key } = useLocation();
  const canListTasks = useCanAccess({ resource: R.tasks, action: 'list' });
  const canReadTask = useCanAccess({ resource: R.milestones, action: 'list', field: 'task' });
  const q = useRecords<Milestone>(R.milestones, {
      scope: 'record',
      size: compact ? 5 : 100,
      allPages: !compact,
      filters: [{ field: 'project_id', operator: 'eq', value: projectId }],
      sort: 'planned_finish_date',
      appends: [
        'owner',
        'completion_evidence',
        ...(canListTasks && canReadTask ? ['task'] : []),
      ],
    }),
    open = useOpen();
  useEffect(() => {
    if (!compact && hash.startsWith('#milestone-') && q.data) {
      const target = document.getElementById(hash.slice(1));
      const details = target?.querySelector('details');
      if (details) details.open = true;
      target?.scrollIntoView({ block: 'start' });
    }
  }, [compact, hash, key, q.data]);
  if (compact && q.data?.total === 0) return null;
  return (
    <Section
      title="里程碑"
      action={
        compact ? (
          <Link className="work-link" to="?tab=milestones">
            查看全部（{q.data?.total ?? '…'}）
          </Link>
        ) : undefined
      }
    >
      <State loading={q.isLoading} error={q.error} empty={!q.data?.data.length} retry={() => q.refetch()}>
        <div className="milestone-list">
          {q.data?.data.map((m) => {
            const task = m.task;
            return (
              <article key={m.id} id={'milestone-' + m.id} className="target:bg-muted/50">
                <div className={'milestone-icon ' + (m.status === 'completed' ? 'done' : '')}>
                  <Flag size={16} />
                </div>
                <div className="min-w-0 space-y-3 text-xs">
                  <header className="flex flex-wrap items-center gap-2">
                    <AclField resource={R.milestones} action="list" field="milestone_name">
                      <h3 className="wrap-anywhere">
                        <span className="sr-only">里程碑名称：</span>
                        <Link className="work-link" to={`?tab=tasks#milestone-${m.id}`}>
                          {m.milestone_name}
                        </Link>
                      </h3>
                    </AclField>
                    <AclField resource={R.milestones} action="list" field="status">
                      <span className="sr-only">节点状态：</span>
                      <Status value={m.status} type="milestone" />
                      <AclField resource={R.milestones} action="list" field="planned_finish_date">
                        {milestoneOverdue(m) && <span className="overdue">已逾期</span>}
                      </AclField>
                    </AclField>
                  </header>
                  <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <MilestoneField field="owner_id" label="责任人">
                      <Avatar person={m.owner} />
                    </MilestoneField>
                    <MilestoneField field="planned_start_date" label="计划开始时间">
                      {dateLabel(m.planned_start_date)}
                    </MilestoneField>
                    <MilestoneField field="planned_finish_date" label="计划完成日期">
                      {dateLabel(m.planned_finish_date)}
                    </MilestoneField>
                    {(!compact || m.milestone_benefit) && (
                      <MilestoneField field="milestone_benefit" label="里程碑收益" wide>
                        <span className={compact ? 'line-clamp-2' : ''}>
                          {m.milestone_benefit || '—'}
                        </span>
                      </MilestoneField>
                    )}
                  </dl>
                  <details open={!compact && hash === `#milestone-${m.id}`}>
                    <summary className="cursor-pointer text-primary">里程碑详情与所属任务</summary>
                    <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                      <MilestoneField field="actual_start_date" label="实际开始日期">
                        {dateLabel(m.actual_start_date)}
                      </MilestoneField>
                      <MilestoneField field="actual_finish_date" label="实际完成日期">
                        {dateLabel(m.actual_finish_date)}
                      </MilestoneField>
                      <MilestoneField field="completion_evidence" label="完成佐证附件" wide>
                        {m.completion_evidence?.length ? (
                          m.completion_evidence.map((file) => (
                            <a
                              key={file.id}
                              className="block text-primary underline"
                              href={getFileUrl(file) || undefined}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {getFileName(file)}
                            </a>
                          ))
                        ) : (
                          <span className="text-muted-foreground">暂无</span>
                        )}
                      </MilestoneField>
                      <AclRegion resource={R.tasks} action="list">
                        <MilestoneField field="task" label="所属任务" wide>
                          {!task && '暂无关联任务'}
                          {task && (
                            <CanAccess key={task.id} resource={R.tasks} action="get" id={task.id}>
                              <button
                                type="button"
                                className="flex flex-wrap items-center gap-2 py-1 text-left text-primary hover:underline"
                                onClick={() => open('task/show/' + task.id)}
                              >
                                <AclField resource={R.tasks} action="list" field="task_name">
                                  {task.task_name}
                                </AclField>
                                <AclField resource={R.tasks} action="list" field="task_status">
                                  <Status value={task.task_status} dueDate={task.due_date} />
                                </AclField>
                              </button>
                            </CanAccess>
                          )}
                        </MilestoneField>
                      </AclRegion>
                    </dl>
                  </details>
                </div>
              </article>
            );
          })}
        </div>
      </State>
    </Section>
  );
}


type Deliverable = {
  id: string | number;
  project_id: string | number;
  workPackageId?: string | number;
  title: string;
  description?: string;
  external_url?: string;
  submitted_date?: string;
  status?: string;
  doc_category?: string;
  version?: string;
  work_package?: { id: string | number; title?: string };
};

const DOC_CATEGORIES = ['图纸', '报告', '方案', '验收资料', '其他'];
const DOC_STATUS: Record<string, string> = { draft: '草稿', submitted: '已提交', completed: '已完成' };

function DeliverablesPanel({ project }: { project: Project }) {
  const [openDialog, setOpenDialog] = useState(false);
  const [editing, setEditing] = useState<Deliverable | null>(null);
  const q = useRecords<Deliverable>('spm_deliverables', {
    scope: 'record',
    size: 200,
    sort: '-updatedAt',
    filters: [{ field: 'project_id', operator: 'eq', value: project.id }],
    appends: ['work_package'],
  });
  const items = q.data?.data || [];
  const grouped = DOC_CATEGORIES.map((cat) => ({
    cat,
    docs: items.filter((d) => (d.doc_category || '其他') === cat),
  })).filter((g) => g.docs.length);
  return (
    <Section
      title="文档库"
      action={
        <CanAccess resource="spm_deliverables" action="create">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditing(null);
              setOpenDialog(true);
            }}
          >
            <Plus size={14} />
            新增文档
          </Button>
        </CanAccess>
      }
    >
      <State loading={q.isLoading} error={q.error} empty={!items.length} retry={() => q.refetch()}>
        {grouped.map((g) => (
          <div key={g.cat} style={{ marginBottom: 16 }}>
            <h3 style={{ margin: '4px 0 8px', fontSize: 14 }}>
              <BookOpen size={14} style={{ marginRight: 6, verticalAlign: -2 }} />
              {g.cat}（{g.docs.length}）
            </h3>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>文档名称</th>
                    <th>版本</th>
                    <th>状态</th>
                    <th>所属工作包</th>
                    <th>提交日期</th>
                    <th>链接</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {g.docs.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.title}</strong>
                        {d.description && <small>{d.description}</small>}
                      </td>
                      <td>{d.version || '—'}</td>
                      <td>
                        <span
                          style={{
                            padding: '1px 8px',
                            borderRadius: 10,
                            background: d.status === 'completed' ? '#f6ffed' : '#f0f5ff',
                            color: d.status === 'completed' ? '#389e0d' : '#1d39c4',
                            fontSize: 11,
                          }}
                        >
                          {DOC_STATUS[d.status || ''] || d.status || '草稿'}
                        </span>
                      </td>
                      <td>{d.work_package?.title || '—'}</td>
                      <td>{dateLabel(d.submitted_date)}</td>
                      <td>
                        {d.external_url ? (
                          <a
                            href={d.external_url}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            <ExternalLink size={13} />
                            打开
                          </a>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <CanAccess resource="spm_deliverables" action="update" id={d.id}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditing(d);
                              setOpenDialog(true);
                            }}
                          >
                            <Pencil size={13} />
                            编辑
                          </Button>
                        </CanAccess>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </State>
      {openDialog && <DocumentDialog project={project} doc={editing} onClose={() => setOpenDialog(false)} />}
    </Section>
  );
}

function DocumentDialog({
  project,
  doc,
  onClose,
}: {
  project: Project;
  doc: Deliverable | null;
  onClose: () => void;
}) {
  const write = useWrite('spm_deliverables');
  const packages = useRecords<{ id: string | number; title?: string }>('spm_work_packages', {
    scope: 'record',
    size: 200,
    sort: 'order_no',
    filters: [{ field: 'project_id', operator: 'eq', value: project.id }],
  });
  const [values, setValues] = useState({
    title: doc?.title || '',
    doc_category: doc?.doc_category || '方案',
    version: doc?.version || '1.0',
    status: doc?.status || 'draft',
    workPackageId: doc?.workPackageId ? String(doc.workPackageId) : '',
    submitted_date: doc?.submitted_date || today(),
    external_url: doc?.external_url || '',
    description: doc?.description || '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const labelStyle = { display: 'block', margin: '10px 0 4px', fontSize: 12, color: '#666' } as const;
  const inputStyle = {
    width: '100%',
    height: 34,
    border: '1px solid #d9d9d9',
    borderRadius: 6,
    padding: '0 10px',
    fontSize: 13,
    boxSizing: 'border-box' as const,
  };
  const submit = async () => {
    if (!values.title.trim()) {
      setError('请填写文档名称');
      return;
    }
    if (!values.workPackageId) {
      setError('请选择所属工作包（交付物必须挂在项目工作包下）');
      return;
    }
    if (values.external_url && !/^https?:\/\//.test(values.external_url)) {
      setError('文档链接必须以 http:// 或 https:// 开头');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        project_id: project.id,
        workPackageId: values.workPackageId,
        title: values.title,
        doc_category: values.doc_category,
        version: values.version || null,
        status: values.status,
        submitted_date: values.submitted_date || null,
        external_url: values.external_url || null,
        description: values.description || null,
      };
      if (doc) {
        await write.mutateAsync({ id: doc.id, values: payload });
      } else {
        await write.mutateAsync({ values: payload });
      }
      onClose();
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog
      open
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <AlertDialogContent style={{ maxWidth: 540 }}>
        <AlertDialogTitle>{doc ? '编辑文档' : '新增文档'}</AlertDialogTitle>
        <AlertDialogDescription>
          文档分类/版本用于梳理项目文档库；文档链接指向外部存储（NAS/共享盘）中的文件。
        </AlertDialogDescription>
        <label style={labelStyle}>文档名称 *</label>
        <input
          style={inputStyle}
          value={values.title}
          onChange={(e) => setValues({ ...values, title: e.target.value })}
          placeholder="例如：结构设计图纸包"
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>文档分类</label>
            <select
              style={inputStyle}
              value={values.doc_category}
              onChange={(e) => setValues({ ...values, doc_category: e.target.value })}
            >
              {DOC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label style={labelStyle}>版本</label>
            <input
              style={inputStyle}
              value={values.version}
              onChange={(e) => setValues({ ...values, version: e.target.value })}
              placeholder="1.0"
            />
          </div>
          <div>
            <label style={labelStyle}>状态</label>
            <select
              style={inputStyle}
              value={values.status}
              onChange={(e) => setValues({ ...values, status: e.target.value })}
            >
              <option value="draft">草稿</option>
              <option value="submitted">已提交</option>
              <option value="completed">已完成</option>
            </select>
          </div>
          <div>
            <label style={labelStyle}>提交日期</label>
            <input
              type="date"
              style={inputStyle}
              value={values.submitted_date}
              onChange={(e) => setValues({ ...values, submitted_date: e.target.value })}
            />
          </div>
        </div>
        <label style={labelStyle}>所属工作包 *</label>
        <select
          style={inputStyle}
          value={values.workPackageId}
          onChange={(e) => setValues({ ...values, workPackageId: e.target.value })}
        >
          <option value="">请选择工作包</option>
          {(packages.data?.data || []).map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.title || String(p.id)}
            </option>
          ))}
        </select>
        <label style={labelStyle}>文档链接</label>
        <input
          style={inputStyle}
          value={values.external_url}
          onChange={(e) => setValues({ ...values, external_url: e.target.value })}
          placeholder="https://nas.example.com/path/file.pdf"
        />
        <label style={labelStyle}>说明</label>
        <textarea
          style={{ ...inputStyle, height: 64, padding: '8px 10px', resize: 'vertical' }}
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
          placeholder="文档内容说明、适用阶段…"
        />
        {error && <p style={{ color: '#cf1322', fontSize: 12, marginTop: 8 }}>{error}</p>}
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button disabled={busy} onClick={submit}>
            {doc ? '保存修改' : '创建文档'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ProgressSnapshots({ project }: { project: Project }) {
  const q = useRecords<ProgressSnapshot>('spm_project_progress_snapshots', {
    scope: 'record',
    size: 8,
    sort: '-snapshot_date',
    filters: [{ field: 'project_id', operator: 'eq', value: project.id }],
  });
  const write = useWrite('spm_project_progress_snapshots');
  const [busy, setBusy] = useState(false);
  const record = async () => {
    setBusy(true);
    try {
      await write.mutateAsync({
        values: {
          project_id: project.id,
          snapshot_date: today(),
          progress: Number(project.project_progress || 0),
          note: '手动记录',
        },
      });
    } finally {
      setBusy(false);
    }
  };
  const list = q.data?.data || [];
  const chart = [...list].reverse();
  if (project.archived && q.data?.total === 0) return null;
  return (
    <Section
      title="进度趋势"
      action={
        !project.archived && (
          <CanAccess resource={R.projects} action="update" id={project.id}>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || project.project_progress == null}
              onClick={record}
            >
              <Plus size={14} />
              记录当前进度
            </Button>
          </CanAccess>
        )
      }
    >
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()}>
        {!list.length ? (
          <p className="text-sm text-muted-foreground">暂无进度记录</p>
        ) : (
          <div className="flex items-end gap-3 overflow-x-auto">
            {chart.map((s) => {
              const pct = progress(s.progress);
              return (
                <div
                  key={s.id}
                  title={s.note || ''}
                  className="flex min-w-12 flex-1 flex-col items-center gap-1 text-xs tabular-nums"
                >
                  <span>{pct}%</span>
                  <div className="flex h-16 w-full items-end rounded bg-muted">
                    <div
                      className="w-full rounded"
                      style={{
                        height: pct + '%',
                        background: pct === 100 ? 'var(--app-success)' : 'var(--app-accent)',
                      }}
                    />
                  </div>
                  <time className="text-muted-foreground">{s.snapshot_date?.slice(5, 10)}</time>
                </div>
              );
            })}
          </div>
        )}
      </State>
    </Section>
  );
}

type CollabComment = {
  id: string | number;
  content?: string | null;
  createdAt?: string | null;
  author?: { nickname?: string; username?: string } | null;
  task?: { id: string | number; task_name?: string } | null;
};
type CollabDoc = {
  id: string | number;
  title?: string | null;
  doc_category?: string | null;
  version?: string | null;
};

function TeamCollaboration({ project }: { project: Project }) {
  const open = useOpen();
  const tasksQuery = useRecords<Task>(R.tasks, {
    scope: 'record',
    size: 200,
    filters: [{ field: 'project_id', operator: 'eq', value: project.id }],
  });
  const projectTasks = tasksQuery.data?.data || [];
  const taskIds = projectTasks.map((t) => t.id);
  const discussions = useRecords<CollabComment>(R.comments, {
    scope: 'record',
    size: 4,
    enabled: taskIds.length > 0,
    sort: '-createdAt',
    appends: ['task', 'author'],
    filters: taskIds.length ? [{ field: 'task_id', operator: 'in', value: taskIds }] : [],
  });
  const docsQuery = useRecords<CollabDoc>('spm_deliverables', {
    scope: 'record',
    size: 3,
    sort: '-createdAt',
    filters: [{ field: 'project_id', operator: 'eq', value: project.id }],
  });
  const attention = projectTasks
    .filter(
      (t) => !['completed', 'cancelled'].includes(t.task_status) && (t.sample_blocker || taskOverdue(t))
    )
    .slice(0, 3);
  const comments = discussions.data?.data || [];
  const docs = docsQuery.data?.data || [];
  if (!comments.length && !docs.length && !attention.length) return null;

  return (
    <Section title="团队协作">
      <div className="grid gap-5 text-sm leading-6 wrap-anywhere sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {attention.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-medium">需关注的任务</h3>
            {attention.map((t) => (
              <div key={t.id}>
                <CanAccess resource={R.tasks} action="get" id={t.id} fallback={t.task_name}>
                  <button
                    type="button"
                    className="work-link text-left"
                    onClick={() => open('task/show/' + t.id)}
                  >
                    {t.task_name}
                  </button>
                </CanAccess>
                <p className="text-xs leading-5 text-muted-foreground">
                  {t.sample_blocker || '已超期 · ' + dateLabel(t.due_date)}
                </p>
              </div>
            ))}
          </div>
        )}
        {comments.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-medium">最新讨论</h3>
            {comments.map((c) => (
              <div key={c.id}>
                <p>{c.content}</p>
                <p className="text-xs leading-5 text-muted-foreground">
                  {[
                    c.author?.nickname || c.author?.username,
                    c.task?.task_name,
                    c.createdAt && dateLabel(c.createdAt),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            ))}
          </div>
        )}
        {docs.length > 0 && (
          <div className="space-y-2">
            <h3 className="font-medium">最近文档</h3>
            {docs.map((d) => (
              <div key={d.id}>
                <Link className="work-link" to="?tab=documents">
                  {d.title}
                </Link>
                <p className="text-xs leading-5 text-muted-foreground">
                  {[d.doc_category, d.version].filter(Boolean).join(' · ')}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

function ChangeCenter({ project }: { project: Project }) {
  const [view, setView] = useState<'requests' | 'logs'>('requests');
  return (
    <div>
      <div className="pme-switch" role="group" aria-label="变更与记录视图">
        <button aria-pressed={view === 'requests'} onClick={() => setView('requests')}>
          变更申请
        </button>
        <button aria-pressed={view === 'logs'} onClick={() => setView('logs')}>
          修改记录
        </button>
      </div>
      {view === 'requests' ? (
        <ChangeRequestsPanel project={project} />
      ) : (
        <ProjectSystem project={project} tab="changes" />
      )}
    </div>
  );
}
