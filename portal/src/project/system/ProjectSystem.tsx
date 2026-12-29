import { useContributionAccess } from './contribution-access';
import { Link } from 'react-router';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { toast } from 'sonner';
import { AclRegion } from '@/extensions/nocobase-acl';
import { getDownloadUrl, getDownloadFileName } from '@/extensions/nocobase-file-upload/file-url';
import type { NocoBaseFileRecord } from '@/extensions/nocobase-file-upload/types';
import { useRecords, useGanttTasks } from '../data';
import { nameOf, dateLabel, messageOf, R, taskDisplayStates, taskProgress, taskMilestones, effectiveTaskState, today } from '../domain';
import { taskStateFilters } from '../overview-metrics';
import type { Project } from '../domain';
import { State, Section, Button, CanAccess, useOpen, Pager } from '../ui';
import { ganttRows } from '../gantt-domain';
import { TaskGantt } from '../TaskGantt';
import { S, eq, percent, labels } from './types';
import type { Entity } from './types';
import { History } from './Kpis';
import './system.css';
import { SearchSelect } from '../SearchSelect';
export function ProjectSystem({ project, tab }: { project: Project; tab: string }) {
  if (tab === 'changes')
    return (
      <AclRegion resource={S.changes} action="list">
        <History resource={S.changes} filterField="project_id" value={project.id} />
      </AclRegion>
    );
  if (tab === 'kpis')
    return (
      <AclRegion resource={S.links} action="list">
        <Contributions project={project} />
      </AclRegion>
    );
  if (tab === 'risks')
    return (
      <AclRegion resource={S.risks} action="list">
        <Risks project={project} />
      </AclRegion>
    );
  return (
    <AclRegion resource={S.stages} action="list">
      <Structure project={project} gantt={tab === 'gantt'} />
    </AclRegion>
  );
}
function Edit({
  resource,
  id,
  kind,
  label = '编辑',
  query = '',
}: {
  resource: string;
  id?: Entity['id'];
  kind: string;
  label?: string;
  query?: string;
}) {
  const open = useOpen();
  return (
    <CanAccess resource={resource} action={id ? 'update' : 'create'} id={id}>
      <Button size="sm" variant="outline" onClick={() => open(`system/${kind}/${id || 'create'}${query}`)}>
        {label}
      </Button>
    </CanAccess>
  );
}
function Contributions({ project }: { project: Project }) {
  const access = useContributionAccess(project),
    q = useRecords<Entity>(S.links, {
      allPages: true,
      filters: [eq('project_id', project.id)],
      appends: ['kpi'],
      scope: 'record',
    });
  return (
    <Section
      title="项目KPI独立贡献"
      action={<Edit resource={S.links} kind="contribution" label="关联 KPI" />}
    >
      <p className="form-help">目标、实际、权重和达成率独立人工填报，不从任务进度计算。</p>
      {access.error && <p role="alert">{access.error}</p>}
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!q.data?.data.length}>
        {q.data?.data.map((l) => (
          <article className="system-item" key={l.id} data-testid="project-contribution">
            <h3>{l.kpi?.title || 'KPI'}</h3>
            <p>
              目标：{l.target_value || '—'} · 实际：
              {l.actual_value || '—'}
            </p>
            <p>
              独立达成率 {percent(l.achievement)} · 贡献权重 {percent(l.weight)}
            </p>
            <div className="system-item-heading">
              {access.canEdit(l) && (
                <Edit resource={S.links} id={l.id} kind="contribution" label="填报贡献" />
              )}
              <Link to={'/kpis/' + l.kpiId}>查看 KPI 详情 →</Link>
            </div>
            <p>填报日期：{dateLabel(l.report_date)} · {l.agreement_note || '暂无确认说明'}</p>
            <AclRegion resource={S.updates} action="list">
              <details>
                <summary>查看贡献历史</summary>
                <History resource={S.updates} filterField="projectLinkId" value={l.id} />
              </details>
            </AclRegion>
          </article>
        ))}
      </State>
    </Section>
  );
}
function Risks({ project }: { project: Project }) {
  const [page, setPage] = useState(1),
    [status, setStatus] = useState(''),
    q = useRecords<Entity>(S.risks, {
      page,
      filters: [eq('project_id', project.id), ...(status ? [eq('review_status', status)] : [])],
      appends: ['owner', 'reviewer', 'stage', 'work_package', 'deliverable'],
    });
  return (
    <Section title="风险登记册" action={<Edit resource={S.risks} kind="risk" label="登记风险" />}>
      <SearchSelect
        aria-label="风险查看状态"
        value={status}
        onChange={(e) => {
          setStatus(e.target.value);
          setPage(1);
        }}
      >
        <option value="">全部查看状态</option>
        <option value="pending">待主管查看</option>
        <option value="seen">主管已查看</option>
      </SearchSelect>
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!q.data?.data.length}>
        {q.data?.data.map((r) => (
          <article className="system-item" key={r.id}>
            <div className="system-item-heading">
              <h3>
                {r.title} <small>{labels[r.severity || '']}风险</small>
              </h3>
              <Edit resource={S.risks} id={r.id} kind="risk" />
              <CanAccess resource={S.risks} action="update" id={r.id} field="review_status">
                <Edit resource={S.risks} id={r.id} kind="review" label="主管查看" />
              </CanAccess>
            </div>
            <p>{r.description}</p>
            <p>应对策略：{r.strategy || '待补充'}</p>
            <p>
              {nameOf(r.owner)} · {dateLabel(r.due_date)} · {labels[r.status || '']} ·{' '}
              {labels[r.review_status || 'pending']}
            </p>
            <p>
              关联：
              {[r.stage, r.work_package, r.deliverable]
                .filter(Boolean)
                .map((v) => (v as Entity).title)
                .join(' / ') || '整个项目'}
            </p>
            {r.review_status === 'seen' && (
              <p>
                主管 {nameOf(r.reviewer)}：{r.review_note || '已查看'} · {dateLabel(r.reviewed_at)}
              </p>
            )}
          </article>
        ))}
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
    </Section>
  );
}
function Structure({ project, gantt }: { project: Project; gantt: boolean }) {
  const filters = [eq('project_id', project.id)],
    stages = useRecords<Entity>(S.stages, {
      size: 200,
      sort: 'order_no',
      filters,
    }),
    packs = useRecords<Entity>(S.packages, {
      size: 200,
      sort: 'order_no',
      filters,
    }),
    tasks = useGanttTasks(filters, 'record'),
    open = useOpen();
  const [owner, setOwner] = useState(''),
    [state, setState] = useState(''),
    [pack, setPack] = useState('');
  const currentDay = today();
  const owners = new Map(
    (tasks.data || []).filter((t) => t.task_owner_id).map((t) => [String(t.task_owner_id), nameOf(t.task_owner)])
  );
  const selected = (tasks.data || []).filter(
    (t) =>
      (!owner || String(t.task_owner_id) === owner) &&
      (!state || effectiveTaskState(t, currentDay) === state) &&
      (!pack || String(t.workPackageId) === pack)
  );
  const error = stages.error || packs.error || tasks.error;
  return (
    <>
      <div className="system-item-heading">
        <div>
          <h2>{gantt ? '项目分层甘特图' : '阶段与工作包 · WBS'}</h2>
          <p className="form-help">
            项目 → 阶段 → 工作包 → 任务。工作包由项目成员更新完成，项目最终保留验收记录。
          </p>
        </div>
        <Edit resource={S.stages} kind="stage" label="新增阶段" />
      </div>
      <div className="system-filters">
        <SearchSelect aria-label="筛选工作包" value={pack} onChange={(e) => setPack(e.target.value)}>
          <option value="">全部工作包</option>
          {packs.data?.data.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </SearchSelect>
        <SearchSelect aria-label="筛选任务负责人" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">全部任务负责人</option>
          {[...owners].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </SearchSelect>
        <SearchSelect aria-label="筛选任务状态" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">全部任务状态</option>
          {Object.entries(taskDisplayStates).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </SearchSelect>
      </div>
      <State
        loading={stages.isLoading || packs.isLoading || tasks.isLoading}
        error={error}
        retry={() => {
          void stages.refetch();
          void packs.refetch();
          void tasks.refetch();
        }}
      >
        {gantt ? (
          <TaskGantt
            project={project}
            structure={{
              stages: stages.data?.data || [],
              packages: packs.data?.data || [],
            }}
            filters={[
              ...(owner ? [eq('task_owner_id', owner)] : []),
              ...(state ? taskStateFilters(state, currentDay) : []),
              ...(pack ? [eq('workPackageId', pack)] : []),
            ]}
          />
        ) : (
          <>
            {stages.data?.data.map((s, i) => (
              <details className="system-stage" key={s.id} open>
                <summary>
                  <strong>
                    {i + 1}.0 {s.title}
                  </strong>
                  <span>
                    {labels[s.status || 'planned']} · {percent(s.progress)} · {dateLabel(s.start_date)} —{' '}
                    {dateLabel(s.due_date)}
                  </span>
                </summary>
                <div className="system-indent">
                  <div className="system-item-heading">
                    <Edit resource={S.stages} id={s.id} kind="stage" />
                    <Edit resource={S.packages} kind="package" label="新增工作包" query={'?stage=' + s.id} />
                  </div>
                  {packs.data?.data
                    .filter((p) => String(p.stageId) === String(s.id) && (!pack || String(p.id) === pack))
                    .map((p, j) => (
                      <details className="system-package" key={p.id} open>
                        <summary>
                          <strong>
                            {i + 1}.{j + 1} {p.title}
                          </strong>
                          <span>
                            {labels[p.status || 'planned']} · {percent(p.progress)}
                          </span>
                        </summary>
                        <div className="system-indent">
                          <div className="system-item-heading">
                            <Edit resource={S.packages} kind="package" id={p.id} />
                            <Edit
                              resource={S.deliveries}
                              kind="delivery"
                              label="新增交付物"
                              query={'?package=' + p.id}
                            />
                            <CanAccess resource={R.projects} action="update" id={project.id}>
                              <CanAccess resource={R.tasks} action="create">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => open('/dispatch?tab=tasks&create=1')}
                                >
                                  新增任务
                                </Button>
                              </CanAccess>
                            </CanAccess>
                          </div>
                          <p>交付要求：{p.expected_delivery || '待填写'}</p>
                          <p>交付标准：{p.acceptance_criteria || '待填写'}</p>
                          <DeliveryList projectId={project.id} packId={p.id} />
                          <TaskRows
                            tasks={selected.filter((t) => String(t.workPackageId) === String(p.id))}
                          />
                        </div>
                      </details>
                    ))}
                </div>
              </details>
            ))}
            <Section title="历史 / 未归工作包任务">
              <p className="form-help">已有任务保留；编辑任务即可逐步归入工作包。</p>
              <TaskRows tasks={selected.filter((t) => !t.workPackageId)} />
            </Section>
            {(stages.data?.total || 0) > 200 && <p role="alert">阶段数量超过200，请分项目管理。</p>}
            {(packs.data?.total || 0) > 200 && <p role="alert">工作包数量超过200，当前只展示前200项。</p>}
          </>
        )}
      </State>
    </>
  );
}
function TaskRows({ tasks }: { tasks: import('../domain').Task[] }) {
  const open = useOpen(),
    [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const rows = ganttRows(tasks, collapsed).filter((r) => r.kind === 'task');
  return (
    <div>
      {!tasks.length && <p className="form-help">暂无符合条件的任务</p>}
      {rows.map((row) => {
        const milestones = taskMilestones(row.task);
        const current =
          milestones.find((m) => m.status === 'in_progress') ??
          milestones.find((m) => m.status !== 'completed') ??
          milestones[milestones.length - 1];
        return (
          <div className="system-line" key={row.key} style={{ paddingLeft: Math.min(row.depth, 12) * 14 }}>
          <div>
            {row.childCount > 0 && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={(collapsed.has(row.key) ? '展开' : '折叠') + row.task.task_name}
                onClick={() =>
                  setCollapsed((old) => {
                    const next = new Set(old);
                    if (next.has(row.key)) next.delete(row.key);
                    else next.add(row.key);
                    return next;
                  })
                }
              >
                {collapsed.has(row.key) ? '▸' : '▾'}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => open('task/show/' + row.task.id)}>
              {row.task.task_name}
            </Button>
          </div>
          <span>
            {nameOf(row.task.task_owner)} ·{' '}
            {current
              ? `${current.milestone_name} · ${(taskProgress(row.task) ?? 0) + '%'} · ${current.status}${
                  milestones.length > 1 ? ` 等${milestones.length}项` : ''
                }`
              : '未关联里程碑'}
          </span>
        </div>
        );
      })}
    </div>
  );
}
function DeliveryList({ projectId, packId }: { projectId: Entity['id']; packId: Entity['id'] }) {
  const [page, setPage] = useState(1),
    q = useRecords<Entity>(S.deliveries, {
      page,
      filters: [eq('project_id', projectId), eq('workPackageId', packId)],
    });
  return (
    <AclRegion resource={S.deliveries} action="list">
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()}>
        {q.data?.data.map((d) => (
          <article className="system-delivery" key={d.id}>
            <div className="system-item-heading">
              <h4>
                {d.title} · {labels[d.status || 'draft']}
              </h4>
              <Edit resource={S.deliveries} id={d.id} kind="delivery" />
            </div>
            <p>{d.description}</p>
            {d.external_url && (
              <a href={d.external_url} target="_blank" rel="noopener noreferrer">
                打开交付链接
              </a>
            )}
            <Files delivery={d} />
          </article>
        ))}
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
    </AclRegion>
  );
}
function Files({ delivery }: { delivery: Entity }) {
  const [page, setPage] = useState(1),
    [busy, setBusy] = useState(false),
    cache = useQueryClient(),
    q = useRecords<Entity>(S.files, {
      page,
      filters: [eq('deliverableId', delivery.id)],
    });
  async function upload(file: File) {
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file);
      await nocobaseClient.action(S.files, 'create', {
        method: 'POST',
        body,
        query: { deliverableId: delivery.id },
      });
      await cache.invalidateQueries({ queryKey: ['project-app'] });
      toast.success('附件已上传');
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AclRegion resource={S.files} action="list">
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()}>
        {q.data?.data.map((f) => (
          <div className="system-line" key={f.id}>
            <span>{f.title || f.filename}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void downloadFile(f as unknown as NocoBaseFileRecord)}
            >
              下载附件
            </Button>
          </div>
        ))}
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
      <CanAccess resource={R.projects} action="update" id={delivery.project_id}>
        <CanAccess resource={S.files} action="create">
          <label className="system-upload">
            {busy ? '正在上传…' : '上传交付附件'}
            <input
              aria-label={'上传附件-' + delivery.title}
              type="file"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = '';
              }}
            />
          </label>
        </CanAccess>
      </CanAccess>
    </AclRegion>
  );
}

async function downloadFile(file: NocoBaseFileRecord) {
  try {
    if (!file.url) throw new Error('附件地址暂不可用，请刷新后重试');
    const response = await fetch(getDownloadUrl(file), {
      credentials: 'include',
      headers: nocobaseClient.getHeaders({
        method: 'GET',
        headers: { Accept: 'application/octet-stream' },
      }),
    });
    if (!response.ok) throw new Error(`附件下载失败（${response.status}）`);
    if (response.headers.get('content-type')?.includes('text/html') && file.mimetype !== 'text/html')
      throw new Error('附件接口返回了页面，请刷新后重试');
    const blob = await response.blob(),
      url = URL.createObjectURL(blob),
      link = document.createElement('a');
    link.href = url;
    link.download = getDownloadFileName(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    toast.error(messageOf(error));
  }
}
