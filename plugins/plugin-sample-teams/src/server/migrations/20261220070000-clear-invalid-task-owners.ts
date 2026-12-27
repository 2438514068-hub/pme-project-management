import { Migration } from '@nocobase/server';
import { Transaction } from 'sequelize';

const TASKS = 'spm_project_tasks';
const PERSON_COLUMNS = ['task_owner_id', 'deputy_owner_id'] as const;

export default class ClearInvalidTaskOwnersMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.0.0';

  private async cleanup(columns: Record<string, unknown>, transaction: Transaction) {
    for (const column of PERSON_COLUMNS) {
      if (!columns[column]) continue;
      // A missing user is rendered as "unassigned"; clear the dangling id so filters and saves agree.
      await this.db.sequelize.query(
        `UPDATE ${TASKS}
         SET ${column} = NULL
         WHERE ${column} IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM users WHERE users.id = ${TASKS}.${column})`,
        { transaction },
      );
    }
  }

  async up() {
    if (!(await this.queryInterface.tableExists(TASKS))) return;
    const columns = await this.queryInterface.describeTable(TASKS);
    await this.db.sequelize.transaction(async (transaction) => this.cleanup(columns, transaction));
  }
}
