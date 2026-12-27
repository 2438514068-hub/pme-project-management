import { Migration } from '@nocobase/server';

const evidenceRelations = [
  ['spm_project_tasks', 'progress_evidence', 'spm_task_progress_evidence'],
  ['spm_project_tasks', 'completion_evidence', 'spm_task_completion_evidence'],
  ['spm_project_milestones', 'progress_evidence', 'spm_milestone_progress_evidence'],
  ['spm_project_milestones', 'completion_evidence', 'spm_milestone_completion_evidence'],
] as const;

export default class WorkEvidenceMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<0.6.0';

  async up() {
    const fieldRepo = this.db.getRepository('fields');
    for (const [collectionName, name, through] of evidenceRelations) {
      const field = await fieldRepo.findOne({ filter: { collectionName, name } });
      if (!field) continue;
      const options = {
        ...field.options,
        target: 'spm_work_evidence_files',
        through,
        sourceKey: 'id',
        targetKey: 'id',
        foreignKey: 'source_id',
        otherKey: 'attachment_id',
      };
      await fieldRepo.update({
        filter: { collectionName, name },
        values: { options },
      });
    }
  }
}
