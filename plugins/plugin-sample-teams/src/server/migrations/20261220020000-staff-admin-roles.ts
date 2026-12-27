import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const STAFF = 'spm_staff_permissions';

export default class StaffAdminRolesMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<0.9.0';

  async up() {
    const qi = this.queryInterface;
    if (!(await qi.tableExists(STAFF))) return;
    const columns = await qi.describeTable(STAFF);
    if (!columns.admin_role) {
      await qi.addColumn(STAFF, 'admin_role', {
        type: DataTypes.STRING(16),
        allowNull: true,
        defaultValue: null,
      });
    }
    if (columns.portal_admin) {
      // Existing generic portal administrators are retained as managers. No generic admin identity is left behind.
      await this.db.sequelize.query(
        "UPDATE spm_staff_permissions SET admin_role = 'manager' WHERE admin_role IS NULL AND portal_admin = 1",
      );
      await qi.removeColumn(STAFF, 'portal_admin');
    }
  }

  async down() {
    const qi = this.queryInterface;
    if (!(await qi.tableExists(STAFF))) return;
    const columns = await qi.describeTable(STAFF);
    if (!columns.portal_admin) {
      await qi.addColumn(STAFF, 'portal_admin', {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      });
    }
    if (columns.admin_role) {
      await this.db.sequelize.query(
        'UPDATE spm_staff_permissions SET portal_admin = CASE WHEN admin_role IS NOT NULL THEN 1 ELSE portal_admin END',
      );
      await qi.removeColumn(STAFF, 'admin_role');
    }
  }
}
