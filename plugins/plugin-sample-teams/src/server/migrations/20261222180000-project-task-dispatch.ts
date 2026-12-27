import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const tables = [
  'spm_project_dispatch_requests',
  'spm_project_dispatches',
  'spm_task_dispatches',
  'spm_dispatch_events',
] as const;

/** Assignment history is intentionally separate from project/task business status. */
export default class ProjectTaskDispatchMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  private async index(table: string, columns: string[], name: string, unique = false) {
    const indexes = (await this.queryInterface.showIndex(table)) as Array<{
      name?: string;
      unique?: boolean;
      fields: Array<{ attribute?: string }>;
    }>;
    const present = indexes.some(
      (item) =>
        item.name === name ||
        (item.fields.length === columns.length &&
          columns.every((column, position) => item.fields[position]?.attribute === column) &&
          Boolean(item.unique) === unique),
    );
    if (!present) await this.queryInterface.addIndex(table, columns, { name, unique });
  }

  async up() {
    const qi = this.queryInterface;
    const id = { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false };
    const at = { type: DataTypes.DATE(3), allowNull: false };
    const ref = { type: DataTypes.BIGINT, allowNull: true };
    const json = { type: DataTypes.JSON, allowNull: true };

    if (!(await qi.tableExists(tables[0]))) {
      await qi.createTable(tables[0], {
        id,
        request_no: { type: DataTypes.STRING(64), allowNull: false },
        applicant_id: { type: DataTypes.BIGINT, allowNull: false },
        requested_data: { type: DataTypes.JSON, allowNull: false },
        reason: { type: DataTypes.TEXT, allowNull: false },
        status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
        decision_comment: { type: DataTypes.TEXT, allowNull: true },
        decided_by_id: ref,
        project_id: ref,
        created_at: at,
        updated_at: at,
        decided_at: { type: DataTypes.DATE(3), allowNull: true },
      });
      await this.index(tables[0], ['request_no'], 'spm_pdr_request_no', true);
      await this.index(tables[0], ['applicant_id', 'status'], 'spm_pdr_applicant_status');
      await this.index(tables[0], ['status', 'decided_by_id'], 'spm_pdr_status_decider');
    }

    if (!(await qi.tableExists(tables[1]))) {
      await qi.createTable(tables[1], {
        id,
        project_id: { type: DataTypes.BIGINT, allowNull: false },
        recipient_id: { type: DataTypes.BIGINT, allowNull: false },
        assigned_by_id: { type: DataTypes.BIGINT, allowNull: false },
        previous_recipient_id: ref,
        request_id: ref,
        kind: { type: DataTypes.STRING(32), allowNull: false },
        reason: { type: DataTypes.TEXT, allowNull: true },
        active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        created_at: at,
        ended_at: { type: DataTypes.DATE(3), allowNull: true },
        ended_by_id: ref,
      });
      await this.index(tables[1], ['project_id', 'active'], 'spm_pd_project_active');
      await this.index(tables[1], ['recipient_id', 'active'], 'spm_pd_recipient_active');
      await this.index(tables[1], ['created_at'], 'spm_pd_created');
    }

    if (!(await qi.tableExists(tables[2]))) {
      await qi.createTable(tables[2], {
        id,
        batch_no: { type: DataTypes.STRING(64), allowNull: false },
        project_id: { type: DataTypes.BIGINT, allowNull: false },
        task_id: { type: DataTypes.BIGINT, allowNull: false },
        assigner_id: { type: DataTypes.BIGINT, allowNull: false },
        recipient_id: { type: DataTypes.BIGINT, allowNull: false },
        assigner_kind: { type: DataTypes.STRING(24), allowNull: false },
        note: { type: DataTypes.TEXT, allowNull: true },
        status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'active' },
        created_at: at,
        revoked_at: { type: DataTypes.DATE(3), allowNull: true },
        revoked_by_id: ref,
        revoke_reason: { type: DataTypes.TEXT, allowNull: true },
      });
      await this.index(tables[2], ['task_id'], 'spm_td_task', true);
      await this.index(tables[2], ['batch_no'], 'spm_td_batch');
      await this.index(tables[2], ['assigner_id', 'created_at'], 'spm_td_assigner_created');
      await this.index(tables[2], ['recipient_id', 'created_at'], 'spm_td_recipient_created');
      await this.index(tables[2], ['project_id', 'status'], 'spm_td_project_status');
    }

    if (!(await qi.tableExists(tables[3]))) {
      await qi.createTable(tables[3], {
        id,
        project_id: ref,
        task_id: ref,
        request_id: ref,
        actor_id: { type: DataTypes.BIGINT, allowNull: false },
        action: { type: DataTypes.STRING(48), allowNull: false },
        target_user_id: ref,
        comment: { type: DataTypes.TEXT, allowNull: true },
        before_data: json,
        after_data: json,
        metadata: json,
        created_at: at,
      });
      await this.index(tables[3], ['project_id', 'created_at'], 'spm_de_project_created');
      await this.index(tables[3], ['task_id', 'created_at'], 'spm_de_task_created');
      await this.index(tables[3], ['created_at'], 'spm_de_created');
    }
  }
}
