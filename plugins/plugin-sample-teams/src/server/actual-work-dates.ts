import { TeamError, WORK_STATUSES, type Values } from './policy';

export function shanghaiWorkDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value;
  return part('year') + '-' + part('month') + '-' + part('day');
}

/** Derive only fields affected by a status/date action; never rewrite unrelated legacy records. */
export function synchronizeActualWorkDates(kind: 'project' | 'task', previous: Values, values: Values, day = shanghaiWorkDay()): Values {
  const statusField = kind === 'project' ? 'project_status' : 'task_status';
  const startField = 'actual_start_date';
  const endField = kind === 'project' ? 'actual_end_date' : 'completed_date';
  if (![statusField,startField,endField].some(field => field in values)) return values;
  const result = { ...values };
  for (const field of [startField,endField]) if (result[field] === '') result[field] = null;
  const next = { ...previous, ...result };
  const priorStatus = String(previous[statusField] ?? 'todo');
  let status = String(next[statusField] ?? 'todo');
  if (!WORK_STATUSES.has(status)) return result;
  let start = next[startField] ?? null;
  let end = next[endField] ?? null;
  const statusChanged = statusField in values && status !== priorStatus;
  if (statusChanged) {
    if (status === 'todo') {
      if ((startField in values && start) || (endField in values && end)) throw new TeamError('A not-started record cannot contain actual dates');
      start = end = null;
    } else if (status === 'in_progress') {
      if (endField in values && end) throw new TeamError('An in-progress record cannot contain an actual end date');
      start ||= day;
      end = null;
    }
  } else if (status !== 'cancelled' && (startField in values || endField in values)) {
    if (end) status = 'completed';
    else if (start) status = 'in_progress';
    else status = 'todo';
  }
  if (status === 'in_progress') start ||= day;
  if (status === 'completed') {
    end ||= day;
    start ||= end;
  }
  const set = (field: string, value: unknown) => {
    if (String(next[field] ?? '') !== String(value ?? '')) result[field] = value;
  };
  set(statusField,status);
  set(startField,start);
  set(endField,end);
  for (const field of [startField,endField]) {
    const value = result[field];
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value > day) {
      throw new TeamError('Actual dates cannot be in the future');
    }
  }
  if (kind === 'project' && status === 'completed' && priorStatus !== 'completed') result.project_progress = 1;
  return result;
}
