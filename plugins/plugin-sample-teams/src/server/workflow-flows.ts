import type { Context } from '@nocobase/actions';
import type { Database } from '@nocobase/database';
import type { Plugin } from '@nocobase/server';
import { createHash, randomUUID } from 'node:crypto';

import { existsSync } from 'node:fs';
import { resolve, basename } from 'node:path';
import { QueryTypes, type Transaction } from 'sequelize';
import { TeamError, TASK_COLUMNS, MILESTONE_COLUMNS, PROJECT_COLUMNS, validateProjectValues, validateProjectCompletion, validateWorkValues } from './policy';
import type { Values } from './policy';
import { shanghaiWorkDay, synchronizeActualWorkDates } from './actual-work-dates';

type Row = Record<string, unknown>;
type Decision = 'approve' | 'reject';
const text = (value: unknown) => (value == null ? '' : String(value));
const idText = (value: unknown, label = 'id') => {
  const id = text(value);
  if (!/^[1-9]\d*$/.test(id)) throw new TeamError(`Invalid ${label}`, 400);
  return id;
};
const numberId = (value: unknown, label?: string) => Number(idText(value, label));
const now = () => new Date();
const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
};
const json = (value: unknown) => (value == null ? null : JSON.stringify(value));
const localDate = shanghaiWorkDay;
function plain(value: unknown): unknown {
  if (value instanceof Date) return localDate(value);
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Row).map(([key, item]) => [key, plain(item)]));
  }
  return value;
}
const rowOf = (row: Row): Row => plain(row) as Row;
const different = (a: unknown, b: unknown) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
const snakeAliases: Record<string, string> = {
  workPackageId: 'work_package_id', predecessorId: 'predecessor_id', parentId: 'parent_id', projectTypeId: 'project_type_id',
};
const camel = (value: string) => value.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
const publicRow = (row: Row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [camel(key), parsed(value)]));
const reasonOf = (input: Values, required = true) => {
  const reason = text(input.reason).trim();
  if (required && !reason) throw new TeamError('Please provide a reason', 400);
  if (reason.length > 2000) throw new TeamError('Reason is too long', 400);
  return reason;
};

/**
 * Project, task and milestone workflows deliberately have separate ledgers and handlers. Only the account
 * directory, task/project facts and notification transport are shared.
 */
export class WorkflowFlowsService {
  constructor(private plugin: Plugin, private db: Database) {}

  async load() {
    this.app.resourceManager.use(
      async (ctx, next) => {
        const context = ctx as Context;
        const resource = context.permission?.resourceName || context.action.resourceName;
        if (resource !== 'spm_project_milestones' || context.action.actionName !== 'update' || !context.state.currentUser) return next();
        const id = idText((context.action.params as { filterByTk?: unknown }).filterByTk, 'milestone');
        const before = (await this.select(`SELECT * FROM spm_project_milestones WHERE id = :id LIMIT 1`, { id }))[0];
        await next();
        const after = (await this.select(`SELECT * FROM spm_project_milestones WHERE id = :id LIMIT 1`, { id }))[0];
        if (before && after) await this.auditOwnerDirect({ actorId: numberId(context.state.currentUser.id), before: rowOf(before), after: rowOf(after) });
      },
      { tag: 'sampleWorkflowDirectAudit', after: 'sampleProjectSystem', before: 'dataSource' },
    );
  }
  private get app() { return this.plugin.app; }

