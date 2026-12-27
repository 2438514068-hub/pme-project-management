import type { Entity } from './system/types';
import { dayNumber } from './domain';
import type { Id, Project, Task } from './domain';
export interface DateRange {
  start: number;
  end: number;
}
export type DragMode = 'move' | 'start' | 'end' | 'schedule';
export interface TaskRow {
  kind: 'task';
  key: string;
  task: Task;
  depth: number;
  childCount: number;
  completedChildren: number;
  descendantCount: number;
  range?: DateRange;
  derived: boolean;
}
export interface ProjectRow {
  kind: 'project';
  summaryDepth?: number;
  structureLabel?: string;
  key: string;
  projectId: Id;
  project?: Project;
  taskCount: number;
  completedCount: number;
  range?: DateRange;
}
export type GanttRow = TaskRow | ProjectRow;
export function taskRange(task: Pick<Task, 'start_date' | 'due_date'>): DateRange | undefined {
  const start = dayNumber(task.start_date || task.due_date);
  const end = dayNumber(task.due_date || task.start_date);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return;
  return { start: Math.min(start, end), end: Math.max(start, end) };
}
export function combineRanges(ranges: (DateRange | undefined)[]): DateRange | undefined {
  return ranges.reduce<DateRange | undefined>(
    (result, range) =>
      !range
        ? result
        : !result
        ? { ...range }
        : {
            start: Math.min(result.start, range.start),
            end: Math.max(result.end, range.end),
          },
    undefined
  );
}
export function shiftRange(range: DateRange, mode: DragMode, delta: number): DateRange {
  if (mode === 'start') return { start: Math.min(range.end, range.start + delta), end: range.end };
  if (mode === 'end')
    return {
      start: range.start,
      end: Math.max(range.start, range.end + delta),
    };
  if (mode === 'schedule')
    return {
      start: Math.min(range.start, range.start + delta),
      end: Math.max(range.start, range.start + delta),
    };
  return { start: range.start + delta, end: range.end + delta };
}
/** Flatten the visible project trees once. Missing/filtered parents and legacy cycles remain reachable. */
export function ganttRows(tasks: Task[], collapsed: ReadonlySet<string>, project?: Project, preserveOrder = false): GanttRow[] {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const key = String(task.project_id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(task);
  }
  if (project && !groups.has(String(project.id))) groups.set(String(project.id), []);
  const result: GanttRow[] = [];
  const ordered = [...groups.entries()].sort((a, b) =>
    (a[1][0]?.project?.project_name || '').localeCompare(b[1][0]?.project?.project_name || '', 'zh-CN')
  );
  for (const [projectId, records] of ordered) {
    const info = project || records[0]?.project;
    const byId = new Map(records.map((task) => [String(task.id), task]));
    const children = new Map<string, Task[]>();
    const roots: Task[] = [];
    for (const task of records) {
      const parent = String(task.parentId || '');
      if (!byId.has(parent) || parent === String(task.id)) roots.push(task);
      else {
        if (!children.has(parent)) children.set(parent, []);
        children.get(parent)!.push(task);
      }
    }
    const compare = (a: Task, b: Task) =>
      (taskRange(a)?.start ?? Infinity) - (taskRange(b)?.start ?? Infinity) ||
      String(a.id).localeCompare(String(b.id));
    if (!preserveOrder) {
      roots.sort(compare);
      for (const siblings of children.values()) siblings.sort(compare);
    }
    const summaries = new Map<string, { range?: DateRange; completed: number; count: number }>();
    const visited = new Set<string>();
    const orderedTasks: { task: Task; depth: number; hidden: boolean }[] = [];
    // A second pass includes cycles and orphans without looping or dropping accessible records.
    for (const candidate of [...roots, ...records]) {
      if (visited.has(String(candidate.id))) continue;
      const stack = [{ task: candidate, depth: 0, hidden: false, exit: false }];
      while (stack.length) {
        const current = stack.pop()!;
        const id = String(current.task.id);
        if (current.exit) {
          const descendants = (children.get(id) || [])
            .map((t) => summaries.get(String(t.id)))
            .filter(Boolean);
          summaries.set(id, {
            range: combineRanges([taskRange(current.task), ...descendants.map((s) => s!.range)]),
            completed:
              descendants.reduce((sum, s) => sum + s!.completed, 0) +
              Number(current.task.task_status === 'completed'),
            count: descendants.reduce((sum, s) => sum + s!.count, 0) + 1,
          });
          continue;
        }
        if (visited.has(id)) continue;
        visited.add(id);
        orderedTasks.push(current);
        stack.push({ ...current, exit: true });
        for (const child of [...(children.get(id) || [])].reverse()) {
          if (!visited.has(String(child.id)))
            stack.push({
              task: child,
              depth: current.depth + 1,
              hidden: current.hidden || collapsed.has('task:' + id),
              exit: false,
            });
        }
      }
    }
    const projectRange = info
      ? taskRange({
          start_date: info.start_date,
          due_date: info.planned_end_date,
        })
      : undefined;
    const key = 'project:' + projectId;
    result.push({
      kind: 'project',
      key,
      projectId,
      project: info,
      taskCount: records.length,
      completedCount: records.filter((t) => t.task_status === 'completed').length,
      range: projectRange || combineRanges(orderedTasks.map((t) => taskRange(t.task))),
    });
    if (collapsed.has(key)) continue;
    for (const item of orderedTasks) {
      if (item.hidden) continue;
      const summary = summaries.get(String(item.task.id))!;
      result.push({
        kind: 'task',
        key: 'task:' + item.task.id,
        task: item.task,
        depth: item.depth,
        childCount: children.get(String(item.task.id))?.length || 0,
        completedChildren: summary.completed - Number(item.task.task_status === 'completed'),
        descendantCount: summary.count - 1,
        range: taskRange(item.task) || summary.range,
        derived: !taskRange(item.task) && Boolean(summary.range),
      });
    }
  }
  return result;
}

