import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const STAFF = 'spm_staff_permissions';
const AUDITS = 'spm_staff_permission_audits';

export default class StaffPermissionsMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<0.8.0';

  private async ensureIndex(table: string, columns: string[], name: string, unique = false) {
    const indexes = (await this.queryInterface.showIndex(table)) as Array<{
      name?: string;
      unique?: boolean;
      fields: Array<{ attribute?: string }>;
    }>;
    const present = indexes.some(
      (index) =>
        index.name === name ||
        (index.fields.length === columns.length &&
          columns.every((column, position) => index.fields[position]?.attribute === column) &&
          Boolean(index.unique) === unique),
    );
    if (!present) await this.queryInterface.addIndex(table, columns, { name, unique });
  }

  async up() {
    const qi = this.queryInterface;
    if (!(await qi.tableExists(STAFF))) {
      await qi.createTable(STAFF, {
        id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        name: { type: DataTypes.STRING(100), allowNull: false },
        employee_no: { type: DataTypes.STRING(64), allowNull: false },
        username: { type: DataTypes.STRING(100), allowNull: false },
        user_id: { type: DataTypes.BIGINT, allowNull: true },
        process_code: { type: DataTypes.STRING(32), allowNull: false },
        region_code: { type: DataTypes.STRING(16), allowNull: false },
        portal_admin: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        process_senior: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        region_senior: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        updated_by: { type: DataTypes.BIGINT, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false },
        updated_at: { type: DataTypes.DATE, allowNull: false },
      });
      await this.ensureIndex(STAFF, ['employee_no'], 'spm_staff_permissions_employee_no', true);
      await this.ensureIndex(STAFF, ['user_id'], 'spm_staff_permissions_user_id', true);
      await this.ensureIndex(STAFF, ['process_code'], 'spm_staff_permissions_process_code');
      await this.ensureIndex(STAFF, ['region_code'], 'spm_staff_permissions_region_code');
    }
    if (!(await qi.tableExists(AUDITS))) {
      await qi.createTable(AUDITS, {
        id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
        actor_id: { type: DataTypes.BIGINT, allowNull: true },
        actor_name: { type: DataTypes.STRING(100), allowNull: false },
        action: { type: DataTypes.STRING(32), allowNull: false },
        target_id: { type: DataTypes.BIGINT, allowNull: true },
        employee_no: { type: DataTypes.STRING(64), allowNull: true },
        before_data: { type: DataTypes.JSON, allowNull: true },
        after_data: { type: DataTypes.JSON, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false },
      });
      await this.ensureIndex(AUDITS, ['created_at'], 'spm_staff_permission_audits_created_at');
      await this.ensureIndex(AUDITS, ['target_id'], 'spm_staff_permission_audits_target_id');
    }
  }
}
