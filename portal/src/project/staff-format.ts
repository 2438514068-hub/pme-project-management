import type { StaffAdminRole, StaffAudit, StaffImportRow, StaffInput, StaffRecord } from './staff-api';

export const processLabels: Record<string, string> = { PME: 'PME', CF: 'CF', CB: 'CB', 'M/P': 'M/P' };
export const regionLabels: Record<string, string> = { C: 'C', E: 'E', N: 'N', Q: 'Q' };
export const staffRoleLabels = {
  manager: '经理',
  pmo: 'PMO',
  processSenior: '制程负责人',
  regionSenior: '制程-区域负责人',
} as const;
export const staffAdminRoleLabels: Record<StaffAdminRole, string> = { manager: '经理', pmo: 'PMO' };
export const staffStatusLabels = { active: '启用', disabled: '停用' } as const;
export const staffRoleFilters = [
  { value: '', label: '全部身份' },
  { value: 'manager', label: '经理' },
  { value: 'pmo', label: 'PMO' },
  { value: 'processSenior', label: '制程负责人' },
  { value: 'regionSenior', label: '制程-区域负责人' },
  { value: 'none', label: '普通成员' },
  { value: 'unlinked', label: '未关联账号' },
];

export function staffRecordInput(record: StaffRecord): StaffInput {
  return {
    id: record.id,
    name: record.name,
    employeeNo: record.employeeNo,
    processCode: record.processCode,
    regionCode: record.regionCode,
    adminRole: record.adminRole,
    processSenior: record.processSenior,
    regionSenior: record.regionSenior,
    active: record.active,
    userId: record.userId,
  };
}

export function nextStaffAdminRole(
  current: StaffAdminRole | null,
  role: StaffAdminRole,
  checked: boolean,
): StaffAdminRole | null {
  if (checked) return role;
  return current === role ? null : current;
}

export function roleLabelsOf(record: Pick<StaffRecord, 'adminRole' | 'processSenior' | 'regionSenior'>) {
  const labels: string[] = [];
  if (record.adminRole) labels.push(staffAdminRoleLabels[record.adminRole]);
  if (record.processSenior) labels.push(staffRoleLabels.processSenior);
  if (record.regionSenior) labels.push(staffRoleLabels.regionSenior);
  return labels;
}

const headerAliases: Record<keyof StaffImportRow, string[]> = {
  name: ['姓名', 'name'],
  employeeNo: ['工号', 'employeeno', 'employee_no'],
  processCode: ['制程', 'processcode', 'process_code'],
  regionCode: ['区域', 'regioncode', 'region_code'],
};
const headerLabels: Record<keyof StaffImportRow, string> = {
  name: '姓名',
  employeeNo: '工号',
  processCode: '制程',
  regionCode: '区域',
};

function headerKey(value: string) {
  return value.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]/g, '');
}

/** Normalize Chinese or English template headers into the four fields accepted by the preview API. */
export function normalizeImportSheet(records: Record<string, unknown>[]) {
  if (!records.length) return { rows: [] as StaffImportRow[], error: '导入文件中没有人员数据' };
  const sourceKeys = Object.keys(records[0] || {});
  const columns = {} as Partial<Record<keyof StaffImportRow, string>>;
  const missing: string[] = [];
  for (const key of Object.keys(headerAliases) as (keyof StaffImportRow)[]) {
    const aliases = headerAliases[key].map(headerKey);
    const found = sourceKeys.find((source) => aliases.includes(headerKey(source)));
    if (found) columns[key] = found;
    else missing.push(headerLabels[key]);
  }
  if (missing.length) return { rows: [] as StaffImportRow[], error: `模板缺少必需列：${missing.join('、')}` };
  const rows: StaffImportRow[] = [];
  for (const record of records) {
    const row: StaffImportRow = {
      name: String(record[columns.name!] ?? '').trim(),
      employeeNo: String(record[columns.employeeNo!] ?? '').trim(),
      processCode: String(record[columns.processCode!] ?? '').trim(),
      regionCode: String(record[columns.regionCode!] ?? '').trim(),
    };
    if (Object.values(row).some(Boolean)) rows.push(row);
  }
  return { rows, error: rows.length ? '' : '导入文件中没有人员数据' };
}

export function auditActionLabel(action: string) {
  return (
    {
      create: '新增人员档案',
      update: '更新人员资料',
      link: '绑定系统账号',
      unlink: '解除账号绑定',
      import_create: '导入新增人员',
      import_update: '导入更新资料',
    }[action] || '更新授权记录'
  );
}

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** Summarize the meaningful field changes for a staff audit row without exposing credentials. */
export function auditChangeText(audit: Pick<StaffAudit, 'action' | 'beforeData' | 'afterData'>) {
  const before = asObject(audit.beforeData);
  const after = asObject(audit.afterData);
  if (audit.action === 'link' || audit.action === 'unlink') {
    const username = String(after?.accountUsername || after?.username || '');
    return audit.action === 'link' ? `关联系统账号${username ? '：' + username : ''}` : '已解除系统账号关联';
  }
  if (!before && after) {
    return `姓名：${String(after.name || '—')}；工号：${String(after.employeeNo || '—')}；制程：${String(after.processCode || '—')}；区域：${String(after.regionCode || '—')}`;
  }
  if (!before || !after) return '人员资料已更新';
  const labels: Record<string, string> = {
    name: '姓名',
    employeeNo: '工号',
    processCode: '制程',
    regionCode: '区域',
    adminRole: '管理员身份',
    processSenior: staffRoleLabels.processSenior,
    regionSenior: staffRoleLabels.regionSenior,
    active: '启用状态',
    userId: '关联账号',
  };
  const changed: string[] = [];
  for (const key of Object.keys(labels)) {
    if (before[key] === after[key]) continue;
    if (key === 'adminRole') {
      const labelOf = (value: unknown) =>
        value === 'manager' || value === 'pmo' ? staffAdminRoleLabels[value] : '未授予';
      changed.push(`${labels[key]}：${labelOf(before[key])} → ${labelOf(after[key])}`);
    } else if (typeof after[key] === 'boolean') changed.push(`${labels[key]}：${after[key] ? '是' : '否'}`);
    else if (key === 'userId') changed.push(after[key] ? '已关联系统账号' : '已解除账号关联');
    else changed.push(`${labels[key]}：${String(before[key] || '空')} → ${String(after[key] || '空')}`);
  }
  return changed.length ? changed.join('；') : '资料内容未变化';
}

export function formatStaffTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}
