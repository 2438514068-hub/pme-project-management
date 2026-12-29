import { Migration } from '@nocobase/server';

export default class ActualDateBusinessDayMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<1.2.0';

  async up() {
    const fields = this.db.getRepository('fields');
    for (const [collectionName, name] of [['spm_projects', 'actual_end_date'], ['spm_project_tasks', 'completed_date']]) {
      const field = await fields.findOne({ filter: { collectionName, name } });
      if (!field) continue;
      const options = field.options as Record<string, unknown>;
      const validation = options.validation as { rules?: Array<{ name?: string; args?: { limit?: string } }> } | undefined;
      if (!validation?.rules) continue;
      // Actual dates are validated against the Shanghai calendar day in synchronizeActualWorkDates.
      const rules = validation.rules.filter(rule => !(rule.name === 'max' && rule.args?.limit === 'now'));
      if (rules.length === validation.rules.length) continue;
      await fields.update({ filter: { collectionName, name }, values: { options: { ...options, validation: { ...validation, rules } } } });
    }
  }
}
