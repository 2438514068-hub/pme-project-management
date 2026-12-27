import { useWorkspaceCrudFilters, useScopeFilter } from '@/workspace/workspace';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { BaseRecord, CrudFilters, CrudSorting } from '@refinedev/core';
import { dataProvider } from '@nocobase/portal-sdk/data';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { useCanAccess } from '@nocobase/portal-sdk/acl';
import { toast } from 'sonner';
import { messageOf, R, type Task, type Id } from './domain';
import { requiresLoadedSort, sortLoadedRecords, stableListSort } from './list-sort';

export interface ListOptions {
  page?: number;
  allPages?: boolean;
  size?: number;
  filters?: CrudFilters;
  sort?: string;
  sorters?: CrudSorting;
  sortDay?: string;
  appends?: string[];
  enabled?: boolean;
  fields?: string[];
  accessResource?: string;
  scope?: 'workspace' | 'record';
}
export function useRecords<T extends BaseRecord>(resource: string, options: ListOptions = {}) {
  const allowed = useCanAccess({ resource: options.accessResource || resource, action: 'list' });
  const recordScoped = options.filters?.some(filter =>
    'field' in filter && filter.operator === 'eq' &&
    ['project_id', 'projectId', 'parentId', 'task_id'].includes(filter.field));
  const scopeFilters = useWorkspaceCrudFilters(resource, options.scope ?? (recordScoped ? 'record' : 'workspace'));
  const defaultSorters: CrudSorting = [{ field: options.sort?.replace(/^-/, '') || 'createdAt', order: options.sort?.startsWith('-') ? 'desc' : 'asc' }];
  const sorters = options.sorters ?? (options.allPages ? stableListSort(defaultSorters) : defaultSorters);
  const loadedSort = requiresLoadedSort(sorters);
  return useQuery({
    queryKey: ['project-app', resource, options, scopeFilters],
    queryFn: async ({ signal }) => {
      const load = (currentPage: number) => dataProvider.getList<T>({
        resource,
        pagination: {
          currentPage,
          pageSize: loadedSort ? 200 : options.size || 30,
          mode: 'server',
        },
        filters: [
          ...(options.filters || []),
          ...scopeFilters,
        ],
        sorters: loadedSort ? [{ field: 'id', order: 'asc' }] : sorters,
        meta: { appends: options.appends, fields: options.fields },
      });
      if (!options.allPages && !loadedSort) return load(options.page || 1);
      const first = await load(1);
      const data = [...first.data];
      const seen = new Set(data.map(row => String(row.id)));
      for (let page = 2; data.length < first.total; page++) {
        signal.throwIfAborted();
        const next = await load(page);
        if (next.total !== first.total || !next.data.length) throw new Error('列表已变化，请刷新后重试');
        for (const row of next.data) {
          if (seen.has(String(row.id))) throw new Error('分页记录重复，请刷新后重试');
          seen.add(String(row.id));
          data.push(row);
        }
      }
      if (!loadedSort) return { ...first, data };
      const sorted = sortLoadedRecords(data, sorters, options.sortDay);
      const size = options.size || 30;
      const offset = ((options.page || 1) - 1) * size;
      return { ...first, data: options.allPages ? sorted : sorted.slice(offset, offset + size) };
    },
    enabled: allowed && options.enabled !== false,
    retry: false,
  });
}
export function useRecord<T extends BaseRecord>(resource: string, id?: Id, appends?: string[]) {
  const allowed = useCanAccess({ resource, action: 'get', id });
  return useQuery({
    queryKey: ['project-app', resource, 'record', id, appends || []],
    queryFn: () => dataProvider.getOne<T>({ resource, id: id!, meta: { appends } }),
    enabled: allowed && id !== undefined && id !== 'new',
    retry: false,
  });
}
export function useWrite(resource: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      values,
      remove,
    }: {
      id?: Id;
      values?: Record<string, unknown>;
      remove?: boolean;
    }) => {
      if (remove) return dataProvider.deleteOne({ resource, id: id! });
      if (id === undefined) return dataProvider.create({ resource, variables: values || {} });
      const result = await dataProvider.update({ resource, id, variables: values || {} });
      // NocoBase update returns an array even for filterByTk on this host.
      const record = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!record) throw new Error('未收到更新记录，请刷新后核对保存结果。');
      return { ...result, data: record };
    },
    onSuccess: () => {
      void cache.invalidateQueries({ queryKey: ['project-app'] });
      toast.success('已保存');
    },
    onError: (e) => toast.error(messageOf(e)),
  });
}
export function useAggregate(
  resource: string,
  dimensions: string[] = [],
  filter: Record<string, unknown> = {},
  enabled = true
) {
  const allowed = useCanAccess({ resource, action: 'list' });
  const scopeFilter = useScopeFilter(resource);
  const effectiveFilter = Object.keys(scopeFilter).length ? { $and: [filter, scopeFilter] } : filter;
  return useQuery({
    queryKey: ['project-app', resource, 'aggregate', dimensions, effectiveFilter],
    enabled: allowed && enabled,
    retry: false,
    queryFn: () =>
      nocobaseClient.action<Record<string, string | number>[]>(resource, 'query', {
        method: 'POST',
        body: {
          measures: [{ field: ['id'], aggregation: 'count', alias: 'count' }],
          dimensions: dimensions.map((field) => ({ field: field.split('.'), alias: field })),
          filter: effectiveFilter,
        },
      }),
  });
}

/** Gantt hierarchy needs every matching task, including children beyond the first API page. */
export function useGanttTasks(filters: CrudFilters, mode: 'workspace' | 'record' = 'workspace', sorters?: CrudSorting, sortDay?: string) {
  const scopeFilters = useWorkspaceCrudFilters(R.tasks, mode);
  const allowed = useCanAccess({ resource: R.tasks, action: 'list' });
  const key = ['project-app', R.tasks, 'gantt', filters, scopeFilters, sorters, sortDay] as const;
  const loadedSort = Boolean(sorters && requiresLoadedSort(sorters));
  const query = useQuery({
    queryKey: key,
    enabled: allowed,
    retry: false,
    queryFn: async ({ signal }) => {
      const records = new Map<string, Task>();
      for (let page = 1; ; page++) {
        if (signal.aborted) throw new DOMException('已取消加载', 'AbortError');
        const result = await dataProvider.getList<Task>({
          resource: R.tasks,
          pagination: { mode: 'server', currentPage: page, pageSize: 200 },
          filters: [...filters, ...scopeFilters],
          sorters: sorters?.length && !loadedSort ? stableListSort(sorters) : [{ field: 'id', order: 'asc' }],
          meta: { appends: ['project', 'task_owner', 'deputy_owner', 'milestones'] },
        });
        for (const row of result.data) records.set(String(row.id), row);
        if (result.data.length < 200 || page * 200 >= result.total) {
          const data = [...records.values()];
          return loadedSort && sorters ? sortLoadedRecords(data, sorters, sortDay) : data;
        }
      }
    },
  });
  return { ...query, queryKey: key };
}
