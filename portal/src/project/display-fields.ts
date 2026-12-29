export interface DisplayField {
  key: string;
  label: string;
  defaultVisible?: boolean;
  locked?: boolean;
}

export const displayPreferenceViews = ['projects-grid', 'projects-list', 'task-center-list', 'task-center-board', 'project-tasks-list', 'project-tasks-board'] as const;

export function defaultDisplayFields(fields: readonly DisplayField[]): string[] {
  return fields.filter(field => field.locked || field.defaultVisible).map(field => field.key);
}

export function normalizeDisplayFields(raw: unknown, fields: readonly DisplayField[]): string[] {
  if (!Array.isArray(raw)) return defaultDisplayFields(fields);
  const allowed = new Set(fields.map(field => field.key));
  const locked = fields.filter(field => field.locked).map(field => field.key);
  return [...locked, ...new Set(raw.filter((key): key is string => typeof key === 'string' && allowed.has(key) && !locked.includes(key)))];
}

/** Upgrade views still using a prior default layout without altering a custom field selection. */
export function upgradeDefaultDisplayFields(visible: string[], fields: readonly DisplayField[], priorDefaults: readonly string[]): string[] {
  const prior = normalizeDisplayFields(priorDefaults, fields);
  return visible.length === prior.length && visible.every((key, index) => key === prior[index]) ? defaultDisplayFields(fields) : visible;
}

export function displayFieldsStorageKey(userId: string | number | undefined, view: string): string | undefined {
  return userId == null || String(userId) === '' ? undefined : `sample-project-display-fields:v1:${encodeURIComponent(String(userId))}:${view}`;
}

/** Only used for the one-time import of existing browser-local preferences. */
export function readLegacyDisplayFields(storage: Pick<Storage, 'getItem'>, key: string | undefined): string[] | null {
  if (key) {
    try {
      const raw: unknown = JSON.parse(storage.getItem(key) || 'null');
      if (Array.isArray(raw) && raw.length <= 32 && raw.every(field => typeof field === 'string' && field.length <= 64)) return raw;
    } catch { /* An unavailable or corrupted legacy record is not imported. */ }
  }
  return null;
}
