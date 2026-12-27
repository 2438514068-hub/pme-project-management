import { Migration } from '@nocobase/server';
import { QueryTypes, Transaction } from 'sequelize';

type AclActionRow = { id: string | number; fields: unknown };

const PROJECTS = 'spm_projects';
const OBSOLETE_FIELD = 'sample_feedback';

export default class RemoveProjectFeedbackMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  private fieldsOf(value: unknown): string[] | null {
    const raw = Buffer.isBuffer(value) ? value.toString('utf8') : value;
    if (Array.isArray(raw)) return raw.filter((field): field is string => typeof field === 'string');
    if (typeof raw !== 'string') return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((field): field is string => typeof field === 'string') : null;
    } catch {
      return null;
    }
  }

  async up() {
    if (!(await this.queryInterface.tableExists(PROJECTS))) return;
    const columns = await this.queryInterface.describeTable(PROJECTS);
    await this.db.sequelize.transaction(async (transaction: Transaction) => {
      const rows = (await this.db.sequelize.query(
        `SELECT a.id, a.fields
         FROM data_sources_roles_resources_actions a
         JOIN data_sources_roles_resources r ON r.id = a.roles_resource_id
         WHERE r.name = :resource`,
        { type: QueryTypes.SELECT, replacements: { resource: PROJECTS }, transaction },
      )) as AclActionRow[];
      for (const row of rows) {
        const fields = this.fieldsOf(row.fields);
        if (!fields || !fields.includes(OBSOLETE_FIELD)) continue;
        const cleaned = fields.filter((field) => field !== OBSOLETE_FIELD);
        await this.db.sequelize.query(
          'UPDATE data_sources_roles_resources_actions SET fields = :fields WHERE id = :id',
          { replacements: { id: row.id, fields: JSON.stringify(cleaned) }, transaction },
        );
      }
      await this.db.sequelize.query('DELETE FROM fields WHERE collection_name = ? AND name = ?', {
        replacements: [PROJECTS, OBSOLETE_FIELD],
        transaction,
      });
      if (columns[OBSOLETE_FIELD]) await this.queryInterface.removeColumn(PROJECTS, OBSOLETE_FIELD, { transaction });
    });
  }
}
