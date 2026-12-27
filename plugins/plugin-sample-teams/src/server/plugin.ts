import { StakeholdersService } from './stakeholders';
import { ProjectSystemService } from './project-system';
import { canManageProject, resolveStaffAccess } from './owner-access';
import type { StaffAccess } from './owner-access';
import { StaffPermissionsService } from './staff-permissions';
import { WorkflowFlowsService } from './workflow-flows';
import { DispatchFlowsService } from './dispatch-flows';
import { DisplayPreferencesService } from './display-preferences';
import { ListPreferencesService } from './list-preferences';
import { Plugin } from '@nocobase/server';
import type { Context } from '@nocobase/actions';
import { TeamError } from './policy';

export class PluginSampleTeamsServer extends Plugin {
  async load() {
    const displayPreferences = new DisplayPreferencesService(this.db);
    await displayPreferences.load();
    const preferenceActions = ['read', 'save', 'initialize'] as const;
    this.app.resourceManager.define({
      name: 'spm_display_preferences',
      only: [...preferenceActions],
      actions: Object.fromEntries(preferenceActions.map(action => [action, (ctx: unknown) => displayPreferences.handle(ctx as Context, action)])),
    });
    this.app.acl.allow('spm_display_preferences', [...preferenceActions], 'loggedIn');
    const lists = new ListPreferencesService(this.db, async (ctx, id) => {
      const access = this.scope(ctx);
      if (!access.admin && !access.fullProjectIds.includes(id) && !access.taskProjectIds.includes(id)) return false;
      return Boolean(await this.db.getRepository('spm_projects').findOne({ filterByTk: id, fields: ['id'] }));
    });
    await lists.load();
    this.app.resourceManager.define({
      name: 'spm_list_preferences', only: ['read', 'save'],
      actions: { read: (ctx: Context) => lists.handle(ctx, 'read'), save: (ctx: Context) => lists.handle(ctx, 'save') },
    });
    this.app.acl.allow('spm_list_preferences', ['read', 'save'], 'loggedIn');
    const stakeholders = new StakeholdersService(this.db, ctx => this.scope(ctx));
    await stakeholders.load();
    const stakeholderActions = ['access', 'list', 'save', 'remove'] as const;
    this.app.resourceManager.define({ name: 'spm_stakeholders', only: [...stakeholderActions], actions: Object.fromEntries(stakeholderActions.map(action => [action, (ctx: Context) => stakeholders.handle(ctx, action)])) });
    this.app.acl.allow('spm_stakeholders', [...stakeholderActions], 'loggedIn');
    const staff = new StaffPermissionsService(this.db);
    const staffActions = ['me', 'list', 'options', 'save', 'preview', 'import', 'history'];
    this.app.resourceManager.define({
      name: 'spm_staff_permissions',
      only: staffActions,
      actions: Object.fromEntries(
        staffActions.map((action) => [action, (ctx: unknown) => staff.handle(ctx as Context, action)]),
      ),
    });
    this.app.acl.allow('spm_staff_permissions', staffActions, 'loggedIn');
    this.app.resourceManager.use(
      async (ctx, next) => {
        const context = ctx as Context;
        if (context.state.currentUser) {
          (context.state as { staffAccess?: StaffAccess }).staffAccess = await resolveStaffAccess(
            this.db,
            context.state.currentUser.id,
            this.admin(context),
          );
        }
        return next();
      },
      { tag: 'sampleStaffAccess', after: 'sampleTeamGuard', before: 'sampleProjectSystem' },
    );
    await new ProjectSystemService(this, {
      admin: (ctx) => this.scope(ctx).admin,
      manage: (ctx, project) => canManageProject(this.scope(ctx), project),
      scope: (ctx) => this.scope(ctx),
    }).load();
    const workflows = new WorkflowFlowsService(this, this.db);
    const workflowActions = ['context', 'accounts', 'projectCreate', 'taskSubmit', 'taskList', 'taskDecision', 'taskTransfer', 'taskRecover', 'taskWithdraw', 'milestoneOptions', 'milestoneSubmit', 'milestoneDecision', 'milestoneTransfer', 'milestoneRecover', 'milestoneWithdraw', 'milestoneList'];
    this.app.resourceManager.define({
      name: 'spm_workflows',
      only: workflowActions,
      actions: Object.fromEntries(workflowActions.map((action) => [action, (ctx: unknown) => workflows.handle(ctx as Context, action)])),
    });
    this.app.acl.allow('spm_workflows', workflowActions, 'loggedIn');
    await workflows.load();
    const dispatches = new DispatchFlowsService(this, this.db);
    const dispatchActions = ['state', 'managerAssignProject', 'managerReassignProject', 'requestProject', 'decideProjectRequest', 'withdrawProjectRequest', 'dispatchTasks', 'revokeTaskDispatch'];
    this.app.resourceManager.define({
      name: 'spm_dispatch',
      only: dispatchActions,
      actions: Object.fromEntries(dispatchActions.map((action) => [action, (ctx: unknown) => dispatches.handle(ctx as Context, action)])),
    });
    this.app.acl.allow('spm_dispatch', dispatchActions, 'loggedIn');
    this.app.resourceManager.define({
      name: 'spm_workbench',
      only: ['state'],
      actions: {
        state: async (ctx: Context) => {
          const [dispatch, taskFlows, milestoneFlows] = await Promise.all([dispatches.state(ctx), workflows.taskList(ctx), workflows.milestoneList(ctx)]);
          ctx.withoutDataWrapping = true;
          ctx.body = { dispatch, taskFlows, milestoneFlows };
        },
      },
    });
    this.app.acl.allow('spm_workbench', ['state'], 'loggedIn');
    this.app.acl.allow('spm_work_evidence_files', ['list', 'get', 'create', 'getFile'], 'loggedIn');
    this.app.resourceManager.use((ctx, next) => this.guard(ctx as Context, next), {
      tag: 'sampleTeamGuard',
      after: 'acl',
      before: 'dataSource',
    });
  }

  private admin(ctx: Context) {
    const core = this.app.pm.get('department-workspace') as Plugin & { isSystemAdmin?: (ctx: Context) => boolean };
    return core?.isSystemAdmin ? core.isSystemAdmin(ctx) : Boolean(ctx.state.currentRoles?.includes('root'));
  }

  private scope(ctx: Context): StaffAccess {
    const access = (ctx.state as { staffAccess?: StaffAccess }).staffAccess;
    if (!access) throw new TeamError('Staff access was not resolved', 403);
    return access;
  }

  private async guard(ctx: Context, next: () => Promise<void>) {
    if (
      ctx.permission?.resourceName === 'spm_task_milestones' ||
      ctx.action.resourceName.split('.')[0] === 'spm_task_milestones'
    ) {
      throw new TeamError('This operation is not available', 403);
    }
    return next();
  }
}

export default PluginSampleTeamsServer;