  private select<T = Row>(sql: string, replacements: Values = {}, transaction?: Transaction): Promise<T[]> {
    return this.db.sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction }) as Promise<T[]>;
  }
  private async run(sql: string, replacements: Values = {}, transaction?: Transaction): Promise<[unknown, unknown]> {
    return this.db.sequelize.query(sql, { replacements, type: QueryTypes.UPDATE, transaction });
  }
  private async tx<T>(work: (transaction: Transaction) => Promise<T>) {
    for (let attempt = 0; ; attempt += 1) {
      try { return await this.db.sequelize.transaction(work); }
      catch (error) {
        const cause = error as { original?: { code?: string }; parent?: { code?: string } };
        const code = cause.original?.code || cause.parent?.code;
        if (attempt >= 2 || !['ER_LOCK_DEADLOCK','ER_LOCK_WAIT_TIMEOUT'].includes(code || '')) throw error;
        await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)));
      }
    }
  }
  private async user(ctx: Context) {
    const user = ctx.state.currentUser as Row | undefined;
    if (!user) throw new TeamError('Sign in to continue', 401);
    return { id: numberId(user.id, 'user'), name: text(user.nickname || user.username || user.id).slice(0, 100) };
  }
  private async actor(ctx: Context, transaction?: Transaction) {
    const user = await this.user(ctx);
    const profile = await this.select(`SELECT * FROM spm_staff_permissions WHERE user_id = :id AND active = 1 LIMIT 1`, { id: user.id }, transaction);
    return { ...user, profile: profile[0] || null };
  }
  /** Only an active, bound roster record can initiate business and read business reports. */
  private async employee(ctx: Context, transaction?: Transaction) {
    const actor = await this.actor(ctx, transaction);
    if (!actor.profile) throw new TeamError('An active personnel record bound to this account is required', 403);
    return actor as typeof actor & { profile: Row };
  }
  private async userExists(id: unknown, transaction?: Transaction) {
    if (!/^[1-9]\d*$/.test(text(id))) return false;
    return Boolean((await this.select(`SELECT id FROM users WHERE id = :id LIMIT 1`, { id: Number(id) }, transaction))[0]);
  }
  private async activeEmployeeExists(id: unknown, transaction?: Transaction) {
    if (!/^[1-9]\d*$/.test(text(id))) return false;
    return Boolean((await this.select(`SELECT s.id FROM spm_staff_permissions s JOIN users u ON u.id = s.user_id WHERE s.user_id = :id AND s.active = 1 LIMIT 1`, { id: Number(id) }, transaction))[0]);
  }
  private async accounts(transaction?: Transaction) {
    const rows = await this.select<Row>(
      `SELECT u.id, COALESCE(NULLIF(TRIM(s.name),''),NULLIF(TRIM(u.nickname),''),u.username) AS name, s.employee_no
       FROM users u JOIN spm_staff_permissions s ON s.user_id = u.id
       WHERE s.active = 1 ORDER BY name, s.employee_no, u.id`,
      {},
      transaction,
    );
    return rows.map((row) => ({ id: text(row.id), name: text(row.name), employee_no: text(row.employee_no) }));
  }
  private async queue(eventKey: string, recipient: unknown, title: string, content: string, link: string, transaction: Transaction) {
    if (!/^[1-9]\d*$/.test(text(recipient))) return;
    await this.db.sequelize.query(
      `INSERT IGNORE INTO spm_workflow_notifications (event_key, recipient_id, title, content, link, status, created_at)
       VALUES (:eventKey, :recipient, :title, :content, :link, 'pending', :now)`,
      { replacements: { eventKey, recipient: Number(recipient), title, content, link, now: now() }, transaction },
    );
  }
  async deliver() {
    const pending = await this.select(`SELECT * FROM spm_workflow_notifications WHERE status IN ('pending', 'failed') ORDER BY id LIMIT 100`);
    for (const item of pending) {
      try {
        const id = createHash('md5').update(`pme-workflow:${text(item.id)}:${text(item.event_key)}`).digest('hex');
        const uuid = `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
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
  private linkForTask(task: Row, project: Row) {
    const base = process.env.APP_PUBLIC_PATH || '';
    return `${base.replace(/\/$/, '')}/x/sample-project-ai/projects/${task.project_id}?task=${task.id}&from=workflow`;
  }
  private linkForMilestone(milestone: Row) {
    return `${(process.env.APP_PUBLIC_PATH || '').replace(/\/$/, '')}/x/sample-project-ai/projects/${milestone.project_id}?milestone=${milestone.id}&from=workflow`;
  }
  private async projectGroup(project: Row, task: Row | null, transaction?: Transaction): Promise<number[]> {
    const ids: unknown[] = [project.project_owner_id];
    if (task) ids.push(task.task_owner_id, task.deputy_owner_id);
    const members = await this.select(`SELECT employee_id FROM spm_project_members WHERE project_id = :id AND (leave_date IS NULL OR leave_date > CURRENT_DATE)`, { id: project.id }, transaction);
    ids.push(...members.map((item) => item.employee_id));
    const unique = [...new Set(ids.filter((id) => /^[1-9]\d*$/.test(text(id))).map(Number))];
    const valid: number[] = [];
    for (const id of unique) if (await this.activeEmployeeExists(id, transaction)) valid.push(id);
    return valid;
  }
  private caseNo(prefix: string) { return `${prefix}-${now().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`; }
  private async event(caseId: unknown, nodeId: unknown, actorId: number, action: string, transaction: Transaction, comment?: string, target?: unknown, metadata?: unknown) {
    await this.run(
      `INSERT INTO spm_task_workflow_events (case_id, node_id, actor_id, action, target_user_id, comment, metadata, created_at)
       VALUES (:caseId, :nodeId, :actorId, :action, :target, :comment, :metadata, :now)`,
      { caseId, nodeId: nodeId ?? null, actorId, action, target: target ? Number(target) : null, comment: comment || null, metadata: json(metadata), now: now() }, transaction,
    );
  }
  private async milestoneEvent(milestoneId: unknown, requestId: unknown, actorId: number, action: string, transaction: Transaction, data: { target?: unknown; comment?: string; before?: unknown; after?: unknown; metadata?: unknown } = {}) {
    await this.run(
      `INSERT INTO spm_milestone_workflow_events (request_id, milestone_id, actor_id, action, target_user_id, comment, before_data, after_data, metadata, created_at)
       VALUES (:requestId, :milestoneId, :actorId, :action, :target, :comment, :before, :after, :metadata, :now)`,
      { requestId: requestId ?? null, milestoneId, actorId, action, target: data.target ? Number(data.target) : null, comment: data.comment || null, before: json(data.before), after: json(data.after), metadata: json(data.metadata), now: now() }, transaction,
    );
  }

  // ── Project flow: manager creates, direct effect and one notification ─────────────────────────────
  async projectCreate(ctx: Context, input: Values) {
    throw new TeamError('Use Dispatch Management to assign a project', 409);
  }

  // ── Task flow: submit, exact dual-qualified co-sign, transfer, project-owner final approval ────────
  private async taskContext(taskId: unknown, transaction?: Transaction) {
    const task = (await this.select(`SELECT * FROM spm_project_tasks WHERE id = :id LIMIT 1${transaction ? ' FOR UPDATE' : ''}`, { id: numberId(taskId, 'task') }, transaction))[0];
    if (!task) throw new TeamError('Task not found', 404);
    const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id LIMIT 1`, { id: task.project_id }, transaction))[0];
    if (!project) throw new TeamError('Project not found', 404);
    return { task, project };
  }
  private async seniorUsers(task: Row, transaction?: Transaction) {
    const rows = await this.select(
      `SELECT DISTINCT s.user_id FROM spm_staff_permissions s JOIN users u ON u.id = s.user_id
        WHERE s.active = 1 AND s.process_senior = 1 AND s.region_senior = 1 AND s.process_code = :process AND s.region_code = :region AND s.user_id IS NOT NULL
        ORDER BY s.user_id`, { process: task.process_code, region: task.region_code }, transaction,
    );
    return rows.map((row) => Number(row.user_id));
  }
  private async seniorEligible(task: Row, userId: number, transaction?: Transaction) {
    if (!(await this.activeEmployeeExists(userId, transaction))) return false;
    const staff = await this.select(
      `SELECT id FROM spm_staff_permissions
        WHERE user_id = :id AND active = 1 AND process_senior = 1 AND region_senior = 1
          AND process_code = :process AND region_code = :region LIMIT 1`,
      { id: userId, process: task.process_code, region: task.region_code }, transaction,
    );
    return Boolean(staff[0]);
  }
  private normalizeTaskChanges(original: Values, old: Row) {
    if (oldCompleted(old) && (('task_status' in original && original.task_status !== 'completed') || ('completed_date' in original && !original.completed_date))) {
      throw new TeamError('A completed task cannot be reopened through an ordinary change', 409);
    }
    const changes: Values = {};
    const policyKeys = TASK_COLUMNS as readonly string[];
    for (const [key, value] of Object.entries(original)) {
      if (!policyKeys.includes(key)) throw new TeamError('This field cannot be changed', 403);
      if (['project_id', 'progress_evidence', 'completion_evidence'].includes(key)) throw new TeamError('This field cannot be changed through this route', 403);
      if (key === 'task_status' && (value === null || value === '')) continue;
      const column = snakeAliases[key] || key;
      const normalized = ['actual_start_date','completed_date'].includes(key) && value === '' ? null : value;
      if (!different(old[column], normalized)) continue;
      changes[column] = normalized;
    }
    return changes;
  }
  private async validateTaskAssignmentChanges(task: Row, changes: Values, transaction: Transaction) {
    if (!('task_owner_id' in changes) && !('deputy_owner_id' in changes)) return;
    const assignment = { ...task, ...changes };
    if ('task_owner_id' in changes && !(await this.activeEmployeeExists(assignment.task_owner_id, transaction))) {
      throw new TeamError('Choose an active task owner with a bound personnel account', 409);
    }
    if ('deputy_owner_id' in changes && assignment.deputy_owner_id != null && !(await this.activeEmployeeExists(assignment.deputy_owner_id, transaction))) {
      throw new TeamError('Choose an active task deputy with a bound personnel account', 409);
    }
    if (assignment.deputy_owner_id != null && text(assignment.task_owner_id) === text(assignment.deputy_owner_id)) {
      throw new TeamError('The deputy owner must be different from the task owner', 400);
    }
  }
  private hasEvidenceFile(file: Row) {
    const name = text(file.filename);
    return Boolean(name && name === basename(name) && existsSync(resolve(process.cwd(), 'storage/uploads', name)));
  }
  private async finalApprover(project: Row, applicant: number, transaction: Transaction) {
    const owner = Number(project.project_owner_id);
    if (owner !== applicant && await this.activeEmployeeExists(owner, transaction)) return owner;
    const rows = await this.select("SELECT s.user_id FROM spm_staff_permissions s JOIN users u ON u.id=s.user_id WHERE s.active=1 AND s.admin_role IN ('manager','pmo') AND s.user_id<>:applicant ORDER BY s.user_id LIMIT 1", { applicant }, transaction);
    if (!rows[0]) throw new TeamError('No independent final approver is available', 409);
    return Number(rows[0].user_id);
  }
  private isManager(profile: Row | null) {
    return Boolean(profile && ['manager', 'pmo'].includes(text(profile.admin_role)));
  }
  private async taskApproverEligible(caseRow: Row, node: Row, task: Row, project: Row, userId: number, transaction?: Transaction) {
    if (Number(caseRow.applicant_id) === userId || !(await this.activeEmployeeExists(userId, transaction))) return false;
    if (node.stage === 'senior') return this.seniorEligible(task, userId, transaction);
    if (node.stage !== 'project_owner') return false;
    if (Number(project.project_owner_id) === userId) return true;
    const profile = (await this.select("SELECT admin_role FROM spm_staff_permissions WHERE user_id=:id AND active=1 LIMIT 1", { id: userId }, transaction))[0];
    return this.isManager(profile);
  }
  private async taskCandidates(caseRow: Row, node: Row, task: Row, project: Row, accounts: { id: string }[], transaction?: Transaction) {
    const assigned = await this.select("SELECT assignee_id FROM spm_task_workflow_nodes WHERE case_id=:id AND status IN ('pending','approved')", { id: caseRow.id }, transaction);
    const excluded = new Set(assigned.map(row => Number(row.assignee_id)));
    const eligible: string[] = [];
    for (const account of accounts) if (!excluded.has(Number(account.id)) && await this.taskApproverEligible(caseRow, node, task, project, Number(account.id), transaction)) eligible.push(account.id);
    return eligible;
  }
  private async milestoneAllowed(userId: number, milestone: Row, transaction?: Transaction) {
    const rows = await this.select(`SELECT s.user_id FROM spm_staff_permissions s JOIN users u ON u.id=s.user_id
      JOIN spm_projects p ON p.id=:project
      WHERE s.user_id=:user AND s.active=1 AND (
        s.admin_role IN ('manager','pmo') OR p.project_owner_id=:user OR (:owner = :user)
        OR (s.process_senior=1 AND s.process_code=p.process_code)
        OR (s.region_senior=1 AND s.process_code=p.process_code AND s.region_code=p.region_code)
        OR EXISTS (SELECT 1 FROM spm_project_tasks t WHERE t.id=:task AND (t.task_owner_id=:user OR t.deputy_owner_id=:user))
        OR EXISTS (SELECT 1 FROM spm_project_members m WHERE m.project_id=p.id AND m.employee_id=:user AND (m.leave_date IS NULL OR m.leave_date>CURRENT_DATE))
      ) LIMIT 1`, { project: milestone.project_id, user: userId, owner: milestone.owner_id ?? null, task: milestone.task_id ?? null }, transaction);
    return Boolean(rows[0]);
  }
  private async milestoneApproverEligible(request: Row, milestone: Row, userId: number, transaction?: Transaction) {
    return Number(request.applicant_id) !== userId && await this.milestoneAllowed(userId, milestone, transaction);
  }
  private async milestoneCandidates(request: Row, milestone: Row, accounts: { id: string }[]) {
    const eligible: string[] = [];
    for (const account of accounts) if (Number(account.id) !== Number(request.approver_id) && await this.milestoneApproverEligible(request, milestone, Number(account.id))) eligible.push(account.id);
    return eligible;
  }
  async taskSubmit(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const reason = reasonOf(input);
    const raw = input.changes && typeof input.changes === 'object' && !Array.isArray(input.changes) ? input.changes as Values : {};
    const evidenceIds = Array.isArray(input.completionEvidenceIds) ? [...new Set(input.completionEvidenceIds.map((value) => idText(value, 'evidence')))] : [];
    const result = await this.tx(async (transaction) => {
      const { task, project } = await this.taskContext(input.taskId, transaction);
      if (Number(task.task_owner_id) !== actor.id && Number(task.deputy_owner_id) !== actor.id) throw new TeamError('Only the task owner or deputy may submit this request', 403);
      if (!['PME', 'CF', 'CB', 'M/P'].includes(text(task.process_code)) || !['C', 'E', 'N', 'Q'].includes(text(task.region_code))) throw new TeamError('Set and verify the task process and region before submitting');
      const active = await this.select(`SELECT id FROM spm_task_workflow_cases WHERE task_id = :id AND status = 'pending' LIMIT 1`, { id: task.id }, transaction);
      if (active[0]) throw new TeamError('This task already has a pending request', 409);
      const old = rowOf(task);
      const changes = synchronizeActualWorkDates('task',old,this.normalizeTaskChanges(raw,old));
      if (oldCompleted(old) && changes.task_status && changes.task_status !== 'completed') throw new TeamError('A completed task cannot be reopened through an ordinary change', 409);
      const completion = (!oldCompleted(old) && changes.task_status === 'completed') || (oldCompleted(old) && changes.completed_date != null && evidenceIds.length > 0);
      if (completion) {
        if (!evidenceIds.length) throw new TeamError('At least one valid completion evidence file is required');
        changes.task_status = 'completed'; changes.task_progress = 100;
      }
      if (!Object.keys(changes).length) throw new TeamError('There are no actual changes to submit');
      validateWorkValues('task', old, changes);
      await this.validateTaskAssignmentChanges(task, changes, transaction);
      await this.finalApprover(project, actor.id, transaction);
      const seniors = (await this.seniorUsers(task, transaction)).filter(id => id !== actor.id);
      if (!seniors.length) throw new TeamError('No qualified process and region senior is assigned to this task scope');
      if (completion) {
        for (const fileId of evidenceIds) {
          const file = (await this.select(`SELECT id, created_by_id, filename FROM spm_work_evidence_files WHERE id = :id LIMIT 1`, { id: fileId }, transaction))[0];
          if (!file || !this.hasEvidenceFile(file)) throw new TeamError('Completion evidence was not found');
          if (Number(file.created_by_id) !== actor.id) throw new TeamError('Completion evidence must be uploaded by the applicant', 403);
        }
      }
      const stamp = now();
      const caseNo = this.caseNo(completion ? 'TEC' : 'TCH');
      await this.run(
        `INSERT INTO spm_task_workflow_cases
          (case_no, task_id, project_id, applicant_id, kind, reason, status, stage, before_data, requested_data, completion_evidence, version, created_at, updated_at)
         VALUES (:caseNo, :taskId, :projectId, :applicant, :kind, :reason, 'pending', 'senior', :before, :requested, :evidence, 1, :now, :now)`,
        { caseNo, taskId: task.id, projectId: project.id, applicant: actor.id, kind: completion ? 'completion' : 'change', reason, before: json(rowOf(task)), requested: json(changes), evidence: json(evidenceIds), now: stamp }, transaction,
      );
      const caseId = Number((await this.select(`SELECT id FROM spm_task_workflow_cases WHERE case_no = :caseNo`, { caseNo }, transaction))[0].id);
      for (const senior of seniors) {
        await this.run(`INSERT INTO spm_task_workflow_nodes (case_id, stage, assignee_id, status, created_at, updated_at) VALUES (:caseId, 'senior', :assignee, 'pending', :now, :now)`, { caseId, assignee: senior, now: stamp }, transaction);
      }
      await this.event(caseId, null, actor.id, 'submitted', transaction, reason, null, { kind: completion ? 'completion' : 'change', seniors });
      for (const senior of seniors) {
        await this.queue(`task:${caseId}:senior:${senior}:submitted`, senior, completion ? '任务结束待会签' : '任务变更待会签', `${actor.name} 提交了「${text(task.task_name)}」的${completion ? '结束' : '变更'}申请，请会签。`, this.linkForTask(task, project), transaction);
      }
      return { caseId, caseNo, stage: 'senior', seniorCount: seniors.length };
    });
    await this.deliver();
    return result;
  }
  private async taskAccess(caseRow: Row, actor: Awaited<ReturnType<WorkflowFlowsService['actor']>>, transaction?: Transaction) {
    if (Number(caseRow.applicant_id) === actor.id) return true;
    if (actor.profile && ['manager', 'pmo'].includes(text(actor.profile.admin_role))) return true;
    const project = (await this.select(`SELECT project_owner_id, project_deputy_owner_id FROM spm_projects WHERE id = :id`, { id: caseRow.project_id }, transaction))[0];
    if (Number(project?.project_owner_id) === actor.id || Number(project?.project_deputy_owner_id) === actor.id) return true;
    const node = await this.select(`SELECT id FROM spm_task_workflow_nodes WHERE case_id = :id AND assignee_id = :uid LIMIT 1`, { id: caseRow.id, uid: actor.id }, transaction);
    const event = await this.select(`SELECT id FROM spm_task_workflow_events WHERE case_id = :id AND (actor_id = :uid OR target_user_id = :uid) LIMIT 1`, { id: caseRow.id, uid: actor.id }, transaction);
    return Boolean(node[0] || event[0]);
  }
  async taskList(ctx: Context) {
    const accounts = await this.accounts();
    const actor = await this.employee(ctx);
    const cases = await this.select(`SELECT * FROM spm_task_workflow_cases ORDER BY id DESC`);
    const visible: Values[] = [];
    for (const item of cases) {
      const row = publicRow(item);
      if (!(await this.taskAccess(item, actor))) continue;
      const rawNodes = await this.select(`SELECT * FROM spm_task_workflow_nodes WHERE case_id = :id ORDER BY id`, { id: item.id });
      const events = (await this.select(`SELECT * FROM spm_task_workflow_events WHERE case_id = :id ORDER BY id`, { id: item.id })).map(publicRow);
      const task = (await this.select(`SELECT * FROM spm_project_tasks WHERE id = :id`, { id: item.task_id }))[0];
      const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id`, { id: item.project_id }))[0];
      const nodes: Values[] = [];
      for (const node of rawNodes) {
        const pending = item.status === 'pending' && node.status === 'pending';
        const valid = Boolean(pending && task && project && await this.taskApproverEligible(item, node, task, project, Number(node.assignee_id)));
        const canAct = valid && Number(node.assignee_id) === actor.id;
        const canRecover = pending && !valid && this.isManager(actor.profile);
        const eligibleTransferIds = (canAct || canRecover) && task && project ? await this.taskCandidates(item, node, task, project, accounts) : [];
        nodes.push({ ...publicRow(node), canAct, needsRecovery: pending && !valid, canRecover, eligibleTransferIds });
      }
      visible.push({ ...row, taskName: task?.task_name, projectName: project?.project_name, nodes, events, todoNodeIds: nodes.filter((node) => node.canAct).map((node) => node.id) });
    }
    return { rows: visible, userId: actor.id };
  }
  private async taskNode(caseId: unknown, nodeId: unknown, actorId: number, transaction: Transaction, recover = false) {
    const caseRow = (await this.select(`SELECT * FROM spm_task_workflow_cases WHERE id = :id LIMIT 1 FOR UPDATE`, { id: numberId(caseId, 'case') }, transaction))[0];
    if (!caseRow) throw new TeamError('Request not found', 404);
    if (caseRow.status !== 'pending') throw new TeamError('This request has already been completed', 409);
    let nodes: Row[];
    if (nodeId != null) {
      nodes = await this.select(`SELECT * FROM spm_task_workflow_nodes WHERE id = :node AND case_id = :caseId LIMIT 1 FOR UPDATE`, { node: numberId(nodeId, 'node'), caseId: caseRow.id }, transaction);
      if (!nodes[0]) throw new TeamError('Approval slot not found', 404);
      if (nodes[0].status !== 'pending') throw new TeamError('This approval slot has already been processed', 409);
      if (!recover && Number(nodes[0].assignee_id) !== actorId) throw new TeamError('Only the current assignee can act on this slot', 403);
    } else {
      nodes = await this.select(`SELECT * FROM spm_task_workflow_nodes WHERE case_id = :caseId AND assignee_id = :uid AND status = 'pending' LIMIT 1 FOR UPDATE`, { caseId: caseRow.id, uid: actorId }, transaction);
      if (!nodes[0]) throw new TeamError('No pending approval slot is assigned to you', 403);
    }
    return { caseRow, node: nodes[0] };
  }
  async taskDecision(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const decision = text(input.decision) as Decision;
    if (!['approve', 'reject'].includes(decision)) throw new TeamError('Invalid decision');
    const comment = text(input.comment).trim().slice(0, 2000);
    if (decision === 'reject' && !comment) throw new TeamError('Please provide a rejection reason');
    const result = await this.tx(async (transaction) => {
      const { caseRow, node } = await this.taskNode(input.caseId, input.nodeId, actor.id, transaction);
      const { task, project } = await this.taskContext(caseRow.task_id, transaction);
      const stamp = now();
      if (!(await this.taskApproverEligible(caseRow, node, task, project, actor.id, transaction))) throw new TeamError('Approver no longer qualifies', 403); const status = decision === 'approve' ? 'approved' : 'rejected';
      await this.run(`UPDATE spm_task_workflow_nodes SET status = :status, decision_comment = :comment, decided_at = :now, updated_at = :now WHERE id = :id AND status = 'pending'`, { status, comment: comment || null, now: stamp, id: node.id }, transaction);
      await this.run(`UPDATE spm_task_workflow_cases SET version = version + 1, updated_at = :now WHERE id = :id`, { now: stamp, id: caseRow.id }, transaction);
      let stage = text(caseRow.stage);
      let caseStatus = 'pending';
      let decidedAt: Date | null = null;
      if (decision === 'reject') {
        caseStatus = 'rejected'; stage = ''; decidedAt = stamp;
        await this.event(caseRow.id, node.id, actor.id, 'rejected', transaction, comment);
        await this.run(`UPDATE spm_task_workflow_nodes SET status = 'cancelled', updated_at = :now WHERE case_id = :caseId AND status = 'pending'`, { now: stamp, caseId: caseRow.id }, transaction);
        await this.queue(`task:${caseRow.id}:rejected:${caseRow.applicant_id}`, caseRow.applicant_id, '任务申请已驳回', `${actor.name} 驳回了「${text(task.task_name)}」的申请：${comment}`, this.linkForTask(task, project), transaction);
      } else if (node.stage === 'senior') {
        await this.event(caseRow.id, node.id, actor.id, 'senior_approved', transaction, comment);
        const left = await this.select(`SELECT id FROM spm_task_workflow_nodes WHERE case_id = :caseId AND stage = 'senior' AND status = 'pending' LIMIT 1`, { caseId: caseRow.id }, transaction);
        if (!left[0]) {
          const ownerId = await this.finalApprover(project, Number(caseRow.applicant_id), transaction);
          if (!(await this.activeEmployeeExists(ownerId, transaction))) throw new TeamError('The project has no active personnel owner to approve this request', 409);
          await this.run(`INSERT INTO spm_task_workflow_nodes (case_id, stage, assignee_id, status, created_at, updated_at) VALUES (:caseId, 'project_owner', :assignee, 'pending', :now, :now)`, { caseId: caseRow.id, assignee: ownerId, now: stamp }, transaction);
          stage = 'project_owner';
          await this.run(`UPDATE spm_task_workflow_cases SET stage = 'project_owner' WHERE id = :id`, { id: caseRow.id }, transaction);
          await this.event(caseRow.id, null, actor.id, 'seniors_completed', transaction, '', ownerId);
          await this.queue(`task:${caseRow.id}:project_owner:${ownerId}:seniors_completed`, ownerId, '任务申请待最终审批', `「${text(task.task_name)}」已完成资深会签，请你审批。`, this.linkForTask(task, project), transaction);
        }
      } else if (node.stage === 'project_owner') {
        const originalRequested = parsed(caseRow.requested_data) as Row;
        const old = rowOf(task);
        const submittedDay = shanghaiWorkDay(caseRow.created_at instanceof Date ? caseRow.created_at : new Date(String(caseRow.created_at)));
        const requested = synchronizeActualWorkDates('task',old,originalRequested,submittedDay);
        if (oldCompleted(old) && requested.task_status && requested.task_status !== 'completed') throw new TeamError('A completed task cannot be reopened through an ordinary change',409);
        if (!oldCompleted(old) && requested.task_status === 'completed' && caseRow.kind !== 'completion') throw new TeamError('A completion request with evidence is required',409);
        if (caseRow.kind === 'completion') {
          requested.task_progress = 100;
          const ids = parsed(caseRow.completion_evidence);
          if (!Array.isArray(ids) || !ids.length) throw new TeamError('Completion evidence required', 409);
          for (const id of ids) {
            const file = (await this.select("SELECT filename,created_by_id FROM spm_work_evidence_files WHERE id=:id", { id }, transaction))[0];
            if (!file || Number(file.created_by_id)!==Number(caseRow.applicant_id) || !this.hasEvidenceFile(file)) throw new TeamError('Completion evidence unavailable', 409);
          }
        }
        validateWorkValues('task', old, requested);
        await this.validateTaskAssignmentChanges(task, requested, transaction);
        const columns = Object.keys(requested);
        if (!columns.length) throw new TeamError('The request has no changes to apply', 409);
        for (const column of columns) if (!(TASK_COLUMNS as readonly string[]).includes(column)) throw new TeamError('The request contains an unsupported field', 400);
        const assignments = columns.map((column) => `${column} = :${column}`).join(', ');
        const replacements: Values = { now: stamp, updated_by_id: actor.id, id: task.id };
        columns.forEach((column) => { replacements[column] = requested[column] === undefined ? null : requested[column]; });
        await this.run(`UPDATE spm_project_tasks SET ${assignments}, updated_at = :now, updated_by_id = :updated_by_id WHERE id = :id`, replacements, transaction);
        if (different(originalRequested,requested)) await this.run('UPDATE spm_task_workflow_cases SET requested_data=:data WHERE id=:id', {data:json(requested),id:caseRow.id}, transaction);
        if (caseRow.kind === 'completion') {
          const evidence = parsed(caseRow.completion_evidence) as unknown[];
          for (const fileId of Array.isArray(evidence) ? evidence : []) {
            const exists = await this.select(`SELECT attachment_id FROM spm_task_completion_evidence WHERE source_id = :task AND attachment_id = :file LIMIT 1`, { task: task.id, file: fileId }, transaction);
            if (!exists[0]) await this.run(`INSERT INTO spm_task_completion_evidence (source_id, attachment_id, created_at, updated_at) VALUES (:task, :file, :now, :now)`, { task: task.id, file: fileId, now: stamp }, transaction);
          }
        }
        caseStatus = 'approved'; stage = 'completed'; decidedAt = stamp;
        await this.event(caseRow.id, node.id, actor.id, 'final_approved', transaction, comment);
        const afterTask = (await this.select(`SELECT * FROM spm_project_tasks WHERE id = :id`, { id: task.id }, transaction))[0];
        await this.event(caseRow.id, null, actor.id, 'effective', transaction, '', null, { after: rowOf(afterTask) });
        await this.queue(`task:${caseRow.id}:approved:${caseRow.applicant_id}`, caseRow.applicant_id, caseRow.kind === 'completion' ? '任务结束申请已通过' : '任务变更申请已通过', `「${text(task.task_name)}」已由 ${actor.name} 最终批准并生效。`, this.linkForTask(task, project), transaction);
        const group = await this.projectGroup(project, task, transaction);
        for (const recipient of group) if (recipient !== Number(caseRow.applicant_id)) {
          await this.queue(`task:${caseRow.id}:effective:${recipient}`, recipient, '任务已更新', `「${text(task.task_name)}」的${caseRow.kind === 'completion' ? '结束' : '变更'}申请已通过并生效。`, this.linkForTask(task, project), transaction);
        }
      } else throw new TeamError('Unknown approval stage', 409);
      await this.run(`UPDATE spm_task_workflow_cases SET status = :status, stage = :stage, decision_comment = COALESCE(:comment, decision_comment), decided_at = COALESCE(:decidedAt, decided_at), updated_at = :now WHERE id = :id`, { status: caseStatus, stage: stage || null, comment: comment || null, decidedAt, now: stamp, id: caseRow.id }, transaction);
      return { caseId: Number(caseRow.id), status: caseStatus, stage };
    });
    await this.deliver();
    return result;
  }
  async taskWithdraw(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const result = await this.tx(async (transaction) => {
      const caseRow = (await this.select(`SELECT * FROM spm_task_workflow_cases WHERE id = :id LIMIT 1 FOR UPDATE`, { id: numberId(input.caseId, 'case') }, transaction))[0];
      if (!caseRow) throw new TeamError('Request not found', 404);
      if (Number(caseRow.applicant_id) !== actor.id) throw new TeamError('Only the applicant may withdraw this request', 403);
      if (caseRow.status !== 'pending') throw new TeamError('Only a pending request may be withdrawn', 409);
      const { task, project } = await this.taskContext(caseRow.task_id, transaction);
      const stamp = now();
      await this.run(`UPDATE spm_task_workflow_cases SET status = 'withdrawn', stage = NULL, decided_at = :now, updated_at = :now, version = version + 1 WHERE id = :id`, { now: stamp, id: caseRow.id }, transaction);
      await this.run(`UPDATE spm_task_workflow_nodes SET status = 'cancelled', updated_at = :now WHERE case_id = :caseId AND status = 'pending'`, { now: stamp, caseId: caseRow.id }, transaction);
      await this.event(caseRow.id, null, actor.id, 'withdrawn', transaction);
      const pending = await this.select(`SELECT DISTINCT assignee_id FROM spm_task_workflow_nodes WHERE case_id = :caseId AND status IN ('pending', 'cancelled')`, { caseId: caseRow.id }, transaction);
      for (const row of pending) await this.queue(`task:${caseRow.id}:withdrawn:${row.assignee_id}`, row.assignee_id, '任务申请已撤回', `${actor.name} 已撤回「${text(task.task_name)}」的申请，无需继续审批。`, this.linkForTask(task, project), transaction);
      return { caseId: Number(caseRow.id), status: 'withdrawn' };
    });
    await this.deliver();
    return result;
  }
  async taskTransfer(ctx: Context, input: Values, recover = false) {
    const actor = await this.employee(ctx);
    const reason = reasonOf(input);
    const target = numberId(input.toUserId, 'assignee');
    if (recover && (!this.isManager(actor.profile) || input.nodeId == null)) throw new TeamError('Only a manager or PMO can recover a specific slot', 403);
    const result = await this.tx(async (transaction) => {
      const { caseRow, node } = await this.taskNode(input.caseId, input.nodeId, actor.id, transaction, recover);
      const { task, project } = await this.taskContext(caseRow.task_id, transaction);
      const current = Number(node.assignee_id);
      const valid = await this.taskApproverEligible(caseRow, node, task, project, current, transaction);
      if (recover && (valid || !this.isManager((await this.employee(ctx, transaction)).profile))) throw new TeamError('Only invalid pending slots may be recovered', 409);
      if (!recover && !valid) throw new TeamError('Current approver is no longer eligible', 403);
      if (target === current || !(await this.taskApproverEligible(caseRow, node, task, project, target, transaction))) throw new TeamError('Recipient does not qualify', 403);
      const duplicate = await this.select(`SELECT id FROM spm_task_workflow_nodes WHERE case_id = :caseId AND assignee_id = :target AND status IN ('pending', 'approved') LIMIT 1`, { caseId: caseRow.id, target }, transaction);
      if (duplicate[0]) throw new TeamError('This person already holds or has completed a slot in this request', 409);
      const stamp = now();
      await this.run(`UPDATE spm_task_workflow_nodes SET assignee_id = :target, updated_at = :now WHERE id = :id AND assignee_id = :actor AND status = 'pending'`, { target, now: stamp, id: node.id, actor: current }, transaction);
      await this.run(`UPDATE spm_task_workflow_cases SET version = version + 1, updated_at = :now WHERE id = :id`, { now: stamp, id: caseRow.id }, transaction);
      await this.event(caseRow.id, node.id, actor.id, recover ? 'recovered' : 'transferred', transaction, reason, target, { from: current, to: target, stage: node.stage });
      await this.queue(`task:${caseRow.id}:transfer:${node.id}:${stamp.getTime()}:${target}`, target, '任务审批已转交给你', `${actor.name} 将「${text(task.task_name)}」的${node.stage === 'senior' ? '资深会签' : '项目负责人审批'}转交给你。原因：${reason}`, this.linkForTask(task, project), transaction);
      await this.queue(`task:${caseRow.id}:transfer:${node.id}:${stamp.getTime()}:applicant:${caseRow.applicant_id}`, caseRow.applicant_id, '任务审批已转交', `${actor.name} 已将该申请的当前签位转交给 ${target}。`, this.linkForTask(task, project), transaction);
      return { caseId: Number(caseRow.id), nodeId: Number(node.id), assigneeId: target };
    });
    await this.deliver();
    return result;
  }

  // ── Milestone flow: owner direct edit (existing PATCH + audit hook); everyone else requests owner approval ──
  async milestoneOptions(ctx: Context) { const actor = await this.employee(ctx);
    const rows = await this.select(
      `SELECT m.id, m.milestone_name, m.project_id, m.owner_id, m.task_id, p.project_name, u.nickname AS owner_name
         FROM spm_project_milestones m LEFT JOIN spm_projects p ON p.id = m.project_id LEFT JOIN users u ON u.id = m.owner_id ORDER BY m.id DESC LIMIT 500`,
    );
    const visible = []; for (const row of rows) if (await this.milestoneAllowed(actor.id, row)) visible.push(publicRow(row)); return visible;
  }
  private async milestoneContext(id: unknown, transaction?: Transaction) {
    const milestone = (await this.select(`SELECT * FROM spm_project_milestones WHERE id = :id LIMIT 1${transaction ? ' FOR UPDATE' : ''}`, { id: numberId(id, 'milestone') }, transaction))[0];
    if (!milestone) throw new TeamError('Milestone not found', 404);
    return rowOf(milestone);
  }
  private milestoneChanges(raw: Values, old: Row) {
    const changes: Values = {};
    for (const [rawKey, value] of Object.entries(raw)) {
      if (!(MILESTONE_COLUMNS as readonly string[]).includes(rawKey)) throw new TeamError('This field cannot be changed', 403);
      if (['project_id', 'task_id', 'progress_evidence', 'completion_evidence'].includes(rawKey)) throw new TeamError('This field cannot be requested through this route', 403);
      if (!different(old[rawKey], value)) continue;
      changes[rawKey] = value;
    }
    return changes;
  }
  async milestoneSubmit(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const reason = reasonOf(input);
    const raw = input.changes && typeof input.changes === 'object' && !Array.isArray(input.changes) ? input.changes as Values : {};
    const result = await this.tx(async (transaction) => {
      const milestone = await this.milestoneContext(input.milestoneId, transaction);
      if (!(await this.milestoneAllowed(actor.id, milestone, transaction))) throw new TeamError('Milestone access denied', 403);
      if (Number(milestone.owner_id) === actor.id) throw new TeamError('The milestone owner should save the change directly', 409);
      if (!(await this.activeEmployeeExists(milestone.owner_id, transaction))) throw new TeamError('The milestone has no active personnel owner to approve this request', 409);
      const active = await this.select(`SELECT id FROM spm_milestone_workflow_requests WHERE milestone_id = :id AND status = 'pending' LIMIT 1`, { id: milestone.id }, transaction);
      if (active[0]) throw new TeamError('This milestone already has a pending request', 409);
      const changes = this.milestoneChanges(raw, milestone);
      if (!Object.keys(changes).length) throw new TeamError('There are no actual changes to submit');
      validateWorkValues('milestone', milestone, changes);
      const stamp = now();
      const requestNo = this.caseNo('MS');
      await this.run(
        `INSERT INTO spm_milestone_workflow_requests
          (request_no, milestone_id, project_id, applicant_id, approver_id, reason, status, before_data, requested_data, created_at, updated_at)
         VALUES (:no, :milestoneId, :projectId, :applicant, :approver, :reason, 'pending', :before, :requested, :now, :now)`,
        { no: requestNo, milestoneId: milestone.id, projectId: milestone.project_id, applicant: actor.id, approver: milestone.owner_id, reason, before: json(milestone), requested: json(changes), now: stamp }, transaction,
      );
      const req = (await this.select(`SELECT id FROM spm_milestone_workflow_requests WHERE request_no = :no`, { no: requestNo }, transaction))[0];
      await this.milestoneEvent(milestone.id, req.id, actor.id, 'submitted', transaction, { comment: reason, before: milestone, after: changes });
      await this.queue(`milestone:${req.id}:submitted:${milestone.owner_id}`, milestone.owner_id, '里程碑修改待审批', `${actor.name} 申请修改里程碑「${text(milestone.milestone_name)}」，请审批。`, this.linkForMilestone(milestone), transaction);
      return { requestId: Number(req.id), requestNo };
    });
    await this.deliver();
    return result;
  }
  async milestoneDecision(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const decision = text(input.decision) as Decision;
    if (!['approve', 'reject'].includes(decision)) throw new TeamError('Invalid decision');
    const comment = text(input.comment).trim().slice(0, 2000);
    if (decision === 'reject' && !comment) throw new TeamError('Please provide a rejection reason');
    const result = await this.tx(async (transaction) => {
      const request = (await this.select(`SELECT * FROM spm_milestone_workflow_requests WHERE id = :id LIMIT 1 FOR UPDATE`, { id: numberId(input.requestId, 'request') }, transaction))[0];
      if (!request) throw new TeamError('Request not found', 404);
      if (request.status !== 'pending') throw new TeamError('This request has already been completed', 409);
      if (Number(request.approver_id) !== actor.id || Number(request.applicant_id) === actor.id) throw new TeamError('Only an independent current approver can act', 403);
      const milestone = await this.milestoneContext(request.milestone_id, transaction); if (!(await this.milestoneApproverEligible(request, milestone, actor.id, transaction))) throw new TeamError('Approver no longer qualifies', 403);
      const stamp = now();
      if (decision === 'approve') {
        const changes = parsed(request.requested_data) as Row; validateWorkValues('milestone', milestone, changes);
        const columns = Object.keys(changes);
        if (!columns.length) throw new TeamError('The request has no changes to apply', 409);
        for (const column of columns) if (!(MILESTONE_COLUMNS as readonly string[]).includes(column)) throw new TeamError('Unsupported milestone field', 400);
        const assignments = columns.map((column) => `${column} = :${column}`).join(', ');
        const repl: Values = { now: stamp, updated_by_id: actor.id, id: milestone.id };
        columns.forEach((column) => { repl[column] = changes[column] === undefined ? null : changes[column]; });
        await this.run(`UPDATE spm_project_milestones SET ${assignments}, updated_at = :now, updated_by_id = :updated_by_id WHERE id = :id`, repl, transaction);
        const after = await this.milestoneContext(milestone.id, transaction);
        await this.run(`UPDATE spm_milestone_workflow_requests SET status = 'approved', decision_comment = :comment, decided_at = :now, updated_at = :now WHERE id = :id`, { comment: comment || null, now: stamp, id: request.id }, transaction);
        await this.milestoneEvent(milestone.id, request.id, actor.id, 'approved', transaction, { comment, before: milestone, after });
        await this.queue(`milestone:${request.id}:approved:applicant:${request.applicant_id}`, request.applicant_id, '里程碑修改已通过', `你对「${text(milestone.milestone_name)}」的修改申请已获 ${actor.name} 同意并生效。`, this.linkForMilestone(milestone), transaction);
        const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id`, { id: request.project_id }, transaction))[0];
        if (project) for (const recipient of await this.projectGroup(project, null, transaction)) {
          await this.queue(`milestone:${request.id}:approved:project:${recipient}`, recipient, '里程碑已修改', `${actor.name} 审批通过「${text(milestone.milestone_name)}」的修改，申请人为 ${text(request.applicant_id)}。`, this.linkForMilestone(milestone), transaction);
        }
      } else {
        await this.run(`UPDATE spm_milestone_workflow_requests SET status = 'rejected', decision_comment = :comment, decided_at = :now, updated_at = :now WHERE id = :id`, { comment, now: stamp, id: request.id }, transaction);
        await this.milestoneEvent(milestone.id, request.id, actor.id, 'rejected', transaction, { comment, before: milestone, after: parsed(request.requested_data) });
        await this.queue(`milestone:${request.id}:rejected:${request.applicant_id}`, request.applicant_id, '里程碑修改已驳回', `${actor.name} 驳回了「${text(milestone.milestone_name)}」的修改申请：${comment}`, this.linkForMilestone(milestone), transaction);
      }
      return { requestId: Number(request.id), status: decision === 'approve' ? 'approved' : 'rejected' };
    });
    await this.deliver();
    return result;
  }
  async milestoneWithdraw(ctx: Context, input: Values) {
    const actor = await this.employee(ctx);
    const result = await this.tx(async (transaction) => {
      const request = (await this.select(`SELECT * FROM spm_milestone_workflow_requests WHERE id = :id LIMIT 1 FOR UPDATE`, { id: numberId(input.requestId, 'request') }, transaction))[0];
      if (!request) throw new TeamError('Request not found', 404);
      if (Number(request.applicant_id) !== actor.id) throw new TeamError('Only the applicant may withdraw this request', 403);
      if (request.status !== 'pending') throw new TeamError('Only a pending request may be withdrawn', 409);
      await this.run(`UPDATE spm_milestone_workflow_requests SET status = 'withdrawn', decided_at = :now, updated_at = :now WHERE id = :id`, { now: now(), id: request.id }, transaction);
      await this.milestoneEvent(request.milestone_id, request.id, actor.id, 'withdrawn', transaction);
      await this.queue(`milestone:${request.id}:withdrawn:${request.approver_id}`, request.approver_id, '里程碑修改已撤回', `${actor.name} 已撤回该修改申请，无需继续审批。`, '', transaction);
      return { requestId: Number(request.id), status: 'withdrawn' };
    });
    await this.deliver();
    return result;
  }
  async milestoneTransfer(ctx: Context, input: Values, recover = false) {
    const actor = await this.employee(ctx);
    const reason = reasonOf(input);
    const target = numberId(input.toUserId, 'assignee');
    if (recover && !this.isManager(actor.profile)) throw new TeamError('Only a manager or PMO can recover a slot', 403);
    const result = await this.tx(async (transaction) => {
      const request = (await this.select(`SELECT * FROM spm_milestone_workflow_requests WHERE id = :id LIMIT 1 FOR UPDATE`, { id: numberId(input.requestId, 'request') }, transaction))[0];
      if (!request) throw new TeamError('Request not found', 404);
      if (request.status !== 'pending') throw new TeamError('This request has already been completed', 409);
      const milestone = await this.milestoneContext(request.milestone_id, transaction);
      const current = Number(request.approver_id);
      const valid = await this.milestoneApproverEligible(request, milestone, current, transaction);
      if (recover && (valid || !this.isManager((await this.employee(ctx, transaction)).profile))) throw new TeamError('Only invalid pending slots may be recovered', 409);
      if (!recover && (current !== actor.id || !valid)) throw new TeamError('Only the eligible current approver may transfer', 403);
      if (target === current || !(await this.milestoneApproverEligible(request, milestone, target, transaction))) throw new TeamError('Recipient does not qualify', 403);
      await this.run(`UPDATE spm_milestone_workflow_requests SET approver_id = :target, updated_at = :now WHERE id = :id`, { target, now: now(), id: request.id }, transaction);
      await this.milestoneEvent(request.milestone_id, request.id, actor.id, recover ? 'recovered' : 'transferred', transaction, { target, comment: reason, metadata: { from: current, to: target } });
      await this.queue(`milestone:${request.id}:transfer:${Date.now()}:${target}`, target, '里程碑审批已转交给你', `${actor.name} 将里程碑修改申请转交给你。原因：${reason}`, '', transaction);
      await this.queue(`milestone:${request.id}:transfer:${Date.now()}:applicant:${request.applicant_id}`, request.applicant_id, '里程碑审批已转交', `${actor.name} 已将该申请转交给 ${target}，后续由其审批。`, '', transaction);
      return { requestId: Number(request.id), approverId: target };
    });
    await this.deliver();
    return result;
  }
  async milestoneList(ctx: Context) {
    const actor = await this.employee(ctx);
    const rows = await this.select(`SELECT * FROM spm_milestone_workflow_requests ORDER BY id DESC`); const accounts = await this.accounts();
    const visible: Values[] = [];
    for (const item of rows) {
      const events = (await this.select(`SELECT * FROM spm_milestone_workflow_events WHERE request_id = :id ORDER BY id`, { id: item.id })).map(publicRow);
      const milestone = (await this.select(`SELECT * FROM spm_project_milestones WHERE id = :id`, { id: item.milestone_id }))[0];
      const project = (await this.select(`SELECT * FROM spm_projects WHERE id = :id`, { id: item.project_id }))[0];
      if (Number(item.applicant_id)!==actor.id && Number(item.approver_id)!==actor.id && (!milestone || !(await this.milestoneAllowed(actor.id, milestone)))) continue;
      const pending = item.status === 'pending';
      const valid = Boolean(pending && milestone && await this.milestoneApproverEligible(item, milestone, Number(item.approver_id)));
      const todo = valid && Number(item.approver_id) === actor.id;
      const canRecover = pending && !valid && this.isManager(actor.profile);
      const eligibleTransferIds = (todo || canRecover) && milestone ? await this.milestoneCandidates(item, milestone, accounts) : [];
      visible.push({ ...publicRow(item), needsRecovery: pending && !valid, canRecover, eligibleTransferIds, milestoneName: milestone?.milestone_name, currentOwnerId: milestone?.owner_id, projectName: project?.project_name, events, todo });
    }
    return { rows: visible, userId: actor.id };
  }
  /** Called after a successful owner direct PATCH; owner edits never become fake approvals. */
  async auditOwnerDirect(input: { actorId: number; before: Row; after: Row }) {
    const changed: Values = {};
    for (const key of MILESTONE_COLUMNS) if (different(input.before[key], input.after[key])) changed[key] = input.after[key];
    if (!Object.keys(changed).length) return;
    await this.tx(async (transaction) => {
      await this.milestoneEvent(input.after.id, null, input.actorId, 'owner_direct_edit', transaction, { before: input.before, after: input.after, metadata: { changed } });
    });
  }
  async handle(ctx: Context, action: string) {
    const input = ((ctx.action.params as { values?: Values }).values || {}) as Values;
    try {
      let body: unknown;
      if (action === 'context') {
        const actor = await this.actor(ctx);
        body = { userId: actor.id, name: actor.name, adminRole: actor.profile?.admin_role || null, staffActive: Boolean(actor.profile) };
      } else if (action === 'accounts') {
        await this.employee(ctx);
        body = { accounts: await this.accounts() };
      } else if (action === 'projectCreate') body = await this.projectCreate(ctx, input);
      else if (action === 'taskSubmit') body = await this.taskSubmit(ctx, input);
      else if (action === 'taskList') body = await this.taskList(ctx);
      else if (action === 'taskDecision') body = await this.taskDecision(ctx, input);
      else if (action === 'taskTransfer') body = await this.taskTransfer(ctx, input);
      else if (action === 'taskRecover') body = await this.taskTransfer(ctx, input, true);
      else if (action === 'taskWithdraw') body = await this.taskWithdraw(ctx, input);
      else if (action === 'milestoneOptions') body = await this.milestoneOptions(ctx);
      else if (action === 'milestoneSubmit') body = await this.milestoneSubmit(ctx, input);
      else if (action === 'milestoneDecision') body = await this.milestoneDecision(ctx, input);
      else if (action === 'milestoneTransfer') body = await this.milestoneTransfer(ctx, input);
      else if (action === 'milestoneRecover') body = await this.milestoneTransfer(ctx, input, true);
      else if (action === 'milestoneWithdraw') body = await this.milestoneWithdraw(ctx, input);
      else if (action === 'milestoneList') body = await this.milestoneList(ctx);
      else throw new TeamError('This operation is not available', 404);
      ctx.withoutDataWrapping = true;
      ctx.body = body;
    } catch (error) {
      if (error instanceof TeamError) ctx.throw(error.status, error.code);
      throw error;
    }
  }
}

function oldCompleted(row: Row) { return row.task_status === 'completed'; }







