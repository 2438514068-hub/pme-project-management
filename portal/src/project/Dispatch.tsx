import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { CheckCircle2, ClipboardList, Plus, RefreshCw, Send, UserCheck, XCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useRecords } from './data';
import { useBusinessDay } from './use-business-day';
import { dateLabel, projectPriorityLabel, projectStates, priorities, validDates } from './domain';
import { processOptions, regionOptions } from './workspace-scope';
import {
  errorOf,
  useDispatchMutation,
  useDispatchState,
  type DispatchProject,
  type DispatchState,
  type ProjectDispatchRequest,
} from './dispatch-api';
import './dispatch.css';
import { SearchSelect } from './SearchSelect';
import { StaffPersonSelect } from './StaffPersonSelect';

type Tab = 'projects' | 'tasks' | 'records';
type ProjectFields = {
  projectName: string; projectTypeId: string; processCode: string; regionCode: string; priorityLevel: string;
  projectSource: string; budgetAmount: string; startDate: string; plannedEndDate: string;
  actualStartDate: string; actualEndDate: string;
  projectBackground: string; projectObjective: string; projectBenefit: string; sampleCriteria: string;
};
type TaskFields = {
  taskName: string; processCode: string; regionCode: string; priorityLevel: string;
  startDate: string; dueDate: string; taskBenefit: string; descriptionText: string; deputyOwnerId: string;
};
export type ProjectAction = { mode: 'assign' | 'reassign' | 'request'; project?: DispatchProject };
const requestStatus: Record<string, string> = { pending: '待审批', approved: '已通过', rejected: '已驳回', withdrawn: '已撤回' };
const text = (value: unknown) => (value == null ? '' : String(value));
const isoDate = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '');
const money = (value: unknown) => value === '' || value == null ? '—' : Number(value).toLocaleString('zh-CN');

function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`dispatch-field${wide ? ' wide' : ''}`}><span>{label}</span>{children}</label>;
}

function Status({ value }: { value: string }) {
  return <span className={`dispatch-badge ${value}`}>{value === 'active' ? '有效' : value === 'revoked' ? '已撤回' : requestStatus[value] || value}</span>;
}

function projectPayload(fields: ProjectFields) {
  return {
    project_name: fields.projectName.trim(), project_type_id: fields.projectTypeId || null,
    process_code: fields.processCode, region_code: fields.regionCode, priority_level: fields.priorityLevel,
    project_source: fields.projectSource || null, budget_amount: fields.budgetAmount === '' ? null : Number(fields.budgetAmount),
    start_date: fields.startDate || null, planned_end_date: fields.plannedEndDate || null,
    actual_start_date: fields.actualStartDate || null, actual_end_date: fields.actualEndDate || null,
    project_background: fields.projectBackground || null, project_objective: fields.projectObjective || null,
    project_benefit: fields.projectBenefit || null, sample_criteria: fields.sampleCriteria || null,
  };
}

function defaultProject(actor: DispatchState['actor'], existing?: DispatchProject): ProjectFields {
  return {
    projectName: existing?.projectName || '', projectTypeId: '', processCode: existing?.processCode || actor.processCode || 'PME',
    regionCode: existing?.regionCode || actor.regionCode || 'C', priorityLevel: existing?.priorityLevel || 'urgent_not_important',
    projectSource: existing?.projectSource || '', budgetAmount: existing ? text(existing.budgetAmount) : '',
    startDate: existing ? isoDate(existing.startDate) : '', plannedEndDate: existing ? isoDate(existing.plannedEndDate) : '',
    actualStartDate: existing ? isoDate(existing.actualStartDate) : '', actualEndDate: existing ? isoDate(existing.actualEndDate) : '',
    projectBackground: '', projectObjective: '', projectBenefit: '', sampleCriteria: '',
  };
}

function projectForm(data: Record<string, unknown>, actor: DispatchState['actor']): ProjectFields {
  const base = defaultProject(actor);
  return {
    ...base, projectName: text(data.projectName), processCode: text(data.processCode) || base.processCode,
    regionCode: text(data.regionCode) || base.regionCode, priorityLevel: text(data.priorityLevel) || base.priorityLevel,
    projectSource: text(data.projectSource), budgetAmount: text(data.budgetAmount),
    startDate: isoDate(data.startDate), plannedEndDate: isoDate(data.plannedEndDate),
    actualStartDate: isoDate(data.actualStartDate), actualEndDate: isoDate(data.actualEndDate),
  };
}

