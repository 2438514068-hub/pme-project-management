import { useState } from 'react';
import { useGetIdentity } from '@refinedev/core';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from '@/components/ui/alert-dialog';
import { Plus, Check, X } from 'lucide-react';
import { useRecords, useWrite } from './data';
import { R, type Project, dateLabel } from './domain';
import { Button, CanAccess, Section, State } from './ui';
import { SearchSelect } from './SearchSelect';

const RC = 'spm_change_requests';

export const CHANGE_TYPES: Record<string, string> = {
  scope: '范围变更',
  schedule: '进度变更',
  budget: '预算变更',
  deliverable: '交付物变更',
  other: '其他变更',
};

export const CHANGE_STATUS: Record<string, { label: string; color: string; bg: string }> = {
  draft: { label: '草稿', color: '#8c8c8c', bg: '#f5f5f5' },
  submitted: { label: '待审批', color: '#d46b08', bg: '#fff7e6' },
  approved: { label: '已通过', color: '#389e0d', bg: '#f6ffed' },
  rejected: { label: '已驳回', color: '#cf1322', bg: '#fff1f0' },
};

export interface ChangeRequest {
  id: string | number;
  change_no?: string | null;
  change_type?: string | null;
  title?: string | null;
  reason?: string | null;
  impact?: string | null;
  before_values?: Record<string, unknown> | null;
  after_values?: Record<string, unknown> | null;
  status?: string | null;
  applicantId?: string | number | null;
  approverId?: string | number | null;
  submitted_at?: string | null;
  decided_at?: string | null;
  decision_comment?: string | null;
  applied?: boolean | null;
}

const money = (v: unknown) => (v == null || v === '' ? '未填写' : '¥' + Number(v).toLocaleString('zh-CN'));

