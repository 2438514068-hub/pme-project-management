import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';

const throughTables = [
  'spm_task_progress_evidence',
  'spm_task_completion_evidence',
  'spm_milestone_progress_evidence',
  'spm_milestone_completion_evidence',
];

type EvidenceField = {
  name: string;
  type: string;
  interface?: string;
  description?: string;
  options?: Record<string, unknown>;
  sort?: number;
};

export default class WorkEvidenceFinalizeMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<0.6.0';

  async ensureCollectionMetadata() {
    const collectionRepo = this.db.getRepository('collections');
    const existing = await collectionRepo.findOne({ filter: { name: 'spm_work_evidence_files' } });
    if (existing) return;
    const template = await collectionRepo.findOne({ filter: { name: 'spm_deliverable_files' } });
    if (!template) throw new Error('Missing template collection spm_deliverable_files');
    const fields = (await this.db.getRepository('fields').find({
      filter: { collectionName: 'spm_deliverable_files' },
      sort: ['sort'],
    })) as Array<{ get: () => EvidenceField }>;
    const cloneFields: EvidenceField[] = fields
      .filter((field) => !['deliverableId', 'deliverable'].includes(field.get().name))
      .map((field) => {
        const value = field.get();
        return {
          name: value.name,
          type: value.type,
          interface: value.interface,
          description: value.description,
          options: value.options,
          sort: value.sort,
        };
      });
    await collectionRepo.create({
      values: {
        name: 'spm_work_evidence_files',
        title: '工作佐证附件',
        template: 'file',
        createdBy: true,
        updatedBy: true,
        fields: cloneFields,
      },
    });
  }

  async ensureThroughTables() {
    for (const tableName of throughTables) {
      let exists = true;
      try {
        await this.queryInterface.describeTable(tableName);
      } catch (error) {
        exists = false;
      }
      if (exists) continue;
      await this.queryInterface.createTable(
        tableName,
        {
          created_at: { type: DataTypes.DATE, allowNull: false },
          updated_at: { type: DataTypes.DATE, allowNull: false },
          attachment_id: { type: DataTypes.BIGINT, allowNull: false, primaryKey: true },
          source_id: { type: DataTypes.BIGINT, allowNull: false, primaryKey: true },
        },
        {},
      );
      await this.queryInterface.addIndex(tableName, ['attachment_id'], { name: `${tableName}_attachment_id` });
      await this.queryInterface.addIndex(tableName, ['source_id'], { name: `${tableName}_source_id` });
    }
  }

  async up() {
    await this.ensureCollectionMetadata();
    await this.ensureThroughTables();
  }
}