export function ProjectDialog({ state, action, busy, onClose, onRun }: {
  state: DispatchState;
  action: ProjectAction | null;
  busy: boolean;
  onClose: () => void;
  onRun: (name: string, input: Record<string, unknown>, success: string) => Promise<void>;
}) {
  const types = useRecords<{ id: number; name: string }>('spm_project_types', { size: 100, sort: 'id' });
  const businessDay = useBusinessDay();
  const existing = action?.project;
  const [fields, setFields] = useState<ProjectFields>(defaultProject(state.actor));
  const [recipientId, setRecipientId] = useState('');
  const [deputyId, setDeputyId] = useState('');
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState('');
  useEffect(() => {
    if (!action) return;
    setFields(action.mode === 'request' ? defaultProject(state.actor) : existing ? projectForm(existing, state.actor) : defaultProject(state.actor));
    setRecipientId(existing?.ownerId && existing.eligibleReceiverIds.includes(existing.ownerId) ? String(existing.ownerId) : existing?.eligibleReceiverIds.length === 1 ? String(existing.eligibleReceiverIds[0]) : '');
    setDeputyId(existing?.deputyOwnerId ? String(existing.deputyOwnerId) : '');
    setReason('');
    setLocalError('');
  }, [action, existing, state.actor]);
  const eligible = state.accounts.filter((account) =>
    (account.processSenior && account.processCode === fields.processCode) ||
    (account.regionSenior && account.processCode === fields.processCode && account.regionCode === fields.regionCode));
  useEffect(() => {
    if (action?.mode === 'request') return;
    if (recipientId && !eligible.some((account) => String(account.id) === recipientId)) setRecipientId('');
  }, [eligible, recipientId, action?.mode]);
  const primaryId = action?.mode === 'request' ? String(state.actor.id) : recipientId;
  const actorAccount = state.accounts.find(account => account.id === state.actor.id);
  const eligibleDeputies = state.accounts.filter(account => String(account.id) !== primaryId);
  useEffect(() => {
    if (deputyId && !eligibleDeputies.some(account => String(account.id) === deputyId)) setDeputyId('');
  }, [deputyId, eligibleDeputies]);
  const update = (key: keyof ProjectFields, value: string) => setFields((current) => ({ ...current, [key]: value }));
  const managerMode = action?.mode !== 'request';
  const eligibleForActor = (state.actor.processSenior && state.actor.processCode === fields.processCode) || (state.actor.regionSenior && state.actor.processCode === fields.processCode && state.actor.regionCode === fields.regionCode);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLocalError('');
    try {
      if (!fields.projectName.trim()) throw new Error('请填写项目名称');
      if (!fields.processCode || !fields.regionCode) throw new Error('请选择制程和区域');
      if (action?.mode !== 'reassign') {
        if (!validDates(fields.startDate, fields.plannedEndDate)) throw new Error('计划结束日期应不早于计划开始日期');
        if (!validDates(fields.actualStartDate, fields.actualEndDate)) throw new Error('实际结束日期应不早于实际开始日期');
      }
      if (action?.mode === 'request') {
        if (!reason.trim()) throw new Error('请填写项目承接申请原因');
        await onRun('requestProject', { values: {...projectPayload(fields),project_deputy_owner_id:deputyId ? Number(deputyId) : null}, reason: reason.trim() }, '项目承接申请已提交，等待其他经理或 PMO 审批');
      } else if (action?.mode === 'reassign') {
        if (!recipientId) throw new Error('请选择覆盖该项目的资深负责人');
        if (!reason.trim()) throw new Error('改派或补派必须填写原因');
        await onRun('managerReassignProject', { projectId: existing?.id, recipientId: Number(recipientId), deputyOwnerId:deputyId ? Number(deputyId) : null, reason: reason.trim() }, '项目PM及副手已更新');
      } else {
        if (!recipientId) throw new Error('请选择覆盖该项目的资深负责人');
        await onRun('managerAssignProject', { values: {...projectPayload(fields),project_deputy_owner_id:deputyId ? Number(deputyId) : null}, recipientId: Number(recipientId), reason: reason.trim() }, '项目已派发并生效，已写入项目PM及副手');
      }
    } catch (error) { setLocalError(errorOf(error)); }
  }
  const title = action?.mode === 'request' ? '申请承接立项' : action?.mode === 'reassign' ? '改派项目负责人' : '派发新项目';
  return <Dialog open={Boolean(action)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="dispatch-dialog">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>
        {managerMode ? '经理/PMO 派发立即生效。项目PM与副手分别保存，终审按现有审批规则执行。' : '资深人员作为项目PM申请承接，可提前指定副手。须由其他经理或 PMO 审批。'}
      </DialogDescription></DialogHeader>
      <form className="dispatch-form" onSubmit={submit}>
        <div className="dispatch-grid">
          <Field label="项目名称 *"><input aria-label="项目名称" value={fields.projectName} onChange={(event) => update('projectName', event.target.value)} required disabled={action?.mode === 'reassign'} /></Field>
          <Field label="项目类型"><SearchSelect aria-label="项目类型" value={fields.projectTypeId} onChange={(event) => update('projectTypeId', event.target.value)} disabled={action?.mode === 'reassign'}>
            <option value="">暂不指定</option>{(types.data?.data || []).map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </SearchSelect></Field>
          <Field label="制程 *"><SearchSelect aria-label="制程" value={fields.processCode} onChange={(event) => update('processCode', event.target.value)} disabled={action?.mode !== 'assign'}>
            {Object.entries(processOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          <Field label="区域 *"><SearchSelect aria-label="区域" value={fields.regionCode} onChange={(event) => update('regionCode', event.target.value)} disabled={action?.mode === 'reassign' || (action?.mode === 'request' && !state.actor.processSenior)}>
            {Object.entries(regionOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          {managerMode ? <Field label="项目PM *"><StaffPersonSelect label="项目PM" accounts={eligible} excludeId={deputyId} value={recipientId} onChange={setRecipientId} required placeholder="请选择符合范围的资深人员" /></Field> : <Field label="项目PM"><input aria-label="项目PM" value={[actorAccount?.name || state.actor.name, actorAccount?.employeeNo].filter(Boolean).join(' · ')} disabled /></Field>}
          <Field label="项目PM_副手（选填）"><StaffPersonSelect label="项目PM_副手" accounts={eligibleDeputies} value={deputyId} onChange={setDeputyId} disabled={!primaryId} /></Field>
          <Field label="重要紧急程度"><SearchSelect aria-label="重要紧急程度" value={fields.priorityLevel} onChange={(event) => update('priorityLevel', event.target.value)} disabled={action?.mode === 'reassign'}>
            {Object.entries({ important_urgent: '重要紧急', important_not_urgent: '重要不紧急', urgent_not_important: '紧急不重要', not_important_not_urgent: '不紧急不重要' }).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          <Field label="项目来源"><input aria-label="项目来源" value={fields.projectSource} onChange={(event) => update('projectSource', event.target.value)} disabled={action?.mode === 'reassign'} /></Field>
          <Field label="预算金额"><input aria-label="预算金额" type="number" min="0" step="0.01" value={fields.budgetAmount} onChange={(event) => update('budgetAmount', event.target.value)} disabled={action?.mode === 'reassign'} /></Field>
          <Field label="计划开始"><input aria-label="计划开始" type="date" value={fields.startDate} onChange={(event) => update('startDate', event.target.value)} disabled={action?.mode === 'reassign'} /></Field>
          <Field label="计划结束"><input aria-label="计划结束" type="date" value={fields.plannedEndDate} onChange={(event) => update('plannedEndDate', event.target.value)} disabled={action?.mode === 'reassign'} /></Field>
          <Field label="实际开始日期（选填）"><input aria-label="实际开始日期" type="date" max={businessDay} value={fields.actualStartDate} onChange={(event) => update('actualStartDate', event.target.value)} disabled={action?.mode === 'reassign'} /></Field>
          <Field label="实际结束日期"><input aria-label="实际结束日期" type="date" value={fields.actualEndDate} readOnly disabled /></Field>
          {action?.mode !== 'reassign' && <p className="dispatch-field wide muted">有实际开始日期时立项后记为进行中；实际结束日期在项目编辑或验收时填写，并按规则提交完成佐证。</p>}
          <Field label={action?.mode === 'request' ? '申请原因 *' : action?.mode === 'reassign' ? '改派或补派原因 *' : '派发说明（选填）'} wide><textarea rows={2} aria-label="派发原因" value={reason} onChange={(event) => setReason(event.target.value)} required={action?.mode !== 'assign'} /></Field>
          {action?.mode !== 'reassign' && <>
            <Field label="项目背景" wide><textarea aria-label="项目背景" rows={2} value={fields.projectBackground} onChange={(event) => update('projectBackground', event.target.value)} /></Field>
            <Field label="项目目标" wide><textarea aria-label="项目目标" rows={2} value={fields.projectObjective} onChange={(event) => update('projectObjective', event.target.value)} /></Field>
            <Field label="项目收益" wide><textarea aria-label="项目收益" rows={2} value={fields.projectBenefit} onChange={(event) => update('projectBenefit', event.target.value)} /></Field>
            <Field label="验收标准" wide><textarea aria-label="验收标准" rows={2} value={fields.sampleCriteria} onChange={(event) => update('sampleCriteria', event.target.value)} /></Field>
          </>}
        </div>
        {action?.mode === 'request' && !eligibleForActor && <p className="dispatch-warning">你当前的有效人员权限没有制程负责人或区域负责人身份，不能申请承接立项。</p>}
        {managerMode && !eligible.length && <p className="dispatch-warning">当前人员权限中没有符合该制程/区域的资深负责人，不能派发。请先完成人员权限配置。</p>}
        {localError && <p className="dispatch-error" role="alert">{localError}</p>}
        <div className="dispatch-dialog-actions"><button type="button" className="dispatch-btn" onClick={onClose}>取消</button><button type="submit" className="dispatch-btn primary" disabled={busy || (action?.mode === 'request' && !eligibleForActor)}>{busy ? '正在处理…' : action?.mode === 'request' ? '提交申请' : action?.mode === 'reassign' ? '确认改派' : '确认派发'}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

function defaultTask(project?: DispatchProject): TaskFields {
  return {
    taskName: '', processCode: project?.processCode || 'PME', regionCode: project?.regionCode || 'C', priorityLevel: 'medium',
    startDate: '', dueDate: '', taskBenefit: '', descriptionText: '', deputyOwnerId: '',
  };
}

export function TaskDialog({ state, open, busy, onClose, onRun }: {
  state: DispatchState; open: boolean; busy: boolean; onClose: () => void;
  onRun: (name: string, input: Record<string, unknown>, success: string) => Promise<void>;
}) {
  const dispatchable = useMemo(
    () => state.projects.filter((project) => state.actor.adminRole !== null || project.isOwner || project.isMember),
    [state.projects, state.actor.adminRole],
  );
  const [projectId, setProjectId] = useState('');
  const [fields, setFields] = useState<TaskFields>(defaultTask());
  const [recipientId, setRecipientId] = useState('');
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState('');
  useEffect(() => {
    if (!open) return;
    const first = dispatchable[0];
    setProjectId(first ? String(first.id) : '');
    setFields(defaultTask(first));
    setRecipientId('');
    setNote('');
    setLocalError('');
  }, [open, dispatchable]);
  const project = dispatchable.find((item) => String(item.id) === projectId);
  const pm = state.accounts.find(account => account.id === project?.ownerId);
  const pmDeputy = state.accounts.find(account => account.id === project?.deputyOwnerId);
  function chooseProject(id: string) {
    setProjectId(id);
    const selected = dispatchable.find((item) => String(item.id) === id);
    setFields((current) => ({ ...current, processCode: selected?.processCode || current.processCode, regionCode: selected?.regionCode || current.regionCode }));
  }
  const update = (key: keyof TaskFields, value: string) => setFields((current) => ({ ...current, [key]: value }));
  function chooseRecipient(id: string) {
    setRecipientId(id);
    if (!id) setFields(current => ({ ...current, deputyOwnerId: '' }));
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setLocalError('');
    try {
      if (!project) throw new Error('请选择你有权派发任务的项目');
      if (!fields.taskName.trim()) throw new Error('请填写任务名称');
      if (!fields.processCode || !fields.regionCode) throw new Error('请选择任务制程和区域');
      if (!state.accounts.some(account => String(account.id) === recipientId)) throw new Error('请选择一名在职绑定账号的任务负责人');
      if (fields.deputyOwnerId && (fields.deputyOwnerId === recipientId || !state.accounts.some(account => String(account.id) === fields.deputyOwnerId))) throw new Error('请选择有效且与任务负责人不同的副手');
      await onRun('dispatchTasks', {
        projectId: project.id,
        task: {
          task_name: fields.taskName.trim(), process_code: fields.processCode, region_code: fields.regionCode,
          priority_level: fields.priorityLevel, start_date: fields.startDate || null, due_date: fields.dueDate || null,
          task_benefit: fields.taskBenefit || null, description_text: fields.descriptionText || null,
          deputy_owner_id: fields.deputyOwnerId ? Number(fields.deputyOwnerId) : null,
        },
        recipientIds: [Number(recipientId)], reason: note.trim(),
      }, '任务已派发，负责人及副手已同步保存');
    } catch (error) { setLocalError(errorOf(error)); }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
    <DialogContent className="dispatch-dialog">
      <DialogHeader><DialogTitle>派发任务</DialogTitle><DialogDescription>选择一名任务负责人，可另选一名副手。任务初始为“待开始”，后续修改须提交任务变更或结束申请。</DialogDescription></DialogHeader>
      <form className="dispatch-form" onSubmit={submit}>
        <div className="dispatch-grid">
          <Field label="所属项目 *" wide><SearchSelect aria-label="派发任务所属项目" value={projectId} onChange={(event) => chooseProject(event.target.value)} required>
            <option value="">请选择项目</option>{dispatchable.map((item) => <option key={item.id} value={item.id}>{item.projectName} · {item.processCode}/{item.regionCode}</option>)}
          </SearchSelect></Field>
          <Field label="项目PM"><input aria-label="所属项目PM" readOnly value={[pm?.name || project?.ownerName || '待安排', pm?.employeeNo].filter(Boolean).join(' · ')} /></Field>
          <Field label="项目PM_副手"><input aria-label="所属项目PM_副手" readOnly value={[pmDeputy?.name || project?.deputyOwnerName || '待安排', pmDeputy?.employeeNo].filter(Boolean).join(' · ')} /></Field>
          <Field label="任务名称 *" wide><input aria-label="任务名称" value={fields.taskName} onChange={(event) => update('taskName', event.target.value)} required /></Field>
          <Field label="制程 *"><SearchSelect aria-label="任务制程" value={fields.processCode} onChange={(event) => update('processCode', event.target.value)}>
            {Object.entries(processOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          <Field label="区域 *"><SearchSelect aria-label="任务区域" value={fields.regionCode} onChange={(event) => update('regionCode', event.target.value)}>
            {Object.entries(regionOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          <Field label="任务负责人 *"><StaffPersonSelect label="任务负责人" accounts={state.accounts} excludeId={fields.deputyOwnerId} value={recipientId} onChange={chooseRecipient} required placeholder="请选择任务负责人" /></Field>
          <Field label="任务负责人_副手（选填）"><StaffPersonSelect label="任务负责人_副手" accounts={state.accounts} excludeId={recipientId} value={fields.deputyOwnerId} onChange={id => update('deputyOwnerId', id)} disabled={!recipientId} /></Field>
          <Field label="重要紧急程度"><SearchSelect aria-label="任务重要紧急程度" value={fields.priorityLevel} onChange={(event) => update('priorityLevel', event.target.value)}>
            {Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SearchSelect></Field>
          <Field label="计划开始"><input aria-label="任务计划开始" type="date" value={fields.startDate} onChange={(event) => update('startDate', event.target.value)} /></Field>
          <Field label="计划完成"><input aria-label="任务计划完成" type="date" value={fields.dueDate} onChange={(event) => update('dueDate', event.target.value)} /></Field>
          <Field label="任务收益"><input aria-label="任务收益" value={fields.taskBenefit} onChange={(event) => update('taskBenefit', event.target.value)} /></Field>
          <Field label="任务说明" wide><textarea aria-label="任务说明" rows={2} value={fields.descriptionText} onChange={(event) => update('descriptionText', event.target.value)} /></Field>
          <Field label="派发说明（选填）" wide><input aria-label="派发说明" value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        </div>
        {!dispatchable.length && <p className="dispatch-warning">当前没有你可以派发任务的项目。只有经理/PMO、项目PM、副手或在职项目成员可以给该项目派发任务。</p>}
        {localError && <p className="dispatch-error" role="alert">{localError}</p>}
        <div className="dispatch-dialog-actions"><button type="button" className="dispatch-btn" onClick={onClose}>取消</button><button type="submit" className="dispatch-btn primary" disabled={busy || !dispatchable.length}>{busy ? '正在派发…' : '确认派发任务'}</button></div>
      </form>
    </DialogContent>
  </Dialog>;
}

export default function Dispatch() {
  const stateQuery = useDispatchState();
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const routeIsTaskCreate = location.pathname.endsWith('/task/create') || location.pathname === '/tasks/create';
  const routeIsCreate = location.pathname.endsWith('/create');
  const requestedTab = params.get('tab');
  const tab: Tab = requestedTab === 'tasks' || requestedTab === 'records' ? requestedTab : routeIsTaskCreate ? 'tasks' : 'projects';
  const currentDay = useBusinessDay();
  const [projectAction, setProjectAction] = useState<ProjectAction | null>(null);
  const [taskOpen, setTaskOpen] = useState((params.get('create') === '1' || routeIsTaskCreate) && tab === 'tasks');
  const openedCreationRoute = useRef<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const mutations: Record<string, ReturnType<typeof useDispatchMutation>> = {
    managerAssignProject: useDispatchMutation('managerAssignProject'),
    managerReassignProject: useDispatchMutation('managerReassignProject'),
    requestProject: useDispatchMutation('requestProject'),
    decideProjectRequest: useDispatchMutation('decideProjectRequest'),
    withdrawProjectRequest: useDispatchMutation('withdrawProjectRequest'),
    dispatchTasks: useDispatchMutation('dispatchTasks'),
    revokeTaskDispatch: useDispatchMutation('revokeTaskDispatch'),
  };
  const busy = Object.values(mutations).some((mutation) => mutation.isPending);
  const state = stateQuery.data;
  useEffect(() => {
    if (!state || (!routeIsCreate && params.get('create') !== '1') || openedCreationRoute.current === location.key) return;
    openedCreationRoute.current = location.key;
    if (tab === 'tasks') { setTaskOpen(true); return; }
    if (state.canManageProjects) setProjectAction({ mode: 'assign' });
    else if (state.canInitiateProject) setProjectAction({ mode: 'request' });
  }, [state, params, tab, location.key, routeIsCreate]);
  function setTab(next: Tab) {
    navigate(next === 'projects' ? '/dispatch' : `/dispatch?tab=${next}`, { replace: true });
    setNotice(null);
  }
  function closeCreation(next: 'projects' | 'tasks') {
    if (next === 'projects') setProjectAction(null);
    else setTaskOpen(false);
    if (routeIsCreate || params.get('create') === '1') {
      navigate(next === 'projects' ? '/dispatch' : '/dispatch?tab=tasks', { replace: true });
    }
  }
  async function run(name: string, input: Record<string, unknown>, success: string) {
    setNotice(null);
    try {
      await mutations[name].mutateAsync(input);
      setNotice({ type: 'ok', text: success });
      if (name === 'managerAssignProject' || name === 'managerReassignProject' || name === 'requestProject') {
        setProjectAction(null);
        if (routeIsCreate || params.get('create') === '1') navigate('/dispatch', { replace: true });
      }
      if (name === 'dispatchTasks') {
        setTaskOpen(false);
        if (routeIsCreate || params.get('create') === '1') navigate('/dispatch?tab=tasks', { replace: true });
      }
    } catch (error) {
      setNotice({ type: 'error', text: errorOf(error) });
      throw error;
    }
  }
  async function withdraw(request: ProjectDispatchRequest) {
    const reason = window.prompt('撤回说明（选填）', '');
    if (reason === null) return;
    try { await run('withdrawProjectRequest', { requestId: request.id, reason }, '申请已撤回'); } catch { /* notice is set by run */ }
  }
  async function decide(request: ProjectDispatchRequest, decision: 'approve' | 'reject') {
    const comment = window.prompt(decision === 'reject' ? '请输入驳回原因（必填）' : '审批意见（选填）', '');
    if (comment === null || (decision === 'reject' && !comment.trim())) return;
    try {
      await run('decideProjectRequest', { requestId: request.id, decision, comment: comment.trim() },
        decision === 'approve' ? '已通过，项目正式成立并指派给申请人' : '申请已驳回，未创建项目');
    } catch { /* notice is set by run */ }
  }
  async function revoke(task: { taskId: number }) {
    const reason = window.prompt('请输入撤回派发任务的原因（必填）', '');
    if (reason === null || !reason.trim()) return;
    try { await run('revokeTaskDispatch', { taskId: task.taskId, reason: reason.trim() }, '未开始任务已撤回并取消'); } catch { /* notice is set by run */ }
  }
  const pendingCount = state?.todo.pendingProjectRequests || 0;
  const allRecords = state?.taskDispatches || [];
  const projectRecords = state?.projectDispatches || [];
  return <main className="dispatch-page">
    <header className="dispatch-head">
      <div><p className="dispatch-eyebrow">资源承接与执行</p><h1>派发管理</h1><p>派发时选择的人员就是项目/任务的负责人，并同步写入对应记录的负责人字段。资深也可以申请承接；任务派发只新增独立待开始任务，不改写既有审批流程。</p></div>
      <div className="dispatch-head-actions"><Link className="dispatch-link" to="/tasks">返回任务中心</Link><button type="button" className="dispatch-btn" onClick={() => void stateQuery.refetch()}><RefreshCw size={14} />刷新</button></div>
    </header>
    {stateQuery.isLoading && <div className="dispatch-empty">正在加载人员权限与派发范围…</div>}
    {stateQuery.error && <div className="dispatch-error-card" role="alert"><b>无法读取派发管理</b><p>{errorOf(stateQuery.error)}</p><p>业务访问以人员权限为基础，请先绑定有效且启用的门户人员档案。</p></div>}
    {state && <>
      <div className="dispatch-identity"><UserCheck size={16} /><span><b>{state.actor.name}</b> · {state.actor.processCode}/{state.actor.regionCode} · {state.actor.adminRole === 'pmo' ? 'PMO' : state.actor.adminRole === 'manager' ? '经理' : '业务人员'}{state.actor.processSenior ? ' · 制程负责人' : ''}{state.actor.regionSenior ? ' · 区域负责人' : ''}</span></div>
      <div className="dispatch-stats">
        <div><small>我的待审批立项</small><b>{pendingCount}</b></div><div><small>我承接的项目</small><b>{state.todo.receivedProjects}</b></div>
        <div><small>我派发的任务</small><b>{state.todo.dispatchedTasks}</b></div><div><small>派发给我的任务</small><b>{state.todo.assignedTasks}</b></div>
      </div>
      <div className="dispatch-tabs" role="tablist" aria-label="派发分类">
        <button type="button" role="tab" aria-selected={tab === 'projects'} className={tab === 'projects' ? 'active' : ''} onClick={() => setTab('projects')}><Send size={15} />项目派发</button>
        <button type="button" role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'active' : ''} onClick={() => setTab('tasks')}><ClipboardList size={15} />任务派发</button>
        <button type="button" role="tab" aria-selected={tab === 'records'} className={tab === 'records' ? 'active' : ''} onClick={() => setTab('records')}><CheckCircle2 size={15} />派发记录</button>
      </div>
      {notice && <div className={`dispatch-notice ${notice.type}`} role="status">{notice.text}</div>}
      {tab === 'projects' && <section className="dispatch-section" role="tabpanel" aria-label="项目派发">
        <div className="dispatch-section-head"><div><h2>项目承接</h2><p>{state.canManageProjects ? '你是经理/PMO，可以直接派发新项目，也可以改派或补派历史项目。' : state.canInitiateProject ? '你可以用当前人员权限内的制程/区域申请承接一个新项目，审批通过后正式成立。' : '仅经理、PMO 及在职制程/区域负责人有项目派发或承接申请权限。'}</p></div>
          <div className="dispatch-buttons">
            {state.canManageProjects ? <button className="dispatch-btn primary" type="button" onClick={() => setProjectAction({ mode: 'assign' })}><Plus size={15} />派发新项目</button> : state.canInitiateProject ? <button className="dispatch-btn primary" type="button" onClick={() => setProjectAction({ mode: 'request' })}><Plus size={15} />申请承接立项</button> : null}
          </div></div>
        {state.canManageProjects && state.requests.length > 0 && <div className="dispatch-panel">
          <h3>项目承接待审批与历史申请</h3>
          {state.requests.filter(request => !params.get('request') || String(request.id) === params.get('request')).map((request) => <article className="dispatch-request" key={request.id}>
            <div className="dispatch-card-top"><div><Status value={request.status} /><h4>{text(request.requestedData.project_name) || '项目申请'} <span>{request.requestNo}</span></h4></div><span className="dispatch-time">{dateLabel(text(request.createdAt).slice(0, 10))}</span></div>
            <p>项目PM：{request.applicantName || request.applicantId} · 项目PM_副手：{request.requestedData.project_deputy_owner_id == null ? '待安排' : state.accounts.find(account => String(account.id) === String(request.requestedData.project_deputy_owner_id))?.name || '人员已失效或不可用'}</p>
            <p>范围：{text(request.requestedData.process_code)}/{text(request.requestedData.region_code)} · 原因：{request.reason || '—'}</p>
            <p className="dispatch-comment">计划开始 {isoDate(request.requestedData.start_date) || '—'} · 计划结束 {isoDate(request.requestedData.planned_end_date) || '—'} · 实际开始 {isoDate(request.requestedData.actual_start_date) || '—'} · 实际结束 {isoDate(request.requestedData.actual_end_date) || '—'}</p>
            {request.decisionComment && <p className="dispatch-comment">处理意见：{request.decisionComment} · {request.deciderName || '—'}</p>}
            <div className="dispatch-card-actions">
              {request.canDecide && <><button className="dispatch-btn approve" type="button" disabled={busy} onClick={() => void decide(request, 'approve')}><CheckCircle2 size={14} />同意立项</button><button className="dispatch-btn reject" type="button" disabled={busy} onClick={() => void decide(request, 'reject')}><XCircle size={14} />驳回</button></>}
              {request.canWithdraw && <button className="dispatch-btn" type="button" disabled={busy} onClick={() => void withdraw(request)}>撤回申请</button>}
            </div>
          </article>)}
        </div>}
        <div className="dispatch-panel"><h3>我可查看的项目 <span>{state.projects.length}</span></h3>
          {!state.projects.length && <div className="dispatch-empty">当前人员权限范围内没有项目。</div>}
          <div className="dispatch-project-list">{state.projects.map((project) => <article className="dispatch-project" key={project.id}>
            <div className="dispatch-project-main"><div className="dispatch-project-title"><Link to={`/projects/${project.id}`}>{project.projectName}</Link><span className={`dispatch-badge ${project.projectStatus || ''}`}>{projectStates[project.projectStatus as keyof typeof projectStates] || project.projectStatus || '待开始'}</span></div>
              <p className="dispatch-meta">{project.projectNo} · {project.processCode}/{project.regionCode} · {projectPriorityLabel(project.priorityLevel)}</p>
              <p>项目PM：<b>{project.ownerName || '待安排'}</b> · 项目PM_副手：<b>{project.deputyOwnerName || '待安排'}</b>{project.ownerId && !project.ownerEligible && <span className="dispatch-warning-inline">当前人员档案已失效或不再覆盖项目范围</span>}</p>
              <p className="muted">{project.registered ? '已登记项目派发关系' : '历史项目待补派登记'} · 计划 {isoDate(project.startDate) || '—'} 至 {isoDate(project.plannedEndDate) || '—'} · 预算 {money(project.budgetAmount)}</p>
              <p className="muted">实际开始 {isoDate(project.actualStartDate) || '未填写'} · 实际结束 {isoDate(project.actualEndDate) || '未填写'}</p>
            </div>
            {state.canManageProjects && <div className="dispatch-card-actions"><button className="dispatch-btn" type="button" onClick={() => setProjectAction({ mode: project.registered ? 'reassign' : 'reassign', project })}>{project.registered ? '改派负责人' : '补派负责人'}</button></div>}
          </article>)}</div>
        </div>
      </section>}
      {tab === 'tasks' && <section className="dispatch-section" role="tabpanel" aria-label="任务派发">
        <div className="dispatch-section-head"><div><h2>任务派发</h2><p>经理/PMO、项目PM、副手及当前在职项目成员可派发。每条任务指定一名负责人及可选副手，均关联人员账号。</p></div>
          <div className="dispatch-buttons">{state.accounts.length > 0 && state.projects.length > 0 ? <button className="dispatch-btn primary" type="button" onClick={() => setTaskOpen(true)}><Plus size={15} />派发任务</button> : <span className="dispatch-warning-inline">当前没有可派发的项目或在职任务负责人</span>}</div></div>
        {state.taskDispatches.length === 0 && <div className="dispatch-empty">还没有任务派发记录。</div>}
        <div className="dispatch-record-list">{state.taskDispatches.map((item) => <article className="dispatch-record" key={item.id}>
          <div><div className="dispatch-card-top"><div><h4>{item.taskName || `任务 ${item.taskId}`}</h4><Status value={item.status === 'active' ? 'active' : 'revoked'} /></div><span className="dispatch-time">{dateLabel(isoDate(item.createdAt))}</span></div>
            <p>{item.projectName || '—'} · 任务负责人：<b>{item.taskOwnerName || item.taskOwnerId || '待安排'}</b> · 任务负责人_副手：{item.deputyOwnerName || '待安排'} · 派发人：{item.assignerName || item.assignerId}</p>
            {item.taskOwnerId !== item.recipientId && <p className="muted">原派发负责人：{item.recipientName || item.recipientId}</p>}
            <p className="muted">批次 {item.batchNo} · {item.taskStatus === 'todo' ? '待开始' : item.taskStatus} {item.note ? `· 说明：${item.note}` : ''}</p>
            {item.revokeReason && <p className="dispatch-comment">撤回原因：{item.revokeReason}</p>}</div>
          <div className="dispatch-card-actions"><Link className="dispatch-link" to={`/tasks/show/${item.taskId}`}>查看任务</Link>{item.canRevoke && <button className="dispatch-btn reject" type="button" disabled={busy} onClick={() => void revoke(item)}>撤回未开始任务</button>}</div>
        </article>)}</div>
      </section>}
      {tab === 'records' && <section className="dispatch-section" role="tabpanel" aria-label="派发记录">
        <div className="dispatch-section-head"><div><h2>派发记录</h2><p>所有派发、改派、补派、撤回动作保留审计；记录只读，并按人员权限与承接责任限定可见范围。</p></div></div>
        <div className="dispatch-panel"><h3>项目派发 / 改派记录 <span>{projectRecords.length}</span></h3>
          {!projectRecords.length && <div className="dispatch-empty">还没有项目派发记录。</div>}
          {projectRecords.map((record) => <article className="dispatch-log-row" key={record.id}><span><b>项目 #{record.projectId}</b> → 项目负责人 {record.recipientName || record.recipientId}</span><span>操作人 {record.assignedByName || '—'} · {record.kind} · {record.active ? '当前有效' : '历史'}</span><small>{new Date(record.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}{record.reason ? ` · ${record.reason}` : ''}</small></article>)}
        </div>
        <div className="dispatch-panel"><h3>任务派发 / 撤回记录 <span>{allRecords.length}</span></h3>
          {!allRecords.length && <div className="dispatch-empty">还没有任务派发记录。</div>}
          {allRecords.map((record) => <article className="dispatch-log-row" key={`log-${record.id}`}><span><b>{record.taskName || `任务 #${record.taskId}`}</b> → 任务负责人 {record.taskOwnerName || record.taskOwnerId || '待安排'} <Status value={record.status === 'active' ? 'active' : 'revoked'} /></span><span>派发人 {record.assignerName || record.assignerId} · 批次 {record.batchNo}</span><small>{new Date(record.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}{record.revokeReason ? ` · 撤回原因：${record.revokeReason}` : ''}</small></article>)}
        </div>
        <p className="muted">当前业务日：{currentDay}（Asia/Shanghai）。派发页不改变任务状态派生规则，已完成任务不计算逾期。</p>
      </section>}
      <ProjectDialog state={state} action={projectAction} busy={busy} onClose={() => closeCreation('projects')} onRun={run} />
      <TaskDialog state={state} open={taskOpen} busy={busy} onClose={() => closeCreation('tasks')} onRun={run} />
    </>}
  </main>;
}