export function ChangeRequestsPanel({ project }: { project: Project }) {
  const identity = useGetIdentity<{ id?: string | number }>();
  const write = useWrite(RC);
  const projectsWrite = useWrite(R.projects);
  const [creating, setCreating] = useState(false);
  const [deciding, setDeciding] = useState<ChangeRequest | null>(null);
  const query = useRecords<ChangeRequest>(RC, {
    size: 50,
    sort: '-createdAt',
    filters: [{ field: 'projectId', operator: 'eq', value: project.id }],
  });
  const items = query.data?.data || [];
  const pendingCount = items.filter((x) => x.status === 'submitted').length;

  const applyChange = async (row: ChangeRequest, next: 'approved' | 'rejected', comment: string) => {
    await write.mutateAsync({
      id: row.id,
      values: {
        status: next,
        decision_comment: comment || (next === 'approved' ? '同意变更' : '暂不通过'),
        decided_at: new Date().toISOString().slice(0, 10),
        approverId: identity.data?.id || null,
        applied: next === 'approved',
      },
    });
    if (next === 'approved') {
      const after = (row.after_values || {}) as Record<string, unknown>;
      const values: Record<string, unknown> = {};
      if (after.planned_end_date) values.planned_end_date = after.planned_end_date;
      if (after.budget_amount) values.budget_amount = after.budget_amount;
      if (Object.keys(values).length) await projectsWrite.mutateAsync({ id: project.id, values });
    }
    setDeciding(null);
  };

  return (
    <Section
      title={`变更申请${pendingCount ? '（' + pendingCount + ' 待审批）' : ''}`}
      action={
        <CanAccess resource={RC} action="create">
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus size={15} />
            新建变更
          </Button>
        </CanAccess>
      }
    >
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
                <th>变更编号</th>
                <th>类型</th>
                <th>变更内容</th>
                <th>状态</th>
                <th>申请时间</th>
                <th>审批时间</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((c) => {
                const st = CHANGE_STATUS[c.status || 'draft'];
                const before = (c.before_values || {}) as Record<string, unknown>;
                const after = (c.after_values || {}) as Record<string, unknown>;
                return (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.change_no || '—'}</strong>
                      <small>{c.reason}</small>
                    </td>
                    <td>{CHANGE_TYPES[c.change_type || 'other']}</td>
                    <td>
                      <div>{c.title}</div>
                      <small>
                        {after.planned_end_date
                          ? '计划完成 ' +
                            dateLabel(before.planned_end_date as string) +
                            ' → ' +
                            dateLabel(after.planned_end_date as string)
                          : ''}
                        {after.budget_amount
                          ? ' · 预算 ' + money(before.budget_amount) + ' → ' + money(after.budget_amount)
                          : ''}
                      </small>
                    </td>
                    <td>
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 10,
                          fontSize: 12,
                          color: st.color,
                          background: st.bg,
                        }}
                      >
                        {st.label}
                      </span>
                      {c.applied ? <small>已生效</small> : null}
                    </td>
                    <td>{dateLabel(c.submitted_at)}</td>
                    <td>{dateLabel(c.decided_at)}</td>
                    <td>
                      {c.status === 'submitted' ? (
                        <CanAccess resource={RC} action="update" id={c.id}>
                          <div className="w1-actions">
                            <Button size="sm" onClick={() => setDeciding(c)}>
                              <Check size={14} />
                              审批
                            </Button>
                          </div>
                        </CanAccess>
                      ) : (
                        <small>{c.decision_comment || '—'}</small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </State>
      {creating && <CreateChangeDialog project={project} onClose={() => setCreating(false)} />}
      {deciding && (
        <DecisionDialog
          change={deciding}
          onCancel={() => setDeciding(null)}
          onDecide={(next, comment) => applyChange(deciding, next, comment)}
        />
      )}
    </Section>
  );
}

function CreateChangeDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const identity = useGetIdentity<{ id?: string | number }>();
  const write = useWrite(RC);
  const [type, setType] = useState('schedule'),
    [title, setTitle] = useState(''),
    [reason, setReason] = useState(''),
    [impact, setImpact] = useState(''),
    [plannedEnd, setPlannedEnd] = useState(String(project.planned_end_date || '').slice(0, 10)),
    [budget, setBudget] = useState(String(project.budget_amount ?? '')),
    [busy, setBusy] = useState(false);
  const labelStyle = { display: 'block', margin: '12px 0 4px', fontSize: 12, color: '#666' } as const;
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
    if (!title.trim()) return;
    setBusy(true);
    try {
      await write.mutateAsync({
        values: {
          change_no:
            'BG-' +
            new Date().toISOString().slice(0, 10).replace(/-/g, '') +
            '-' +
            String(Date.now()).slice(-3),
          change_type: type,
          title: title.trim(),
          reason,
          impact,
          before_values: {
            planned_end_date: project.planned_end_date || null,
            budget_amount: project.budget_amount ?? null,
          },
          after_values: {
            planned_end_date: plannedEnd || null,
            budget_amount: budget === '' ? null : Number(budget),
          },
          status: 'submitted',
          applicantId: identity.data?.id || null,
          submitted_at: new Date().toISOString().slice(0, 10),
          applied: false,
          projectId: project.id,
        },
      });
      onClose();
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
      <AlertDialogContent style={{ maxWidth: 560 }}>
        <AlertDialogTitle>项目变更申请</AlertDialogTitle>
        <AlertDialogDescription>
          说明变更类型、原因与影响，审批通过后自动更新项目的计划完成日期 / 预算，并记录变更前后值。
        </AlertDialogDescription>
        <label style={labelStyle}>变更类型</label>
        <SearchSelect style={inputStyle} value={type} onChange={(e) => setType(e.target.value)}>
          {Object.entries(CHANGE_TYPES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </SearchSelect>
        <label style={labelStyle}>变更标题</label>
        <input
          style={inputStyle}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="如：客户新增散热孔位导致交期顺延"
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>变更后计划完成</label>
            <input
              type="date"
              style={inputStyle}
              value={plannedEnd}
              onChange={(e) => setPlannedEnd(e.target.value)}
            />
          </div>
          <div>
            <label style={labelStyle}>变更后预算（元）</label>
            <input
              type="number"
              style={inputStyle}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </div>
        </div>
        <label style={labelStyle}>变更原因</label>
        <textarea
          style={{ ...inputStyle, height: 64, padding: '8px 10px' }}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <label style={labelStyle}>影响分析</label>
        <textarea
          style={{ ...inputStyle, height: 64, padding: '8px 10px' }}
          value={impact}
          onChange={(e) => setImpact(e.target.value)}
          placeholder="对范围、进度、成本、质量、资源的影响"
        />
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button disabled={busy || !title.trim()} onClick={submit}>
            提交变更
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function DecisionDialog({
  change,
  onCancel,
  onDecide,
}: {
  change: ChangeRequest;
  onCancel: () => void;
  onDecide: (next: 'approved' | 'rejected', comment: string) => void;
}) {
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (next: 'approved' | 'rejected') => {
    setBusy(true);
    try {
      await onDecide(next, comment);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AlertDialog
      open
      onOpenChange={(v) => {
        if (!v) onCancel();
      }}
    >
      <AlertDialogContent style={{ maxWidth: 460 }}>
        <AlertDialogTitle>审批变更 · {change.title}</AlertDialogTitle>
        <AlertDialogDescription>
          通过后将自动更新项目计划完成日期与预算，并记录变更前后值。
        </AlertDialogDescription>
        <label style={{ display: 'block', margin: '12px 0 4px', fontSize: 12, color: '#666' }}>
          审批意见
        </label>
        <input
          style={{
            width: '100%',
            height: 34,
            border: '1px solid #d9d9d9',
            borderRadius: 6,
            padding: '0 10px',
            fontSize: 13,
          }}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="同意变更 / 补充材料后再议"
        />
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={onCancel}>
            取消
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => run('rejected')}>
            <X size={14} />
            驳回
          </Button>
          <Button disabled={busy} onClick={() => run('approved')}>
            <Check size={14} />
            通过
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
