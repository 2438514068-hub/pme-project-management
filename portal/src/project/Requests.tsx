import { useState, type ReactNode } from 'react';
import { Link, useLocation, useOutlet, useParams, useNavigate, useSearchParams } from 'react-router';
import { useGetIdentity, type CrudFilters } from '@refinedev/core';
import { Check, FileSignature, Plus, Send, Upload, X } from 'lucide-react';
import { useCanAccess } from '@nocobase/portal-sdk/acl';
import { AclPage } from '@/extensions/nocobase-acl';
import { useRecords, useRecord, useWrite } from './data';
import {
  RQ,
  approvalActions,
  budgetLabel,
  canCreateProject,
  canDecideRequest,
  canSubmitRequest,
  requestStateLabel,
  requestStatusOptions,
  type ProjectRequest,
  type ProjectType,
  type RequestApproval,
  type StageTemplate,
} from './w1';
import { R, dateLabel, defaultProjectPriority } from './domain';
import {
  Avatar,
  Button,
  CanAccess,
  FilterSelect,
  PageTitle,
  Pager,
  SearchBox,
  Section,
  State,
  useOpen,
} from './ui';

const TABS = [
  { key: 'all', label: '全部申请' },
  { key: 'mine', label: '我的申请' },
  { key: 'pending', label: '待我审批' },
];

function RequestChip({ value }: { value: string }) {
  return <span className={'w1-chip w1-chip-' + (value || 'draft')}>{requestStateLabel(value)}</span>;
}

