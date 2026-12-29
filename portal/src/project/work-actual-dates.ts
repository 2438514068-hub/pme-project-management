type WorkValues = Record<string, unknown>;

/** Form-side preview. The server applies the same coupling before persisting or creating an approval. */
export function linkedActualDateFields(kind: 'project' | 'task', values: WorkValues, changed: string, day: string, completedTask = false): WorkValues {
  const statusField = kind === 'project' ? 'project_status' : 'task_status';
  const startField = 'actual_start_date';
  const endField = kind === 'project' ? 'actual_end_date' : 'completed_date';
  if (![statusField,startField,endField].includes(changed)) return {};
  let status = String(values[statusField] ?? 'todo');
  let start = String(values[startField] ?? '');
  let end = String(values[endField] ?? '');
  if (changed === statusField) {
    if (status === 'todo') start = end = '';
    if (status === 'in_progress') { start ||= day; end = ''; }
  } else if (status !== 'cancelled') {
    status = completedTask ? 'completed' : end ? 'completed' : start ? 'in_progress' : 'todo';
  }
  if (status === 'in_progress') start ||= day;
  if (status === 'completed') {
    // A completed task may correct a date but must not be reopened or silently substitute a cleared end date.
    if (!(completedTask && changed === endField && !end)) {
      end ||= day;
      start ||= end;
    }
  }
  const next: WorkValues = { [statusField]:status, [startField]:start, [endField]:end };
  if (kind === 'project' && status === 'completed') next.project_progress = 100;
  return Object.fromEntries(Object.entries(next).filter(([key,value]) => String(values[key] ?? '') !== String(value ?? '')));
}
