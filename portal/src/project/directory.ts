import { nocobaseClient, NocoBaseHttpError } from '@nocobase/portal-sdk/client';
import { dataProvider } from '@nocobase/portal-sdk/data';
import type { Person } from './domain';
export interface EmployeeChoice {
  loginName: string;
  name: string;
  email?: string;
  department?: string;
  status?: string;
  selectionToken?: string;
}
export interface DirectoryPage {
  items: EmployeeChoice[];
  pageNum: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
}
export interface DirectoryPermissions {
  read: boolean;
  provision: boolean;
  maintenance: boolean;
}
interface Envelope {
  ok: boolean;
  code?: string;
  error?: string;
  [key: string]: unknown;
}
export class DirectoryError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}
const messages: Record<string, string> = {
  DIRECTORY_NOT_CONFIGURED: '集团员工目录尚未配置，请联系管理员。',
  DIRECTORY_FORBIDDEN: '当前角色没有集团目录查询权限。',
  CASDOOR_NOT_BOUND: '当前账号尚未绑定企业登录身份，请使用公司统一登录后重试。',
  COMPANY_REAUTH_REQUIRED: '公司员工目录会话已过期，请重新进行企业登录。',
  SELECTION_EXPIRED: '搜索结果已过期，请重新搜索后选择。',
  EMPLOYEE_NOT_REGISTERED: '这名员工尚未注册到当前 NocoBase。',
  EMPLOYEE_EMAIL_REQUIRED: '集团目录中的员工邮箱不完整，请联系管理员核对。',
  EMPLOYEE_EMAIL_CONFLICT: '该员工邮箱与已有账号冲突，请联系管理员核对映射。',
  EMPLOYEE_IDENTITY_CONFLICT: '员工身份与已有账号不一致，请联系管理员核对映射。',
  EXACT_LOOKUP_UNAVAILABLE: '当前目录桥无法按完整工号定位，请改用姓名搜索并核对工号。',
  COMPANY_DIRECTORY_RATE_LIMIT: '集团目录请求频繁，请稍后重试。',
  COMPANY_DIRECTORY_UNAVAILABLE: '暂时无法连接集团员工目录，请稍后重试。',
  DIRECTORY_SCOPE_DENIED: '该员工不在当前角色允许选择的系统用户范围。',
  DIRECTORY_CONTEXT_CHANGED: '责任制程或表单状态已变更，请重新选择人员。',
  NEW_USER_ROLE_INVALID: '集团账号的默认角色尚未正确配置，请联系管理员。',
};
export function directoryError(code: string, fallback?: string) {
  return new DirectoryError(code, messages[code] || fallback || '员工目录操作未完成，请重试。');
}
export async function directoryCall(
  action: string,
  values: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<Envelope> {
  try {
    const read = ['capabilities', 'health', 'search'].includes(action);
    const result = await nocobaseClient.action<Envelope>('employeeDirectory', action, {
      method: read ? 'GET' : 'POST',
      ...(read ? { query: values as Record<string, string | number | undefined> } : { body: values }),
      signal,
    });
    if (result.ok === false && !['matchUsers', 'ensureUsers'].includes(action))
      throw directoryError(result.code || 'DIRECTORY_INTERNAL_ERROR', result.error);
    return result;
  } catch (error) {
    if (error instanceof DirectoryError) throw error;
    if (error instanceof NocoBaseHttpError) {
      const body = error.payload as { data?: { code?: string; error?: string } } | undefined;
      if (body?.data?.code) throw directoryError(body.data.code, body.data.error);
      if (error.status === 404)
        throw directoryError(
          'DIRECTORY_NOT_INSTALLED',
          '当前实例尚未启用集团员工目录插件。可继续使用系统用户。'
        );
      if (error.status === 403) throw directoryError('DIRECTORY_FORBIDDEN');
    }
    throw error;
  }
}
export async function searchDirectory(
  keyword: string,
  mode: string,
  page: number,
  signal?: AbortSignal
): Promise<DirectoryPage> {
  if (mode === 'number' || (mode === 'auto' && /^\d+$/.test(keyword))) {
    const result = await directoryCall('resolve', { loginName: keyword }, signal);
    return {
      items: result.found && result.employee ? [result.employee as EmployeeChoice] : [],
      pageNum: 1,
      pageSize: 20,
      total: result.found ? 1 : 0,
      hasMore: false,
    };
  }
  return (await directoryCall('search', { kw: keyword, page, size: 20 }, signal)).data as DirectoryPage;
}
export async function resolveDirectoryUser(
  employee: EmployeeChoice,
  provision = false
): Promise<{ user?: Person; needsProvision?: boolean }> {
  const response = await directoryCall(provision ? 'ensureUsers' : 'matchUsers', {
    selections: [{ loginName: employee.loginName, selectionToken: employee.selectionToken }],
  });
  const users = (response.users as Person[]) || [],
    failed = (response.failed as { loginName: string; code: string }[]) || [];
  if (users.length) return { user: users[0] };
  if (!provision && failed[0]?.code === 'EMPLOYEE_NOT_REGISTERED') return { needsProvision: true };
  throw directoryError(failed[0]?.code || 'DIRECTORY_INTERNAL_ERROR');
}
/** Recheck native user visibility before filling a business field. */
export async function checkNativePerson(user: Person): Promise<Person> {
  const result = await dataProvider.getList<Person>({
    resource: 'users',
    pagination: { mode: 'server', currentPage: 1, pageSize: 1 },
    filters: [{ field: 'id', operator: 'eq', value: user.id }],
    meta: { fields: ['id', 'nickname', 'username'] },
  });
  if (!result.data.length) throw directoryError('DIRECTORY_SCOPE_DENIED');
  return result.data[0];
}
