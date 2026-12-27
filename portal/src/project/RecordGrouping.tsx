import { Fragment, useMemo, useState, type CSSProperties } from 'react';
import { ChevronDown, ChevronRight, ChevronsDown, ChevronsUp } from 'lucide-react';
import { groupRecords, recordGroupKeys, type RecordGroup, type RecordGroupField } from './record-grouping';
import type { SortRule } from './list-sort';

export function useRecordGrouping<T>(records: T[], rules: SortRule[], fields: RecordGroupField<T>[], day: string, scope: string) {
  const signature = JSON.stringify([scope, rules]);
  const [state, setState] = useState<{ signature: string; keys: Set<string> }>({ signature: '', keys: new Set() });
  const collapsed = state.signature === signature ? state.keys : new Set<string>();
  const groups = useMemo(() => groupRecords(records, rules, fields, day), [records, rules, fields, day]);
  const allKeys = useMemo(() => recordGroupKeys(groups), [groups]);

  function toggle(key: string) {
    setState(current => {
      const keys = new Set(current.signature === signature ? current.keys : []);
      if (keys.has(key)) keys.delete(key); else keys.add(key);
      return { signature, keys };
    });
  }

  return {
    groups, collapsed, toggle,
    expandAll: () => setState({ signature, keys: new Set() }),
    collapseAll: () => setState({ signature, keys: new Set(allKeys) }),
  };
}

export function RecordGroupSummary({ labels, groupCount, recordCount, noun, expandAll, collapseAll }: {
  labels: string[]; groupCount: number; recordCount: number; noun: string; expandAll: () => void; collapseAll: () => void;
}) {
  return <div className="task-group-summary">
    <div className="task-group-summary-info">
      <div className="task-group-path" aria-label="分组层级">
        {labels.map((label, index) => <Fragment key={index}>{index > 0 && <ChevronRight size={12} aria-hidden />}<span>{label}</span></Fragment>)}
      </div>
      <span className="task-group-totals"><strong>{groupCount}</strong> 个一级分组 · {recordCount} 项{noun}</span>
    </div>
    <div className="task-group-actions">
      <button type="button" onClick={expandAll}><ChevronsDown size={15} aria-hidden />展开全部</button>
      <button type="button" onClick={collapseAll}><ChevronsUp size={15} aria-hidden />折叠全部</button>
    </div>
  </div>;
}

export function RecordGroupToggle<T>({ group, depth, expanded, onToggle }: {
  group: RecordGroup<T>; depth: number; expanded: boolean; onToggle: () => void;
}) {
  return <button type="button" className="task-group-toggle" aria-expanded={expanded} onClick={onToggle} style={{ '--group-indent': `${depth * 22}px` } as CSSProperties}>
    {expanded ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
    <span className="task-group-field">{group.fieldLabel}</span>
    <strong title={group.label}>{group.label}</strong>
    <span className="task-group-count">{group.count} 项</span>
  </button>;
}
