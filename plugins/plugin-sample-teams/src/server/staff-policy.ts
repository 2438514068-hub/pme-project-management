import { TeamError } from './policy';

export const STAFF_PROCESS_CODES = ['PME', 'CF', 'CB', 'M/P'] as const;
export const STAFF_REGION_CODES = ['C', 'E', 'N', 'Q'] as const;
export const STAFF_ROLE_FLAGS = ['processSenior', 'regionSenior'] as const;
export const STAFF_ADMIN_ROLES = ['manager', 'pmo'] as const;

export type StaffRoleFlag = (typeof STAFF_ROLE_FLAGS)[number];
export type StaffAdminRole = (typeof STAFF_ADMIN_ROLES)[number];

export type StaffProfileInput = {
  name: string;
  employeeNo: string;
  processCode: string;
  regionCode: string;
};

export type StaffRoleInput = Record<StaffRoleFlag, boolean> & { adminRole: StaffAdminRole | null };

export function isStaffAdminRole(value: unknown): value is StaffAdminRole {
  return STAFF_ADMIN_ROLES.includes(value as StaffAdminRole);
}

export function staffAdminRoleOf(value: unknown): StaffAdminRole | null {
  return isStaffAdminRole(value) ? value : null;
}

export type StaffImportRow = StaffProfileInput & { row: number };

export const trimText = (value: unknown) => (value == null ? '' : String(value).trim());
export const employeeNoOf = (value: unknown) => trimText(value);

export function validateStaffProfile(value: Record<string, unknown>): StaffProfileInput {
  const name = trimText(value.name);
  const employeeNo = employeeNoOf(value.employeeNo ?? value.employee_no);
  const processCode = trimText(value.processCode ?? value.process_code);
  const regionCode = trimText(value.regionCode ?? value.region_code);
  if (!name) throw new TeamError('Name is required');
  if (name.length > 100) throw new TeamError('Name is too long');
  if (!employeeNo) throw new TeamError('Employee number is required');
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(employeeNo)) throw new TeamError('Invalid employee number');
  if (!STAFF_PROCESS_CODES.includes(processCode as (typeof STAFF_PROCESS_CODES)[number]))
    throw new TeamError('Choose a valid process');
  if (!STAFF_REGION_CODES.includes(regionCode as (typeof STAFF_REGION_CODES)[number]))
    throw new TeamError('Choose a valid region');
  return { name, employeeNo, processCode, regionCode };
}

export function validateStaffRoles(value: Record<string, unknown>): StaffRoleInput {
  if ('portalAdmin' in value) throw new TeamError('Invalid staff admin role');
  if (!('adminRole' in value)) throw new TeamError('Invalid staff admin role');
  const adminRole = value.adminRole;
  if (adminRole !== null && !isStaffAdminRole(adminRole)) throw new TeamError('Invalid staff admin role');
  const roles = { adminRole } as StaffRoleInput;
  for (const key of STAFF_ROLE_FLAGS) {
    if (typeof value[key] !== 'boolean') throw new TeamError('Invalid staff role');
    roles[key] = value[key] as boolean;
  }
  return roles;
}

export type ImportRowError = { row: number; employeeNo: string; message: string };

/** Validates the complete worksheet before any database write. Later duplicate rows are rejected, not merged. */
export function validateStaffImport(rows: unknown[]): { records: StaffImportRow[]; errors: ImportRowError[] } {
  const records: StaffImportRow[] = [];
  const errors: ImportRowError[] = [];
  const seen = new Map<string, number>();
  if (!Array.isArray(rows) || !rows.length) throw new TeamError('The worksheet has no data rows');
  if (rows.length > 5000) throw new TeamError('A single import can contain at most 5000 rows');
  rows.forEach((raw, index) => {
    const row = index + 2;
    const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const employeeNo = employeeNoOf(value.employeeNo ?? value.employee_no);
    try {
      const profile = validateStaffProfile(value);
      const first = seen.get(profile.employeeNo);
      if (first != null) throw new TeamError(`Duplicate employee number (first at row ${first})`);
      seen.set(profile.employeeNo, row);
      records.push({ ...profile, row });
    } catch (error) {
      if (!(error instanceof TeamError)) throw error;
      errors.push({ row, employeeNo, message: error.code });
    }
  });
  return { records, errors };
}

export function sameStaffProfile(
  left: Pick<StaffProfileInput, 'name' | 'employeeNo' | 'processCode' | 'regionCode'>,
  right: Pick<StaffProfileInput, 'name' | 'employeeNo' | 'processCode' | 'regionCode'>,
) {
  return (
    left.name === right.name &&
    left.employeeNo === right.employeeNo &&
    left.processCode === right.processCode &&
    left.regionCode === right.regionCode
  );
}
