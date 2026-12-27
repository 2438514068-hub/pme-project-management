import type { Id } from './domain';

/** W1 立项管理：类型字典、阶段模板、立项申请与审批。 */
export const RQ = {
  types: 'spm_project_types',
  templates: 'spm_stage_templates',
  requests: 'spm_project_requests',
  approvals: 'spm_project_request_approvals',
} as const;

export interface ProjectType {
  id: Id;
  name: string;
  code?: string | null;
  description?: string | null;
  stage_profile?: string | null;
  active?: boolean | null;
  sort?: number | null;
}

export interface StageTemplate {
  id: Id;
  name: string;
  code?: string | null;
  order_no?: number | null;
  required?: boolean | null;
  deliverables?: string | null;
  acceptance_criteria?: string | null;
  remark?: string | null;
  active?: boolean | null;
  projectTypeId?: Id | null;
  project_type?: ProjectType | null;
}

export type RequestState = 'draft' | 'submitted' | 'approved' | 'rejected' | 'withdrawn';
export type ApprovalAction = 'submit' | 'approve' | 'reject' | 'withdraw';

export interface PersonBrief {
  id: Id;
  nickname?: string;
  username?: string;
}

export interface DeptBrief {
  id: Id;
  title?: string | null;
}

export interface ProjectBrief {
  id: Id;
  project_no?: string | null;
  project_name?: string | null;
}

export interface ProjectRequest {
  id: Id;
  request_no?: string | null;
  title: string;
  projectTypeId?: Id | null;
  project_type?: ProjectType | null;
  project_type_name?: string | null;
  departmentId?: Id | null;
  department?: DeptBrief | null;
  sampleTeamId?: Id | null;
  sample_team?: DeptBrief | null;
  applicantId?: Id | null;
  applicant?: PersonBrief | null;
  ownerId?: Id | null;
  owner?: PersonBrief | null;
  background?: string | null;
  objective?: string | null;
  scope?: string | null;
  deliverable?: string | null;
  benefit?: string | null;
  budget_estimate?: number | string | null;
  planned_start_date?: string | null;
  planned_end_date?: string | null;
  risk_note?: string | null;
  attachment_url?: string | null;
  status: RequestState;
  currentApproverId?: Id | null;
  current_approver?: PersonBrief | null;
  submitted_at?: string | null;
  decided_at?: string | null;
  decision_comment?: string | null;
  projectId?: Id | null;
  project?: ProjectBrief | null;
  createdAt?: string | null;
}

export interface RequestApproval {
  id: Id;
  requestId?: Id | null;
  action: ApprovalAction;
  operatorId?: Id | null;
  operator?: PersonBrief | null;
  comment?: string | null;
  from_status?: string | null;
  to_status?: string | null;
  operated_at?: string | null;
}

export const requestStates: Record<RequestState, string> = {
  draft: '草稿',
  submitted: '待审批',
  approved: '已通过',
  rejected: '已驳回',
  withdrawn: '已撤回',
};

export const requestStatusOptions: Record<string, string> = { ...requestStates };

export const approvalActions: Record<ApprovalAction, string> = {
  submit: '提交',
  approve: '通过',
  reject: '驳回',
  withdraw: '撤回',
};

export function requestStateLabel(value?: string | null): string {
  if (!value) return '—';
  return requestStates[value as RequestState] || value;
}

export function nextRequestNo(id: Id | string | number = Date.now()): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `LX-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${String(id).slice(-3)}`;
}

export function budgetLabel(value?: number | string | null): string {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? '¥' + n.toLocaleString('zh-CN') : '未填写';
}

export function budgetNumber(value?: number | string | null): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function canEditRequest(r: ProjectRequest): boolean {
  return r.status === 'draft' || r.status === 'rejected';
}

export function canSubmitRequest(r: ProjectRequest): boolean {
  return canEditRequest(r);
}

export function canWithdrawRequest(r: ProjectRequest): boolean {
  return r.status === 'submitted';
}

export function canDecideRequest(r: ProjectRequest): boolean {
  return r.status === 'submitted';
}

export function canCreateProject(r: ProjectRequest): boolean {
  return r.status === 'approved' && !r.projectId;
}
