import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const tables = [
  'spm_project_flow_records',
  'spm_task_workflow_cases',
  'spm_task_workflow_nodes',
  'spm_task_workflow_events',
  'spm_milestone_workflow_requests',
  'spm_milestone_workflow_events',
  'spm_workflow_notifications',
] as const;

/** Durable ledgers for the three independent approval flows. Existing business tables remain authoritative. */
export default class WorkflowFlowsMigration extends Migration {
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
        project_id: { type: DataTypes.BIGINT, allowNull: false },
        actor_id: { type: DataTypes.BIGINT, allowNull: false },
        action: { type: DataTypes.STRING(64), allowNull: false },
        before_data: json,
        after_data: json,
        reason: { type: DataTypes.TEXT, allowNull: true },
        created_at: at,
      });
      await this.index(tables[0], ['project_id', 'created_at'], 'spm_pfr_project_created');
    }
    if (!(await qi.tableExists(tables[1]))) {
      await qi.createTable(tables[1], {
        id,
        case_no: { type: DataTypes.STRING(64), allowNull: false },
        task_id: { type: DataTypes.BIGINT, allowNull: false },
        project_id: { type: DataTypes.BIGINT, allowNull: false },
        applicant_id: { type: DataTypes.BIGINT, allowNull: false },
        kind: { type: DataTypes.STRING(16), allowNull: false },
        reason: { type: DataTypes.TEXT, allowNull: false },
        status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
        stage: { type: DataTypes.STRING(32), allowNull: true },
        before_data: json,
        requested_data: json,
        completion_evidence: json,
        decision_comment: { type: DataTypes.TEXT, allowNull: true },
        version: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
        created_at: at,
        updated_at: at,
        decided_at: { type: DataTypes.DATE(3), allowNull: true },
      });
      await this.index(tables[1], ['case_no'], 'spm_twc_case_no', true);
      await this.index(tables[1], ['task_id', 'status'], 'spm_twc_task_status');
      await this.index(tables[1], ['applicant_id', 'created_at'], 'spm_twc_applicant_created');
      await this.index(tables[1], ['project_id', 'created_at'], 'spm_twc_project_created');
    }
    if (!(await qi.tableExists(tables[2]))) {
      await qi.createTable(tables[2], {
        id,
        case_id: { type: DataTypes.BIGINT, allowNull: false },
        stage: { type: DataTypes.STRING(32), allowNull: false },
        assignee_id: { type: DataTypes.BIGINT, allowNull: false },
        status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
        decision_comment: { type: DataTypes.TEXT, allowNull: true },
        decided_at: { type: DataTypes.DATE(3), allowNull: true },
        created_at: at,
        updated_at: at,
      });
      await this.index(tables[2], ['case_id', 'stage', 'status'], 'spm_twn_case_stage_status');
      await this.index(tables[2], ['assignee_id', 'status'], 'spm_twn_assignee_status');
    }
    if (!(await qi.tableExists(tables[3]))) {
      await qi.createTable(tables[3], {
        id,
        case_id: { type: DataTypes.BIGINT, allowNull: false },
        node_id: ref,
        actor_id: { type: DataTypes.BIGINT, allowNull: false },
        action: { type: DataTypes.STRING(32), allowNull: false },
        target_user_id: ref,
        comment: { type: DataTypes.TEXT, allowNull: true },
        metadata: json,
        created_at: at,
      });
      await this.index(tables[3], ['case_id', 'created_at'], 'spm_twe_case_created');
    }
    if (!(await qi.tableExists(tables[4]))) {
      await qi.createTable(tables[4], {
        id,
        request_no: { type: DataTypes.STRING(64), allowNull: false },
        milestone_id: { type: DataTypes.BIGINT, allowNull: false },
        project_id: { type: DataTypes.BIGINT, allowNull: false },
        applicant_id: { type: DataTypes.BIGINT, allowNull: false },
        approver_id: { type: DataTypes.BIGINT, allowNull: false },
        reason: { type: DataTypes.TEXT, allowNull: false },
        status: { type: DataTypes.STRING(24), allowNull: false, defaultValue: 'pending' },
        before_data: json,
        requested_data: json,
        decision_comment: { type: DataTypes.TEXT, allowNull: true },
        created_at: at,
        updated_at: at,
        decided_at: { type: DataTypes.DATE(3), allowNull: true },
      });
      await this.index(tables[4], ['request_no'], 'spm_mwr_request_no', true);
      await this.index(tables[4], ['milestone_id', 'status'], 'spm_mwr_milestone_status');
      await this.index(tables[4], ['approver_id', 'status'], 'spm_mwr_approver_status');
    }
    if (!(await qi.tableExists(tables[5]))) {
      await qi.createTable(tables[5], {
        id,
        request_id: ref,
        milestone_id: { type: DataTypes.BIGINT, allowNull: false },
        actor_id: { type: DataTypes.BIGINT, allowNull: false },
        action: { type: DataTypes.STRING(32), allowNull: false },
        target_user_id: ref,
        comment: { type: DataTypes.TEXT, allowNull: true },
        before_data: json,
        after_data: json,
        metadata: json,
        created_at: at,
      });
      await this.index(tables[5], ['milestone_id', 'created_at'], 'spm_mwe_milestone_created');
    }
    if (!(await qi.tableExists(tables[6]))) {
      await qi.createTable(tables[6], {
        id,
        event_key: { type: DataTypes.STRING(128), allowNull: false },
        recipient_id: { type: DataTypes.BIGINT, allowNull: false },
        title: { type: DataTypes.TEXT, allowNull: false },
        content: { type: DataTypes.TEXT, allowNull: false },
        link: { type: DataTypes.STRING(500), allowNull: true },
        status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'pending' },
        sent_at: { type: DataTypes.DATE(3), allowNull: true },
        error: { type: DataTypes.TEXT, allowNull: true },
        created_at: at,
      });
      await this.index(tables[6], ['event_key', 'recipient_id'], 'spm_wfn_event_recipient', true);
      await this.index(tables[6], ['status', 'created_at'], 'spm_wfn_status_created');
    }
  }
}
