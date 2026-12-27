import { Migration } from '@nocobase/server';

/** Overdue is derived from the due date; retire the historical persisted review state. */
export default class NormalizeTaskStatusesMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  async up() {
    if (!(await this.queryInterface.tableExists('spm_project_tasks'))) return;
    await this.db.sequelize.query("UPDATE spm_project_tasks SET task_status = 'in_progress' WHERE task_status = 'pending_review'");
  }
}
