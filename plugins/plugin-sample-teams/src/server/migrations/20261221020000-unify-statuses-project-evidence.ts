import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const TASKS = 'spm_project_tasks';
const PROJECTS = 'spm_projects';
const EVIDENCE = 'spm_work_evidence_files';
const PROJECT_EVIDENCE = 'spm_project_completion_evidence';

const statusEnum = [
  { color: 'default', label: '待开始', value: 'todo' },
  { color: 'blue', label: '进行中', value: 'in_progress' },
  { color: 'green', label: '已完成', value: 'completed' },
  { color: 'default', label: '已取消', value: 'cancelled' },
];

export default class UnifyStatusesProjectEvidenceMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  private async ensureProjectEvidence() {
    let exists = true;
    try {
      await this.queryInterface.describeTable(PROJECT_EVIDENCE);
    } catch {
      exists = false;
    }
    if (!exists) {
      await this.queryInterface.createTable(
        PROJECT_EVIDENCE,
        {
          created_at: { type: DataTypes.DATE, allowNull: false },
          updated_at: { type: DataTypes.DATE, allowNull: false },
          attachment_id: { type: DataTypes.BIGINT, allowNull: false, primaryKey: true },
          source_id: { type: DataTypes.BIGINT, allowNull: false, primaryKey: true },
        },
        {},
      );
      await this.queryInterface.addIndex(PROJECT_EVIDENCE, ['attachment_id'], {
        name: `${PROJECT_EVIDENCE}_attachment_id`,
      });
      await this.queryInterface.addIndex(PROJECT_EVIDENCE, ['source_id'], { name: `${PROJECT_EVIDENCE}_source_id` });
    }
    const fields = this.db.getRepository('fields');
    const existing = await fields.findOne({ filter: { collectionName: PROJECTS, name: 'completion_evidence' } });
    if (!existing) {
      await fields.create({
        values: {
          collectionName: PROJECTS,
          name: 'completion_evidence',
          type: 'belongsToMany',
          interface: 'm2m',
          target: EVIDENCE,
          through: PROJECT_EVIDENCE,
          sourceKey: 'id',
          targetKey: 'id',
          foreignKey: 'source_id',
          otherKey: 'attachment_id',
          description: '项目完成佐证附件',
          sort: 90,
        },
      });
    }
  }

  private async setStatuses() {
    const fields = this.db.getRepository('fields');
    for (const collectionName of [TASKS, PROJECTS]) {
      const name = collectionName === TASKS ? 'task_status' : 'project_status';
      const field = await fields.findOne({ filter: { collectionName, name } });
      if (!field) continue;
      const options = field.options as Record<string, unknown>;
      const uiSchema = (options.uiSchema || {}) as Record<string, unknown>;
      await fields.update({
        filter: { collectionName, name },
        values: {
          options: { ...options, enum: statusEnum, uiSchema: { ...uiSchema, enum: statusEnum } },
          defaultValue: 'todo',
        },
      });
    }
  }

  async up() {
    await this.ensureProjectEvidence();
    await this.db.sequelize.transaction(async (transaction) => {
      // Legacy workflow/editor aliases become the four stored states. Overdue is always calculated on read.
      await this.db.sequelize.query(
        `UPDATE ${TASKS} SET task_status = 'in_progress' WHERE task_status IN ('pending_review', 'paused', 'delayed', 'overdue')`,
        { transaction },
      );
      await this.db.sequelize.query(
        `UPDATE ${PROJECTS} SET project_status = 'in_progress' WHERE project_status IN ('paused', 'delayed', 'overdue')`,
        { transaction },
      );
      await this.db.sequelize.query(`UPDATE ${TASKS} SET task_status = 'todo' WHERE task_status = 'not_started'`, {
        transaction,
      });
      await this.db.sequelize.query(`UPDATE ${PROJECTS} SET project_status = 'todo' WHERE project_status = 'not_started'`, {
        transaction,
      });
      // Existing completed rows are preserved. Missing historic evidence is reported for follow-up, not auto-demoted.
    });
    await this.setStatuses();
  }
}
