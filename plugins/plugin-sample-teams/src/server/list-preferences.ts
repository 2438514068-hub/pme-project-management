import { DataTypes, type Database } from '@nocobase/database';
import type { Context } from '@nocobase/actions';
import { QueryTypes } from 'sequelize';
import { TeamError, valuesOf } from './policy';

const table = 'spm_user_list_preferences';
const projectFields = {
  text: ['project_name', 'project_no', 'project_source', 'project_background', 'project_objective', 'project_benefit'],
  enum: ['project_status', 'priority_level', 'process_code', 'region_code'],
  relation: ['projectTypeId', 'project_owner_id'],
  number: ['project_progress', 'budget_amount'],
  date: ['start_date', 'planned_end_date', 'actual_start_date', 'actual_end_date'],
};
const taskFields = {
  text: ['task_name', 'description_text', 'task_benefit', 'sample_blocker'],
  enum: ['task_status', 'priority_level', 'process_code', 'region_code'],
  relation: ['task_owner_id', 'deputy_owner_id', 'milestones', 'workPackageId'],
  number: ['task_progress'], date: ['start_date', 'due_date', 'actual_start_date', 'completed_date'],
};
const operators: Record<keyof typeof taskFields, string[]> = {
  text: ['contains', 'eq', 'ne', 'startsWith', 'endsWith', 'null', 'nnull'],
  enum: ['eq', 'ne', 'in', 'nin', 'null', 'nnull'], relation: ['eq', 'ne', 'in', 'nin', 'null', 'nnull'],
  number: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'between', 'null', 'nnull'],
  date: ['eq', 'lt', 'lte', 'gt', 'gte', 'between', 'null', 'nnull'],
};
type Action = 'read' | 'save';
type ListPreference = { scope: string; filter: string | null; sort: string | null; group: string | null };

function definitions(scope: string) {
  if (scope === 'stakeholders') return { text: ['name','employeeNo','department','process','region','category','roles','tasks','milestones','duty','expectation','remark'], enum: [], relation: [], number: [], date: [] };
  return scope === 'projects' ? projectFields : scope === 'task-center' ? {
    ...taskFields, enum: [...taskFields.enum, 'project.process_code', 'project.region_code'], relation: [...taskFields.relation, 'project_id'],
  } : taskFields;
}

function parseJson(raw: unknown, limit: number) {
  if (typeof raw !== 'string' || !raw.length || raw.length > limit) throw new TeamError('Invalid personal list configuration');
  try { return JSON.parse(raw) as unknown; }
  catch { throw new TeamError('Invalid personal list configuration'); }
}

function validateFilter(raw: unknown, scope: string): string | null {
  if (raw === null) return null;
  const input = valuesOf(parseJson(raw, 20000));
  if (Object.keys(input).some(key => !['v', 'match', 'rules'].includes(key)) || (input.v !== 1 && input.v !== 2) || (input.match !== 'all' && input.match !== 'any') || !Array.isArray(input.rules) || !input.rules.length || input.rules.length > 20) throw new TeamError('Invalid filter configuration');
  const fields = definitions(scope);
  const rules = input.rules.map((candidate, index) => {
    const rule = valuesOf(candidate);
    const kind = (Object.keys(fields) as (keyof typeof fields)[]).find(key => fields[key].includes(String(rule.field)));
    if (!kind || typeof rule.field !== 'string' || typeof rule.operator !== 'string' || !operators[kind].includes(rule.operator) || Object.keys(rule).some(key => !['field', 'operator', 'value', 'join'].includes(key))) throw new TeamError('Invalid filter field or operator');
    if (['task_status', 'project_status'].includes(rule.field) && !['eq', 'ne', 'in', 'nin'].includes(rule.operator)) throw new TeamError('Invalid status operator');
    if (input.v === 2 && index > 0 && rule.join !== 'and' && rule.join !== 'or') throw new TeamError('Invalid filter connection');
    if (input.v === 1 && rule.join !== undefined || index === 0 && rule.join !== undefined) throw new TeamError('Invalid filter connection');
    const empty = rule.operator === 'null' || rule.operator === 'nnull';
    const multiple = ['in', 'nin', 'between'].includes(rule.operator);
    const values = multiple ? rule.value : [rule.value];
    if (empty ? rule.value !== undefined : !Array.isArray(values) || !values.length || values.length > 100 || (rule.operator === 'between' && values.length !== 2) || values.some(value => typeof value !== 'string' || !value.trim() || value.length > 200 || (kind === 'relation' && !/^[A-Za-z0-9_-]{1,80}$/.test(value)))) throw new TeamError('Invalid filter value');
    return { field: rule.field, operator: rule.operator, ...(empty ? {} : { value: rule.value }), ...(index > 0 && input.v === 2 ? { join: rule.join } : {}) };
  });
  return JSON.stringify({ v: input.v, match: input.match, rules });
}

function validateSort(raw: unknown, scope: string): string | null {
  if (raw === null) return null;
  const input = parseJson(raw, 5000);
  if (!Array.isArray(input) || !input.length || input.length > 12) throw new TeamError('Invalid sort configuration');
  const fields = definitions(scope);
  const allowed = new Set([...fields.text, ...fields.enum, ...fields.date, ...fields.number, 'createdAt', 'updatedAt', ...(scope === 'projects' ? ['$projectRemainingDays', 'project_type.name', 'project_owner.nickname'] : ['$taskRemainingDays', '$nodeRemainingDays', 'task_owner.nickname', 'deputy_owner.nickname', ...(scope === 'task-center' ? ['project.project_name'] : [])])]);
  const seen = new Set<string>();
  const rules = input.map(candidate => {
    const rule = valuesOf(candidate);
    if (typeof rule.field !== 'string' || !allowed.has(rule.field) || seen.has(rule.field) || (rule.order !== 'asc' && rule.order !== 'desc') || Object.keys(rule).some(key => !['field', 'order'].includes(key))) throw new TeamError('Invalid sort field or direction');
    seen.add(rule.field);
    return { field: rule.field, order: rule.order };
  });
  return JSON.stringify(rules);
}

