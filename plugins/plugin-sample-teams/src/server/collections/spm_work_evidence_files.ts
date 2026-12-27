import { defineCollection } from '@nocobase/database';

export default defineCollection({
  name: 'spm_work_evidence_files',
  title: 'Work evidence files',
  template: 'file',
  view: false,
  logging: true,
  createdBy: true,
  updatedBy: true,
  dumpRules: 'required',
  fields: [
    { name: 'title', type: 'string', interface: 'input' },
    { name: 'filename', type: 'string' },
    { name: 'extname', type: 'string' },
    { name: 'size', type: 'integer' },
    { name: 'mimetype', type: 'string' },
    { name: 'path', type: 'text' },
    { name: 'url', type: 'text', interface: 'url' },
    {
      name: 'storage',
      type: 'belongsTo',
      target: 'storages',
      foreignKey: 'storageId',
      targetKey: 'id',
      deletable: false,
      interface: 'm2o',
    },
    { name: 'meta', type: 'jsonb', defaultValue: {} },
  ],
});
