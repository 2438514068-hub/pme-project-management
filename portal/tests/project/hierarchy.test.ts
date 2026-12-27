import { describe, it, expect } from 'vitest';
import { hierarchicalGanttRows } from '../../src/project/gantt-domain';
import type { Project, Task } from '../../src/project/domain';
const project: Project = {
  id: 1,
  project_name: 'Project',
  project_status: 'in_progress',
  priority_level: 'medium',
  project_progress: 0.2,
};
const tasks: Task[] = [
  {
    id: 1,
    task_name: 'Task',
    project_id: 1,
    task_status: 'todo',
    priority_level: 'medium',
    workPackageId: 20,
  },
  {
    id: 2,
    task_name: 'Child',
    project_id: 1,
    task_status: 'in_progress',
    priority_level: 'medium',
    parentId: 1,
    workPackageId: 20,
  },
  { id: 3, task_name: 'Legacy', project_id: 1, task_status: 'todo', priority_level: 'low' },
];
const structure = {
  stages: [{ id: 10, title: 'Design', progress: 50 }],
  packages: [{ id: 20, title: 'Requirements', stageId: 10, progress: 25 }],
};
describe('project hierarchy', () => {
  it('keeps stage, package, subtasks and historical work visible', () => {
    const rows = hierarchicalGanttRows(tasks, new Set(), project, structure);
    expect(rows.map((r) => r.key)).toEqual([
      'project:1',
      'stage:10',
      'package:20',
      'task:1',
      'task:2',
      'legacy',
      'task:3',
    ]);
    expect(rows.find((r) => r.key === 'task:2')).toMatchObject({ depth: 3 });
    expect(rows.find((r) => r.key === 'package:20')).toMatchObject({ project: { project_progress: 0.25 } });
  });
  it('collapses a package or stage without hiding unrelated legacy work', () => {
    expect(
      hierarchicalGanttRows(tasks, new Set(['package:20']), project, structure).map((r) => r.key)
    ).toEqual(['project:1', 'stage:10', 'package:20', 'legacy', 'task:3']);
    expect(hierarchicalGanttRows(tasks, new Set(['stage:10']), project, structure).map((r) => r.key)).toEqual(
      ['project:1', 'stage:10', 'legacy', 'task:3']
    );
  });
});