export type GanttScale = '日' | '周' | '月' | '适应';
/** Fit future work independently of historical dates and keep today clear of the frozen labels. */
export function ganttWindow(
  range: DateRange | undefined,
  day: number,
  scale: GanttScale,
  viewportWidth: number
) {
  const viewport = Math.max(60, viewportWidth);
  const inset = Math.min(80, Math.max(24, viewport * 0.12));
  const futureDays = range && range.end > day ? Math.max(14, range.end - day + 5) : 30;
  const desired =
    scale === '日'
      ? 38
      : scale === '周'
      ? 22
      : scale === '月'
      ? 8
      : Math.min(38, (viewport - inset) / futureDays);
  const extentFirst = Math.min(range ? range.start - 4 : day, day - 40);
  const extentLast = Math.max(range ? range.end + 5 : day, day + futureDays);
  const pixelDay = Math.max(0.05, Math.min(desired, 180000 / (extentLast - extentFirst + 1)));
  const first = Math.min(range ? range.start - 4 : day, day - Math.ceil(inset / pixelDay) - 2);
  const last = Math.max(range ? range.end + 5 : day, day + Math.ceil((viewport - inset) / pixelDay) + 2);
  return {
    first,
    last,
    pixelDay,
    width: Math.max(viewport, (last - first + 1) * pixelDay),
    todayScroll: Math.max(0, (day - first + 0.5) * pixelDay - inset),
    inset,
  };
}

/** Stages and work packages summarize dates while tasks retain individual editable schedules. */
export function hierarchicalGanttRows(
  tasks: Task[],
  collapsed: ReadonlySet<string>,
  project: Project,
  structure: { stages: Entity[]; packages: Entity[] },
  preserveOrder = false,
): GanttRow[] {
  const base = ganttRows(tasks, collapsed, project, preserveOrder),
    head = base[0];
  if (!head || collapsed.has('project:' + project.id)) return base;
  const result: GanttRow[] = [head];
  function summary(entity: Entity, key: string, label: string, depth: number, items: Task[]) {
    const range = taskRange(entity) || combineRanges(items.map(taskRange));
    result.push({
      kind: 'project',
      key,
      projectId: project.id,
      summaryDepth: depth,
      structureLabel: label,
      project: {
        ...project,
        project_name: label,
        project_progress: Number(entity.progress || 0) / 100,
      },
      taskCount: items.length,
      completedCount: items.filter((t) => t.task_status === 'completed').length,
      range,
    });
  }
  for (const [i, stage] of structure.stages.entries()) {
    const packs = structure.packages.filter((p) => String(p.stageId) === String(stage.id));
    const stageTasks = tasks.filter((t) => packs.some((p) => String(p.id) === String(t.workPackageId)));
    summary(stage, 'stage:' + stage.id, `${i + 1}.0 ${stage.title}`, 1, stageTasks);
    if (collapsed.has('stage:' + stage.id)) continue;
    for (const [j, pack] of packs.entries()) {
      const items = tasks.filter((t) => String(t.workPackageId) === String(pack.id));
      summary(pack, 'package:' + pack.id, `${i + 1}.${j + 1} ${pack.title}`, 2, items);
      if (!collapsed.has('package:' + pack.id))
        for (const row of ganttRows(items, collapsed, project, preserveOrder))
          if (row.kind === 'task') result.push({ ...row, depth: row.depth + 2 });
    }
  }
  const known = new Set(
    structure.packages
      .filter((p) => structure.stages.some((s) => String(s.id) === String(p.stageId)))
      .map((p) => String(p.id))
  );
  const legacy = tasks.filter((t) => !known.has(String(t.workPackageId)));
  if (legacy.length) {
    summary({ id: 'legacy', title: '历史 / 未归工作包任务' }, 'legacy', '历史 / 未归工作包任务', 1, legacy);
    if (!collapsed.has('legacy'))
      for (const row of ganttRows(legacy, collapsed, project, preserveOrder))
        if (row.kind === 'task') result.push({ ...row, depth: row.depth + 1 });
  }
  return result;
}
