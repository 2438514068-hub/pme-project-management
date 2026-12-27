import type { Plugin } from '@nocobase/server';
import type { Context } from '@nocobase/actions';
import type { Filter, Model } from '@nocobase/database';
import {
  EVIDENCE_FIELDS,
  EVIDENCE_FILES,
  evidenceReady,
  TeamError,
  MILESTONE_COLUMNS,
  PROJECT_COLUMNS,
  TASK_COLUMNS,
  assertColumns,
  idOf,
  milestoneRelationsReady,
  validateProjectValues,
  validateProjectCompletion,
  validateWorkValues,
  valuesOf,
} from './policy';
import type { Values } from './policy';
import { canAccessTask, canManageProject, isTaskOwner } from './owner-access';
import type { StaffAccess } from './owner-access';

type Permissions = {
  admin(ctx: Context): boolean;
  manage(ctx: Context, project: Values): boolean | Promise<boolean>;
  scope(ctx: Context): StaffAccess;
};
export const SYSTEM_FIELDS: Record<string, string[]> = {
  spm_kpis: [
    'title',
    'year',
    'departmentLevel',
    'departmentId',
    'ownerId',
    'parentKpiId',
    'weight',
    'metric_definition',
    'target_value',
    'expected_delivery',
    'actual_value',
    'achievement',
    'agreement_note',
    'report_date',
    'active',
  ],
  spm_project_kpis: [
    'project_id',
    'kpiId',
    'target_value',
    'actual_value',
    'achievement',
    'weight',
    'agreement_note',
    'report_date',
  ],
  spm_project_stages: [
    'project_id',
    'title',
    'ownerId',
    'order_no',
    'start_date',
    'due_date',
    'status',
    'progress',
    'description',
  ],
  spm_work_packages: [
    'project_id',
    'stageId',
    'title',
    'ownerId',
    'order_no',
    'start_date',
    'due_date',
    'status',
    'progress',
    'expected_delivery',
    'acceptance_criteria',
    'description',
  ],
  spm_deliverables: [
    'project_id',
    'workPackageId',
    'title',
    'description',
    'external_url',
    'submitted_date',
    'status',
    'doc_category',
    'version',
  ],
  spm_project_risks: [
    'project_id',
    'stageId',
    'workPackageId',
    'deliverableId',
    'ownerId',
    'title',
    'description',
    'severity',
    'strategy',
    'due_date',
    'status',
    'review_status',
    'review_note',
  ],
};
export const KPI_REPORT_FIELDS = ['actual_value', 'achievement', 'agreement_note', 'report_date'];
const RESOURCES = new Set([
  ...Object.keys(SYSTEM_FIELDS),
  'spm_kpi_updates',
  'spm_change_logs',
  'spm_deliverable_files',
]);
const MUTATIONS = new Set([
  'create',
  'update',
  'destroy',
  'add',
  'set',
  'remove',
  'toggle',
  'firstOrCreate',
  'updateOrCreate',
  'move',
]);
const EVIDENCE_CREATE_COLUMNS = [
  'title',
  'filename',
  'extname',
  'size',
  'mimetype',
  'path',
  'url',
  'preview',
  'meta',
  'storageId',
];
const EVIDENCE_THROUGH_TABLES = [
  'spm_task_progress_evidence',
  'spm_task_completion_evidence',
  'spm_milestone_progress_evidence',
  'spm_milestone_completion_evidence',
  'spm_project_completion_evidence',
];
const CRITICAL_TASK = new Set([
  'task_name',
  'task_owner_id',
  'deputy_owner_id',
  'start_date',
  'due_date',
  'description_text',
  'workPackageId',
  'predecessorId',
]);
const plain = (model: Model): Values => model.toJSON() as Values;
const text = (v: unknown) => (v == null ? '' : String(v));
const same = (a: unknown, b: unknown) => text(a) === text(b);
const pick = (value: Values, fields: string[]) =>
  Object.fromEntries(fields.filter((key) => value[key] !== undefined).map((key) => [key, value[key]]));

