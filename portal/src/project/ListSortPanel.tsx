import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownWideNarrow, ArrowUp, GripVertical, Layers, Plus, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Button } from './ui';
import { MAX_SORT_RULES, type SortField, type SortRule } from './list-sort';
import { MAX_GROUP_RULES } from './record-grouping';
import { SearchSelect } from './SearchSelect';

export function ListSortPanel({ fields, rules, onChange, hint, disabled, mode = 'sort', groupNoun = '任务', schedule = true }: {
  fields: SortField[];
  rules: SortRule[];
  onChange: (rules: SortRule[]) => Promise<boolean>;
  hint?: string;
  disabled?: boolean;
  mode?: 'sort' | 'group';
  groupNoun?: string;
  schedule?: boolean;
}) {
  const grouping = mode === 'group';
  const label = grouping ? '分组' : '排序';
  const title = grouping ? '分组' : '高级排序';
  const Icon = grouping ? Layers : ArrowDownWideNarrow;
  const limit = grouping ? MAX_GROUP_RULES : MAX_SORT_RULES;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<SortRule[]>([]);
  const [dragged, setDragged] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const rulesRef = useRef<HTMLDivElement>(null);
  const scrollToAdded = useRef(false);
  useEffect(() => {
    if (!scrollToAdded.current) return;
    scrollToAdded.current = false;
    if (rulesRef.current) rulesRef.current.scrollTop = rulesRef.current.scrollHeight;
  }, [draft.length]);
  async function apply(next: SortRule[]) {
    setSaving(true);
    try { if (await onChange(next)) setOpen(false); }
    finally { setSaving(false); }
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= draft.length || from === to) return;
    setDraft(current => {
      const next = [...current];
      const [rule] = next.splice(from, 1);
      next.splice(to, 0, rule);
      return next;
    });
  };
  const unused = fields.filter(field => !draft.some(rule => rule.field === field.field));
  return <div className="task-filter-controls">
    <Popover open={open} onOpenChange={next => { if (saving) return; setOpen(next); setDragged(null); if (next) setDraft(rules); }}>
      <PopoverTrigger render={<Button type="button" size="sm" variant="outline" disabled={disabled} className={rules.length ? 'list-sort-active' : undefined} />}>
        <Icon size={15} aria-hidden /><span className="toolbar-control-label">{title}{rules.length > 0 && <span className="toolbar-control-count">（{rules.length}）</span>}</span>
      </PopoverTrigger>
      <PopoverContent align="start" positionerClassName="record-preference-positioner" className="task-filter-popover list-sort-popover">
        <PopoverHeader><PopoverTitle>{title}</PopoverTitle><span>{grouping ? `最多添加三级分组。分组基于筛选后的全部${groupNoun}，组内保留高级排序，应用后随账号同步。` : '按顺序比较字段，相同值继续按下一条排序。应用后随本人账号同步。'}</span></PopoverHeader>
        <fieldset className="display-fields-edit" disabled={saving}>
        {hint && <p className="task-filter-hint">{hint}</p>}
        <p className="task-filter-hint">{grouping ? '拖动或使用箭头调整分组层级；未填写的值归入“未设置”组。' : schedule ? '状态和重要紧急程度按字段值排序，拖动或使用箭头调整优先级。' : '拖动或使用箭头调整排序优先级。'}</p>
        {!grouping && schedule && <p className="task-filter-hint">剩余天数按实时数值排序，已完成、已取消及无日期的记录始终排在最后。</p>}
        <div className="task-filter-rules" ref={rulesRef}>
          {draft.map((rule, index) => {
            const field = fields.find(item => item.field === rule.field);
            const directions = field?.kind === 'date' ? ['从早到晚', '从晚到早'] : field?.kind === 'number' ? ['从小到大', '从大到小'] : ['升序', '降序'];
            return <div className="list-sort-rule task-filter-rule" key={rule.field} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (dragged !== null) move(dragged, index); setDragged(null); }}>
              <span className="list-sort-grip" draggable={!saving} onDragStart={event => { setDragged(index); event.dataTransfer.setData('text/plain', String(index)); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDragged(null)} title={`拖动调整${label}顺序`}><GripVertical size={16} /></span>
              <span className="list-sort-index">{index + 1}</span>
              <SearchSelect aria-label={`${label} ${index + 1} 字段`} value={rule.field} onChange={event => setDraft(current => current.map((item, position) => position === index ? { ...item, field: event.target.value } : item))}>
                {fields.filter(item => item.field === rule.field || !draft.some(other => other.field === item.field)).map(item => <option key={item.field} value={item.field}>{item.label}</option>)}
              </SearchSelect>
              <div className="list-sort-directions" role="group" aria-label={`${label} ${index + 1} 方向`}>
                {(['asc', 'desc'] as const).map((order, i) => <button key={order} type="button" aria-pressed={rule.order === order} onClick={() => setDraft(current => current.map((item, position) => position === index ? { ...item, order } : item))}>{i === 0 ? <ArrowUp size={13} /> : <ArrowDown size={13} />}{directions[i]}</button>)}
              </div>
              <div className="list-sort-move">
                <button type="button" aria-label={`上移${label} ${index + 1}`} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={14} /></button>
                <button type="button" aria-label={`下移${label} ${index + 1}`} disabled={index === draft.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={14} /></button>
                <button type="button" aria-label={`删除${label} ${index + 1}`} onClick={() => setDraft(current => current.filter((_, position) => position !== index))}><X size={15} /></button>
              </div>
            </div>;
          })}
          {!draft.length && <p className="task-filter-hint">{grouping ? `当前未分组，添加字段后按层级展开${groupNoun}。` : '当前使用默认顺序，添加字段以设置多级排序。'}</p>}
        </div>
        <button type="button" className="task-filter-add" disabled={!unused.length || draft.length >= limit} onClick={() => { scrollToAdded.current = true; setDraft(current => [...current, { field: unused[0].field, order: 'asc' }]); }}><Plus size={15} />添加{label}</button>
        <div className="task-filter-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setDraft([])}>清空{label}</Button><Button type="button" variant="ghost" size="sm" onClick={() => void apply([])}>{grouping ? '取消分组' : '恢复默认排序'}</Button><span className="toolbar-spacer" /><Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>取消</Button><Button type="button" size="sm" onClick={() => void apply(draft)}>{saving ? '同步中…' : `应用${label}`}</Button></div>
        </fieldset>
      </PopoverContent>
    </Popover>
  </div>;
}