function validateGroup(raw: unknown, scope: string): string | null {
  if (raw === null) return null;
  const input = parseJson(raw, 2000);
  if (!Array.isArray(input) || !input.length || input.length > 3) throw new TeamError('Invalid grouping configuration');
  const derived = scope === 'projects' ? ['$projectRemainingDays'] : ['$nodeDate', '$nodeRemainingDays', '$taskRemainingDays'];
  const allowed = new Set([...Object.values(definitions(scope)).flat(), ...derived, 'createdAt', 'updatedAt']);
  const seen = new Set<string>();
  const rules = input.map(candidate => {
    const rule = valuesOf(candidate);
    if (typeof rule.field !== 'string' || !allowed.has(rule.field) || seen.has(rule.field) || (rule.order !== 'asc' && rule.order !== 'desc') || Object.keys(rule).some(key => !['field', 'order'].includes(key))) throw new TeamError('Invalid grouping field or direction');
    seen.add(rule.field);
    return { field: rule.field, order: rule.order };
  });
  return JSON.stringify(rules);
}

export function listPreferenceInput(action: Action, raw: unknown) {
  const input = valuesOf(raw);
  const allowed = action === 'read' ? ['scope', 'expectedAccountId'] : ['scope', 'filter', 'sort', 'group', 'expectedAccountId'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw new TeamError('Invalid personal preference parameters');
  const scope = typeof input.scope === 'string' ? input.scope : '';
  if (scope !== 'stakeholders' && scope !== 'projects' && scope !== 'task-center' && !/^project-tasks:[1-9]\d{0,19}$/.test(scope)) throw new TeamError('Invalid list preference scope');
  if (action === 'save' && !['filter', 'sort', 'group'].some(key => Object.hasOwn(input, key))) throw new TeamError('No list preference to save');
  return { scope, ...(Object.hasOwn(input, 'filter') ? { filter: validateFilter(input.filter, scope) } : {}), ...(Object.hasOwn(input, 'sort') ? { sort: validateSort(input.sort, scope) } : {}), ...(Object.hasOwn(input, 'group') ? { group: validateGroup(input.group, scope) } : {}) };
}

export class ListPreferencesService {
  constructor(private readonly db: Database, private readonly canAccessProject: (ctx: Context, id: string) => Promise<boolean>) {}

  async load() {
    const qi = this.db.sequelize.getQueryInterface();
    if (await qi.tableExists(table)) {
      const columns = await qi.describeTable(table);
      if (!columns.group_config) await qi.addColumn(table, 'group_config', { type: DataTypes.TEXT, allowNull: true });
      return;
    }
    await qi.createTable(table, {
      user_id: { type: DataTypes.BIGINT, primaryKey: true, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
      scope_key: { type: DataTypes.STRING(64), primaryKey: true, allowNull: false },
      filter_config: { type: DataTypes.TEXT('long'), allowNull: true },
      sort_config: { type: DataTypes.TEXT, allowNull: true },
      group_config: { type: DataTypes.TEXT, allowNull: true },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    });
  }

  private async read(userId: string, scope: string): Promise<ListPreference> {
    const rows = await this.db.sequelize.query<{ filter_config: string | null; sort_config: string | null; group_config: string | null }>(
      `SELECT filter_config, sort_config, group_config FROM ${table} WHERE user_id = :userId AND scope_key = :scope`,
      { replacements: { userId, scope }, type: QueryTypes.SELECT },
    );
    return { scope, filter: rows[0]?.filter_config ?? null, sort: rows[0]?.sort_config ?? null, group: rows[0]?.group_config ?? null };
  }

  async handle(ctx: Context, action: Action) {
    try {
      const identity = ctx.state.currentUser?.id;
      const userId = typeof identity === 'number' && !Number.isSafeInteger(identity) ? '' : String(identity ?? '');
      if (!/^[1-9]\d*$/.test(userId)) throw new TeamError('Sign in to continue', 401);
      const input = valuesOf(ctx.action.params.values);
      if (input.expectedAccountId !== undefined && input.expectedAccountId !== userId) throw new TeamError('The account session has changed', 409);
      const preference = listPreferenceInput(action, input);
      const { scope, filter, sort, group } = preference;
      if (scope.startsWith('project-tasks:') && !await this.canAccessProject(ctx, scope.slice('project-tasks:'.length))) throw new TeamError('Project access denied', 403);
      if (action === 'save') {
        // Update only the explicitly submitted kind; concurrent filter and sort edits do not overwrite each other.
        const update = [filter !== undefined ? 'filter_config = VALUES(filter_config)' : '', sort !== undefined ? 'sort_config = VALUES(sort_config)' : '', group !== undefined ? 'group_config = VALUES(group_config)' : '', 'updated_at = CURRENT_TIMESTAMP(3)'].filter(Boolean).join(', ');
        await this.db.sequelize.query(
          `INSERT INTO ${table} (user_id, scope_key, filter_config, sort_config, group_config, updated_at)
           VALUES (:userId, :scope, :filter, :sort, :group, CURRENT_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE ${update}`,
          { replacements: { userId, scope, filter: filter ?? null, sort: sort ?? null, group: group ?? null }, type: QueryTypes.INSERT },
        );
      }
      ctx.withoutDataWrapping = true;
      ctx.body = { ...await this.read(userId, scope), accountId: userId };
    } catch (error) {
      if (error instanceof TeamError) ctx.throw(error.status, error.code);
      throw error;
    }
  }
}
