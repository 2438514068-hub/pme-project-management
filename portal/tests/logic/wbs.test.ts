import { describe, expect, it } from 'vitest';
import {
  criticalPath,
  findChain,
  hasCycle,
  isTaskBlocked,
  taskDurationDays,
  wouldCreateCycle,
} from '../../src/project/wbs';

const nodes = [
  { id: 'a', task_name: 'A' },
  { id: 'b', task_name: 'B', predecessorId: 'a' },
  { id: 'c', task_name: 'C', predecessorId: 'b' },
];

describe('wbs', () => {
  it('walks the predecessor chain', () => {
    expect(findChain(nodes, 'c').map((node) => node.id)).toEqual(['c', 'b', 'a']);
  });

  it('detects cycles', () => {
    expect(hasCycle(nodes)).toBe(false);
    expect(hasCycle([...nodes, { id: 'x', task_name: 'X', predecessorId: 'x' }])).toBe(true);
    expect(wouldCreateCycle(nodes, 'a', 'c')).toBe(true);
    expect(wouldCreateCycle(nodes, 'c', 'a')).toBe(false);
  });

  it('marks blocked tasks only while the predecessor is open', () => {
    const open = [{ id: 'a', task_name: 'A', task_status: 'in_progress' }, { id: 'b', task_name: 'B', predecessorId: 'a' }];
    expect(isTaskBlocked(open, open[1])).toBe(true);
    const closed = [{ id: 'a', task_name: 'A', task_status: 'completed' }, { id: 'b', task_name: 'B', predecessorId: 'a' }];
    expect(isTaskBlocked(closed, closed[1])).toBe(false);
  });

  it('computes planned duration inclusively', () => {
    expect(taskDurationDays({ id: 'x', task_name: 'X', start_date: '2026-12-01', due_date: '2026-12-03' })).toBe(3);
    expect(taskDurationDays({ id: 'x', task_name: 'X' })).toBe(1);
  });

  it('finds the longest planned chain as the critical path', () => {
    const scheduled = [
      { id: 'a', task_name: 'A', start_date: '2026-12-01', due_date: '2026-12-02' },
      { id: 'b', task_name: 'B', predecessorId: 'a', start_date: '2026-12-03', due_date: '2026-12-10' },
      { id: 'c', task_name: 'C', predecessorId: 'b', start_date: '2026-12-11', due_date: '2026-12-13' },
      { id: 'x', task_name: 'X', start_date: '2026-12-01', due_date: '2026-12-01' },
    ];
    const path = criticalPath(scheduled);
    expect(path.chain).toEqual(['a', 'b', 'c']);
    expect(path.ids.has('c')).toBe(true);
    expect(path.ids.has('x')).toBe(false);
    expect(path.days).toBe(2 + 8 + 3);
  });

  it('does not loop forever on cyclic data', () => {
    const cyclic = [
      { id: 'a', task_name: 'A', predecessorId: 'b', start_date: '2026-12-01', due_date: '2026-12-02' },
      { id: 'b', task_name: 'B', predecessorId: 'a', start_date: '2026-12-03', due_date: '2026-12-04' },
    ];
    expect(() => criticalPath(cyclic)).not.toThrow();
  });
});
