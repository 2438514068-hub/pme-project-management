import { useEffect, useRef, useState } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { toast } from 'sonner';
import type { Person } from './domain';

type Configuration = { filter: string | null; sort: string | null; group?: string | null };
type AccountConfiguration = Configuration & { scope: string; accountId: string };
type Patch = Partial<Configuration>;

export function effectiveListConfiguration(params: URLSearchParams, filterKey: string, sortKey: string, saved?: Configuration): Configuration {
  return {
    filter: params.has(filterKey) ? params.get(filterKey) || null : saved?.filter ?? null,
    sort: params.has(sortKey) ? params.get(sortKey) || null : saved?.sort ?? null,
  };
}

async function request(action: 'read' | 'save', scope: string, accountId: string, patch: Patch = {}, signal?: AbortSignal) {
  const result = await nocobaseClient.action<AccountConfiguration>('spm_list_preferences', action, {
    method: 'POST', body: { scope, expectedAccountId: accountId, ...patch }, signal,
  });
  if (result.accountId !== accountId || result.scope !== scope || ![result.filter, result.sort, result.group ?? null].every(value => value === null || typeof value === 'string')) throw new Error('个人列表设置同步身份不匹配');
  return result;
}

export function useListPreferences(scope: string, filterKey: string, sortKey: string) {
  const { data: user } = useGetIdentity<Person>();
  const accountId = user?.id == null ? '' : String(user.id);
  const cache = useQueryClient();
  const [params, setParams] = useSearchParams();
  const queryKey = ['personal-list-preference', accountId, scope] as const;
  const identity = `${accountId}:${scope}`;
  const current = useRef({ identity, setParams });
  current.current = { identity, setParams };
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const preference = useQuery({
    queryKey, enabled: Boolean(accountId), retry: false, refetchOnWindowFocus: 'always', refetchOnReconnect: 'always', refetchInterval: 30_000,
    queryFn: ({ signal }) => request('read', scope, accountId, {}, signal),
  });
  const temporary = params.has(filterKey) || params.has(sortKey);
  const configuration = effectiveListConfiguration(params, filterKey, sortKey, preference.data);
  const ready = Boolean(accountId && preference.data);
  const signature = JSON.stringify([configuration, preference.data?.group]);
  const previous = useRef<{ identity: string; signature: string } | undefined>(undefined);
  useEffect(() => {
    if (!ready) return;
    const changed = previous.current?.identity === identity && previous.current.signature !== signature;
    previous.current = { identity, signature };
    if (changed && params.has('page')) setParams(next => { next.delete('page'); return next; }, { replace: true });
  }, [identity, signature, ready, params, setParams]);

  function clearOverrides(keys: string[]) {
    if (!mounted.current || current.current.identity !== identity) return;
    current.current.setParams(next => { for (const key of [...keys, 'page']) next.delete(key); return next; }, { replace: true });
  }

  const save = async (patch: Patch, extraClear: string[] = []) => {
    if (!ready || busy.current) return false;
    busy.current = true;
    setSaving(true);
    try {
      await cache.cancelQueries({ queryKey, exact: true });
      const result = await request('save', scope, accountId, patch);
      await cache.cancelQueries({ queryKey, exact: true });
      cache.setQueryData(queryKey, result);
      clearOverrides([...(Object.hasOwn(patch, 'filter') ? [filterKey] : []), ...(Object.hasOwn(patch, 'sort') ? [sortKey] : []), ...extraClear]);
      toast.success('个人列表设置已同步');
      return true;
    } catch { toast.error('个人列表设置保存失败，请重试。'); return false; }
    finally { busy.current = false; if (mounted.current) setSaving(false); }
  };
  return {
    ...configuration, group: preference.data?.group ?? null, temporary, ready, saving, error: preference.isError && !preference.data,
    loading: !ready && !preference.isError,
    hasSaved: Boolean(preference.data?.filter || preference.data?.sort), save,
    useSaved: () => clearOverrides([filterKey, sortKey]),
    retry: () => void preference.refetch(),
  };
}
