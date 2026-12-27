import type { Database } from '@nocobase/database';
import type { Context } from '@nocobase/actions';
import { QueryTypes, type Transaction } from 'sequelize';
import { TeamError } from './policy';
import {
  STAFF_PROCESS_CODES,
  STAFF_REGION_CODES,
  validateStaffImport,
  validateStaffProfile,
  validateStaffRoles,
  sameStaffProfile,
  staffAdminRoleOf,
} from './staff-policy';
import type { StaffProfileInput, StaffRoleInput, StaffImportRow } from './staff-policy';
import { activeRosterProfile, resolveStaffAccess } from './owner-access';
import type { RosterProfile, StaffAccess } from './owner-access';

type Values = Record<string, unknown>;
type StaffRecord = StaffProfileInput &
  StaffRoleInput & {
    id: string;
    username: string;
    userId: string | null;
    active: boolean;
    updatedBy: string | null;
    createdAt: string;
    updatedAt: string;
    accountUsername: string | null;
    accountNickname: string | null;
  };
type Audit = {
  id?: string;
  action: string;
  targetId?: string | null;
  employeeNo?: string | null;
  beforeData?: unknown;
  afterData?: unknown;
  createdAt?: string;
  actorName?: string;
};

const text = (value: unknown) => (value == null ? '' : String(value));
const intOf = (value: unknown, fallback: number) => {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
};

function translateUniqueViolation(error: unknown): never {
  const current = error as { code?: string; message?: string; parent?: { code?: string; message?: string; sqlMessage?: string } };
  const code = current.parent?.code || current.code;
  if (code === 'ER_DUP_ENTRY' || code === 'SQLITE_CONSTRAINT_UNIQUE') {
    const message = current.parent?.sqlMessage || current.parent?.message || current.message || '';
    if (message.includes('user_id')) throw new TeamError('This portal account is already linked to another staff record');
    if (message.includes('employee_no')) throw new TeamError('Employee number already exists');
  }
  throw error;
}

function recordOf(row: Values): StaffRecord {
  return {
    id: text(row.id),
    name: text(row.name),
    employeeNo: text(row.employee_no),
    username: text(row.username),
    userId: row.user_id == null ? null : text(row.user_id),
    processCode: text(row.process_code),
    regionCode: text(row.region_code),
    adminRole: staffAdminRoleOf(row.admin_role),
    processSenior: Boolean(Number(row.process_senior)),
    regionSenior: Boolean(Number(row.region_senior)),
    active: Boolean(Number(row.active)),
    updatedBy: row.updated_by == null ? null : text(row.updated_by),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at),
    accountUsername: row.account_username == null ? null : text(row.account_username),
    accountNickname: row.account_nickname == null ? null : text(row.account_nickname),
  };
}

function auditOf(row: Values): Audit {
  return {
    id: text(row.id),
    action: text(row.action),
    targetId: row.target_id == null ? null : text(row.target_id),
    employeeNo: row.employee_no == null ? null : text(row.employee_no),
    beforeData: row.before_data,
    afterData: row.after_data,
    createdAt: text(row.created_at),
    actorName: text(row.actor_name),
  };
}

/**
 * Roster CRUD and its append-only audit ledger. These actions are an application capability, not a NocoBase
 * role grant: every action except the caller's own effective capability check verifies the attached scope.
 */
export class StaffPermissionsService {
  constructor(private db: Database) {}

  private async select(sql: string, replacements: Values = {}, transaction?: Transaction): Promise<Values[]> {
    return (await this.db.sequelize.query(sql, {
      replacements,
      type: QueryTypes.SELECT,
      transaction,
    })) as Values[];
  }

  private async access(ctx: Context): Promise<StaffAccess> {
    const attached = (ctx.state as { staffAccess?: StaffAccess }).staffAccess;
    if (attached) return attached;
    const core = (ctx.app as unknown as { pm?: { get?: (name: string) => unknown } }).pm?.get?.('department-workspace') as
      | { isSystemAdmin?: (context: Context) => boolean }
      | undefined;
    const nativeAdmin = core?.isSystemAdmin
      ? core.isSystemAdmin(ctx)
      : Boolean(ctx.state.currentRoles?.includes('root'));
    const resolved = await resolveStaffAccess(this.db, ctx.state.currentUser?.id, nativeAdmin);
    (ctx.state as { staffAccess?: StaffAccess }).staffAccess = resolved;
    return resolved;
  }

