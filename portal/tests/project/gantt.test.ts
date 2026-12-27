import { describe, it, expect } from 'vitest';
import { ganttRows, shiftRange, ganttWindow } from '../../src/project/gantt-domain';
import { dayNumber, type Task, type Project } from '../../src/project/domain';
const task = (id: number, fields: Partial<Task> = {}): Task =>
  ({ id, project_id: 1, task_name: '任务' + id, task_status: 'todo', ...fields } as Task);
describe('甘特图排期与任务树', () => {
  it('跨月平移保留工期，缩放两端不能倒置，空白行支持反向拖动', () => {
    const start = dayNumber('2028-02-28'),
      end = dayNumber('2028-03-02');
    expect(shiftRange({ start, end }, 'move', 2)).toEqual({ start: start + 2, end: end + 2 });
    expect(shiftRange({ start, end }, 'start', 20)).toEqual({ start: end, end });
    expect(shiftRange({ start, end }, 'end', -20)).toEqual({ start, end: start });
    expect(shiftRange({ start, end: start }, 'schedule', -3)).toEqual({
      start: start - 3,
      end: start,
    });
  });
  it('父任务可从深层子任务汇总日期，折叠不改变完成数量，项目进度保留原值', () => {
    const project = { id: 1, project_name: '首件试制', project_progress: 0.37 } as Project;
    const records = [
      task(1),
      task(2, {
        parentId: 1,
        start_date: '2026-12-08',
        due_date: '2026-12-12',
        task_status: 'completed',
      }),
      task(3, { parentId: 2, due_date: '2026-12-18' }),
    ];
    const full = ganttRows(records, new Set(), project);
    const parent = full.find((r) => r.key === 'task:1')!;
    expect(parent).toMatchObject({
      derived: true,
      descendantCount: 2,
      completedChildren: 1,
      range: { start: dayNumber('2026-12-08'), end: dayNumber('2026-12-18') },
    });
    expect(ganttRows(records, new Set(['task:1']), project).map((r) => r.key)).toEqual([
      'project:1',
      'task:1',
    ]);
    expect(full[0]).toMatchObject({
      project: { project_progress: 0.37 },
      taskCount: 3,
      completedCount: 1,
    });
  });
  it('过滤掉父任务或存在旧循环时，每项任务仍仅显示一次', () => {
    const records = [task(1, { parentId: 2 }), task(2, { parentId: 1 }), task(3, { parentId: 99 })];
    expect(
      ganttRows(records, new Set())
        .filter((r) => r.kind === 'task')
        .map((r) => r.key)
        .sort()
    ).toEqual(['task:1', 'task:2', 'task:3']);
  });
});

describe('甘特图以今天为基准的视口', () => {
  const day = dayNumber('2026-12-06');
  it('历史任务不会压缩适应比例，默认保留今天左侧缓冲', () => {
    const recent = ganttWindow({ start: day - 10, end: day + 60 }, day, '适应', 700);
    const historical = ganttWindow({ start: day - 900, end: day + 60 }, day, '适应', 700);
    expect(historical.pixelDay).toBe(recent.pixelDay);
    expect((day - historical.first + 0.5) * historical.pixelDay - historical.todayScroll).toBe(
      historical.inset
    );
    expect(historical.first).toBeLessThan(day - 900);
    expect(historical.todayScroll + 700).toBeLessThanOrEqual(historical.width);
  });
  it('全是历史任务或没有日期时仍可查看今天和未来', () => {
    for (const range of [undefined, { start: day - 400, end: day - 10 }]) {
      for (const scale of ['日', '周', '月', '适应'] as const) {
        const view = ganttWindow(range, day, scale, 600);
        expect(view.first).toBeLessThan(day);
        expect(view.last).toBeGreaterThan(day);
        expect((day - view.first + 0.5) * view.pixelDay - view.todayScroll).toBeCloseTo(view.inset);
        expect(view.inset).toBeGreaterThanOrEqual(24);
      }
    }
  });
  it('适应将主要空间留给今天之后，并在窄屏保留缓冲', () => {
    for (const width of [100, 600, 1400]) {
      const view = ganttWindow({ start: day - 1000, end: day + 200 }, day, '适应', width);
      expect(200.5 * view.pixelDay + view.inset).toBeLessThanOrEqual(width);
      expect(view.inset).toBeLessThan(width / 2);
    }
  });
});
