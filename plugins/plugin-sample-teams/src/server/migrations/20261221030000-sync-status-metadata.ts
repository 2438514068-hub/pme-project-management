import { Migration } from '@nocobase/server';

const statusEnum = [
  { color: 'default', label: '待开始', value: 'todo' },
  { color: 'blue', label: '进行中', value: 'in_progress' },
  { color: 'green', label: '已完成', value: 'completed' },
  { color: 'default', label: '已取消', value: 'cancelled' },
];

export default class SyncStatusMetadataMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  async up() {
    const fields = this.db.getRepository('fields');
    for (const [collectionName, name] of [
      ['spm_project_tasks', 'task_status'],
      ['spm_projects', 'project_status'],
    ]) {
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
}