export class ProjectSystemService {
  constructor(
    private plugin: Plugin,
    private permissions: Permissions,
  ) {}
  private get db() {
    return this.plugin.db;
  }
  private get app() {
    return this.plugin.app;
  }
  private fail(code: string, status = 400): never {
    throw new TeamError(code, status);
  }
  private async record(resource: string, key: unknown): Promise<Values> {
    const record = await this.db.getRepository(resource).findOne({ filterByTk: idOf(key) });
    if (!record) this.fail('Record not found', 404);
    return plain(record);
  }
  async load() {
    const fm = this.app.pm.get('file-manager') as Plugin & {
      registerFileAccessAuthorizer?: (a: {
        name: string;
        authorize(ctx: Context, p: { collectionName: string; id: string }): Promise<boolean>;
      }) => void;
    };
    fm?.registerFileAccessAuthorizer?.({
      name: 'sampleProjectDeliverables',
      authorize: async (ctx, params) => {
        if (params.collectionName !== 'spm_deliverable_files') return false;
        if (!ctx.state.currentUser) ctx.throw(401);
        const file = await this.record('spm_deliverable_files', params.id);
        if (await this.canReadDeliverableFile(ctx, file)) return true;
        return this.fail('File access denied', 403);
      },
    });
    fm?.registerFileAccessAuthorizer?.({
      name: 'sampleProjectEvidence',
      authorize: async (ctx, params) => {
        if (params.collectionName !== EVIDENCE_FILES) return false;
        if (!ctx.state.currentUser) ctx.throw(401);
        const file = await this.record(EVIDENCE_FILES, params.id);
        if (await this.canReadEvidence(ctx, file)) return true;
        return this.fail('File access denied', 403);
      },
    });
    this.app.resourceManager.use(
      async (ctx, next) => {
        try {
          await this.guard(ctx as Context, next);
        } catch (error) {
          if (error instanceof TeamError)
            ctx.throw(error.status, ctx.t(error.code, { ns: '@nocobase/plugin-sample-teams' }));
          throw error;
        }
      },
      { tag: 'sampleProjectSystem', after: 'sampleStaffAccess', before: 'dataSource' },
    );
  }
  private async project(ctx: Context, key: unknown) {
    const p = await this.record('spm_projects', key);
    if (!this.permissions.admin(ctx) && !(await this.permissions.manage(ctx, p)))
      this.fail('You must be a project member to manage this project', 403);
    return p;
  }
  private validate(v: Values, allowEvidence = false) {
    for (const [key, value] of Object.entries(v)) {
      if (allowEvidence && EVIDENCE_FIELDS.includes(key)) continue;
      if (value !== null && value !== undefined && !['string', 'number', 'boolean'].includes(typeof value))
        this.fail('This field cannot be changed');
      if (typeof value === 'string' && value.length > (key === 'title' ? 200 : 20000)) this.fail('Input is too long');
      if (typeof value === 'number' && !Number.isFinite(value)) this.fail('Invalid progress value');
    }
    for (const key of ['achievement', 'weight', 'progress', 'task_progress']) {
      if (
        v[key] != null &&
        (!Number.isFinite(Number(v[key])) ||
          Number(v[key]) < 0 ||
          Number(v[key]) > (key === 'achievement' ? 10000 : 100))
      )
        this.fail('Invalid progress value');
    }
    if (v.start_date && v.due_date && text(v.start_date) > text(v.due_date))
      this.fail('The end date must not precede the start date');
    if (v.external_url) {
      try {
        if (!['http:', 'https:'].includes(new URL(text(v.external_url)).protocol)) this.fail('Invalid delivery URL');
      } catch {
        this.fail('Invalid delivery URL');
      }
    }
  }
  private validateProject(v: Values) {
    validateProjectValues(v);
  }
  private evidenceIds(model: Model) {
    const ids: string[] = [];
    for (const field of EVIDENCE_FIELDS) {
      const files = model.get(field) as Model[] | null | undefined;
      for (const file of files || []) {
        try {
          ids.push(idOf(file.get('id')));
        } catch {
          // Ignore malformed legacy evidence rows; the relation guard also rejects them on write.
        }
      }
    }
    return ids;
  }
  private async evidenceSources(table: string, fileId: string): Promise<string[]> {
    try {
      const [rows] = (await this.db.sequelize.query(`SELECT source_id FROM ${table} WHERE attachment_id = :fileId`, {
        replacements: { fileId },
      })) as unknown as [Array<{ source_id: string | number }>, unknown];
      return rows.map((row) => idOf(row.source_id));
    } catch {
      // Evidence tables may not exist before the first successful model sync.
      return [];
    }
  }
  private async canReadEvidence(ctx: Context, file: Values): Promise<boolean> {
    if (this.permissions.admin(ctx)) return true;
    const access = this.permissions.scope(ctx);
    const uid = idOf(ctx.state.currentUser.id);
    if (same(file.createdById, uid)) return true;
    const taskIds = [
      ...(await this.evidenceSources(EVIDENCE_THROUGH_TABLES[0], idOf(file.id))),
      ...(await this.evidenceSources(EVIDENCE_THROUGH_TABLES[1], idOf(file.id))),
    ];
    const milestoneIds = [
      ...(await this.evidenceSources(EVIDENCE_THROUGH_TABLES[2], idOf(file.id))),
      ...(await this.evidenceSources(EVIDENCE_THROUGH_TABLES[3], idOf(file.id))),
    ];
    const tasks: Model[] = taskIds.length
      ? await this.db.getRepository('spm_project_tasks').find({
          filter: { id: { $in: [...new Set(taskIds)] } },
          fields: ['id', 'project_id'],
          limit: 10000,
        })
      : [];
    if (tasks.some((task) => canAccessTask(access, plain(task)))) return true;
    const projectIds = await this.evidenceSources(EVIDENCE_THROUGH_TABLES[4], idOf(file.id));
    if (projectIds.some((projectId) => access.fullProjectIds.includes(projectId))) return true;
    if (!milestoneIds.length) return false;
    const milestones: Model[] = await this.db.getRepository('spm_project_milestones').find({
      filter: { id: { $in: [...new Set(milestoneIds)] } },
      fields: ['id', 'project_id', 'task_id'],
      limit: 10000,
    });
    return milestones.some((model) => {
      const milestone = plain(model);
      return (
        (Boolean(milestone.project_id) && access.fullProjectIds.includes(text(milestone.project_id))) ||
        (Boolean(milestone.task_id) && access.taskIds.includes(text(milestone.task_id)))
      );
    });
  }
  private async canReadDeliverableFile(ctx: Context, file: Values): Promise<boolean> {
    if (this.permissions.admin(ctx)) return true;
    if (!file.deliverableId) return same(file.createdById, ctx.state.currentUser.id);
    const delivery = await this.record('spm_deliverables', file.deliverableId);
    const project = await this.record('spm_projects', delivery.project_id);
    return canManageProject(this.permissions.scope(ctx), project);
  }
  private async assertEvidenceInScope(ctx: Context, values: Values) {
    for (const field of EVIDENCE_FIELDS) {
      if (!(field in values)) continue;
      for (const ref of values[field] as unknown[]) {
        const file = await this.record(EVIDENCE_FILES, idOf((ref as Values).id));
        if (!(await this.canReadEvidence(ctx, file))) this.fail('You do not have access to this evidence', 403);
      }
    }
  }
  private async projectEvidenceIds(id: unknown): Promise<string[]> {
    try {
      const [rows] = (await this.db.sequelize.query(
        `SELECT e.attachment_id FROM spm_project_completion_evidence e
         JOIN spm_work_evidence_files f ON f.id = e.attachment_id WHERE e.source_id = :id`,
        { replacements: { id: idOf(id) } },
      )) as unknown as [Array<{ attachment_id: string | number }>, unknown];
      return rows.map((row) => idOf(row.attachment_id));
    } catch {
      return [];
    }
  }
  private async assertProjectCompletion(values: Values, old: Values) {
    const status = 'project_status' in values ? values.project_status : old.project_status;
    if (status !== 'completed') return;
    const actualEnd = 'actual_end_date' in values ? values.actual_end_date : old.actual_end_date;
    const evidenceIds =
      'completion_evidence' in values
        ? (values.completion_evidence as Values[]).map((ref) => idOf(ref.id))
        : old.id
          ? await this.projectEvidenceIds(old.id)
          : [];
    validateProjectCompletion({
      project_status: status,
      actual_end_date: actualEnd,
      completion_evidence: evidenceIds.map((id) => ({ id })),
    });
  }
  private async guard(ctx: Context, next: () => Promise<void>) {
    const { resourceName } = ctx.action;
    const resource = ctx.permission?.resourceName || resourceName;
    const direct = new Set(['spm_projects', 'spm_project_tasks', 'spm_project_milestones', 'spm_project_members', 'spm_task_comments']);
    if (resource !== EVIDENCE_FILES && !RESOURCES.has(resource) && !direct.has(resource)) return next();
    if (!ctx.state.currentUser) ctx.throw(401);
    const action = ctx.action.actionName;
    const uid = idOf(ctx.state.currentUser.id);
    const access = this.permissions.scope(ctx);
    if (!access.profile?.active || !access.profile.userId) this.fail('An active personnel record is required', 403);
    if (resource === EVIDENCE_FILES && action === 'create' && !ctx.request.is('multipart')) this.fail('Upload an actual evidence file');
    if (resource === 'spm_projects' && action === 'create') this.fail('Projects must be initiated through the project workflow', 409);
    if (resource === 'spm_project_tasks') {
      if (ctx.action.resourceName.includes('.')) this.fail('Direct association writes are not allowed', 403);
      if (MUTATIONS.has(action)) {
        this.fail(action === 'create' ? 'Tasks must be dispatched through Dispatch Management' : 'Task changes require the task workflow', 409);
      }
    }
    if (resource === 'spm_projects' && action === 'update') {
      const incoming = ((ctx.action.params as { values?: Values }).values || {}) as Values;
      if ('project_owner_id' in incoming) {
        const current = await this.record('spm_projects', (ctx.action.params as { filterByTk?: unknown }).filterByTk);
        if (!same(incoming.project_owner_id, current.project_owner_id)) {
          this.fail('Project assignment must be changed in Dispatch Management', 409);
        }
      }
    }
    if (resource === 'spm_project_milestones') {
      if (ctx.action.resourceName.includes('.')) this.fail('Direct association writes are not allowed', 403);
      if (action === 'update') {
        const before = await this.record('spm_project_milestones', (ctx.action.params as { filterByTk?: unknown }).filterByTk);
        if (!same(before.owner_id, uid)) this.fail('Only the milestone owner may edit directly; other users must submit an approval request', 409);
      }
    }
    
    if (this.permissions.admin(ctx) && !(resource === 'spm_project_tasks' && action === 'create')) {
      if (resource === 'spm_projects' && action === 'update') {
        const values = valuesOf((ctx.action.params as { values?: Values }).values);
        assertColumns(values, PROJECT_COLUMNS);
        this.validate(values, true);
        this.validateProject(values);
        await this.assertEvidenceInScope(ctx, values);
        const old = await this.record('spm_projects', (ctx.action.params as { filterByTk?: unknown }).filterByTk);
        await this.assertProjectCompletion(values, old);
        ctx.action.params.values = values;
      }
      return next();
    }
    return this.ownerGuard(ctx, next);
  }

