import type { Id, Task } from './domain';

export type TaskNode = Pick<Task, 'id' | 'task_name' | 'task_status' | 'predecessorId'>;

const CLOSED = new Set(['completed', 'cancelled']);

/** Walk the predecessor chain from `startId` (inclusive). Stops on missing nodes or a loop. */
export function findChain(nodes: TaskNode[], startId?: Id | null): TaskNode[] {
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const chain: TaskNode[] = [];
  const seen = new Set<string>();
  let current = startId == null ? undefined : byId.get(String(startId));
  while (current && !seen.has(String(current.id))) {
    seen.add(String(current.id));
    chain.push(current);
    current = current.predecessorId == null ? undefined : byId.get(String(current.predecessorId));
  }
  return chain;
}

/** True when any task in the project already participates in a dependency loop. */
export function hasCycle(nodes: TaskNode[]): boolean {
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  for (const node of nodes) {
    const seen = new Set<string>();
    let current: TaskNode | undefined = node;
    while (current) {
      const key = String(current.id);
      if (seen.has(key)) return true;
      seen.add(key);
      current = current.predecessorId == null ? undefined : byId.get(String(current.predecessorId));
    }
  }
  return false;
}

/** Would linking `taskId` after `predecessorId` close a loop? */
export function wouldCreateCycle(nodes: TaskNode[], taskId: Id, predecessorId?: Id | null): boolean {
  if (predecessorId == null) return false;
  if (String(predecessorId) === String(taskId)) return true;
  return findChain(nodes, predecessorId).some((node) => String(node.id) === String(taskId));
}

/** Direct successors of a task (tasks that name it as predecessor). */
export function successorIds(nodes: TaskNode[], taskId: Id): Id[] {
  return nodes
    .filter((node) => node.predecessorId != null && String(node.predecessorId) === String(taskId))
    .map((node) => node.id);
}

/** A task is blocked while its direct predecessor is still open. */
export function isTaskBlocked(nodes: TaskNode[], task: TaskNode): boolean {
  if (task.predecessorId == null) return false;
  const predecessor = nodes.find((node) => String(node.id) === String(task.predecessorId));
  return predecessor ? !CLOSED.has(String(predecessor.task_status || '')) : false;
}

/** Name of the predecessor that currently blocks the task, if any. */
export function blockingPredecessor(nodes: TaskNode[], task: TaskNode): string | undefined {
  if (!isTaskBlocked(nodes, task)) return undefined;
  const predecessor = nodes.find((node) => String(node.id) === String(task.predecessorId));
  return predecessor?.task_name;
}

export type SchedulableTask = TaskNode & {
  start_date?: string | null;
  due_date?: string | null;
};

export interface CriticalPath {
  /** ids of every task that sits on the longest dependency chain */
  ids: Set<string>;
  /** ordered ids from the first task of the chain to the last */
  chain: string[];
  /** total planned days on the chain */
  days: number;
}

const DAY = 24 * 60 * 60 * 1000;

function toDate(value?: string | null): number | undefined {
  if (!value) return undefined;
  const time = Date.parse(String(value).slice(0, 10));
  return Number.isNaN(time) ? undefined : time;
}

/** Planned duration in days: inclusive of both start and due date. */
export function taskDurationDays(task: SchedulableTask, fallback = 1): number {
  const start = toDate(task.start_date);
  const due = toDate(task.due_date);
  if (start == null || due == null) return fallback;
  return Math.max(1, Math.round((due - start) / DAY) + 1);
}

/**
 * Longest planned dependency chain in the project (critical path).
 * Cycles are tolerated: a repeated node stops the walk instead of recursing forever.
 */
export function criticalPath(nodes: SchedulableTask[], fallbackDays = 1): CriticalPath {
  const byId = new Map(nodes.map((node) => [String(node.id), node]));
  const memo = new Map<string, { days: number; chain: string[] }>();
  const visiting = new Set<string>();

  const visit = (key: string): { days: number; chain: string[] } => {
    const cached = memo.get(key);
    if (cached) return cached;
    const node = byId.get(key);
    if (!node || visiting.has(key)) return { days: 0, chain: [] };
    visiting.add(key);
    const duration = taskDurationDays(node, fallbackDays);
    const predecessorKey = node.predecessorId == null ? undefined : String(node.predecessorId);
    const predecessor = predecessorKey ? byId.get(predecessorKey) : undefined;
    let rest = { days: 0, chain: [] as string[] };
    if (predecessor && predecessorKey && predecessorKey !== key) rest = visit(predecessorKey);
    visiting.delete(key);
    const result = { days: rest.days + duration, chain: [...rest.chain, key] };
    memo.set(key, result);
    return result;
  };

  let best: { days: number; chain: string[] } = { days: 0, chain: [] };
  for (const node of nodes) {
    const result = visit(String(node.id));
    if (result.days > best.days) best = result;
  }
  return { ids: new Set(best.chain), chain: best.chain, days: best.days };
}
