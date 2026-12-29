import type { Context } from '@nocobase/actions';
import type { Database } from '@nocobase/database';
import type { Plugin } from '@nocobase/server';
import { createHash, randomUUID } from 'node:crypto';
import { QueryTypes, type Transaction } from 'sequelize';
import {
  PROJECT_COLUMNS,
  TeamError,
  assertColumns,
  validateProjectCompletion,
  validateProjectValues,
  validateWorkValues,
} from './policy';
import type { Values } from './policy';
import { synchronizeActualWorkDates } from './actual-work-dates';

type Row = Record<string, unknown>;
type AdminRole = 'manager' | 'pmo' | null;
type Profile = {
  id: number;
  userId: number;
  name: string;
  processCode: string;
  regionCode: string;
  adminRole: AdminRole;
  processSenior: boolean;
  regionSenior: boolean;
};
type Actor = { id: number; name: string; profile: Profile };

const text = (value: unknown) => (value == null ? '' : String(value));
const idText = (value: unknown, label = 'id') => {
  const id = text(value);
  if (!/^[1-9]\d*$/.test(id)) throw new TeamError(`Invalid ${label}`, 400);
  return id;
};
const numId = (value: unknown, label?: string) => Number(idText(value, label));
const now = () => new Date();
const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
const json = (value: unknown) => (value == null ? null : JSON.stringify(value));
const camel = (value: string) => value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const publicRow = (row: Row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), parsed(value)]));
const reasonOf = (input: Values, required = true) => {
  const reason = text(input.reason).trim();
  if (required && !reason) throw new TeamError('Please provide a reason', 400);
  if (reason.length > 2000) throw new TeamError('Reason is too long', 400);
  return reason;
};

const isManager = (actor: Actor) => Boolean(actor.profile.adminRole);
const seniorFor = (actor: Actor, processCode: unknown, regionCode: unknown) => {
  const process = text(processCode);
  const region = text(regionCode);
  return Boolean(
    (actor.profile.processSenior && actor.profile.processCode === process) ||
    (actor.profile.regionSenior && actor.profile.processCode === process && actor.profile.regionCode === region),
  );
};
const hasSeniorRank = (actor: Actor) => actor.profile.processSenior || actor.profile.regionSenior;

const DRAFT_FIELDS = new Set<string>([
  ...PROJECT_COLUMNS.filter((key) => !['project_owner_id', 'project_status', 'project_progress', 'project_type'].includes(key)),
  'project_type',
  'project_type_id',
  'budget_amount',
  'project_deputy_owner_id',
]);
const TASK_DISPATCH_FIELDS = new Set([
  'task_name', 'description_text', 'priority_level', 'process_code', 'region_code', 'deputy_owner_id',
  'start_date', 'due_date', 'task_benefit',
]);

/**
 * Project/task assignment is a separate responsibility ledger. It never writes dispatch states into
 * project_status or task_status, and keeps the existing task-change/milestone approval engines intact.
 */
