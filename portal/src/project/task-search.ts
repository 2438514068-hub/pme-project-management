export function taskSearch(params: URLSearchParams, from: string, to: string) {
  const filters = new URLSearchParams();
  for (const key of ['q', 'status', 'priority', 'month', 'team', 'view', 'unassigned', 'tf', 'due', 'ts']) {
    const value = params.get(key);
    if (value || (value === '' && (key === 'tf' || key === 'ts'))) filters.set(key, value);
  }
  if (from === 'schedule' && !filters.has('view')) filters.set('view', 'timeline');
  if (to === 'mine' || from === 'mine') filters.delete('unassigned');
  return filters.toString();
}
