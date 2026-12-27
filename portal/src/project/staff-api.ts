import { useQuery } from '@tanstack/react-query';
import { nocobaseClient, NocoBaseHttpError } from '@nocobase/portal-sdk/client';

export type StaffAdminRole = 'manager' | 'pmo';
export type StaffRole = 'admin' | StaffAdminRole | 'processSenior' | 'regionSenior';

export interface StaffRecord {
  id: string;
  name: string;
  employeeNo: string;
  username: string;
  userId: string | null;
  processCode: string;
  regionCode: string;
  adminRole: StaffAdminRole | null;
  processSenior: boolean;
  regionSenior: boolean;
  active: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  accountUsername: string | null;
  accountNickname: string | null;
}

export interface StaffListResponse {
  rows: StaffRecord[];
  total: number;
  page: number;
  pageSize: number;
  summary: {
    total: number;
    active: number;
    managers: number;
    pmos: number;
    admins: number;
    processSeniors: number;
    regionSeniors: number;
    unlinked: number;
    latestChange: {
      id: string;
      actorName: string;
      action: string;
      employeeNo: string | null;
      createdAt: string;
    } | null;
  };
}

export interface StaffFilters {
  page: number;
  pageSize: number;
  search?: string;
  processCode?: string;
  regionCode?: string;
  role?: string;
  status?: string;
}

export interface StaffAccountOption {
  id: string;
  username: string;
  nickname?: string;
  label: string;
  linkedProfileId: string | null;
  linkedName: string | null;
}

export interface StaffOptions {
  users: StaffAccountOption[];
  processes: string[];
  regions: string[];
}

export interface StaffMe {
  admin: boolean;
  nativeAdmin: boolean;
  canManageStaff: boolean;
  profile: Pick<
    StaffRecord,
    'id' | 'name' | 'employeeNo' | 'processCode' | 'regionCode' | 'adminRole' | 'processSenior' | 'regionSenior' | 'active' | 'userId'
  > | null;
}

export interface StaffInput {
  id?: string;
  name: string;
  employeeNo: string;
  processCode: string;
  regionCode: string;
  adminRole: StaffAdminRole | null;
  processSenior: boolean;
  regionSenior: boolean;
  active: boolean;
  userId: string | null;
}

export interface StaffImportRow {
  name: string;
  employeeNo: string;
  processCode: string;
  regionCode: string;
}

export interface StaffImportItem extends StaffImportRow {
  row: number;
  status: 'create' | 'update' | 'unchanged';
  before: StaffRecord | null;
  matchedAccount: { id: string; username: string; nickname?: string } | null;
  willLink: boolean;
}

export interface StaffImportPlan {
  valid: boolean;
  errors: { row: number; employeeNo: string; message: string }[];
  items: StaffImportItem[];
  summary: { totalRows: number; create: number; update: number; unchanged: number; errors: number };
}

export interface StaffImportResult {
  created: number;
  updated: number;
  unchanged: number;
  linked: number;
  total: number;
}

export interface StaffAudit {
  id: string;
  action: string;
  targetId: string | null;
  employeeNo: string | null;
  beforeData: unknown;
  afterData: unknown;
  createdAt: string;
  actorName: string;
}

export async function staffAction<T>(action: string, input: object = {}, signal?: AbortSignal) {
  return nocobaseClient.action<T>('spm_staff_permissions', action, {
    method: action === 'me' ? 'GET' : 'POST',
    body: action === 'me' ? undefined : input,
    signal,
  });
}

export function useStaffMe() {
  return useQuery({
    queryKey: ['project-app', 'staff-permissions', 'me'],
    queryFn: ({ signal }) => staffAction<StaffMe>('me', {}, signal),
    retry: false,
    staleTime: 30_000,
  });
}

const errorLabels: Record<string, string> = {
  'Sign in to continue': '请先登录',
  'Only portal administrators can manage staff permissions': '仅经理或 PMO 可管理人员权限',
  'Name is required': '请填写姓名',
  'Name is too long': '姓名不能超过 100 个字符',
  'Employee number is required': '请填写工号',
  'Invalid employee number': '工号仅支持字母、数字、下划线、点和短横线，最多 64 位',
  'Choose a valid process': '请选择有效的制程',
  'Choose a valid region': '请选择有效的区域',
  'Invalid staff role': '角色设置无效，请刷新页面后重试',
  'Invalid staff admin role': '管理员身份无效，经理和 PMO 只能选择一种',
  'Invalid active state': '启用状态无效，请刷新页面后重试',
  'Staff record not found': '这条人员记录不存在或已被删除',
  'Choose a valid portal account': '请选择有效的系统账号',
  'The selected portal account does not exist': '所选的系统账号不存在',
  'This portal account is already linked to another staff record': '该账号已关联其他人员，请先解除原关联',
  'Employee number already exists': '工号已存在，请编辑原记录或更换工号',
  'The worksheet has no data rows': '导入文件中没有人员数据',
  'A single import can contain at most 5000 rows': '单次最多导入 5000 条人员数据',
  'The worksheet contains invalid rows': '导入文件中存在错误行，请修正后重试',
  'This operation is not available': '当前操作不可用',
};

/** Translate the stable server error codes without exposing backend wording in the admin UI. */
export function staffMessage(error: unknown) {
  const raw =
    error instanceof NocoBaseHttpError
      ? error.code || (error.payload as { message?: string } | undefined)?.message || error.message
      : error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : '';
  if (!raw) return '操作未完成，请稍后重试';
  if (errorLabels[raw]) return errorLabels[raw];
  const duplicate = /^Duplicate employee number \(first at row (\d+)\)$/.exec(raw);
  if (duplicate) return `工号重复，首次出现在第 ${duplicate[1]} 行`;
  const http = /NocoBase request failed \((\d+)\)/.exec(raw);
  if (http) return Number(http[1]) === 403 ? '当前账号没有人员权限管理权限' : `请求未完成（${http[1]}），请稍后重试`;
  return /[\u4e00-\u9fff]/.test(raw) ? raw : '操作未完成，请检查填写内容后重试';
}
