import { Migration } from '@nocobase/server';
import { Transaction } from 'sequelize';

const TASKS = 'spm_project_tasks';

export default class RemoveTaskExecutorMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.0.0';

  private async migrate(columns: Record<string, unknown>, transaction: Transaction) {
    if (columns.owner_id && columns.task_owner_id) {
      // The task owner is authoritative if both fields already contain values.
      // Only legacy records whose current owner is empty inherit the executor.
      await this.db.sequelize.query(
        `UPDATE spm_project_tasks
         SET task_owner_id = owner_id
         WHERE task_owner_id IS NULL
           AND owner_id IS NOT NULL
           AND EXISTS (SELECT 1 FROM users WHERE users.id = spm_project_tasks.owner_id)`,
        { transaction },
      );
    }
    if (columns.owner_id) {
      await this.queryInterface.removeColumn(TASKS, 'owner_id', { transaction });
    }
    await this.db.sequelize.query(
      "DELETE FROM fields WHERE collection_name = ? AND name IN ('owner_id', 'owner')",
      { replacements: [TASKS], transaction },
    );
  }

  async up() {
    if (!(await this.queryInterface.tableExists(TASKS))) return;
    const columns = await this.queryInterface.describeTable(TASKS);
    await this.db.sequelize.transaction(async (transaction) => this.migrate(columns, transaction));
  }
}
