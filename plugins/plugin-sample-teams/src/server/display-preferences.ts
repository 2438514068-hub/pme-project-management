import { DataTypes, type Database } from '@nocobase/database';
import type { Context } from '@nocobase/actions';
import { QueryTypes } from 'sequelize';
import { TeamError, valuesOf } from './policy';

const table = 'spm_user_display_preferences';
const projectFields = ['name', 'status', 'owner', 'deputy', 'progress', 'end', 'remaining', 'priority', 'number', 'location', 'type', 'source', 'objective', 'background', 'benefit', 'budget', 'start', 'plannedEnd', 'actualStart', 'actualEnd'];
const taskFields = ['name', 'owner', 'deputy', 'milestone', 'location', 'node-date', 'node-remaining', 'task-date', 'task-remaining', 'project', 'blocker', 'priority', 'status', 'progress', 'description', 'benefit', 'start', 'actual-start', 'completed'];
const viewFields = new Map<string, readonly string[]>([
  ['stakeholders', ['name','employeeNo','department','process','region','category','roles','tasks','milestones','duty','expectation','remark']],
  ['projects-grid', projectFields], ['projects-list', projectFields],
  ['task-center-list', taskFields], ['task-center-board', taskFields],
  ['project-tasks-list', taskFields.filter(key => key !== 'project')],
  ['project-tasks-board', taskFields.filter(key => key !== 'project')],
]);

type Action = 'read' | 'save' | 'initialize';
type Preference = { view: string; fields: string[] | null };

export function displayPreferenceInput(action: Action, raw: unknown): Preference {
  const input = valuesOf(raw);
  const allowedKeys = action === 'read' ? ['view', 'expectedAccountId'] : ['view', 'fields', 'expectedAccountId'];
  if (Object.keys(input).some(key => !allowedKeys.includes(key))) throw new TeamError('Invalid personal preference parameters');
  const view = typeof input.view === 'string' ? input.view : '';
  const allowed = viewFields.get(view);
  if (!allowed) throw new TeamError('Invalid display preference view');
  if (action === 'read') return { view, fields: null };
  if (!Array.isArray(input.fields) || input.fields.length > allowed.length || input.fields.some(key => typeof key !== 'string' || !allowed.includes(key))) {
    throw new TeamError('Invalid display fields');
  }
  return { view, fields: ['name', ...new Set(input.fields.filter(key => key !== 'name'))] };
}

export class DisplayPreferencesService {
  constructor(private readonly db: Database) {}

  async load() {
    const qi = this.db.sequelize.getQueryInterface();
    if (await qi.tableExists(table)) return;
    await qi.createTable(table, {
      user_id: { type: DataTypes.BIGINT, primaryKey: true, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
      view_key: { type: DataTypes.STRING(64), primaryKey: true, allowNull: false },
      field_order: { type: DataTypes.JSON, allowNull: false },
      created_at: { type: DataTypes.DATE(3), allowNull: false },
      updated_at: { type: DataTypes.DATE(3), allowNull: false },
    });
  }

  private async read(userId: string, view: string): Promise<Preference> {
    const rows = await this.db.sequelize.query<{ field_order: unknown }>(
      `SELECT field_order FROM ${table} WHERE user_id = :userId AND view_key = :view`,
      { replacements: { userId, view }, type: QueryTypes.SELECT },
    );
    if (!rows.length) return { view, fields: null };
    const raw = rows[0].field_order;
    const fields = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return displayPreferenceInput('save', { view, fields });
  }

  async handle(ctx: Context, action: Action) {
    try {
      // The request never supplies the owner of a preference, including for privileged roles.
      const identity = ctx.state.currentUser?.id;
      const userId = typeof identity === 'number' && !Number.isSafeInteger(identity) ? '' : String(identity ?? '');
      if (!/^[1-9]\d*$/.test(userId)) throw new TeamError('Sign in to continue', 401);
      const input = valuesOf(ctx.action.params.values);
      // This value is only a session consistency check, never the owner used in a query.
      if (input.expectedAccountId !== undefined && input.expectedAccountId !== userId) throw new TeamError('The account session has changed', 409);
      const { view, fields } = displayPreferenceInput(action, input);
      if (action !== 'read') {
        // Import a legacy browser preference only if no account preference has been saved.
        const update = action === 'initialize' ? 'user_id = user_id' : 'field_order = VALUES(field_order), updated_at = CURRENT_TIMESTAMP(3)';
        await this.db.sequelize.query(
          `INSERT INTO ${table} (user_id, view_key, field_order, created_at, updated_at)
           VALUES (:userId, :view, :fields, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
           ON DUPLICATE KEY UPDATE ${update}`,
          { replacements: { userId, view, fields: JSON.stringify(fields) }, type: QueryTypes.INSERT },
        );
      }
      ctx.withoutDataWrapping = true;
      ctx.body = { ...await this.read(userId, view), accountId: userId };
    } catch (error) {
      if (error instanceof TeamError) ctx.throw(error.status, error.code);
      throw error;
    }
  }
}
