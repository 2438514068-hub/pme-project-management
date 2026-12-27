import { useEffect } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { toast } from 'sonner';
import { displayFieldsStorageKey, displayPreferenceViews, normalizeDisplayFields, readLegacyDisplayFields, type DisplayField } from './display-fields';
import type { Person } from './domain';

type AccountPreference = { view: string; fields: string[] | null; accountId: string };
const preferenceKey = (accountId: string, view: string) => ['personal-display-preference', accountId, view] as const;

async function preferenceAction(action: 'read' | 'initialize' | 'save', view: string, accountId: string, fields?: string[], signal?: AbortSignal) {
  const result = await nocobaseClient.action<AccountPreference>('spm_display_preferences', action, {
    method: 'POST', body: { view, expectedAccountId: accountId, ...(fields ? { fields } : {}) }, signal,
  });
  if (result.accountId !== accountId || result.view !== view || (result.fields !== null && !Array.isArray(result.fields))) throw new Error('个人设置同步身份不匹配');
  return result;
}

function legacyFields(key: string | undefined) {
  try { return readLegacyDisplayFields(window.localStorage, key); }
  catch { return null; }
}

async function loadPreference(accountId: string, view: string, signal: AbortSignal) {
  let result = await preferenceAction('read', view, accountId, undefined, signal);
  const legacyKey = displayFieldsStorageKey(accountId, view);
  if (legacyKey) {
    const legacy = legacyFields(legacyKey);
    if (result.fields === null && legacy) {
      try { result = await preferenceAction('initialize', view, accountId, legacy, signal); }
      catch (error) {
        // An invalid legacy field list must not permanently block the account's settings.
        if ((error as { status?: number }).status !== 400) throw error;
      }
    }
    try { window.localStorage.removeItem(legacyKey); } catch { /* The server remains authoritative. */ }
  }
  return result;
}

/** Import every saved legacy view on the first authenticated visit to the old browser. */
export function useLegacyDisplayPreferenceMigration(userId: Person['id'] | undefined) {
  const accountId = userId == null ? '' : String(userId);
  const cache = useQueryClient();
  useEffect(() => {
    if (!accountId) return;
    for (const view of displayPreferenceViews) {
      if (!legacyFields(displayFieldsStorageKey(accountId, view))) continue;
      // Reuse the same query key as the list page; concurrent imports are also safe on the server.
      void cache.fetchQuery({
        queryKey: preferenceKey(accountId, view),
        queryFn: ({ signal }) => loadPreference(accountId, view, signal), retry: false,
      }).catch(() => { /* Keep the legacy value for the next visit if synchronization fails. */ });
    }
  }, [accountId, cache]);
}

export function useDisplayFields(view: string, fields: DisplayField[], enabled = true) {
  const { data: user } = useGetIdentity<Person>();
  const accountId = user?.id == null ? '' : String(user.id);
  const cache = useQueryClient();
  const queryKey = preferenceKey(accountId, view);
  const preference = useQuery({
    queryKey,
    enabled: Boolean(accountId) && enabled,
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    refetchInterval: 30_000,
    queryFn: ({ signal }) => loadPreference(accountId, view, signal),
  });
  const save = async (next: string[]) => {
    if (!accountId || !preference.data) return false;
    try {
      await cache.cancelQueries({ queryKey, exact: true });
      const result = await preferenceAction('save', view, accountId, normalizeDisplayFields(next, fields));
      await cache.cancelQueries({ queryKey, exact: true });
      cache.setQueryData(queryKey, result);
      toast.success('个人显示设置已同步');
      return true;
    } catch { toast.error('显示字段保存失败，请检查连接后重试。'); return false; }
  };
  return {
    visible: normalizeDisplayFields(preference.data?.fields, fields), save,
    ready: Boolean(accountId && preference.data), error: preference.isError && !preference.data,
    retry: () => void preference.refetch(),
  };
}
