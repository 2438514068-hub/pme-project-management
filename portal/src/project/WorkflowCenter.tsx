import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ArrowRightLeft, Check, ClipboardCheck, RotateCcw, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  workflowAction,
  type MilestoneRequest,
  type TaskApprovalCase,
  type WorkflowAccount,
} from './workflow-api';
import './workflow-center.css';
import { SearchSelect } from './SearchSelect';

type Section = 'task' | 'milestone';
const labels: Record<string, string> = {
  task_name: '任务名称', task_status: '任务状态', priority_level: '重要紧急程度',
  task_owner_id: '任务负责人', deputy_owner_id: '任务负责人_副手', process_code: '制程',
  region_code: '区域', start_date: '计划开始', due_date: '计划完成',
  completed_date: '实际完成日期', task_progress: '执行进度', task_benefit: '任务收益',
  description_text: '任务说明', sample_blocker: '卡点',
  milestone_name: '里程碑名称', milestone_progress: '里程碑进度', milestone_benefit: '里程碑收益',
  planned_start_date: '计划开始时间', planned_finish_date: '计划完成日期', actual_start_date: '实际开始',
  actual_finish_date: '实际完成', status: '里程碑状态', owner_id: '负责人', remark: '备注',
};
const statusText: Record<string, string> = { pending: '待审批', approved: '已通过', rejected: '已驳回', withdrawn: '已撤回' };
function valueText(value: unknown) {
  if (value == null || value === '') return '（空）';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
function Diff({ data, before = {} }: { data: Record<string, unknown>; before?: Record<string, unknown> }) {
  const entries = Object.entries(data || {});
  if (!entries.length) return <span className="muted">无字段差异</span>;
  return <div className="wf-diff">{entries.map(([key, value]) => (
    <div className="wf-diff-row" key={key}>
      <b>{labels[key] || key}</b>
      <span className="wf-old">{valueText(before[key])}</span><span aria-hidden>→</span><span className="wf-new">{valueText(value)}</span>
    </div>
  ))}</div>;
}

function TransferPicker({ accounts, pending, onTransfer, recover = false }: {
  accounts: WorkflowAccount[];
  pending: boolean;
  recover?: boolean;
  onTransfer: (target: string, reason: string) => void;
}) {
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  if (!accounts.length) return <small className="wf-scope">暂无符合资质的候选人，请联系管理员配置相应人员。</small>;
  return <div className="wf-transfer">
    <SearchSelect aria-label="转交给" value={target} onChange={(event) => setTarget(event.target.value)}>
      <option value="">选择接收人</option>
      {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}（{account.id}）</option>)}
    </SearchSelect>
    <input aria-label="转交原因" placeholder="转交原因（必填）" value={reason} onChange={(event) => setReason(event.target.value)} />
    <button type="button" className="wf-secondary" disabled={pending || !accounts.some(account => String(account.id) === target) || !reason.trim()} onClick={() => onTransfer(target, reason.trim())}><ArrowRightLeft size={14} />{recover ? "恢复审批" : "转交"}</button>
  </div>;
}

