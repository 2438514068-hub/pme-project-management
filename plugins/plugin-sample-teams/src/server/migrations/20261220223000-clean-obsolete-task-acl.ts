import { Migration } from '@nocobase/server';
import { QueryTypes, Transaction } from 'sequelize';

type AclActionRow = { id: string | number; fields: unknown };

const OBSOLETE_FIELDS = new Set(['owner_id', 'owner']);

/**
 * Removing the executor model fields does not remove the legacy whitelists on role actions.
 * NocoBase would otherwise inject those columns into task queries and fail with an unknown column error.
 */
export default class CleanObsoleteTaskAclMigration extends Migration {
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
    await this.db.sequelize.transaction(async (transaction: Transaction) => {
      const rows = (await this.db.sequelize.query(
        `SELECT a.id, a.fields
         FROM data_sources_roles_resources_actions a
         JOIN data_sources_roles_resources r ON r.id = a.roles_resource_id
         WHERE r.name = :resource`,
        { type: QueryTypes.SELECT, replacements: { resource: 'spm_project_tasks' }, transaction },
      )) as AclActionRow[];
      for (const row of rows) {
        const fields = this.fieldsOf(row.fields);
        if (!fields || !fields.some((field) => OBSOLETE_FIELDS.has(field))) continue;
        const cleaned = fields.filter((field) => !OBSOLETE_FIELDS.has(field));
        await this.db.sequelize.query(
          'UPDATE data_sources_roles_resources_actions SET fields = :fields WHERE id = :id',
          { replacements: { id: row.id, fields: JSON.stringify(cleaned) }, transaction },
        );
      }
    });
  }
}