  private async requireAdmin(ctx: Context): Promise<{ access: StaffAccess; actor: Values }> {
    if (!ctx.state.currentUser) throw new TeamError('Sign in to continue', 401);
    const access = await this.access(ctx);
    if (!access.admin && !access.nativeAdmin) throw new TeamError('Only portal administrators can manage staff permissions', 403);
    const user = ctx.state.currentUser as Values;
    return {
      access,
      actor: {
        id: text(user.id),
        name: text(user.nickname || user.username || user.id).slice(0, 100),
      },
    };
  }

  async me(ctx: Context) {
    if (!ctx.state.currentUser) throw new TeamError('Sign in to continue', 401);
    const access = await this.access(ctx);
    return {
      admin: access.admin,
      nativeAdmin: access.nativeAdmin,
      profile: access.profile,
      canManageStaff: access.admin || access.nativeAdmin,
    };
  }

  async options(ctx: Context) {
    await this.requireAdmin(ctx);
    const users = await this.select(
      `SELECT u.id, u.username, u.nickname, s.id AS linked_profile_id, s.name AS linked_name
         FROM users u LEFT JOIN spm_staff_permissions s ON s.user_id = u.id
        ORDER BY u.id LIMIT 10000`,
    );
    return {
      users: users.map((user) => ({
        id: text(user.id),
        username: text(user.username),
        nickname: text(user.nickname),
        label: user.nickname ? `${text(user.nickname)} (${text(user.username)})` : text(user.username),
        linkedProfileId: user.linked_profile_id == null ? null : text(user.linked_profile_id),
        linkedName: user.linked_name == null ? null : text(user.linked_name),
      })),
      processes: STAFF_PROCESS_CODES,
      regions: STAFF_REGION_CODES,
    };
  }

