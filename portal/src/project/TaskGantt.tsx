import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { toast } from 'sonner';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import type { CrudFilters, CrudSorting } from '@refinedev/core';
import { ChevronDown, ChevronRight, Expand, GripVertical, Plus, RotateCcw } from 'lucide-react';
import { useGanttTasks } from './data';
import { workflowApi } from './workflow-api';
import {
  R,
  type Id,
  type Project,
  type Task,
  dayNumber,
  isoDay,
  dateLabel,
  today,
  nameOf,
  progress,
  taskProgress,
} from './domain';
import {
  ganttRows,
  hierarchicalGanttRows,
  ganttWindow,
  type GanttScale,
  combineRanges,
  shiftRange,
  type DateRange,
  type DragMode,
  type GanttRow,
} from './gantt-domain';
import { Status, State, Button, CanAccess, useOpen } from './ui';
import type { Entity } from './system/types';
import { criticalPath } from './wbs';
import { useBusinessDay } from './use-business-day';
import './gantt.css';

const EMPTY_TASKS: Task[] = [];
const ROW_HEIGHT = 44;
const HEADER_HEIGHT = 62;
interface DragState {
  task: Task;
  mode: DragMode;
  pointerId: number;
  originX: number;
  scroll: number;
  clientX: number;
  range: DateRange;
  next: DateRange;
  pixelDay: number;
  changed: boolean;
}
export function TaskGantt({
  project,
  projectId,
  filters = [],
  structure,
  sorters,
}: {
  project?: Project;
  projectId?: Id;
  filters?: CrudFilters;
  structure?: { stages: Entity[]; packages: Entity[] };
  sorters?: CrudSorting;
}) {
  const scope = project?.id || projectId;
  const currentDay = useBusinessDay();
  const query = useGanttTasks(
    scope ? [...filters, { field: 'project_id', operator: 'eq', value: scope }] : filters,
    scope ? 'record' : 'workspace',
    sorters,
    currentDay,
  );
  const tasks = query.data || EMPTY_TASKS,
    can = useAclEvaluator(),
    open = useOpen();
  const criticalIds = useMemo(() => criticalPath(tasks).ids, [tasks]);
  const [zoom, setZoom] = useState<GanttScale>('适应'),
    [collapsed, setCollapsed] = useState<Set<string>>(new Set()),
    [preview, setPreview] = useState<{ id: string; range: DateRange } | null>(null),
    [saving] = useState<string | null>(null),
    [scrollTop, setScrollTop] = useState(0),
    [viewport, setViewport] = useState({ width: 1050, height: 520 }),
    [savedRange] = useState<DateRange | null>(null),
    [dragging, setDragging] = useState(false);
  const frame = useRef<HTMLDivElement>(null),
    drag = useRef<DragState | null>(null),
    busy = useRef(false),
    suppressClick = useRef(0),
    history = useRef<{
      id: Id;
      before: Pick<Task, 'start_date' | 'due_date'>;
      after: Pick<Task, 'start_date' | 'due_date'>;
    } | null>(null);
  const labelWidth = viewport.width < 700 ? 220 : 318;
  const preserveOrder = Boolean(sorters?.length);
  const rows = useMemo(
    () =>
      structure && project
        ? hierarchicalGanttRows(tasks, collapsed, project, structure, preserveOrder)
        : ganttRows(tasks, collapsed, project, preserveOrder),
    [tasks, collapsed, project, structure, preserveOrder]
  );
  const allRows = useMemo(
    () =>
      structure && project
        ? hierarchicalGanttRows(tasks, new Set(), project, structure, preserveOrder)
        : ganttRows(tasks, new Set(), project, preserveOrder),
    [tasks, project, structure, preserveOrder]
  );
  const allRange = combineRanges(allRows.map((row) => row.range));
  const day = dayNumber(today());
  const { first, last, pixelDay, width, todayScroll } = ganttWindow(
    allRange,
    day,
    zoom,
    viewport.width - labelWidth
  );
  const days = last - first + 1;
  const scopeKey = JSON.stringify(query.queryKey);
  useLayoutEffect(() => {
    if (frame.current && !query.isLoading && !query.error && !drag.current)
      frame.current.scrollLeft = todayScroll;
  }, [
    first,
    pixelDay,
    todayScroll,
    zoom,
    labelWidth,
    viewport.width,
    query.isLoading,
    query.error,
    scopeKey,
  ]);
  const firstVisible = Math.max(0, Math.floor((scrollTop - HEADER_HEIGHT) / ROW_HEIGHT) - 7),
    lastVisible = Math.min(rows.length, firstVisible + Math.ceil(viewport.height / ROW_HEIGHT) + 16);
  const visible = rows.slice(firstVisible, lastVisible);
  const tickStep = Math.max(pixelDay >= 27 ? 1 : pixelDay >= 12 ? 7 : 30, Math.ceil(days / 600));
  const ticks = Array.from({ length: Math.ceil(days / tickStep) }, (_, i) => first + i * tickStep);
  const months = useMemo(() => {
    const output: { day: number; label: string; width: number }[] = [];
    let cursor = first;
    while (cursor <= last) {
      const date = new Date(cursor * 86400000),
        next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) / 86400000;
      output.push({
        day: cursor,
        label: date.getUTCFullYear() + ' 年 ' + (date.getUTCMonth() + 1) + ' 月',
        width: (Math.min(next, last + 1) - cursor) * pixelDay,
      });
      cursor = next;
    }
    return output;
  }, [first, last, pixelDay]);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setViewport({ width: node.clientWidth, height: node.clientHeight })
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [query.isLoading, query.error]);
  function toggle(key: string) {
    setCollapsed((old) => {
      const next = new Set(old);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }
  function editable(task: Task, mode: DragMode) {
    if (!can({ resource: R.tasks, action: 'update', id: task.id })) return false;
    const fields =
      mode === 'start' ? ['start_date'] : mode === 'end' ? ['due_date'] : ['start_date', 'due_date'];
    return fields.every((field) => can({ resource: R.tasks, action: 'update', id: task.id, field }));
  }
  function updateDrag(x: number) {
    const state = drag.current;
    if (!state) return;
    state.clientX = x;
    const delta = Math.round(
      (x - state.originX + (frame.current?.scrollLeft || 0) - state.scroll) / state.pixelDay
    );
    state.next = shiftRange(state.range, state.mode, delta);
    state.changed = state.mode === 'schedule' || Math.abs(x - state.originX) > 4 || delta !== 0;
    setPreview({ id: String(state.task.id), range: state.next });
  }
  useEffect(() => {
    if (!dragging) return;
    let animation = 0;
    function tick() {
      const state = drag.current,
        node = frame.current;
      if (state && node) {
        const bounds = node.getBoundingClientRect();
        const direction =
          state.clientX > bounds.right - 26 ? 1 : state.clientX < bounds.left + labelWidth + 18 ? -1 : 0;
        if (direction) {
          const before = node.scrollLeft;
          node.scrollLeft += direction * 12;
          if (before !== node.scrollLeft) updateDrag(state.clientX);
        }
      }
      animation = requestAnimationFrame(tick);
    }
    animation = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animation);
  }, [dragging, labelWidth]);
  useEffect(
    () => () => {
      drag.current = null;
    },
    []
  );
  async function save(task: Task, range: DateRange, mode: DragMode) {
    if (busy.current || !editable(task, mode)) return;
    const values: Record<string, string> = {};
    if (mode !== 'end') values.start_date = isoDay(range.start);
    if (mode !== 'start') values.due_date = isoDay(range.end);
    const reason = window.prompt('调整排期需提交任务变更申请，请填写原因：', '');
    if (!reason?.trim()) return;
    try {
      await workflowApi.taskSubmit({ taskId: task.id, reason: reason.trim(), changes: values });
      toast.success('排期变更已提交审批，审批通过前原排期不变。');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '提交失败');
    }
    return;
  }
  function begin(e: ReactPointerEvent, task: Task, mode: DragMode, range?: DateRange) {
    if (e.button !== 0 || busy.current) return;
    if (!editable(task, mode)) return;
    const timeline = e.currentTarget.closest('[data-gantt-track]') as HTMLElement | null;
    if (mode === 'schedule' && !timeline) return;
    e.preventDefault();
    e.stopPropagation();
    const initial = range || {
      start: first + Math.floor((e.clientX - timeline!.getBoundingClientRect().left) / pixelDay),
      end: 0,
    };
    if (!range) initial.end = initial.start;
    drag.current = {
      task,
      mode,
      pointerId: e.pointerId,
      originX: e.clientX,
      clientX: e.clientX,
      scroll: frame.current?.scrollLeft || 0,
      range: initial,
      next: initial,
      pixelDay,
      changed: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setPreview({ id: String(task.id), range: initial });
  }
  function move(e: ReactPointerEvent) {
    if (drag.current?.pointerId !== e.pointerId) return;
    e.stopPropagation();
    updateDrag(e.clientX);
  }
  function cancel() {
    drag.current = null;
    setDragging(false);
    suppressClick.current = Date.now() + 350;
    setPreview(null);
  }
  function finish(e: ReactPointerEvent) {
    const state = drag.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.stopPropagation();
    drag.current = null;
    setDragging(false);
    suppressClick.current = Date.now() + 350;
    if (!state.changed) {
      setPreview(null);
      if (state.mode === 'move') show(state.task);
      return;
    }
    void save(state.task, state.next, state.mode).catch(() => {});
  }
  function show(task: Task) {
    open(scope ? 'task/show/' + task.id : 'show/' + task.id);
  }
  function bar(row: GanttRow) {
    const isTask = row.kind === 'task',
      task = isTask ? row.task : undefined;
    const range = task && preview?.id === String(task.id) ? preview.range : row.range;
    if (!range) return null;
    const allowed = Boolean(task && editable(task, 'move'));
    let complete = 0;
    if (row.kind === 'task') {
      const childProgress = row.descendantCount
        ? Math.round((row.completedChildren / row.descendantCount) * 100)
        : 0;
      complete = row.task.task_status === 'completed' ? 100 : taskProgress(row.task) ?? childProgress;
    } else {
      complete = progress(row.project?.project_progress);
    }
    const dates = isoDay(range.start) + ' 至 ' + isoDay(range.end);
    const label = isTask ? row.task.task_name : row.project?.project_name || '项目计划';
    return (
      <div
        role={isTask ? 'button' : undefined}
        tabIndex={isTask ? 0 : undefined}
        data-testid={isTask ? 'gantt-bar-' + task!.id : undefined}
        aria-label={label + '，' + dates}
        aria-disabled={saving === String(task?.id) || undefined}
        className={
          'gantt-bar ' +
          (isTask ? 'gantt-state-' + row.task.task_status : 'gantt-project-bar') +
          (isTask && row.derived ? ' gantt-derived' : '') +
          (isTask && criticalIds.has(String(task?.id)) ? ' gantt-critical' : '') +
          (allowed ? ' gantt-editable' : '') +
          (saving === String(task?.id) ? ' gantt-saving' : '')
        }
        title={
          label + '\n' + dates + (isTask && row.derived ? '\n按子任务日期汇总，拖动可设置本任务日期' : '')
        }
        style={{
          left: (range.start - first) * pixelDay,
          width: Math.max(9, (range.end - range.start + 1) * pixelDay),
        }}
        onPointerDown={task ? (e) => begin(e, task, 'move', range) : undefined}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={cancel}
        onLostPointerCapture={() => {
          if (drag.current) cancel();
        }}
        onClick={
          task
            ? (e) => {
                if (Date.now() < suppressClick.current) return;
                if (e.detail === 0 || !allowed) show(task);
              }
            : undefined
        }
        onKeyDown={
          task
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  show(task);
                } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && allowed) {
                  e.preventDefault();
                  void save(
                    task,
                    shiftRange(range, 'move', (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 7 : 1)),
                    'move'
                  ).catch(() => {});
                }
              }
            : undefined
        }
      >
        <span className="gantt-progress-fill" style={{ width: complete + '%' }} />
        {task && editable(task, 'start') && (
          <span
            role="button"
            tabIndex={0}
            data-testid={'gantt-start-' + task.id}
            aria-label={'调整开始日期：' + task.task_name}
            className="gantt-resize gantt-resize-start"
            onPointerDown={(e) => begin(e, task, 'start', range)}
            onPointerMove={move}
            onPointerUp={finish}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.stopPropagation();
                e.preventDefault();
                void save(task, shiftRange(range, 'start', e.key === 'ArrowLeft' ? -1 : 1), 'start').catch(
                  () => {}
                );
              }
            }}
          >
            <GripVertical size={12} />
          </span>
        )}
        <span className="gantt-bar-label">{label}</span>
        {task && editable(task, 'end') && (
          <span
            role="button"
            tabIndex={0}
            data-testid={'gantt-end-' + task.id}
            aria-label={'调整截止日期：' + task.task_name}
            className="gantt-resize gantt-resize-end"
            onPointerDown={(e) => begin(e, task, 'end', range)}
            onPointerMove={move}
            onPointerUp={finish}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.stopPropagation();
                e.preventDefault();
                void save(task, shiftRange(range, 'end', e.key === 'ArrowLeft' ? -1 : 1), 'end').catch(
                  () => {}
                );
              }
            }}
          >
            <GripVertical size={12} />
          </span>
        )}
      </div>
    );
  }
  async function undo() {
    const item = history.current;
    if (!item || busy.current) return;
    const task = tasks.find((row) => String(row.id) === String(item.id));
    if (!task || !editable(task, 'move')) return;
    const reason = window.prompt('撤销排期调整需提交任务变更申请，请填写原因：', '');
    if (!reason?.trim()) return;
    try {
      await workflowApi.taskSubmit({
        taskId: task.id,
        reason: reason.trim(),
        changes: { start_date: item.before.start_date || null, due_date: item.before.due_date || null },
      });
      toast.success('排期调整已申请恢复原值，审批通过前保持不变。');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '提交失败');
    }
    return;
  }
  function jumpToToday() {
    if (frame.current) frame.current.scrollLeft = todayScroll;
  }
  return (
    <div className="task-gantt">
      <div className="gantt-toolbar">
        <div className="view-switch">
          {(['日', '周', '月', '适应'] as GanttScale[]).map((z) => (
            <button
              key={z}
              disabled={Boolean(saving)}
              className={zoom === z ? 'selected' : ''}
              onClick={() => setZoom(z)}
            >
              {z}
            </button>
          ))}
        </div>
        <Button size="sm" variant="outline" onClick={jumpToToday}>
          今天
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            setCollapsed(
              collapsed.size
                ? new Set()
                : new Set(
                    allRows.filter((row) => row.kind === 'project' || row.childCount).map((row) => row.key)
                  )
            )
          }
        >
          <Expand size={14} />
          {collapsed.size ? '展开全部' : '折叠全部'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!history.current || Boolean(saving)}
          onClick={() => void undo().catch(() => {})}
        >
          <RotateCcw size={14} />
          撤销排期
        </Button>
        <span className="toolbar-spacer" />
        <CanAccess resource={scope ? R.projects : R.tasks} action={scope ? 'update' : 'create'} id={scope}>
          <CanAccess resource={R.tasks} action="create">
            <Button size="sm" onClick={() => open('/dispatch?tab=tasks&create=1')}>
              <Plus size={14} />
              新建任务
            </Button>
          </CanAccess>
        </CanAccess>
      </div>
      <div className="gantt-description">
        <span>拖动任务条平移，拖动两端调整日期；父子任务分别排期。空白任务行可拖出排期。</span>
        <small role="status">
          {saving
            ? '正在保存排期…'
            : preview
            ? isoDay(preview.range.start) + ' — ' + isoDay(preview.range.end)
            : tasks.length + ' 项任务'}
        </small>
      </div>
      <State
        loading={query.isLoading}
        error={query.error}
        retry={() => query.refetch()}
        empty={!tasks.length && !project}
      >
        <div
          className="gantt-frame"
          ref={frame}
          onScroll={(e) => {
            setScrollTop(e.currentTarget.scrollTop);
          }}
        >
          <div className="gantt-canvas" style={{ width: labelWidth + width }}>
            <div className="gantt-axis">
              <div className="gantt-corner" style={{ width: labelWidth }}>
                <strong>项目 / 阶段 / 工作包 / 任务</strong>
                <span>负责人 · 进度</span>
              </div>
              <div className="gantt-date-axis" style={{ width }}>
                <div className="gantt-months">
                  {months.map((m) => (
                    <span key={m.day} style={{ left: (m.day - first) * pixelDay, width: m.width }}>
                      {m.label}
                    </span>
                  ))}
                </div>
                <div className="gantt-days">
                  {ticks.map((n) => (
                    <span key={n} style={{ left: (n - first) * pixelDay, width: tickStep * pixelDay }}>
                      {isoDay(n).slice(5)}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="gantt-rows" style={{ height: rows.length * ROW_HEIGHT }}>
              {day >= first && day <= last && (
                <div className="gantt-today" style={{ left: labelWidth + (day - first + 0.5) * pixelDay }}>
                  <span>今天</span>
                </div>
              )}
              {visible.map((row, index) => {
                const task = row.kind === 'task' ? row.task : undefined,
                  range = preview && String(task?.id) === preview.id ? preview.range : row.range;
                return (
                  <div
                    key={row.key}
                    className={'gantt-row ' + (row.kind === 'project' ? 'gantt-project-row' : '')}
                    style={{ top: (firstVisible + index) * ROW_HEIGHT }}
                  >
                    <div
                      className="gantt-row-label"
                      style={{
                        width: labelWidth,
                        paddingLeft:
                          row.kind === 'task'
                            ? 12 + Math.min(row.depth + 1, 9) * 15
                            : 12 + (row.summaryDepth || 0) * 15,
                      }}
                    >
                      {row.kind === 'project' || row.childCount > 0 ? (
                        <button
                          className="gantt-expand"
                          aria-label={
                            (collapsed.has(row.key) ? '展开' : '折叠') +
                            (row.kind === 'task' ? row.task.task_name : row.project?.project_name || '项目')
                          }
                          onClick={() => toggle(row.key)}
                        >
                          {collapsed.has(row.key) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        </button>
                      ) : (
                        <span className="gantt-expand-spacer" />
                      )}
                      <div className="gantt-row-title">
                        {row.kind === 'task' ? (
                          <button onClick={() => show(row.task)} title={row.task.task_name}>
                            {row.task.task_name}
                          </button>
                        ) : (
                          <strong>{row.project?.project_name || '项目'}</strong>
                        )}
                        <small>
                          {row.kind === 'task'
                            ? row.descendantCount
                              ? '已完成 ' + row.completedChildren + '/' + row.descendantCount + ' 子任务'
                              : nameOf(row.task.task_owner)
                            : '已完成 ' + row.completedCount + '/' + row.taskCount + ' 任务'}
                        </small>
                      </div>
                      <span className="gantt-row-progress">
                        {row.kind === 'project' ? (
                          progress(row.project?.project_progress) + '%'
                        ) : (
                          <Status value={row.task.task_status} dueDate={row.task.due_date} />
                        )}
                      </span>
                    </div>
                    <div
                      className="gantt-track"
                      data-gantt-track
                      data-testid={task ? 'gantt-track-' + task.id : undefined}
                      style={{ width, backgroundSize: pixelDay + 'px 100%' }}
                      onPointerDown={task && !row.range ? (e) => begin(e, task, 'schedule') : undefined}
                      onPointerMove={move}
                      onPointerUp={finish}
                      onPointerCancel={cancel}
                    >
                      {bar(row)}
                      {task && !range && (
                        <span className="gantt-unscheduled">
                          {editable(task, 'schedule') ? '拖动设置排期，或点击任务编辑' : '尚未排期'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {savedRange && (
          <p className="gantt-saved">
            排期已保存 · {dateLabel(isoDay(savedRange.start))} — {dateLabel(isoDay(savedRange.end))}
          </p>
        )}
      </State>
    </div>
  );
}
