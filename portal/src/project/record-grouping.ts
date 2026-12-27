import { dateLabel } from './domain';
import type { SortField, SortRule } from './list-sort';

export const MAX_GROUP_RULES = 3;
export type GroupValue = { key: string; label: string; order: string | number };
export type RecordGroupField<T> = SortField & { value: (record: T, day: string) => GroupValue | null };

export function groupScalar(value: unknown, label?: string): GroupValue | null {
  if (value == null || String(value).trim() === '') return null;
  const key = String(value);
  return { key, label: label ?? key, order: typeof value === 'number' ? value : label ?? key };
}

export function groupDate(value: string | undefined): GroupValue | null {
  return value ? groupScalar(value.slice(0, 10), dateLabel(value)) : null;
}

export function groupRemaining(value: number | null): GroupValue | null {
  return value === null ? null : groupScalar(value, value < 0 ? `已逾期 ${-value} 天` : value === 0 ? '今天到期' : `剩余 ${value} 天`);
}

export function groupEnum(value: string, options: Record<string, string>) {
  if (!value) return null;
  return { key: value, label: options[value] || value, order: Object.keys(options).indexOf(value) === -1 ? value : Object.keys(options).indexOf(value) };
}

export function parseGrouping(raw: string | null, fields: readonly SortField[]) {
  const rules: SortRule[] = [];
  if (!raw) return { rules, invalid: false };
  let decoded: unknown;
  try { if (raw.length > 2000) throw new Error(); decoded = JSON.parse(raw); } catch { return { rules, invalid: true }; }
  if (!Array.isArray(decoded)) return { rules, invalid: true };
  let invalid = decoded.length > MAX_GROUP_RULES;
  for (const item of decoded.slice(0, MAX_GROUP_RULES)) {
    if (!item || !fields.some(field => field.field === item.field) || !['asc', 'desc'].includes(item.order) || rules.some(rule => rule.field === item.field)) { invalid = true; continue; }
    rules.push({ field: item.field, order: item.order });
  }
  return { rules, invalid };
}

export function serializeGrouping(rules: SortRule[], fields: readonly SortField[]): string | null {
  const parsed = parseGrouping(JSON.stringify(rules), fields);
  return parsed.rules.length ? JSON.stringify(parsed.rules) : null;
}

export type RecordGroup<T> = { key: string; fieldLabel: string; label: string; count: number; children: RecordGroup<T>[]; records: T[] };
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

export function groupRecords<T>(records: T[], rules: readonly SortRule[], fields: readonly RecordGroupField<T>[], day: string): RecordGroup<T>[] {
  function build(rows: T[], level: number, parent: string[]): RecordGroup<T>[] {
    const rule = rules[level];
    const field = fields.find(item => item.field === rule?.field);
    if (!rule || !field) return [];
    const buckets = new Map<string, { value: GroupValue | null; rows: T[] }>();
    for (const record of rows) {
      const value = field.value(record, day);
      const key = JSON.stringify([field.field, value?.key ?? null]);
      const bucket = buckets.get(key);
      if (bucket) bucket.rows.push(record);
      else buckets.set(key, { value, rows: [record] });
    }
    return [...buckets.entries()].sort(([, a], [, b]) => {
      if (!a.value || !b.value) return a.value ? -1 : b.value ? 1 : 0;
      const compare = typeof a.value.order === 'number' && typeof b.value.order === 'number' ? a.value.order - b.value.order : collator.compare(String(a.value.order), String(b.value.order));
      const byLabel = compare || collator.compare(a.value.key, b.value.key);
      return rule.order === 'asc' ? byLabel : -byLabel;
    }).map(([key, bucket]) => {
      const path = [...parent, key];
      const children = build(bucket.rows, level + 1, path);
      return { key: JSON.stringify(path), fieldLabel: field.label, label: bucket.value?.label ?? '未设置', count: bucket.rows.length, children, records: children.length ? [] : bucket.rows };
    });
  }
  return build(records, 0, []);
}

export function recordGroupKeys<T>(groups: RecordGroup<T>[]): string[] {
  return groups.flatMap(group => [group.key, ...recordGroupKeys(group.children)]);
}