  async list(ctx: Context, input: Values) {
    await this.requireAdmin(ctx);
    const page = Math.min(intOf(input.page, 1), 100000);
    const pageSize = Math.min(intOf(input.pageSize, 20), 100);
    const where = ['1 = 1'];
    const replacements: Values = { limit: pageSize, offset: (page - 1) * pageSize };
    const search = text(input.search).trim();
    if (search) {
      where.push('(s.name LIKE :search OR s.employee_no LIKE :search OR s.username LIKE :search OR u.nickname LIKE :search OR u.username LIKE :search)');
      replacements.search = `%${search}%`;
    }
    const processCode = text(input.processCode);
    if (STAFF_PROCESS_CODES.includes(processCode as (typeof STAFF_PROCESS_CODES)[number])) {
      where.push('s.process_code = :processCode');
      replacements.processCode = processCode;
    }
    const regionCode = text(input.regionCode);
    if (STAFF_REGION_CODES.includes(regionCode as (typeof STAFF_REGION_CODES)[number])) {
      where.push('s.region_code = :regionCode');
      replacements.regionCode = regionCode;
    }
    const role = text(input.role);
    if (role === 'portalAdmin' || role === 'admin') where.push('s.admin_role IS NOT NULL');
    if (role === 'manager' || role === 'pmo') {
      where.push('s.admin_role = :adminRole');
      replacements.adminRole = role;
    }
    if (role === 'processSenior') where.push('s.process_senior = 1');
    if (role === 'regionSenior') where.push('s.region_senior = 1');
    if (role === 'none') where.push('s.admin_role IS NULL AND s.process_senior = 0 AND s.region_senior = 0');
    if (role === 'unlinked') where.push('s.user_id IS NULL');
    if (text(input.status) === 'active') where.push('s.active = 1');
    if (text(input.status) === 'disabled') where.push('s.active = 0');
    const base = `FROM spm_staff_permissions s LEFT JOIN users u ON u.id = s.user_id WHERE ${where.join(' AND ')}`;
    const [rows, counts] = await Promise.all([
      this.select(
        `SELECT s.*, u.username AS account_username, u.nickname AS account_nickname
           ${base} ORDER BY s.active DESC, s.admin_role IS NULL, s.admin_role, s.process_senior DESC, s.region_senior DESC, s.name, s.id
          LIMIT :limit OFFSET :offset`,
        replacements,
      ),
      this.select(`SELECT COUNT(*) AS total ${base}`, replacements),
    ]);
    const [summaryRows, audit] = await Promise.all([
      this.select(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(active = 1), 0) AS active,
                COALESCE(SUM(active = 1 AND admin_role = 'manager'), 0) AS managers,
                COALESCE(SUM(active = 1 AND admin_role = 'pmo'), 0) AS pmos,
                COALESCE(SUM(active = 1 AND admin_role IS NOT NULL), 0) AS admins,
                COALESCE(SUM(active = 1 AND process_senior = 1), 0) AS process_seniors,
                COALESCE(SUM(active = 1 AND region_senior = 1), 0) AS region_seniors,
                COALESCE(SUM(active = 1 AND user_id IS NULL), 0) AS unlinked
           FROM spm_staff_permissions`,
      ),
      this.select(
        `SELECT id, actor_name, action, target_id, employee_no, created_at FROM spm_staff_permission_audits
          ORDER BY id DESC LIMIT 1`,
      ),
    ]);
    const summary = summaryRows[0] || {};
    return {
      rows: rows.map(recordOf),
      total: Number(counts[0]?.total || 0),
      page,
      pageSize,
      summary: {
        total: Number(summary.total || 0),
        active: Number(summary.active || 0),
        managers: Number(summary.managers || 0),
        pmos: Number(summary.pmos || 0),
        admins: Number(summary.admins || 0),
        processSeniors: Number(summary.process_seniors || 0),
        regionSeniors: Number(summary.region_seniors || 0),
        unlinked: Number(summary.unlinked || 0),
        latestChange: audit[0]
          ? {
              id: text(audit[0].id),
              actorName: text(audit[0].actor_name),
              action: text(audit[0].action),
              employeeNo: audit[0].employee_no == null ? null : text(audit[0].employee_no),
              createdAt: text(audit[0].created_at),
            }
          : null,
      },
    };
  }

  async history(ctx: Context, input: Values) {
    await this.requireAdmin(ctx);
    const targetId = text(input.id);
    const rows = await this.select(
      `SELECT id, actor_name, action, target_id, employee_no, before_data, after_data, created_at
         FROM spm_staff_permission_audits
        ${/^[1-9]\d*$/.test(targetId) ? 'WHERE target_id = :targetId' : ''}
        ORDER BY id DESC LIMIT 200`,
      /^[1-9]\d*$/.test(targetId) ? { targetId } : {},
    );
    return { rows: rows.map(auditOf) };
  }

  private async snapshot(id: unknown, transaction?: Transaction): Promise<StaffRecord> {
    const rows = await this.select(
      `SELECT s.*, u.username AS account_username, u.nickname AS account_nickname
         FROM spm_staff_permissions s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = :id LIMIT 1`,
      { id: text(id) },
      transaction,
    );
    if (!rows.length) throw new TeamError('Staff record not found', 404);
    return recordOf(rows[0]);
  }

  private async writeAudit(
    tx: Transaction,
    actor: Values,
    action: string,
    targetId: string | null,
    employeeNo: string | null,
    before: unknown,
    after: unknown,
  ) {
    await this.db.sequelize.query(
      `INSERT INTO spm_staff_permission_audits
         (actor_id, actor_name, action, target_id, employee_no, before_data, after_data, created_at)
       VALUES (:actorId, :actorName, :action, :targetId, :employeeNo, :beforeData, :afterData, :createdAt)`,
      {
        replacements: {
          actorId: /^[1-9]\d*$/.test(text(actor.id)) ? text(actor.id) : null,
          actorName: text(actor.name),
          action,
          targetId,
          employeeNo,
          beforeData: before == null ? null : JSON.stringify(before),
          afterData: after == null ? null : JSON.stringify(after),
          createdAt: new Date(),
        },
        transaction: tx,
      },
    );
  }

  private async validateAccount(userId: unknown, ownId: string | null): Promise<Values | null> {
    if (userId == null || userId === '') return null;
    const uid = text(userId);
    if (!/^[1-9]\d*$/.test(uid)) throw new TeamError('Choose a valid portal account');
    const users = await this.select('SELECT id, username, nickname FROM users WHERE id = :uid LIMIT 1', { uid });
    if (!users.length) throw new TeamError('The selected portal account does not exist');
    const linked = await this.select('SELECT id FROM spm_staff_permissions WHERE user_id = :uid LIMIT 1', { uid });
    if (linked.length && text(linked[0].id) !== ownId) throw new TeamError('This portal account is already linked to another staff record');
    return users[0];
  }

  async save(ctx: Context, input: Values) {
    const { actor, access } = await this.requireAdmin(ctx);
    const profile = validateStaffProfile(input);
    const ownId = /^[1-9]\d*$/.test(text(input.id)) ? text(input.id) : null;
    const roles = validateStaffRoles(input);
    const active = input.active === undefined ? true : input.active;
    if (typeof active !== 'boolean') throw new TeamError('Invalid active state');
    const userId = input.userId == null || input.userId === '' ? null : text(input.userId);
    const account = await this.validateAccount(userId, ownId);
    return this.db.sequelize.transaction(async (transaction) => {
      let id = ownId;
      const before = id ? await this.snapshot(id, transaction) : null;
      const duplicate = await this.select(
        `SELECT id FROM spm_staff_permissions WHERE employee_no = :employeeNo ${id ? 'AND id <> :id' : ''} LIMIT 1`,
        id ? { employeeNo: profile.employeeNo, id } : { employeeNo: profile.employeeNo },
        transaction,
      );
      if (duplicate.length) throw new TeamError('Employee number already exists');
      const now = new Date();
      const values = {
        name: profile.name,
        employeeNo: profile.employeeNo,
        username: profile.employeeNo,
        processCode: profile.processCode,
        regionCode: profile.regionCode,
        adminRole: roles.adminRole,
        processSenior: roles.processSenior,
        regionSenior: roles.regionSenior,
        active,
        userId,
        updatedBy: actor.id,
        updatedAt: now,
      };
      if (!before) {
        const [insertId] = (await this.db.sequelize.query(
          `INSERT INTO spm_staff_permissions
             (name, employee_no, username, user_id, process_code, region_code, admin_role, process_senior, region_senior, active, updated_by, created_at, updated_at)
           VALUES (:name, :employeeNo, :username, :userId, :processCode, :regionCode, :adminRole, :processSenior, :regionSenior, :active, :updatedBy, :createdAt, :updatedAt)`,
          {
            replacements: {
              ...values,
              adminRole: values.adminRole || null,
              processSenior: values.processSenior ? 1 : 0,
              regionSenior: values.regionSenior ? 1 : 0,
              active: values.active ? 1 : 0,
              createdAt: now,
            },
            type: QueryTypes.INSERT,
            transaction,
          },
        )) as unknown as [number, number];
        id = text(insertId);
      } else {
        const unchanged =
          before.name === values.name &&
          before.employeeNo === values.employeeNo &&
          before.processCode === values.processCode &&
          before.regionCode === values.regionCode &&
          before.adminRole === values.adminRole &&
          before.processSenior === values.processSenior &&
          before.regionSenior === values.regionSenior &&
          before.active === values.active &&
          before.userId === values.userId;
        if (unchanged) return { record: before, changed: false };
        await this.db.sequelize.query(
          `UPDATE spm_staff_permissions SET name = :name, employee_no = :employeeNo, username = :username,
                  user_id = :userId, process_code = :processCode, region_code = :regionCode,
                  admin_role = :adminRole, process_senior = :processSenior, region_senior = :regionSenior,
                  active = :active, updated_by = :updatedBy, updated_at = :updatedAt WHERE id = :id`,
          {
            replacements: {
              ...values,
              adminRole: values.adminRole || null,
              processSenior: values.processSenior ? 1 : 0,
              regionSenior: values.regionSenior ? 1 : 0,
              active: values.active ? 1 : 0,
              id,
            },
            type: QueryTypes.UPDATE,
            transaction,
          },
        );
      }
      const afterRows = await this.select(
        `SELECT s.*, u.username AS account_username, u.nickname AS account_nickname
           FROM spm_staff_permissions s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = :id LIMIT 1`,
        { id },
        transaction,
      );
      const after = recordOf(afterRows[0]);
      await this.writeAudit(transaction, actor, before ? 'update' : 'create', id, profile.employeeNo, before, after);
      if (before && before.userId !== values.userId && access.uid) {
        await this.writeAudit(transaction, actor, before.userId ? 'unlink' : 'link', id, profile.employeeNo, {
          userId: before.userId,
          accountUsername: before.accountUsername,
        }, { userId: values.userId, accountUsername: account ? text(account.username) : null });
      }
      return { record: after, changed: true };
    }).catch(translateUniqueViolation);
  }

  private async importPlan(rows: unknown[], transaction?: Transaction) {
    const validated = validateStaffImport(rows);
    const existingRows = await this.select('SELECT * FROM spm_staff_permissions ORDER BY id', {}, transaction);
    const existing = new Map(existingRows.map((row) => [text(row.employee_no), recordOf(row)]));
    const accounts = await this.select('SELECT id, username, nickname FROM users ORDER BY id', {}, transaction);
    const accountByUsername = new Map(accounts.map((account) => [text(account.username), account]));
    const items = validated.records.map((record) => {
      const before = existing.get(record.employeeNo);
      const account = accountByUsername.get(record.employeeNo);
      const matchedAccount = account
        ? { id: text(account.id), username: text(account.username), nickname: text(account.nickname) }
        : null;
      if (!before) {
        return {
          ...record,
          status: 'create' as const,
          before: null,
          matchedAccount,
          willLink: Boolean(account),
        };
      }
      const updated = !sameStaffProfile(before, record);
      const link = !before.userId && Boolean(account);
      return {
        ...record,
        status: updated || link ? ('update' as const) : ('unchanged' as const),
        before,
        matchedAccount,
        willLink: link,
      };
    });
    return {
      valid: validated.errors.length === 0,
      errors: validated.errors,
      items,
      summary: {
        totalRows: rows.length,
        create: items.filter((item) => item.status === 'create').length,
        update: items.filter((item) => item.status === 'update').length,
        unchanged: items.filter((item) => item.status === 'unchanged').length,
        errors: validated.errors.length,
      },
    };
  }

  async preview(ctx: Context, input: Values) {
    await this.requireAdmin(ctx);
    return this.importPlan(Array.isArray(input.rows) ? input.rows : []);
  }

  async import(ctx: Context, input: Values) {
    const { actor } = await this.requireAdmin(ctx);
    const rows = Array.isArray(input.rows) ? input.rows : [];
    // Throws before opening a transaction when any cell is invalid; import is always all-or-nothing.
    validateStaffImport(rows);
    return this.db.sequelize.transaction(async (transaction) => {
      const plan = await this.importPlan(rows, transaction);
      if (!plan.valid) throw new TeamError('The worksheet contains invalid rows');
      const accounts = await this.select('SELECT id, username, nickname FROM users ORDER BY id', {}, transaction);
      const accountByUsername = new Map(accounts.map((account) => [text(account.username), account]));
      let created = 0;
      let updated = 0;
      let unchanged = 0;
      let linked = 0;
      const now = new Date();
      for (const item of plan.items) {
        const account = accountByUsername.get(item.employeeNo);
        if (item.status === 'create') {
          const userId = account ? text(account.id) : null;
          const [insertId] = (await this.db.sequelize.query(
            `INSERT INTO spm_staff_permissions
               (name, employee_no, username, user_id, process_code, region_code, admin_role, process_senior, region_senior, active, updated_by, created_at, updated_at)
             VALUES (:name, :employeeNo, :employeeNo, :userId, :processCode, :regionCode, NULL, 0, 0, 1, :updatedBy, :now, :now)`,
            {
              replacements: { ...item, userId, updatedBy: actor.id, now },
              type: QueryTypes.INSERT,
              transaction,
            },
          )) as unknown as [number, number];
          const after = await this.snapshot(text(insertId), transaction);
          await this.writeAudit(transaction, actor, 'import_create', text(insertId), item.employeeNo, null, after);
          created += 1;
          if (userId) linked += 1;
        } else if (item.status === 'update' && item.before) {
          const before = item.before;
          const userId = before.userId || (account ? text(account.id) : null);
          await this.db.sequelize.query(
            `UPDATE spm_staff_permissions SET name = :name, process_code = :processCode, region_code = :regionCode,
                    user_id = :userId, updated_by = :updatedBy, updated_at = :now WHERE id = :id`,
            {
              replacements: { ...item, userId, updatedBy: actor.id, now, id: before.id },
              type: QueryTypes.UPDATE,
              transaction,
            },
          );
          const after = await this.snapshot(before.id, transaction);
          await this.writeAudit(transaction, actor, 'import_update', before.id, item.employeeNo, before, after);
          updated += 1;
          if (!before.userId && userId) linked += 1;
        } else {
          unchanged += 1;
        }
      }
      return { created, updated, unchanged, linked, total: rows.length };
    }).catch(translateUniqueViolation);
  }

  async handle(ctx: Context, action: string) {
    const input = ((ctx.action.params as { values?: Values }).values || {}) as Values;
    try {
      let body: unknown;
      if (action === 'me') body = await this.me(ctx);
      else if (action === 'options') body = await this.options(ctx);
      else if (action === 'list') body = await this.list(ctx, input);
      else if (action === 'history') body = await this.history(ctx, input);
      else if (action === 'save') body = await this.save(ctx, input);
      else if (action === 'preview') body = await this.preview(ctx, input);
      else if (action === 'import') body = await this.import(ctx, input);
      else throw new TeamError('This operation is not available', 404);
      // The portal client reads these object responses directly. Keep their rows and summary together instead of
      // letting NocoBase's generic data-wrapping middleware split a top-level `rows` array from its metadata.
      if (action === 'list' || action === 'history') ctx.withoutDataWrapping = true;
      ctx.body = body;
    } catch (error) {
      if (error instanceof TeamError) ctx.throw(error.status, error.code);
      throw error;
    }
  }
}

export async function staffAccessFor(db: Database, userId: unknown, nativeAdmin = false) {
  return resolveStaffAccess(db, userId, nativeAdmin);
}

export async function activeStaffFor(db: Database, userId: unknown): Promise<RosterProfile | null> {
  return activeRosterProfile(db, userId);
}