  /** Project ownership replaces all department/group and dynamic-role authorization. */
  private async ownerGuard(ctx: Context, next: () => Promise<void>) {
    const { resourceName, actionName: action, params } = ctx.action;
    const resource = ctx.permission?.resourceName || resourceName;
    if (resource === EVIDENCE_FILES) return this.ownerEvidence(ctx, next);
    const direct = new Set(['spm_projects', 'spm_project_tasks', 'spm_project_milestones', 'spm_project_members', 'spm_task_comments']);
    if (!RESOURCES.has(resource) && !direct.has(resource)) return next();
    const access = this.permissions.scope(ctx);
    const { fullProjectIds: pids, taskIds: tids } = access;
    const uid = access.uid;
    const mapped: Record<string, string> = {
      spm_projects: 'id', spm_project_members: 'project_id', spm_project_comments: 'task.project_id',
      spm_project_stages: 'project_id', spm_work_packages: 'project_id', spm_deliverables: 'project_id',
      spm_project_risks: 'project_id', spm_project_kpis: 'project_id', spm_deliverable_files: 'deliverable.project_id',
    };
    if (resource === 'spm_deliverable_files' && action === 'getFile') {
      const file = await this.record(resource, params.filterByTk);
      if (await this.canReadDeliverableFile(ctx, file)) return next();
      this.fail('File access denied', 403);
    }
    if (!MUTATIONS.has(action)) {

      let filter: Filter;
      const readableProjectIds = [...new Set([...pids, ...access.taskProjectIds])];
      if (resource === 'spm_project_tasks') filter = { $or: [{ project_id: { $in: pids } }, { id: { $in: tids } }] };
      else if (resource === 'spm_projects') filter = { id: { $in: readableProjectIds } };
      else if (resource === 'spm_project_milestones') filter = { $or: [{ project_id: { $in: pids } }, { task_id: { $in: tids } }, { owner_id: uid }] };
      else if (resource === 'spm_task_comments') filter = { $or: [{ 'task.project_id': { $in: pids } }, { task_id: { $in: tids } }] };
      else if (mapped[resource]) filter = { [mapped[resource]]: { $in: pids } };
      else if (resource === 'spm_kpis') filter = { $or: [{ ownerId: uid }, { 'project_links.project.id': { $in: pids } }] };
      else if (resource === 'spm_kpi_updates') filter = { $or: [{ 'project_link.project.id': { $in: pids } }, { 'kpi.ownerId': uid }] };
      else filter = { $or: [{ 'project.id': { $in: pids } }, { 'kpi.ownerId': uid }] };
      params.filter = { $and: [params.filter || {}, filter] };
      if (action === 'query') params.values = { ...(params.values || {}), filter: { $and: [params.values?.filter || {}, filter] } };
      return next();
    }
    if (['spm_kpi_updates', 'spm_change_logs'].includes(resource)) this.fail('History records are read only', 403);
    if (resourceName.includes('.')) this.fail('Direct association writes are not allowed', 403);
    if (!['create', 'update', 'destroy'].includes(action)) this.fail('This operation is not available', 403);
    if (resource === 'spm_deliverable_files') {
      if (action === 'create' && params.deliverableId) {
        const delivery = await this.record('spm_deliverables', params.deliverableId);
        if (!pids.includes(text(delivery.project_id))) this.fail('You do not have access to this project', 403);
        return next();
      }
      this.fail('File records are managed by delivery upload', 403);
    }
    const v = valuesOf(params.values);
    const old = action !== 'create' ? await this.record(resource, params.filterByTk) : {};
    if (resource === 'spm_project_milestones') {
      if (action !== 'update' || !same(old.owner_id, uid)) this.fail('Only the milestone owner may edit directly', 403);
      assertColumns(v, MILESTONE_COLUMNS);
      await this.assertEvidenceInScope(ctx, v);
      this.validate(v, true);
      params.values = v;
      return next();
    }
    if (resource === 'spm_project_tasks') return this.taskGuard(ctx, next, action, v, old, access);
    if (resource === 'spm_task_comments') return this.commentGuard(ctx, next, action, v, old, access);
    if (resource === 'spm_projects') {
      if (action === 'create') this.fail('Only administrators can create projects', 403);
      const project = old;
      if (!(await this.permissions.manage(ctx, project))) this.fail('Only the project owner can manage this project', 403);
      assertColumns(v, PROJECT_COLUMNS);
      await this.assertEvidenceInScope(ctx, v);
      this.validate(v, true); this.validateProject(v);
      await this.assertProjectCompletion(v, project);
      params.values = v;
      return next();
    }
    if (resource === 'spm_kpis') {
      if (action === 'create' || !old.ownerId || !same(old.ownerId, uid)) this.fail('Only the KPI owner can report this KPI', 403);
      assertColumns(v, KPI_REPORT_FIELDS);
      this.validate(v);
      params.values = v;
      return next();
    }
    if (resource === 'spm_project_kpis') {
      const kpi = await this.record('spm_kpis', action === 'create' ? v.kpiId : old.kpiId);
      if (!same(kpi.ownerId, uid) || !pids.includes(text(action === 'create' ? v.project_id : old.project_id))) this.fail('Only the KPI owner can report this contribution', 403);
      assertColumns(v, KPI_REPORT_FIELDS);
      this.validate(v);
      params.values = v;
      return next();
    }
    const child = action === 'create' && resource === 'spm_project_members' ? v : old;
    const projectId = child.project_id;
    const project = projectId ? await this.record('spm_projects', projectId) : undefined;
    if (!project || !pids.includes(text(project.id))) this.fail('You do not have access to this project', 403);
    const manager = await this.permissions.manage(ctx, project);
    if (resource === 'spm_projects' || resource === 'spm_project_members') {
      if (!manager) this.fail('Only the project owner can manage collaboration and membership', 403);
      if (resource === 'spm_project_members') assertColumns(v, ['project_id', 'employee_id', 'project_role', 'join_date', 'leave_date', 'remark']);
    }
    if (resource === 'spm_project_milestones') {
      return this.fail('Milestones are managed by the milestone workflow', 409);
    } else {
      if (!SYSTEM_FIELDS[resource]) return next();
      if (!manager && resource === 'spm_project_risks') this.fail('Only the project owner can manage project risks', 403);
      if (['spm_project_stages', 'spm_work_packages', 'spm_deliverables', 'spm_project_risks'].includes(resource) && action !== 'destroy' && !text(v.title ?? old.title).trim()) this.fail('A title is required');
      assertColumns(v, SYSTEM_FIELDS[resource]);
      this.validate(v);
    }
    params.values = v;
    return next();
  }
  private async taskGuard(
    ctx: Context,
    next: () => Promise<void>,
    action: string,
    v: Values,
    old: Values,
    access: StaffAccess,
  ) {
    const fullAccess =
      access.admin || access.fullProjectIds.includes(text(action === 'create' ? v.project_id : old.project_id));
    if (action === 'create') {
      if (!fullAccess) this.fail('Only the project owner can arrange tasks', 403);
      assertColumns(v, TASK_COLUMNS);
      if (v.task_status === 'completed' || v.completed_date != null) {
        this.fail('A new task cannot be created as completed; submit a task workflow instead', 409);
      }
      validateWorkValues('task', {}, v);
      await this.assertEvidenceInScope(ctx, v);
      this.validate(v, true);
      ctx.action.params.values = v;
      return next();
    }
    if (action === 'destroy') {
      if (!fullAccess) this.fail('Only the project owner can delete tasks', 403);
      return next();
    }
    if (fullAccess) {
      if ('project_id' in v && !same(v.project_id, old.project_id)) this.fail('Tasks cannot be moved between projects', 403);
      assertColumns(v, TASK_COLUMNS);
    } else {
      if (!canAccessTask(access, old) || !isTaskOwner(old, access.uid)) this.fail('Only the task owner, executive owner or deputy can update this task', 403);
      assertColumns(v, ['task_status', 'description_text', 'sample_blocker', 'task_progress', 'actual_start_date', 'completed_date', 'progress_evidence', 'completion_evidence']);
    }
    validateWorkValues('task', old, v);
    await this.assertEvidenceInScope(ctx, v);
    this.validate(v, true);
    ctx.action.params.values = v;
    return next();
  }
  private async commentGuard(
    ctx: Context,
    next: () => Promise<void>,
    action: string,
    v: Values,
    old: Values,
    access: StaffAccess,
  ) {
    const params = ctx.action.params;
    const taskId = idOf(action === 'create' ? v.task_id : old.task_id);
    const task = await this.record('spm_project_tasks', taskId);
    if (!canAccessTask(access, task)) this.fail('You do not have access to this task', 403);
    const manager = access.admin || access.fullProjectIds.includes(text(task.project_id));
    if (action === 'create') {
      assertColumns(v, ['task_id', 'content']);
      this.validate(v);
      params.values = v;
      return next();
    }
    if (action === 'update') {
      if (!same(old.createdById, access.uid)) this.fail('Only the author can edit this comment', 403);
      if ('task_id' in v && !same(v.task_id, old.task_id)) this.fail('This field cannot be changed', 403);
      assertColumns(v, ['task_id', 'content']);
      this.validate(v);
      params.values = v;
      return next();
    }
    if (action === 'destroy') {
      if (!manager && !same(old.createdById, access.uid)) this.fail('Only the author or project owner can delete this comment', 403);
      return next();
    }
    this.fail('This operation is not available', 403);
  }
  private async ownerEvidence(ctx: Context, next: () => Promise<void>) {
    const { actionName: action, params } = ctx.action;
    const uid = idOf(ctx.state.currentUser.id);
    const access = this.permissions.scope(ctx);
    const { fullProjectIds: pids, taskIds: tids } = access;
    const tasks: Model[] = await this.db.getRepository('spm_project_tasks').find({
      filter: { $or: [{ project_id: { $in: pids } }, { id: { $in: tids } }] },
      appends: [...EVIDENCE_FIELDS],
      fields: ['id', 'project_id', 'task_owner_id', 'deputy_owner_id'],
      limit: 10000,
    });
    const milestones: Model[] = await this.db.getRepository('spm_project_milestones').find({
      filter: { $or: [{ project_id: { $in: pids } }, { task_id: { $in: tids } }] },
      appends: [...EVIDENCE_FIELDS],
      limit: 10000,
    });
    const projects: Model[] = await this.db.getRepository('spm_projects').find({
      filter: { id: { $in: pids } },
      appends: ['completion_evidence'],
      fields: ['id'],
      limit: 10000,
    });
    const visible = [...new Set([...tasks, ...milestones, ...projects].flatMap((model) => this.evidenceIds(model)))];
    if (action === 'list' || action === 'query') {
      const scope: Filter = { $or: [{ createdById: uid }, { id: { $in: visible } }] };
      params.filter = { $and: [params.filter || {}, scope] };
      if (action === 'query') params.values = { ...(params.values || {}), filter: { $and: [params.values?.filter || {}, scope] } };
      return next();
    }
    if (action === 'create') {
      const upload = valuesOf(params.values);
      if (!ctx.request.is('multipart')) this.fail('Upload an actual evidence file');
      params.values = { ...upload, createdById: uid };
      return next();
    }
    if (action === 'get' || action === 'getFile') {
      const file = await this.record(EVIDENCE_FILES, params.filterByTk);
      if (same(file.createdById, uid) || visible.includes(idOf(file.id))) return next();
      this.fail('File access denied', 403);
    }
    this.fail('Evidence files can only be uploaded or removed by the project owner', 403);
  }
  private async notify(ctx: Context, audit: Model, project?: Values, kpi?: Values) {
    const projectPeople: string[] = [];
    if (project) {
      projectPeople.push(text(project.project_owner_id));
      const members: Model[] = await this.db.getRepository('spm_project_members').find({
        filter: { project_id: idOf(project.id), leave_date: { $empty: true } },
        fields: ['employee_id'],
        limit: 10000,
      });
      projectPeople.push(...members.map((member) => text(member.get('employee_id'))));
    }
    const recipients = [
      ...new Set([...projectPeople, text(kpi?.ownerId)].filter((id) => /^[1-9]\d*$/.test(id)).map(Number)),
    ];
    if (!recipients.length) {
      await this.db
        .getRepository('spm_change_logs')
        .update({ filterByTk: audit.get('id'), values: { notification_status: 'no_recipients' } });
      return;
    }
    try {
      const channel = await this.db
        .getRepository('notificationChannels')
        .findOne({ filter: { title: '鏍峰搧椤圭洰鍏抽敭鍙樻洿' } });
      if (!channel) throw new Error('Notification channel is unavailable');
      const manager = this.app.pm.get('notification-manager') as Plugin & {
        sendNow(options: {
          channelName: string;
          message: Values;
          triggerFrom: string;
          receivers: { type: 'userId'; value: number[] };
        }): Promise<unknown>;
      };
      const basePath =
        process.env.APP_PUBLIC_PATH?.replace(/\/$/, '') ||
        (ctx.request.path.includes('/api/') ? ctx.request.path.split('/api/')[0] : '');
      const result = await manager.sendNow({
        channelName: text(channel.get('name')),
        triggerFrom: 'sample-project-system',
        receivers: { type: 'userId', value: recipients },
        message: {
          title: ctx.t('Project plan changed', { ns: '@nocobase/plugin-sample-teams' }),
          content: `${text(project?.project_name || kpi?.title)}锛?{(audit.get('changed_fields') as string[]).join(
            '銆?,
          )}`,
          options: {
            url: project
              ? `${basePath}/x/sample-project-ai/projects/${project.id}?tab=changes`
              : `${basePath}/x/sample-project-ai/kpis/${kpi?.id}`,
          },
        },
      });
      const failed = result && typeof result === 'object' && 'status' in result && result.status === 'failure';
      if (failed) throw new Error('Notification delivery failed');
      await this.db
        .getRepository('spm_change_logs')
        .update({ filterByTk: audit.get('id'), values: { notification_status: 'sent' } });
    } catch (error) {
      await this.db.getRepository('spm_change_logs').update({
        filterByTk: audit.get('id'),
        values: {
          notification_status: 'failed',
          notification_reason: error instanceof Error ? error.message : 'Notification delivery failed',
        },
      });
    }
  }
}


