import { randomUUID } from 'node:crypto';
import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

export default class ProjectPmDeputyMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  async up() {
    const table = 'spm_projects';
    const columns = await this.queryInterface.describeTable(table);
    if (!columns.project_deputy_owner_id) {
      await this.queryInterface.addColumn(table, 'project_deputy_owner_id', { type: DataTypes.BIGINT, allowNull: true });
    }
    const fields = this.db.getRepository('fields');
    const definitions = [
      { name: 'project_deputy_owner_id', type: 'bigInt', interface: 'integer', options: { isForeignKey: true, uiSchema: { type: 'number', title: '项目PM_副手 ID', 'x-component': 'InputNumber', 'x-read-pretty': true } } },
      { name: 'project_deputy_owner', type: 'belongsTo', interface: 'm2o', options: { target: 'users', targetKey: 'id', foreignKey: 'project_deputy_owner_id', uiSchema: { type: 'object', title: '项目PM_副手', 'x-component': 'AssociationField', 'x-component-props': { multiple: false, fieldNames: { label: 'nickname', value: 'id' } } } } },
    ];
    for (const definition of definitions) {
      const filter = { collectionName: table, name: definition.name };
      if (!await fields.findOne({ filter })) {
        await fields.create({ values: { key: randomUUID().replace(/-/g,''), collectionName: table, ...definition } });
      }
    }
    const owner = await fields.findOne({ filter: { collectionName: table, name: 'project_owner' } });
    if (owner) {
      const options = owner.get('options') as Record<string, unknown>;
      await fields.update({filter: { collectionName: table, name: 'project_owner' }, values: { options: { ...options, uiSchema: { ...(options.uiSchema as object), title: '项目PM' } } }});
    }
  }
}
