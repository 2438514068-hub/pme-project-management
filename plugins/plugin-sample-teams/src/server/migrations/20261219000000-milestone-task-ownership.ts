import { randomBytes } from 'node:crypto';
import { DataTypes } from '@nocobase/database';
import { Migration } from '@nocobase/server';
import { QueryTypes, Transaction } from 'sequelize';

const TASKS = 'spm_project_tasks';
const MILESTONES = 'spm_project_milestones';
const evidenceTables = [
  'spm_milestone_progress_evidence',
  'spm_milestone_completion_evidence',
];

type Row = Record<string, unknown>;
type Replacements = unknown[] | Row;
const key = () => randomBytes(6).toString('hex').slice(0, 11);

export default class MilestoneTaskOwnershipMigration extends Migration {
  on = 'afterLoad';
  pluginVersion = '<0.7.0';

  private async select(sql: string, replacements?: Replacements, transaction?: Transaction): Promise<Row[]> {
    return (await this.db.sequelize.query(sql, {
      replacements,
      type: QueryTypes.SELECT,
      transaction,
    })) as Row[];
  }

  private async execute(sql: string, replacements?: Replacements, transaction?: Transaction) {
    return this.db.sequelize.query(sql, { replacements, transaction });
  }

  private async ensureColumn() {
    const columns = await this.queryInterface.describeTable(MILESTONES);
    if (!columns.task_id) {
      await this.queryInterface.addColumn(MILESTONES, 'task_id', { type: DataTypes.BIGINT, allowNull: true });
    }
    const indexes = (await this.queryInterface.showIndex(MILESTONES)) as Array<{
      fields: Array<{ attribute?: string }>;
    }>;
    if (
      !indexes.some((index) => index.fields.some((field) => field.attribute === 'task_id'))
    ) {
      await this.queryInterface.addIndex(MILESTONES, ['task_id'], { name: `${MILESTONES}_task_id` });
    }
  }

  private async migrateOwnership() {
    await this.db.sequelize.transaction(async (transaction) => {
      const tasks = await this.select(
        `SELECT id, milestone_id, project_id FROM ${TASKS} WHERE milestone_id IS NOT NULL ORDER BY id`,
        {},
        transaction,
      );
      if (!tasks.length) return;
      const groups = new Map<string, Row[]>();
      for (const task of tasks) {
        const milestoneId = String(task.milestone_id);
        groups.set(milestoneId, [...(groups.get(milestoneId) || []), task]);
      }
      const milestones = await this.select(`SELECT * FROM ${MILESTONES}`, {}, transaction);
      const byId = new Map(milestones.map((milestone) => [String(milestone.id), milestone]));
      const ids = new Set(byId.keys());
      let sequence = BigInt(Date.now()) * 1000n + 500n;
      const nextId = () => {
        while (ids.has(sequence.toString())) sequence += 1n;
        const id = sequence.toString();
        ids.add(id);
        sequence += 1n;
        return id;
      };
      for (const [milestoneId, linkedTasks] of groups.entries()) {
        const source = byId.get(milestoneId);
        if (!source) throw new Error(`Milestone ${milestoneId} is missing`);
        const projectId = String(source.project_id);
        if (linkedTasks.some((task) => String(task.project_id) !== projectId)) {
          throw new Error(`Milestone ${milestoneId} is linked to a task in another project`);
        }
        if (source.task_id != null) {
          if (String(source.task_id) !== String(linkedTasks[0].id)) {
            throw new Error(`Milestone ${milestoneId} is already owned by another task`);
          }
        } else {
          await this.execute(`UPDATE ${MILESTONES} SET task_id = ? WHERE id = ?`, [linkedTasks[0].id, milestoneId], transaction);
          byId.set(milestoneId, { ...source, task_id: linkedTasks[0].id });
        }
        for (const task of linkedTasks.slice(1)) {
          const id = nextId();
          const copy: Row = { ...source, id, task_id: task.id };
          await this.queryInterface.bulkInsert(MILESTONES, [copy], { transaction });
          byId.set(id, copy);
          for (const table of evidenceTables) {
            await this.execute(
              `INSERT INTO ${table} (created_at, updated_at, attachment_id, source_id)
               SELECT created_at, updated_at, attachment_id, ? FROM ${table} WHERE source_id = ?`,
              [id, milestoneId],
              transaction,
            );
          }
        }
      }
      await this.execute(`UPDATE ${TASKS} SET milestone_id = NULL WHERE milestone_id IS NOT NULL`, {}, transaction);
    });
  }

  private async ensureMetadata() {
    const existing = await this.select(
      `SELECT name FROM fields WHERE (collection_name = ? AND name = 'milestones') OR (collection_name = ? AND name = 'task')`,
      [TASKS, MILESTONES],
    );
    if (existing.length === 2) return;
    await this.execute(
      `DELETE FROM fields WHERE (collection_name = ? AND name IN ('milestone_id', 'milestone', 'milestones'))
         OR (collection_name = ? AND name IN ('tasks', 'task_id', 'task'))`,
      [TASKS, MILESTONES],
    );
    const taskMilestonesKey = key();
    const milestoneTaskKey = key();
    const taskMilestonesOptions = {
      target: MILESTONES,
      uiSchema: {
        type: 'array',
        title: '任务进展（里程碑）',
        'x-component': 'AssociationField',
        'x-component-props': {
          multiple: true,
          fieldNames: { label: 'milestone_name', value: 'id' },
        },
      },
      sourceKey: 'id',
      targetKey: 'id',
      foreignKey: 'task_id',
    };
    const milestoneTaskOptions = {
      target: TASKS,
      uiSchema: {
        type: 'object',
        title: '所属任务',
        'x-component': 'AssociationField',
        'x-component-props': {
          multiple: false,
          fieldNames: { label: 'task_name', value: 'id' },
        },
      },
      targetKey: 'id',
      foreignKey: 'task_id',
    };
    const rows: Array<[string, string, string, string, string, string | null, Record<string, unknown>, number]> = [
      [taskMilestonesKey, 'milestones', 'hasMany', 'o2m', TASKS, milestoneTaskKey, taskMilestonesOptions, 20],
      [key(), 'task_id', 'bigInt', 'integer', MILESTONES, null, {
        uiSchema: {
          type: 'number',
          title: '所属任务 ID',
          'x-component': 'InputNumber',
          'x-read-pretty': true,
        },
        isForeignKey: true,
      }, 1],
      [milestoneTaskKey, 'task', 'belongsTo', 'm2o', MILESTONES, taskMilestonesKey, milestoneTaskOptions, 10],
    ];
    for (const [fieldKey, name, type, ui, collectionName, reverseKey, options, sort] of rows) {
      await this.execute(
        `INSERT INTO fields (\`key\`, name, type, interface, description, collection_name, parent_key, reverse_key, options, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [fieldKey, name, type, ui, null, collectionName, null, reverseKey, JSON.stringify(options), sort],
      );
    }
  }

  async up() {
    await this.ensureColumn();
    await this.migrateOwnership();
    await this.ensureMetadata();
  }
}