export class DispatchFlowsService {
  constructor(private plugin: Plugin, private db: Database) {}
  private get app() { return this.plugin.app; }
  private select<T = Row>(sql: string, replacements: Values = {}, transaction?: Transaction): Promise<T[]> {
    return this.db.sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction }) as Promise<T[]>;
  }
  private run(sql: string, replacements: Values = {}, transaction?: Transaction) {
    return this.db.sequelize.query(sql, { replacements, type: QueryTypes.UPDATE, transaction });
  }
  private tx<T>(work: (transaction: Transaction) => Promise<T>) { return this.db.sequelize.transaction(work); }
  private async actor(ctx: Context, transaction?: Transaction): Promise<Actor> {
    const user = ctx.state.currentUser as Row | undefined;
    if (!user) throw new TeamError('Sign in to continue', 401);
    const id = numId(user.id, 'user');
    const rows = await this.select(
      `SELECT s.*, u.nickname, u.username FROM spm_staff_permissions s JOIN users u ON u.id = s.user_id
        WHERE s.user_id = :id AND s.active = 1 LIMIT 1`, { id }, transaction,
    );
    const row = rows[0];
    if (!row) throw new TeamError('An active personnel record bound to this account is required', 403);
    const role = ['manager', 'pmo'].includes(text(row.admin_role)) ? text(row.admin_role) as 'manager' | 'pmo' : null;
    return {
      id,
      name: text(row.name || row.nickname || row.username).slice(0, 100),
      profile: {
        id: Number(row.id), userId: id, name: text(row.name), processCode: text(row.process_code),
        regionCode: text(row.region_code), adminRole: role,
        processSenior: Boolean(Number(row.process_senior)), regionSenior: Boolean(Number(row.region_senior)),
      },
    };
  }
  private async profile(userId: unknown, transaction?: Transaction): Promise<Profile | null> {
    if (!/^[1-9]\d*$/.test(text(userId))) return null;
    const row = (await this.select(
      `SELECT s.*, u.id AS bound_user_id FROM spm_staff_permissions s JOIN users u ON u.id = s.user_id
        WHERE s.user_id = :id AND s.active = 1 LIMIT 1`, { id: Number(userId) }, transaction,
    ))[0];
    if (!row) return null;
    const role = ['manager', 'pmo'].includes(text(row.admin_role)) ? text(row.admin_role) as 'manager' | 'pmo' : null;
    return {
      id: Number(row.id), userId: Number(row.bound_user_id), name: text(row.name), processCode: text(row.process_code),
      regionCode: text(row.region_code), adminRole: role,
      processSenior: Boolean(Number(row.process_senior)), regionSenior: Boolean(Number(row.region_senior)),
    };
  }
  private canReceiveProject(profile: Profile | null, processCode: string, regionCode: string) {
    return Boolean(profile && (
      (profile.processSenior && profile.processCode === processCode) ||
      (profile.regionSenior && profile.processCode === processCode && profile.regionCode === regionCode)
    ));
  }
  private async validateProjectDeputy(raw: unknown, ownerId: number, transaction?: Transaction) {
    if (raw == null || text(raw).trim() === '') return null;
    const id = numId(raw, 'project PM deputy');
    if (id === ownerId) throw new TeamError('Project PM and deputy must be different');
    if (!(await this.profile(id, transaction))) {
      throw new TeamError('Choose an active project PM deputy with a bound account', 403);
    }
    return id;
  }
  private async event(transaction: Transaction, data: {
    projectId?: unknown; taskId?: unknown; requestId?: unknown; actorId: number; action: string;
    targetUserId?: unknown; comment?: string; before?: unknown; after?: unknown; metadata?: unknown;
  }) {
    await this.run(
      `INSERT INTO spm_dispatch_events
        (project_id, task_id, request_id, actor_id, action, target_user_id, comment, before_data, after_data, metadata, created_at)
       VALUES (:projectId, :taskId, :requestId, :actorId, :action, :target, :comment, :before, :after, :metadata, :now)`,
      {
        projectId: data.projectId ?? null, taskId: data.taskId ?? null, requestId: data.requestId ?? null,
        actorId: data.actorId, action: data.action, target: data.targetUserId ?? null, comment: data.comment || null,
        before: json(data.before), after: json(data.after), metadata: json(data.metadata), now: now(),
      }, transaction,
    );
  }
  private async queue(eventKey: string, recipient: unknown, title: string, content: string, link: string, transaction: Transaction) {
    if (!/^[1-9]\d*$/.test(text(recipient))) return;
    await this.run(
      `INSERT IGNORE INTO spm_workflow_notifications (event_key, recipient_id, title, content, link, status, created_at)
       VALUES (:eventKey, :recipient, :title, :content, :link, 'pending', :now)`,
      { eventKey, recipient: Number(recipient), title, content, link, now: now() }, transaction,
    );
  }
  async deliver() {
    const pending = await this.select(`SELECT * FROM spm_workflow_notifications WHERE status IN ('pending', 'failed') ORDER BY id LIMIT 100`);
    for (const item of pending) {
      try {
        const digest = createHash('md5').update(`pme-workflow:${text(item.id)}:${text(item.event_key)}`).digest('hex');
        const uuid = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}-${digest.slice(16, 20)}-${digest.slice(20)}`;
        await this.run(
          `INSERT IGNORE INTO notification_in_app_messages
            (id, created_at, updated_at, user_id, channel_name, title, content, status, receive_timestamp, options)
           VALUES (:id, :now, :now, :userId, 'in-app', :title, :content, 'unread', NULL, :options)`,
          { id: uuid, now: now(), userId: item.recipient_id, title: item.title, content: item.content, options: json(item.link ? { url: item.link } : null) },
        );
        await this.run(`UPDATE spm_workflow_notifications SET status = 'sent', sent_at = :now, error = NULL WHERE id = :id`, { now: now(), id: item.id });
      } catch (error) {
        await this.run(`UPDATE spm_workflow_notifications SET status = 'failed', error = :error WHERE id = :id`, { error: text(error instanceof Error ? error.message : error).slice(0, 2000), id: item.id });
      }
    }
  }
  private projectLink(projectId: unknown) { return `/x/sample-project-ai/projects/${text(projectId)}?from=dispatch`; }
  private taskLink(taskId: unknown) { return `/x/sample-project-ai/tasks/show/${text(taskId)}?from=dispatch`; }
  private requestNo() { return `PDR-${now().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`; }
  private batchNo() { return `TD-${now().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`; }
  private projectDraft(input: Values, existingRequest = false): { processCode: string; regionCode: string; values: Values } {
    const raw = input.values && typeof input.values === 'object' && !Array.isArray(input.values) ? input.values as Values : {};
    assertColumns(raw, [...DRAFT_FIELDS]);
    const values: Values = { ...raw };
    if ('projectTypeId' in values) { values.project_type_id = values.projectTypeId; delete values.projectTypeId; }
    const processCode = text(values.process_code);
    const regionCode = text(values.region_code);
    if (!['PME', 'CF', 'CB', 'M/P'].includes(processCode) || !['C', 'E', 'N', 'Q'].includes(regionCode)) {
      throw new TeamError('Project process and region are required');
    }
    if (!text(values.project_name).trim()) throw new TeamError('Project name is required');
    values.project_name = text(values.project_name).trim().slice(0, 255);
    values.priority_level = text(values.priority_level) || 'urgent_not_important';
    values.project_status = 'todo';
    values.project_progress = 0;
    values.archived = false;
    delete values.id; delete values.project_no; delete values.created_at; delete values.updated_at;
    if (values.project_type_id != null && values.project_type_id !== '') values.project_type_id = numId(values.project_type_id, 'project type');
    else delete values.project_type_id;
    if (values.actual_end_date) {
      if (!existingRequest) throw new TeamError('Record the actual end date through project completion with evidence');
      // Requests submitted before date coupling may contain an end date; retain the historic fact and original approval.
      if (values.actual_start_date) values.project_status = 'in_progress';
    } else {
      Object.assign(values, synchronizeActualWorkDates('project', {project_status:'todo'}, values));
    }
    validateProjectValues(values);
    validateProjectCompletion(values);
    return { processCode, regionCode, values };
  }
  private async createProject(transaction: Transaction, values: Values, ownerId: number, actorId: number) {
    const stamp = now();
    const rows = Object.keys(values).filter((key) => values[key] !== undefined);
    const projectNo = `PRJ-${stamp.toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 4).toUpperCase()}`;
    const id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    const columns = ['id', 'created_at', 'updated_at', 'created_by_id', 'updated_by_id', 'project_no', 'project_owner_id', ...rows];
    const repl: Values = {
      id, created_at: stamp, updated_at: stamp, created_by_id: actorId, updated_by_id: actorId,
      project_no: projectNo, project_owner_id: ownerId,
    };
    rows.forEach((key) => { repl[key] = values[key] === '' ? null : values[key]; });
    await this.run(`INSERT INTO spm_projects (${columns.join(', ')}) VALUES (${columns.map((key) => `:${key}`).join(', ')})`, repl, transaction);
    return (await this.select(`SELECT * FROM spm_projects WHERE id = :id LIMIT 1`, { id }, transaction))[0];
  }
  private async activeDispatch(projectId: unknown, transaction?: Transaction) {
    return (await this.select(`SELECT * FROM spm_project_dispatches WHERE project_id = :id AND active = 1 ORDER BY id DESC LIMIT 1${transaction ? ' FOR UPDATE' : ''}`, { id: numId(projectId, 'project') }, transaction))[0];
  }
  private async notifyManagers(exceptId: number, eventKey: string, title: string, content: string, link: string, transaction: Transaction) {
    const managers = await this.select(
      `SELECT DISTINCT s.user_id FROM spm_staff_permissions s JOIN users u ON u.id = s.user_id
        WHERE s.active = 1 AND s.admin_role IN ('manager', 'pmo') AND s.user_id <> :except ORDER BY s.user_id`,
      { except: exceptId }, transaction,
    );
    for (const item of managers) await this.queue(`${eventKey}:${text(item.user_id)}`, item.user_id, title, content, link, transaction);
  }
  private async insertProjectDispatch(transaction: Transaction, data: {
    projectId: unknown; recipientId: number; actorId: number; previous?: unknown; requestId?: unknown; kind: string; reason?: string;
  }) {
    await this.run(
      `INSERT INTO spm_project_dispatches
        (project_id, recipient_id, assigned_by_id, previous_recipient_id, request_id, kind, reason, active, created_at)
       VALUES (:projectId, :recipientId, :actorId, :previous, :requestId, :kind, :reason, 1, :now)`,
      {
        projectId: data.projectId, recipientId: data.recipientId, actorId: data.actorId,
        previous: data.previous == null ? null : Number(data.previous), requestId: data.requestId ?? null,
        kind: data.kind, reason: data.reason || null, now: now(),
      }, transaction,
    );
  }

  async managerAssignProject(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    if (!isManager(actor)) throw new TeamError('Only an active manager or PMO can dispatch a project', 403);
    const draft = this.projectDraft(input);
    const recipientId = numId(input.recipientId ?? input.ownerId, 'recipient');
    const recipient = await this.profile(recipientId);
    if (!this.canReceiveProject(recipient, draft.processCode, draft.regionCode)) {
      throw new TeamError('Choose an active process senior or region senior covering this project scope', 403);
    }
    const reason = reasonOf(input, false);
    const projectId = await this.tx(async (transaction) => {
      draft.values.project_deputy_owner_id = await this.validateProjectDeputy(draft.values.project_deputy_owner_id, recipientId, transaction);
      const project = await this.createProject(transaction, draft.values, recipientId, actor.id);
      await this.insertProjectDispatch(transaction, { projectId: project.id, recipientId, actorId: actor.id, kind: 'manager_assign', reason });
      await this.event(transaction, {
        projectId: project.id, actorId: actor.id, action: 'project_dispatched', targetUserId: recipientId,
        comment: reason, after: project, metadata: { kind: 'manager_assign' },
      });
      await this.queue(`dispatch:project:${project.id}:assigned:${recipientId}`, recipientId, '项目已派发给你', `${actor.name} 已将项目「${text(project.project_name)}」派发给你承接。`, this.projectLink(project.id), transaction);
      if (project.project_deputy_owner_id != null) await this.queue(`dispatch:project:${project.id}:deputy:${project.project_deputy_owner_id}`, project.project_deputy_owner_id, '你已被安排为项目PM_副手', text(project.project_name), this.projectLink(project.id), transaction);
      return Number(project.id);
    });
    await this.deliver();
    return { projectId };
  }

  async managerReassignProject(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    if (!isManager(actor)) throw new TeamError('Only an active manager or PMO can reassign a project', 403);
    const projectId = numId(input.projectId, 'project');
    const recipientId = numId(input.recipientId ?? input.ownerId, 'recipient');
    const result = await this.tx(async (transaction) => {
      const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id LIMIT 1 FOR UPDATE`, { id: projectId }, transaction))[0];
      if (!project) throw new TeamError('Project not found', 404);
      const recipient = await this.profile(recipientId, transaction);
      if (!this.canReceiveProject(recipient, text(project.process_code), text(project.region_code))) {
        throw new TeamError('Choose an active process senior or region senior covering this project scope', 403);
      }
      const current = project.project_owner_id == null ? null : Number(project.project_owner_id);
      const previousDeputy = project.project_deputy_owner_id == null ? null : Number(project.project_deputy_owner_id);
      const deputy = await this.validateProjectDeputy('deputyOwnerId' in input ? input.deputyOwnerId : previousDeputy, recipientId, transaction);
      const active = await this.activeDispatch(projectId, transaction);
      const reason = reasonOf(input, current !== recipientId || previousDeputy !== deputy);
      if (previousDeputy !== deputy) {
        await this.run('UPDATE spm_projects SET project_deputy_owner_id=:deputy, updated_at=:now, updated_by_id=:actor WHERE id=:id', {deputy, now:now(), actor:actor.id, id:projectId}, transaction);
        await this.event(transaction,{projectId,actorId:actor.id,action:'project_deputy_changed',targetUserId:deputy,comment:reason,before:project,after:{...project,project_deputy_owner_id:deputy}});
        if (deputy != null) await this.queue(`dispatch:project:${projectId}:deputy:${deputy}:${Date.now()}`, deputy, '你已被安排为项目PM_副手', text(project.project_name), this.projectLink(projectId), transaction);
        if (previousDeputy != null) await this.queue(`dispatch:project:${projectId}:deputy_removed:${previousDeputy}:${Date.now()}`, previousDeputy, '项目PM_副手已变更', text(project.project_name), '', transaction);
        project.project_deputy_owner_id = deputy;
        if (active && current === recipientId) return {projectId,recipientId,kind:'deputy_changed'};
      }
      if (active && current === recipientId) throw new TeamError('This project is already assigned to this recipient', 409);
      if (!active && current === recipientId) {
        await this.insertProjectDispatch(transaction, { projectId, recipientId, actorId: actor.id, kind: 'manager_backfill', reason });
        await this.event(transaction, { projectId, actorId: actor.id, action: 'project_backfilled', targetUserId: recipientId, comment: reason, before: project, after: project });
        await this.queue(`dispatch:project:${projectId}:backfilled:${recipientId}`, recipientId, '项目承接责任已登记', `${actor.name} 已将「${text(project.project_name)}」登记为由你承接。`, this.projectLink(projectId), transaction);
        return { projectId, recipientId, kind: 'manager_backfill' };
      }
      if (active) {
        await this.run(`UPDATE spm_project_dispatches SET active = 0, ended_at = :now, ended_by_id = :actor WHERE id = :id`, { now: now(), actor: actor.id, id: active.id }, transaction);
      }
      await this.run(`UPDATE spm_projects SET project_owner_id = :recipient, updated_at = :now, updated_by_id = :actor WHERE id = :id`, { recipient: recipientId, now: now(), actor: actor.id, id: projectId }, transaction);
      const pendingFinal = await this.select(`SELECT n.id, c.id AS case_id, c.applicant_id FROM spm_task_workflow_nodes n JOIN spm_task_workflow_cases c ON c.id=n.case_id WHERE c.project_id=:project AND c.status='pending' AND n.stage='project_owner' AND n.status='pending' FOR UPDATE`, { project: projectId }, transaction);
      for (const node of pendingFinal) {
        let target = recipientId;
        if (Number(node.applicant_id) === recipientId) {
          const managers = await this.select("SELECT user_id FROM spm_staff_permissions WHERE active=1 AND admin_role IN ('manager','pmo') AND user_id<>:applicant ORDER BY user_id LIMIT 1", { applicant: recipientId }, transaction);
          if (!managers[0]) throw new TeamError('No independent final approver is available', 409);
          target = Number(managers[0].user_id);
        }
        await this.run("UPDATE spm_task_workflow_nodes SET assignee_id=:target, updated_at=:now WHERE id=:id", { target, now: now(), id: node.id }, transaction);
        await this.queue(`dispatch:reassign:case:${node.case_id}:${target}:${Date.now()}`, target, '项目改派：任务待终审', '项目负责人变更，待审批事项已重新分配。', '/x/sample-project-ai/workflows?case='+node.case_id, transaction);
      }
      const kind = active ? 'manager_reassign' : 'manager_backfill';
      await this.insertProjectDispatch(transaction, { projectId, recipientId, actorId: actor.id, previous: current, kind, reason });
      await this.event(transaction, {
        projectId, actorId: actor.id, action: active ? 'project_reassigned' : 'project_backfilled', targetUserId: recipientId,
        comment: reason, before: project, after: { ...project, project_owner_id: recipientId }, metadata: { previous: current, kind },
      });
      if (current && current !== recipientId) {
        await this.queue(`dispatch:project:${projectId}:removed:${current}:${Date.now()}`, current, '项目负责人已变更', `${actor.name} 已调整项目「${text(project.project_name)}」的项目负责人，原因：${reason}`, '', transaction);
      }
      await this.queue(`dispatch:project:${projectId}:assigned:${recipientId}:${Date.now()}`, recipientId, '项目已派发给你', `${actor.name} 已将项目「${text(project.project_name)}」派发给你承接。${reason ? `原因：${reason}` : ''}`, this.projectLink(projectId), transaction);
      return { projectId, recipientId, kind };
    });
    await this.deliver();
    return result;
  }

  async requestProject(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    if (!hasSeniorRank(actor)) throw new TeamError('Only an active process senior or region senior can apply to receive a project', 403);
    const draft = this.projectDraft(input);
    if (!this.canReceiveProject(actor.profile, draft.processCode, draft.regionCode)) {
      throw new TeamError('Your personnel scope does not cover this project process and region', 403);
    }
    const reason = reasonOf(input);
    const stamp = now();
    const requestNo = this.requestNo();
    const result = await this.tx(async (transaction) => {
      draft.values.project_deputy_owner_id = await this.validateProjectDeputy(draft.values.project_deputy_owner_id, actor.id, transaction);
      await this.run(
        `INSERT INTO spm_project_dispatch_requests
          (request_no, applicant_id, requested_data, reason, status, created_at, updated_at)
         VALUES (:requestNo, :applicant, :data, :reason, 'pending', :now, :now)`,
        { requestNo, applicant: actor.id, data: json(draft.values), reason, now: stamp }, transaction,
      );
      const request = (await this.select(`SELECT * FROM spm_project_dispatch_requests WHERE request_no = :no LIMIT 1`, { no: requestNo }, transaction))[0];
      await this.event(transaction, {
        projectId: null, requestId: request.id, actorId: actor.id, action: 'project_request_submitted', comment: reason,
        after: { ...request, requested_data: draft.values }, metadata: { applicantRole: actor.profile.adminRole },
      });
      await this.notifyManagers(actor.id, `dispatch:request:${request.id}:submitted`, '资深立项待审批', `${actor.name} 申请承接项目「${text(draft.values.project_name)}」，请审批。`, `/x/sample-project-ai/dispatch?view=projects&request=${text(request.id)}`, transaction);
      return { requestId: Number(request.id), requestNo };
    });
    await this.deliver();
    return result;
  }

  async decideProjectRequest(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    if (!isManager(actor)) throw new TeamError('Only an active manager or PMO can decide a project request', 403);
    const requestId = numId(input.requestId, 'request');
    const decision = text(input.decision);
    if (!['approve', 'reject'].includes(decision)) throw new TeamError('Invalid decision');
    const comment = text(input.comment).trim().slice(0, 2000);
    if (decision === 'reject' && !comment) throw new TeamError('A rejection reason is required');
    const result = await this.tx(async (transaction) => {
      const request = (await this.select(`SELECT * FROM spm_project_dispatch_requests WHERE id = :id LIMIT 1 FOR UPDATE`, { id: requestId }, transaction))[0];
      if (!request) throw new TeamError('Request not found', 404);
      if (request.status !== 'pending') throw new TeamError('This request has already been completed', 409);
      if (Number(request.applicant_id) === actor.id) throw new TeamError('You cannot decide your own project request; another manager must review it', 403);
      const stamp = now();
      if (decision === 'reject') {
        await this.run(
          `UPDATE spm_project_dispatch_requests SET status = 'rejected', decision_comment = :comment, decided_by_id = :actor, decided_at = :now, updated_at = :now WHERE id = :id`,
          { comment, actor: actor.id, now: stamp, id: requestId }, transaction,
        );
        await this.event(transaction, {
          requestId, actorId: actor.id, action: 'project_request_rejected', targetUserId: request.applicant_id, comment,
          before: request, after: { ...request, status: 'rejected', decision_comment: comment },
        });
        await this.queue(`dispatch:request:${requestId}:rejected:${text(request.applicant_id)}`, request.applicant_id, '资深立项申请未通过', `${actor.name} 未通过你的项目承接申请。原因：${comment}`, '/x/sample-project-ai/dispatch?view=projects', transaction);
        return { requestId, status: 'rejected' };
      }
      const applicant = await this.profile(request.applicant_id, transaction);
      const rawDraft = parsed(request.requested_data) as Values;
      const draft = Object.fromEntries(
        Object.entries(rawDraft).filter(([key]) => DRAFT_FIELDS.has(key) && !['project_status', 'project_progress', 'archived', 'project_no'].includes(key)),
      );
      if (!applicant || !hasSeniorRank({ id: Number(request.applicant_id), name: applicant.name, profile: applicant })) {
        throw new TeamError('The applicant no longer has an active senior personnel record', 409);
      }
      const normalized = this.projectDraft({ values: draft }, true);
      if (!this.canReceiveProject(applicant, normalized.processCode, normalized.regionCode)) {
        throw new TeamError('The applicant personnel scope no longer covers this project', 409);
      }
      normalized.values.project_deputy_owner_id = await this.validateProjectDeputy(normalized.values.project_deputy_owner_id, Number(request.applicant_id), transaction);
      const project = await this.createProject(transaction, normalized.values, Number(request.applicant_id), actor.id);
      if (project.project_deputy_owner_id != null) await this.queue(`dispatch:project:${project.id}:deputy:${project.project_deputy_owner_id}`, project.project_deputy_owner_id, '你已被安排为项目PM_副手', text(project.project_name), this.projectLink(project.id), transaction);
      await this.insertProjectDispatch(transaction, {
        projectId: project.id, recipientId: Number(request.applicant_id), actorId: actor.id, requestId, kind: 'senior_approved', reason: text(request.reason),
      });
      await this.run(
        `UPDATE spm_project_dispatch_requests SET status = 'approved', decision_comment = :comment, decided_by_id = :actor, project_id = :projectId, decided_at = :now, updated_at = :now WHERE id = :id`,
        { comment: comment || null, actor: actor.id, projectId: project.id, now: stamp, id: requestId }, transaction,
      );
      await this.event(transaction, {
        projectId: project.id, requestId, actorId: actor.id, action: 'project_request_approved', targetUserId: request.applicant_id,
        comment, before: request, after: { ...request, status: 'approved', project_id: project.id }, metadata: { projectId: project.id },
      });
      await this.queue(`dispatch:request:${requestId}:approved:${text(request.applicant_id)}`, request.applicant_id, '项目承接申请已通过', `${actor.name} 已通过你的项目承接申请，「${text(project.project_name)}」已正式成立。`, this.projectLink(project.id), transaction);
      return { requestId, status: 'approved', projectId: Number(project.id) };
    });
    await this.deliver();
    return result;
  }

  async withdrawProjectRequest(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    const requestId = numId(input.requestId, 'request');
    const reason = reasonOf(input, false);
    const result = await this.tx(async (transaction) => {
      const request = (await this.select(`SELECT * FROM spm_project_dispatch_requests WHERE id = :id LIMIT 1 FOR UPDATE`, { id: requestId }, transaction))[0];
      if (!request) throw new TeamError('Request not found', 404);
      if (request.status !== 'pending') throw new TeamError('This request has already been completed', 409);
      if (Number(request.applicant_id) !== actor.id) throw new TeamError('Only the applicant can withdraw this request', 403);
      const stamp = now();
      await this.run(`UPDATE spm_project_dispatch_requests SET status = 'withdrawn', decision_comment = :comment, decided_at = :now, updated_at = :now WHERE id = :id`, { comment: reason || null, now: stamp, id: requestId }, transaction);
      await this.event(transaction, { requestId, actorId: actor.id, action: 'project_request_withdrawn', comment: reason, before: request, after: { ...request, status: 'withdrawn' } });
      await this.notifyManagers(actor.id, `dispatch:request:${requestId}:withdrawn`, '资深立项申请已撤回', `${actor.name} 已撤回项目承接申请「${text((parsed(request.requested_data) as Values).project_name)}」。`, `/x/sample-project-ai/dispatch?view=projects`, transaction);
      return { requestId, status: 'withdrawn' };
    });
    await this.deliver();
    return result;
  }

  private async canDispatchProject(actor: Actor, project: Row, transaction?: Transaction) {
    if (isManager(actor)) return 'manager';
    if (Number(project.project_owner_id) === actor.id) return 'project_senior';
    if (Number(project.project_deputy_owner_id) === actor.id) return 'project_member';
    const member = await this.select(
      `SELECT id FROM spm_project_members WHERE project_id = :project AND employee_id = :actor
        AND (leave_date IS NULL OR leave_date > CURRENT_DATE) LIMIT 1`, { project: project.id, actor: actor.id }, transaction,
    );
    return member[0] ? 'project_member' : '';
  }

  async dispatchTasks(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    const projectId = numId(input.projectId, 'project');
    const raw = input.task && typeof input.task === 'object' && !Array.isArray(input.task) ? input.task as Values : {};
    assertColumns(raw, [...TASK_DISPATCH_FIELDS]);
    if (!text(raw.task_name).trim()) throw new TeamError('Task name is required');
    if (!Array.isArray(input.recipientIds) || !input.recipientIds.length || input.recipientIds.length > 100) throw new TeamError('Choose at least one recipient');
    const recipientIds = [...new Set(input.recipientIds.map((id) => numId(id, 'recipient')))];
    const deputyOwnerId = raw.deputy_owner_id == null || text(raw.deputy_owner_id).trim() === ''
      ? null : numId(raw.deputy_owner_id, 'deputy owner');
    if (deputyOwnerId != null && recipientIds.includes(deputyOwnerId)) {
      throw new TeamError('The deputy owner must be different from the task owner');
    }
    const taskValues: Values = {
      ...raw,
      task_name: text(raw.task_name).trim().slice(0, 255),
      priority_level: text(raw.priority_level) || 'medium',
      task_status: 'todo', task_progress: 0, actual_start_date: null, completed_date: null, deputy_owner_id: deputyOwnerId,
    };
    validateWorkValues('task', {}, { ...taskValues, project_id: projectId });
    const reason = text(input.reason).trim().slice(0, 2000);
    const result = await this.tx(async (transaction) => {
      const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id LIMIT 1`, { id: projectId }, transaction))[0];
      if (!project) throw new TeamError('Project not found', 404);
      const assignerKind = await this.canDispatchProject(actor, project, transaction);
      if (!assignerKind) throw new TeamError('Only a manager, PMO, the project senior or an active project member can dispatch tasks for this project', 403);
      for (const recipientId of recipientIds) {
        if (!(await this.profile(recipientId, transaction))) throw new TeamError('Every recipient must have an active personnel record bound to a login');
      }
      if (deputyOwnerId != null && !(await this.profile(deputyOwnerId, transaction))) {
        throw new TeamError('The deputy owner must have an active personnel record bound to a login');
      }
      const batchNo = this.batchNo();
      const taskIds: number[] = [];
      for (let position = 0; position < recipientIds.length; position += 1) {
        const recipientId = recipientIds[position];
        const stamp = now();
        const taskId = Date.now() * 1000 + position * 1000 + Math.floor(Math.random() * 1000);
        const fields: Values = {
          ...taskValues, id: taskId, project_id: projectId, task_owner_id: recipientId,
          created_at: stamp, updated_at: stamp, created_by_id: actor.id, updated_by_id: actor.id,
        };
        const columns = Object.keys(fields).filter((key) => fields[key] !== undefined);
        await this.run(`INSERT INTO spm_project_tasks (${columns.join(', ')}) VALUES (${columns.map((key) => `:${key}`).join(', ')})`, fields, transaction);
        await this.run(
          `INSERT INTO spm_task_dispatches
            (batch_no, project_id, task_id, assigner_id, recipient_id, assigner_kind, note, status, created_at)
           VALUES (:batchNo, :projectId, :taskId, :assigner, :recipient, :kind, :note, 'active', :now)`,
          { batchNo, projectId, taskId, assigner: actor.id, recipient: recipientId, kind: assignerKind, note: reason || null, now: stamp }, transaction,
        );
        await this.event(transaction, {
          projectId, taskId, actorId: actor.id, action: 'task_dispatched', targetUserId: recipientId, comment: reason,
          after: fields, metadata: { batchNo, assignerKind },
        });
        await this.queue(`dispatch:task:${taskId}:assigned:${recipientId}`, recipientId, '新任务已派发给你', `${actor.name} 已向你派发任务「${text(taskValues.task_name)}」。`, this.taskLink(taskId), transaction);
        if (deputyOwnerId != null) await this.queue(`dispatch:task:${taskId}:deputy:${deputyOwnerId}`, deputyOwnerId, '你已被安排为任务负责人_副手', text(taskValues.task_name), this.taskLink(taskId), transaction);
        taskIds.push(taskId);
      }
      return { batchNo, taskIds };
    });
    await this.deliver();
    return result;
  }

  async revokeTaskDispatch(ctx: Context, input: Values) {
    const actor = await this.actor(ctx);
    const taskId = numId(input.taskId, 'task');
    const reason = reasonOf(input);
    const result = await this.tx(async (transaction) => {
      const task = (await this.select(`SELECT * FROM spm_project_tasks WHERE id = :id LIMIT 1 FOR UPDATE`, { id: taskId }, transaction))[0];
      if (!task) throw new TeamError('Task not found', 404);
      const dispatch = (await this.select(`SELECT * FROM spm_task_dispatches WHERE task_id = :id LIMIT 1 FOR UPDATE`, { id: taskId }, transaction))[0];
      if (!dispatch) throw new TeamError('Only tasks created through dispatch can be withdrawn here', 409);
      if (dispatch.status !== 'active') throw new TeamError('This dispatch has already been withdrawn', 409);
      if (Number(task.task_owner_id) !== Number(dispatch.recipient_id)) {
        throw new TeamError('This task is no longer assigned to the original dispatch owner', 409);
      }
      const project = (await this.select(`SELECT id, project_owner_id, project_name FROM spm_projects WHERE id = :id LIMIT 1`, { id: task.project_id }, transaction))[0];
      if (Number(dispatch.assigner_id) !== actor.id && Number(project?.project_owner_id) !== actor.id) {
        throw new TeamError('Only the original dispatcher or the project senior can withdraw this task', 403);
      }
      if (text(task.task_status) !== 'todo' || task.actual_start_date != null || task.completed_date != null || Number(task.task_progress || 0) !== 0) {
        throw new TeamError('Only a task that has not started can be withdrawn; use the task change workflow afterwards', 409);
      }
      const pending = await this.select(`SELECT id FROM spm_task_workflow_cases WHERE task_id = :id AND status = 'pending' LIMIT 1`, { id: taskId }, transaction);
      if (pending[0]) throw new TeamError('Withdraw the pending task change request before withdrawing this dispatch', 409);
      const stamp = now();
      await this.run(`UPDATE spm_task_dispatches SET status = 'revoked', revoked_at = :now, revoked_by_id = :actor, revoke_reason = :reason WHERE id = :id`, { now: stamp, actor: actor.id, reason, id: dispatch.id }, transaction);
      await this.run(`UPDATE spm_project_tasks SET task_status = 'cancelled', updated_at = :now, updated_by_id = :actor WHERE id = :id`, { now: stamp, actor: actor.id, id: taskId }, transaction);
      await this.event(transaction, {
        projectId: task.project_id, taskId, actorId: actor.id, action: 'task_dispatch_revoked', targetUserId: dispatch.recipient_id,
        comment: reason, before: task, after: { ...task, task_status: 'cancelled' }, metadata: { batchNo: dispatch.batch_no, assignerId: dispatch.assigner_id },
      });
      await this.queue(`dispatch:task:${taskId}:revoked:${text(dispatch.recipient_id)}`, dispatch.recipient_id, '派发任务已撤回', `${actor.name} 已撤回尚未开始的任务「${text(task.task_name)}」。原因：${reason}`, '', transaction);
      return { taskId, status: 'cancelled' };
    });
    await this.deliver();
    return result;
  }

  async state(ctx: Context) {
    const actor = await this.actor(ctx);
    const manager = isManager(actor);
    const accountsRows = await this.select(
      `SELECT u.id, COALESCE(NULLIF(TRIM(s.name),''),NULLIF(TRIM(u.nickname),''),u.username) AS name, u.username, s.id AS staff_id, s.employee_no, s.process_code, s.region_code,
        s.admin_role, s.process_senior, s.region_senior
       FROM users u JOIN spm_staff_permissions s ON s.user_id = u.id WHERE s.active = 1 ORDER BY name, s.employee_no, u.id`,
    );
    const accounts = accountsRows.map((row) => ({
      id: Number(row.id), name: text(row.name), username: text(row.username), staffId: Number(row.staff_id),
      employeeNo: text(row.employee_no), processCode: text(row.process_code), regionCode: text(row.region_code),
      adminRole: row.admin_role || null, processSenior: Boolean(Number(row.process_senior)), regionSenior: Boolean(Number(row.region_senior)),
    }));
    const memberRows = await this.select(
      `SELECT project_id FROM spm_project_members WHERE employee_id = :actor AND (leave_date IS NULL OR leave_date > CURRENT_DATE)`, { actor: actor.id },
    );
    const memberProjectIds = new Set(memberRows.map((row) => Number(row.project_id)));
    const allProjects = await this.select(
      `SELECT p.*, COALESCE(NULLIF(TRIM(s.name),''),NULLIF(TRIM(u.nickname),''),u.username) AS owner_name,
        COALESCE(NULLIF(TRIM(ds.name),''),NULLIF(TRIM(d.nickname),''),d.username) AS deputy_owner_name
       FROM spm_projects p LEFT JOIN users u ON u.id = p.project_owner_id LEFT JOIN users d ON d.id=p.project_deputy_owner_id
       LEFT JOIN spm_staff_permissions s ON s.user_id=u.id LEFT JOIN spm_staff_permissions ds ON ds.user_id=d.id ORDER BY p.id DESC`,
    );
    const visibleProjects = allProjects.filter((project) => manager || Number(project.project_owner_id) === actor.id || Number(project.project_deputy_owner_id) === actor.id || memberProjectIds.has(Number(project.id)));
    const visibleProjectIds = new Set(visibleProjects.map((project) => Number(project.id)));
    const ownedProjectIds = new Set(allProjects.filter((project) => Number(project.project_owner_id) === actor.id || Number(project.project_deputy_owner_id) === actor.id).map((project) => Number(project.id)));
    const activeRows = await this.select(`SELECT project_id, recipient_id FROM spm_project_dispatches WHERE active = 1`);
    const currentAssignments = new Map(activeRows.map((row) => [Number(row.project_id), Number(row.recipient_id)]));
    const projects = visibleProjects.map((project) => {
      const process = text(project.process_code);
      const region = text(project.region_code);
      const eligibleReceivers = accounts.filter((account) => (account.processSenior && account.processCode === process) || (account.regionSenior && account.processCode === process && account.regionCode === region));
      const ownerId = project.project_owner_id == null ? null : Number(project.project_owner_id);
      const ownerEligible = ownerId != null && eligibleReceivers.some((account) => account.id === ownerId);
      return {
        ...publicRow(project), id: Number(project.id), ownerId, ownerName: project.owner_name || null,
        deputyOwnerId: project.project_deputy_owner_id == null ? null : Number(project.project_deputy_owner_id), deputyOwnerName: project.deputy_owner_name || null,
        registered: currentAssignments.has(Number(project.id)), ownerEligible,
        eligibleReceiverIds: eligibleReceivers.map((account) => account.id),
        isOwner: ownerId === actor.id, isMember: memberProjectIds.has(Number(project.id)) || Number(project.project_deputy_owner_id) === actor.id,
        canManageDispatch: manager || ownerId === actor.id,
      };
    });
    const dispatchRows = await this.select(`SELECT d.*, u.nickname AS recipient_name, a.nickname AS assigned_by_name FROM spm_project_dispatches d LEFT JOIN users u ON u.id = d.recipient_id LEFT JOIN users a ON a.id = d.assigned_by_id ORDER BY d.id DESC`);
    const projectDispatches = dispatchRows.filter((row) => visibleProjectIds.has(Number(row.project_id))).map(publicRow);
    const rawRequests = await this.select(
      `SELECT r.*, u.nickname AS applicant_name, d.nickname AS decider_name FROM spm_project_dispatch_requests r LEFT JOIN users u ON u.id = r.applicant_id LEFT JOIN users d ON d.id = r.decided_by_id ORDER BY r.id DESC`,
    );
    const requests = rawRequests.filter((row) => manager || Number(row.applicant_id) === actor.id).map((row) => ({
      ...publicRow(row), id: Number(row.id), applicantId: Number(row.applicant_id), projectId: row.project_id == null ? null : Number(row.project_id),
      canDecide: manager && row.status === 'pending' && Number(row.applicant_id) !== actor.id,
      canWithdraw: Number(row.applicant_id) === actor.id && row.status === 'pending', canResubmit: Number(row.applicant_id) === actor.id && ['rejected', 'withdrawn'].includes(text(row.status)),
    }));
    const rawDispatches = await this.select(
      `SELECT d.*, t.task_name, t.task_status, t.task_progress, t.actual_start_date, t.completed_date, t.start_date AS task_start_date,
        t.due_date, t.process_code AS task_process_code, t.region_code AS task_region_code, p.project_name, p.project_owner_id,
        t.task_owner_id, t.deputy_owner_id,
        COALESCE(NULLIF(u.nickname, ''), u.username) AS recipient_name, a.nickname AS assigner_name,
        COALESCE(NULLIF(TRIM(os.name),''),NULLIF(owner.nickname, ''), owner.username) AS task_owner_name,
        COALESCE(NULLIF(TRIM(ds.name),''),NULLIF(deputy.nickname, ''), deputy.username) AS deputy_owner_name
       FROM spm_task_dispatches d JOIN spm_project_tasks t ON t.id = d.task_id JOIN spm_projects p ON p.id = d.project_id
       LEFT JOIN users u ON u.id = d.recipient_id LEFT JOIN users a ON a.id = d.assigner_id
       LEFT JOIN users owner ON owner.id = t.task_owner_id LEFT JOIN users deputy ON deputy.id = t.deputy_owner_id
       LEFT JOIN spm_staff_permissions os ON os.user_id=owner.id LEFT JOIN spm_staff_permissions ds ON ds.user_id=deputy.id ORDER BY d.id DESC`,
    );
    const taskDispatches = rawDispatches.filter((row) => {
      if (manager || ownedProjectIds.has(Number(row.project_id))) return true;
      return Number(row.assigner_id) === actor.id || Number(row.task_owner_id) === actor.id
        || Number(row.deputy_owner_id) === actor.id || Number(row.recipient_id) === actor.id;
    }).map((row) => ({
      ...publicRow(row), id: Number(row.id), taskId: Number(row.task_id), projectId: Number(row.project_id),
      recipientId: Number(row.recipient_id), assignerId: Number(row.assigner_id),
      taskOwnerId: row.task_owner_id == null ? null : Number(row.task_owner_id),
      taskOwnerName: row.task_owner_name == null ? null : text(row.task_owner_name),
      deputyOwnerId: row.deputy_owner_id == null ? null : Number(row.deputy_owner_id),
      deputyOwnerName: row.deputy_owner_name == null ? null : text(row.deputy_owner_name),
      taskStatus: text(row.task_status),
      canRevoke: row.status === 'active' && Number(row.task_owner_id) === Number(row.recipient_id) &&
        text(row.task_status) === 'todo' && row.actual_start_date == null && row.completed_date == null &&
        Number(row.task_progress || 0) === 0 && (Number(row.assigner_id) === actor.id || Number(row.project_owner_id) === actor.id),
    }));
    const tasksByDispatch = taskDispatches.filter((row) => Number(row.taskOwnerId) === actor.id);
    return {
      actor: { ...actor.profile, id: actor.id, name: actor.name },
      canManageProjects: manager, canInitiateProject: hasSeniorRank(actor), manager: manager,
      accounts, projects, projectDispatches, requests, taskDispatches,
      todo: {
        pendingProjectRequests: manager ? requests.filter((row) => row.canDecide).length : 0,
        receivedProjects: projects.filter((row) => row.isOwner).length,
        dispatchedTasks: taskDispatches.filter((row) => Number(row.assignerId) === actor.id).length,
        assignedTasks: tasksByDispatch.length,
      },
    };
  }

  async handle(ctx: Context, action: string) {
    const input = ((ctx.action.params as { values?: Values }).values || {}) as Values;
    try {
      let body: unknown;
      if (action === 'state') body = await this.state(ctx);
      else if (action === 'managerAssignProject') body = await this.managerAssignProject(ctx, input);
      else if (action === 'managerReassignProject') body = await this.managerReassignProject(ctx, input);
      else if (action === 'requestProject') body = await this.requestProject(ctx, input);
      else if (action === 'decideProjectRequest') body = await this.decideProjectRequest(ctx, input);
      else if (action === 'withdrawProjectRequest') body = await this.withdrawProjectRequest(ctx, input);
      else if (action === 'dispatchTasks') body = await this.dispatchTasks(ctx, input);
      else if (action === 'revokeTaskDispatch') body = await this.revokeTaskDispatch(ctx, input);
      else throw new TeamError('This operation is not available', 404);
      ctx.withoutDataWrapping = true;
      ctx.body = body;
    } catch (error) {
      if (error instanceof TeamError) ctx.throw(error.status, error.code);
      throw error;
    }
  }
}

