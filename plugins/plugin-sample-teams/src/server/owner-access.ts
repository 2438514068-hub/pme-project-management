import type { Database, Model } from '@nocobase/database';
import { idOf } from './policy';
import { staffAdminRoleOf, type StaffAdminRole } from './staff-policy';

const uidOf = (value: unknown) => (value == null ? '' : String(value));
const numericId = (value: unknown) => /^[1-9]\d*$/.test(uidOf(value));

export type RosterProfile = {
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
};

export type StaffAccess = {
  uid: string;
  admin: boolean;
  nativeAdmin: boolean;
  profile: RosterProfile | null;
  /** Projects whose complete contents are in scope. */
  fullProjectIds: string[];
  /** Tasks that are in scope individually without exposing their sibling tasks. */
  taskIds: string[];
  /** Projects whose minimal context is needed to display or submit an assigned task. */
  taskProjectIds: string[];
};

export function emptyAccess(uid = '', nativeAdmin = false): StaffAccess {
  return { uid, admin: false, nativeAdmin, profile: null, fullProjectIds: [], taskIds: [], taskProjectIds: [] };
}

async function rosterProfile(db: Database, userId: unknown, activeOnly: boolean): Promise<RosterProfile | null> {
  const uid = uidOf(userId);
  if (!numericId(uid)) return null;
  const [rows] = (await db.sequelize.query(
    `SELECT id, name, employee_no, username, user_id, process_code, region_code, admin_role, process_senior, region_senior, active
       FROM spm_staff_permissions WHERE user_id = :uid${activeOnly ? ' AND active = 1' : ''} LIMIT 1`,
    { replacements: { uid } },
  )) as unknown as [Array<Record<string, unknown>>, unknown];
  const row = rows[0];
  if (!row) return null;
  return {
    id: uidOf(row.id),
    name: uidOf(row.name),
    employeeNo: uidOf(row.employee_no),
    username: uidOf(row.username),
    userId: row.user_id == null ? null : uidOf(row.user_id),
    processCode: uidOf(row.process_code),
    regionCode: uidOf(row.region_code),
    adminRole: staffAdminRoleOf(row.admin_role),
    processSenior: Boolean(Number(row.process_senior)),
    regionSenior: Boolean(Number(row.region_senior)),
    active: Boolean(Number(row.active)),
  };
}

export async function activeRosterProfile(db: Database, userId: unknown): Promise<RosterProfile | null> {
  return rosterProfile(db, userId, true);
}

/**
 * Effective authority is recomputed from the database for every request. A department title never grants
 * node-level or system roles; it only widens the project portfolio used by the domain guard.
 */
export async function resolveStaffAccess(
  db: Database,
  userId: unknown,
  nativeAdmin = false,
): Promise<StaffAccess> {
  const uid = uidOf(userId);
  if (!numericId(uid)) return emptyAccess('', nativeAdmin);
  const profile = await rosterProfile(db, uid, false);
  // Reports and business records use the active personnel roster as their single authority source.
  // Native system administration is deliberately not a business role: it can configure accounts
  // without seeing project data or deciding approvals. A separately assigned active manager/PMO
  // record still grants the same business access as it does to any other account.
  if (!profile || !profile.active) return { ...emptyAccess(uid, nativeAdmin), profile };
  if (profile?.adminRole) return { ...emptyAccess(uid, nativeAdmin), admin: true, profile };
  const [projects, assignments] = await Promise.all([
    db.getRepository('spm_projects').find({
      fields: ['id', 'project_owner_id', 'project_deputy_owner_id', 'process_code', 'region_code'],
      limit: 10000,
    }) as Promise<Model[]>,
    db.getRepository('spm_project_tasks').find({
      filter: { $or: [{ task_owner_id: uid }, { deputy_owner_id: uid }] },
      fields: ['id', 'project_id'],
      limit: 10000,
    }) as Promise<Model[]>,
  ]);
  const full = new Set<string>();
  for (const model of projects) {
    const project = model.toJSON() as Record<string, unknown>;
    const processCode = uidOf(project.process_code);
    const regionCode = uidOf(project.region_code);
    const owns = uidOf(project.project_owner_id) === uid || uidOf(project.project_deputy_owner_id) === uid;
    const processScope = Boolean(profile?.processSenior && processCode === profile.processCode);
    const regionScope = Boolean(
      profile?.regionSenior &&
        profile.processCode &&
        profile.regionCode &&
        processCode === profile.processCode &&
        regionCode === profile.regionCode,
    );
    if (owns || processScope || regionScope) full.add(idOf(project.id));
  }
  const taskIds = assignments
    .filter((model) => !full.has(uidOf(model.get('project_id'))))
    .map((model) => idOf(model.get('id')));
  const taskProjectIds = assignments
    .map((model) => idOf(model.get('project_id')))
    .filter((id) => id && !full.has(id));
  return {
    uid,
    admin: false,
    nativeAdmin,
    profile,
    fullProjectIds: [...full],
    taskIds: [...new Set(taskIds)],
    taskProjectIds: [...new Set(taskProjectIds)],
  };
}

export function canManageProject(access: StaffAccess, project: Record<string, unknown>) {
  return access.admin || access.fullProjectIds.includes(uidOf(project.id));
}

export function canAccessTask(access: StaffAccess, task: Record<string, unknown>) {
  return (
    access.admin ||
    access.fullProjectIds.includes(uidOf(task.project_id)) ||
    access.taskIds.includes(uidOf(task.id))
  );
}

export function isTaskOwner(task: Record<string, unknown>, userId: unknown) {
  const uid = uidOf(userId);
  return uid !== '' && ['task_owner_id', 'deputy_owner_id'].some((field) => uidOf(task[field]) === uid);
}