function RequestList() {
  const [params, setParams] = useSearchParams(),
    open = useOpen(),
    navigate = useNavigate(),
    identity = useGetIdentity<{ id?: string | number }>();
  const page = Number(params.get('page') || 1),
    tab = params.get('tab') || 'all',
    status = params.get('status') || '',
    typeId = params.get('type') || '',
    search = params.get('q') || '',
    me = identity.data?.id;
  const set = (key: string, value: string) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      if (key !== 'page') p.delete('page');
      return p;
    });
  const types = useRecords<ProjectType>(RQ.types, { size: 100, sort: 'sort' });
  const filters: CrudFilters = [
    ...(status ? [{ field: 'status', operator: 'eq' as const, value: status }] : []),
    ...(typeId ? [{ field: 'projectTypeId', operator: 'eq' as const, value: typeId }] : []),
    ...(tab === 'mine' && me ? [{ field: 'applicantId', operator: 'eq' as const, value: me }] : []),
    ...(tab === 'pending' ? [{ field: 'status', operator: 'eq' as const, value: 'submitted' }] : []),
    ...(search
      ? [
          {
            operator: 'or' as const,
            value: [
              { field: 'title', operator: 'contains' as const, value: search },
              { field: 'request_no', operator: 'contains' as const, value: search },
            ],
          },
        ]
      : []),
  ];
  const query = useRecords<ProjectRequest>(RQ.requests, {
    page,
    size: 20,
    sort: '-createdAt',
    appends: ['project_type', 'department', 'applicant', 'owner'],
    filters,
  });
  const items = query.data?.data || [];
  return (
    <>
      <PageTitle title="立项管理" subtitle="从立项申请、审批到生成项目，让每个新项目有据可依。">
        <Button variant="outline" onClick={() => navigate('/requests/import')}>
          <Upload size={15} />
          批量导入
        </Button>
        <Button variant="outline" onClick={() => navigate('/settings/project-types')}>
          类型与阶段设置
        </Button>
        <CanAccess resource={RQ.requests} action="create">
          <Button onClick={() => open('create')}>
            <Plus size={16} />
            新建立项申请
          </Button>
        </CanAccess>
      </PageTitle>
      <div className="w1-tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.key}
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? 'selected' : ''}
            onClick={() => set('tab', item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <SearchBox value={search} onChange={(v) => set('q', v)} placeholder="搜索申请编号或项目名称" />
        <FilterSelect
          label="全部状态"
          value={status}
          options={requestStatusOptions}
          onChange={(v) => set('status', v)}
        />
        <FilterSelect
          label="全部类型"
          value={typeId}
          options={Object.fromEntries((types.data?.data || []).map((t) => [String(t.id), t.name]))}
          onChange={(v) => set('type', v)}
        />
      </div>
      <State
        loading={query.isLoading}
        error={query.error}
        empty={!items.length}
        retry={() => query.refetch()}
      >
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>申请编号</th>
                <th>项目名称</th>
                <th>类型</th>
                <th>归属</th>
                <th>申请人</th>
                <th>预算</th>
                <th>计划完成</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button className="record-title" onClick={() => open(String(r.id))}>
                      {r.request_no || '—'}
                    </button>
                  </td>
                  <td>
                    <button className="record-title" onClick={() => open(String(r.id))}>
                      {r.title}
                    </button>
                    {r.project?.project_no && (
                      <small className="muted-link">已生成项目 {r.project.project_no}</small>
                    )}
                  </td>
                  <td>{r.project_type?.name || '—'}</td>
                  <td>
                    <span className="team-label">
                      {r.department?.title || '—'}
                    </span>
                  </td>
                  <td>
                    <Avatar person={r.applicant || undefined} />
                  </td>
                  <td>{budgetLabel(r.budget_estimate)}</td>
                  <td>{dateLabel(r.planned_end_date)}</td>
                  <td>
                    <RequestChip value={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager
          page={page}
          total={query.data?.total || 0}
          size={20}
          onChange={(v) => set('page', String(v))}
        />
      </State>
    </>
  );
}

export default function Requests() {
  const outlet = useOutlet(),
    location = useLocation();
  const detail = /^\/requests\/(?!create)[^/]+/.test(location.pathname);
  return (
    <AclPage allOf={[{ resource: RQ.requests, action: 'list' }]}>
      {detail ? (
        outlet
      ) : (
        <>
          <div inert={Boolean(outlet)}>
            <RequestList />
          </div>
          {outlet}
        </>
      )}
    </AclPage>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  );
}

function Timeline({ items }: { items: RequestApproval[] }) {
  if (!items.length) return <p className="form-help">暂无审批记录。</p>;
  return (
    <div className="w1-timeline">
      {items.map((a) => (
        <article key={a.id}>
          <span className={'w1-dot w1-dot-' + a.action} />
          <div>
            <strong>
              {approvalActions[a.action] || a.action}
              {a.operator ? ' · ' + (a.operator.nickname || a.operator.username || '') : ''}
            </strong>
            <small>{dateLabel(a.operated_at)}</small>
            {a.comment && <p>{a.comment}</p>}
          </div>
        </article>
      ))}
    </div>
  );
}

export function RequestDetailPage() {
  const { requestId } = useParams<{ requestId: string }>(),
    nested = useOutlet(),
    open = useOpen(),
    navigate = useNavigate(),
    identity = useGetIdentity<{ id?: string | number }>();
  const me = identity.data?.id;
  const record = useRecord<ProjectRequest>(RQ.requests, requestId, [
    'project_type',
    'department',
    'applicant',
    'owner',
    'current_approver',
    'project',
  ]);
  const r = record.data?.data;
  const approvals = useRecords<RequestApproval>(RQ.approvals, {
    size: 50,
    sort: 'operated_at',
    filters: [{ field: 'requestId', operator: 'eq', value: requestId || -1 }],
    enabled: Boolean(requestId),
  });
  const templates = useRecords<StageTemplate>(RQ.templates, {
    size: 100,
    sort: 'order_no',
    filters: [{ field: 'projectTypeId', operator: 'eq', value: r?.projectTypeId || -1 }],
    enabled: Boolean(r?.projectTypeId),
  });
  const canUpdate = useCanAccess({ resource: RQ.requests, action: 'update', id: requestId });
  const canCreate = useCanAccess({ resource: R.projects, action: 'create' });
  const requestWrite = useWrite(RQ.requests);
  const approvalWrite = useWrite(RQ.approvals);
  const projectWrite = useWrite(R.projects);
  const stageWrite = useWrite('spm_project_stages');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState('');
  const refresh = () => {
    void record.refetch();
    void approvals.refetch();
  };
  async function logAction(action: 'submit' | 'approve' | 'reject' | 'withdraw', to: string) {
    if (!r) return;
    await approvalWrite.mutateAsync({
      values: {
        requestId: r.id,
        action,
        operatorId: me || null,
        comment: comment || null,
        from_status: r.status,
        to_status: to,
        operated_at: new Date().toISOString(),
      },
    });
    await requestWrite.mutateAsync({
      id: r.id,
      values: {
        status: to,
        decided_at: action === 'submit' || action === 'withdraw' ? null : new Date().toISOString(),
        decision_comment: comment || null,
      },
    });
  }
  async function decide(action: 'approve' | 'reject') {
    if (!r) return;
    setBusy(action);
    try {
      await logAction(action, action === 'approve' ? 'approved' : 'rejected');
      setComment('');
      refresh();
    } finally {
      setBusy('');
    }
  }
  async function submitNow() {
    if (!r) return;
    setBusy('submit');
    try {
      await logAction('submit', 'submitted');
      refresh();
    } finally {
      setBusy('');
    }
  }
  async function withdraw() {
    if (!r) return;
    setBusy('withdraw');
    try {
      await logAction('withdraw', 'withdrawn');
      refresh();
    } finally {
      setBusy('');
    }
  }
  async function materialize() {
    if (!r) return;
    setBusy('materialize');
    try {
      const created = await projectWrite.mutateAsync({
        values: {
          project_name: r.title,
          projectTypeId: r.projectTypeId || null,
          requestId: r.id,
          project_owner_id: r.ownerId || null,
          start_date: r.planned_start_date || null,
          planned_end_date: r.planned_end_date || null,
          budget_amount: r.budget_estimate ? Number(r.budget_estimate) : null,
          project_status: 'todo',
          priority_level: defaultProjectPriority,
          project_progress: 0,
          sample_criteria: r.objective || r.deliverable || null,
          project_benefit: r.benefit || null,
        },
      });
      const project = (created as { data?: { id?: string | number } })?.data;
      if (project?.id) {
        for (const t of templates.data?.data || []) {
          await stageWrite.mutateAsync({
            values: {
              project_id: project.id,
              title: t.name,
              order_no: t.order_no ?? null,
              status: 'planned',
              progress: 0,
            },
          });
        }
        await requestWrite.mutateAsync({ id: r.id, values: { projectId: project.id } });
        navigate('/projects/' + String(project.id));
      }
    } finally {
      setBusy('');
    }
  }
  return (
    <State loading={record.isLoading} error={record.error} retry={() => record.refetch()}>
      {r && (
        <div inert={Boolean(nested)}>
          <div className="project-breadcrumb">
            <Link to="/requests">立项管理</Link>
            <span>/</span>
            <strong>{r.request_no || r.title}</strong>
          </div>
          <PageTitle
            title={r.title}
            subtitle={
              (r.project_type?.name || '未分类') +
              ' · 申请人 ' +
              (r.applicant?.nickname || r.applicant?.username || '—')
            }
          >
            <RequestChip value={r.status} />
            {canUpdate && (r.status === 'draft' || r.status === 'rejected') && (
              <Button variant="outline" onClick={() => open('edit')}>
                编辑
              </Button>
            )}
          </PageTitle>
          <div className="w1-detail-grid">
            <div className="w1-main">
              <Section title="申请信息">
                <div className="w1-info">
                  <Info label="申请编号">{r.request_no || '—'}</Info>
                  <Info label="项目类型">{r.project_type?.name || r.project_type_name || '—'}</Info>
                  <Info label="所属部门">{r.department?.title || '—'}</Info>
                  <Info label="项目负责人">
                    <Avatar person={r.owner || undefined} />
                  </Info>
                  <Info label="预算金额">{budgetLabel(r.budget_estimate)}</Info>
                  <Info label="计划开始">{dateLabel(r.planned_start_date)}</Info>
                  <Info label="计划完成">{dateLabel(r.planned_end_date)}</Info>
                </div>
              </Section>
              <Section title="立项论证">
                {r.background && (
                  <div className="prose-field">
                    <span>背景与必要性</span>
                    <p>{r.background}</p>
                  </div>
                )}
                {r.objective && (
                  <div className="prose-field">
                    <span>项目目标</span>
                    <p>{r.objective}</p>
                  </div>
                )}
                {r.scope && (
                  <div className="prose-field">
                    <span>范围与边界</span>
                    <p>{r.scope}</p>
                  </div>
                )}
                {r.deliverable && (
                  <div className="prose-field">
                    <span>主要交付物</span>
                    <p>{r.deliverable}</p>
                  </div>
                )}
                {r.benefit && (
                  <div className="prose-field">
                    <span>预期收益</span>
                    <p>{r.benefit}</p>
                  </div>
                )}
                {r.risk_note && (
                  <div className="prose-field">
                    <span>风险与对策</span>
                    <p>{r.risk_note}</p>
                  </div>
                )}
                {r.attachment_url && (
                  <div className="prose-field">
                    <span>附件</span>
                    <p>
                      <a href={r.attachment_url} target="_blank" rel="noreferrer">
                        查看附件
                      </a>
                    </p>
                  </div>
                )}
              </Section>
              <Section title="审批记录">
                <State
                  loading={approvals.isLoading}
                  error={approvals.error}
                  retry={() => approvals.refetch()}
                >
                  <Timeline items={approvals.data?.data || []} />
                </State>
              </Section>
            </div>
            <aside className="w1-side">
              <Section title="审批操作">
                {canDecideRequest(r) && canUpdate ? (
                  <>
                    <div className="form-field">
                      <label htmlFor="w1-comment">审批意见</label>
                      <textarea
                        id="w1-comment"
                        rows={3}
                        value={comment}
                        placeholder="填写通过/驳回原因，可选"
                        onChange={(e) => setComment(e.target.value)}
                      />
                    </div>
                    <div className="w1-actions">
                      <Button disabled={busy === 'approve'} onClick={() => void decide('approve')}>
                        <Check size={15} />
                        通过
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busy === 'reject'}
                        onClick={() => void decide('reject')}
                      >
                        <X size={15} />
                        驳回
                      </Button>
                    </div>
                  </>
                ) : canSubmitRequest(r) && canUpdate ? (
                  <div className="w1-actions">
                    <Button disabled={busy === 'submit'} onClick={() => void submitNow()}>
                      <Send size={15} />
                      提交审批
                    </Button>
                    <Button variant="outline" disabled={busy === 'withdraw'} onClick={() => void withdraw()}>
                      撤回
                    </Button>
                  </div>
                ) : (
                  <p className="form-help">当前状态：{requestStateLabel(r.status)}，无需审批操作。</p>
                )}
              </Section>
              {canCreateProject(r) && canCreate && (
                <Section title="生成项目">
                  <p className="form-help">
                    审批通过后生成项目档案，并按项目类型自动创建 {templates.data?.total || 0} 个阶段。
                  </p>
                  <Button disabled={busy === 'materialize'} onClick={() => void materialize()}>
                    <FileSignature size={15} />
                    {busy === 'materialize' ? '正在生成…' : '生成项目并创建阶段'}
                  </Button>
                </Section>
              )}
              {r.project && (
                <Section title="关联项目">
                  <Link className="record-title" to={'/projects/' + String(r.project.id)}>
                    {r.project.project_no} {r.project.project_name}
                  </Link>
                </Section>
              )}
              <Section title="流程状态">
                <dl className="w1-status-list">
                  <div>
                    <dt>当前状态</dt>
                    <dd>
                      <RequestChip value={r.status} />
                    </dd>
                  </div>
                  <div>
                    <dt>提交时间</dt>
                    <dd>{dateLabel(r.submitted_at)}</dd>
                  </div>
                  <div>
                    <dt>审批时间</dt>
                    <dd>{dateLabel(r.decided_at)}</dd>
                  </div>
                  <div>
                    <dt>审批意见</dt>
                    <dd>{r.decision_comment || '—'}</dd>
                  </div>
                </dl>
              </Section>
            </aside>
          </div>
          {nested}
        </div>
      )}
    </State>
  );
}