export default function WorkflowCenter() {
  const [params] = useSearchParams(); const [section, setSection] = useState<Section>(params.get('section') === 'milestone' ? 'milestone' : 'task');
  const [notice, setNotice] = useState('');
  const queryClient = useQueryClient();
  const context = useQuery({ queryKey: ['workflow', 'context'], queryFn: async () => workflowAction<{ staffActive: boolean; userId: string; name: string; adminRole: string | null }>('context') });
  const enabled = Boolean(context.data?.staffActive);
  const taskList = useQuery({ queryKey: ['workflow', 'taskList'], queryFn: async () => workflowAction<{ rows: TaskApprovalCase[]; userId: string }>('taskList'), enabled, refetchInterval: 15000 });
  const milestoneList = useQuery({ queryKey: ['workflow', 'milestoneList'], queryFn: async () => workflowAction<{ rows: MilestoneRequest[]; userId: string }>('milestoneList'), enabled, refetchInterval: 15000 });
  const accounts = useQuery({ queryKey: ['workflow', 'accounts'], queryFn: async () => (await workflowAction<{ accounts: WorkflowAccount[] }>('accounts')).accounts, enabled, refetchInterval: 15000 });
  const act = useMutation({
    mutationFn: async ({ action, values }: { action: string; values: Record<string, unknown> }) => {
      const response = await workflowAction(action, values);
      if (response && typeof response === 'object' && 'error' in response) throw new Error(String((response as { error?: unknown }).error || '操作失败'));
      return response;
    },
    onSuccess: async () => {
      setNotice('操作成功，数据已更新。');
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
      await queryClient.invalidateQueries({ queryKey: ['project-app'] });
      await queryClient.invalidateQueries({ queryKey: ['workbench'] });
    },
    onError: (error: Error) => { setNotice(error.message); void queryClient.invalidateQueries({ queryKey: ["workflow"] }); },
  });
  const run = (action: string, values: Record<string, unknown>) => { setNotice(''); act.mutate({ action, values }); };
  const decideTask = (item: TaskApprovalCase, nodeId: string, decision: 'approve' | 'reject') => {
    const comment = window.prompt(decision === 'reject' ? '请输入驳回原因（必填）' : '审批意见（选填）', '');
    if (comment === null || (decision === 'reject' && !comment.trim())) return;
    run('taskDecision', { caseId: item.id, nodeId, decision, comment });
  };
  const decideMilestone = (item: MilestoneRequest, decision: 'approve' | 'reject') => {
    const comment = window.prompt(decision === 'reject' ? '请输入驳回原因（必填）' : '审批意见（选填）', '');
    if (comment === null || (decision === 'reject' && !comment.trim())) return;
    run('milestoneDecision', { requestId: item.id, decision, comment });
  };
  const username = (id: unknown) => accounts.data?.find((account) => account.id === String(id))?.name || String(id);
  const userId = taskList.data?.userId;
  return <main className="wf-page">
    <header className="wf-head"><div><p className="wf-eyebrow">审批与记录</p><h1>流程中心</h1><p>项目立项、任务变更与结束、里程碑修改分别记录；只显示你有权查看的流程。</p></div><Link to="/tasks" className="wf-link">返回任务中心</Link></header>
    <div className="wf-tabs" role="tablist" aria-label="流程分类">
      <button type="button" role="tab" aria-selected={section === 'task'} className={section === 'task' ? 'active' : ''} onClick={() => setSection('task')}><ClipboardCheck size={17} />任务变更 / 结束</button>
      <button type="button" role="tab" aria-selected={section === 'milestone'} className={section === 'milestone' ? 'active' : ''} onClick={() => setSection('milestone')}><RotateCcw size={17} />里程碑修改</button>
    </div>
    {notice && <div className="wf-notice" role="status">{notice}</div>}
    {!context.data && context.isLoading && <div className="wf-empty">正在读取权限…</div>}
    {context.data && !context.data.staffActive && <div className="wf-empty">当前账号未绑定有效人员档案，无法发起或审批流程。</div>}
    {enabled && section === 'task' && <section aria-label="任务流程">
      <p className="wf-scope">流程：主负责人或副手提交 → 与任务制程、区域完全匹配的全部双资深会签 → 项目负责人终审 → 生效。审批转交须符合相应资质，申请人不得自审。</p>
      {taskList.isLoading && <div className="wf-empty">正在加载任务申请…</div>}
      {taskList.error && <div className="wf-error">{taskList.error.message}</div>}
      {taskList.data?.rows.length === 0 && <div className="wf-empty">暂无任务变更或结束申请。</div>}
      {taskList.data?.rows.filter(item => !params.get('case') || String(item.id) === params.get('case')).map((item) => <article className="wf-card" key={item.id}>
        <div className="wf-card-head"><div><span className={`wf-status ${item.status}`}>{statusText[item.status] || item.status}</span><h2>{item.taskName || `任务 #${item.taskId}`}</h2><p>{item.caseNo} · {item.kind === 'completion' ? '任务结束申请' : '任务变更申请'} · {item.projectName || `项目 #${item.projectId}`}</p></div><span className="wf-requester">申请人 {username(item.applicantId)}</span></div>
        <p className="wf-reason">申请原因：{item.reason}</p>
        <Diff data={item.requestedData || {}} before={item.beforeData} />
        <div className="wf-nodes">{item.nodes.map((node) => <div className="wf-node" key={node.id}>
          <span className={`wf-dot ${node.status}`} />
          <div><b>{node.stage === 'senior' ? '制程与区域资深会签' : '项目负责人终审'}</b><span>{username(node.assigneeId)} · {node.status === 'pending' ? '待审批' : node.status === 'approved' ? '已同意' : node.status === 'rejected' ? '已驳回' : '已转交/终止'}</span>{node.decisionComment && <small>意见：{node.decisionComment}</small>}</div>
          {item.status === 'pending' && node.status === 'pending' && node.canAct && <div className="wf-actions">
            <button type="button" className="wf-approve" disabled={act.isPending} onClick={() => decideTask(item, node.id, 'approve')}><Check size={14} />同意</button>
            <button type="button" className="wf-reject" disabled={act.isPending} onClick={() => decideTask(item, node.id, 'reject')}><X size={14} />驳回</button>
            <TransferPicker accounts={(accounts.data || []).filter(account => node.eligibleTransferIds?.includes(String(account.id)))} pending={act.isPending} onTransfer={(toUserId, reason) => run('taskTransfer', { caseId: item.id, nodeId: node.id, toUserId, reason })} />
          </div>}
          {node.needsRecovery && <div className="wf-actions"><span className="wf-error">审批人已失效，待经理 / PMO 恢复</span>{node.canRecover && <TransferPicker recover accounts={(accounts.data || []).filter(account => node.eligibleTransferIds?.includes(String(account.id)))} pending={act.isPending} onTransfer={(toUserId, reason) => run("taskRecover", { caseId: item.id, nodeId: node.id, toUserId, reason })} />}</div>}
        </div>)}</div>
        {item.status === 'pending' && String(item.applicantId) === String(userId) && <button type="button" className="wf-secondary" disabled={act.isPending} onClick={() => run('taskWithdraw', { caseId: item.id })}>撤回申请</button>}
        <div className="wf-card-foot"><Link to={`/tasks/show/${item.taskId}`}>查看任务</Link><span>提交于 {valueText(item.createdAt)}</span></div>
      </article>)}
    </section>}
    {enabled && section === 'milestone' && <section aria-label="里程碑流程">
      <p className="wf-scope">具有业务权限的人员可查看并申请修改；里程碑负责人本人编辑直接生效，其他人员提交后由当前负责人审批，通过后抄送项目组。</p>
      {milestoneList.isLoading && <div className="wf-empty">正在加载里程碑申请…</div>}
      {milestoneList.error && <div className="wf-error">{milestoneList.error.message}</div>}
      {milestoneList.data?.rows.length === 0 && <div className="wf-empty">暂无里程碑修改申请。</div>}
      {milestoneList.data?.rows.filter(item => !params.get('request') || String(item.id) === params.get('request')).map((item) => <article className="wf-card" key={item.id}>
        <div className="wf-card-head"><div><span className={`wf-status ${item.status}`}>{statusText[item.status] || item.status}</span><h2>{item.milestoneName || `里程碑 #${item.milestoneId}`}</h2><p>{item.requestNo} · {item.projectName || `项目 #${item.projectId}`}</p></div><span className="wf-requester">申请人 {username(item.applicantId)}</span></div>
        <p className="wf-reason">申请原因：{item.reason}</p>
        <Diff data={item.requestedData || {}} before={item.beforeData} />
        <div className="wf-node"><span className={`wf-dot ${item.status === 'approved' ? 'approved' : item.status === 'rejected' ? 'rejected' : 'pending'}`} /><div><b>里程碑负责人审批</b><span>当前办理人 {username(item.approverId)}</span></div>
          {item.todo && <div className="wf-actions">
            <button type="button" className="wf-approve" disabled={act.isPending} onClick={() => decideMilestone(item, 'approve')}><Check size={14} />同意</button>
            <button type="button" className="wf-reject" disabled={act.isPending} onClick={() => decideMilestone(item, 'reject')}><X size={14} />驳回</button>
            <TransferPicker accounts={(accounts.data || []).filter(account => item.eligibleTransferIds?.includes(String(account.id)))} pending={act.isPending} onTransfer={(toUserId, reason) => run('milestoneTransfer', { requestId: item.id, toUserId, reason })} />
          </div>}
        </div>
        {item.needsRecovery && <div className="wf-actions"><span className="wf-error">审批人已失效，待经理 / PMO 恢复</span>{item.canRecover && <TransferPicker recover accounts={(accounts.data || []).filter(account => item.eligibleTransferIds?.includes(String(account.id)))} pending={act.isPending} onTransfer={(toUserId, reason) => run("milestoneRecover", { requestId: item.id, toUserId, reason })} />}</div>}
        {item.status === 'pending' && String(item.applicantId) === String(userId) && <button type="button" className="wf-secondary" disabled={act.isPending} onClick={() => run('milestoneWithdraw', { requestId: item.id })}>撤回申请</button>}
        <div className="wf-card-foot"><span>提交于 {valueText(item.createdAt)}</span></div>
      </article>)}
    </section>}
  </main>;
}



