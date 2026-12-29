import { useState } from 'react';
import { ArrowDown, ArrowUp, Columns3, GripVertical, RotateCcw } from 'lucide-react';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Button } from './ui';
import { defaultDisplayFields, normalizeDisplayFields, type DisplayField } from './display-fields';

export function DisplayFieldsPanel({ fields, visible, onChange, disabled, syncError, onRetry }: {
  fields: DisplayField[];
  visible: string[];
  onChange: (visible: string[]) => Promise<boolean>;
  disabled?: boolean;
  syncError?: boolean;
  onRetry?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>([]);
  const [dragged, setDragged] = useState<string>();
  const [saving, setSaving] = useState(false);
  const defaults = defaultDisplayFields(fields);
  const custom = JSON.stringify(visible) !== JSON.stringify(defaults);
  const selected = normalizeDisplayFields(draft, fields);
  const ordered = [...selected, ...fields.filter(field => !selected.includes(field.key)).map(field => field.key)];
  function move(key: string, to: number) {
    const from = selected.indexOf(key);
    if (from < 0 || to < 0 || to >= selected.length || fields.find(field => field.key === key)?.locked || fields.find(field => field.key === selected[to])?.locked) return;
    const next = [...selected]; next.splice(from, 1); next.splice(to, 0, key); setDraft(next);
  }
  async function apply() {
    setSaving(true);
    try { if (await onChange(selected)) setOpen(false); }
    finally { setSaving(false); }
  }
  if (syncError) return <Button type="button" size="sm" variant="outline" onClick={onRetry} title="个人显示设置加载失败，点击重试"><RotateCcw size={14} />显示字段（重试）</Button>;
  return <div className="task-filter-controls">
    <Popover open={open} onOpenChange={next => { if (saving) return; setOpen(next); setDragged(undefined); if (next) setDraft(visible); }}>
      <PopoverTrigger render={<Button type="button" size="sm" variant="outline" disabled={disabled} className={custom ? 'list-sort-active' : undefined} />}>
        <Columns3 size={15} aria-hidden /><span className="toolbar-control-label">显示字段{custom && <span className="toolbar-control-count">（{visible.length}）</span>}</span>
      </PopoverTrigger>
      <PopoverContent align="start" positionerClassName="record-preference-positioner" className="task-filter-popover display-fields-popover">
        <PopoverHeader><PopoverTitle>显示字段</PopoverTitle><span>勾选要显示的字段，拖动调整顺序。设置仅对本人有效，并跟随账号跨设备同步。</span></PopoverHeader>
        <fieldset disabled={saving} className="display-fields-edit">
        <div className="display-fields-summary"><strong>已显示 {selected.length} / {fields.length}</strong><button type="button" className="task-filter-add" onClick={() => setDraft(fields.map(field => field.key))}>显示全部</button></div>
        <div className="display-fields-list">
          {ordered.map(key => {
            const field = fields.find(item => item.key === key)!;
            const index = selected.indexOf(key);
            const checked = index >= 0;
            return <div key={key} className="display-fields-row" data-visible={checked} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (dragged && checked) move(dragged, index); setDragged(undefined); }}>
              <span className="list-sort-grip" draggable={!saving && checked && !field.locked} onDragStart={event => { setDragged(key); event.dataTransfer.setData('text/plain', key); event.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => setDragged(undefined)}><GripVertical size={15} /></span>
              <label><input type="checkbox" checked={checked} disabled={field.locked} onChange={event => setDraft(event.target.checked ? [...selected, key] : selected.filter(item => item !== key))} />{field.label}</label>
              {field.locked ? <small>固定</small> : checked && <div className="list-sort-move"><button type="button" aria-label={`上移${field.label}`} disabled={index <= 0 || fields.find(item => item.key === selected[index - 1])?.locked} onClick={() => move(key, index - 1)}><ArrowUp size={14} /></button><button type="button" aria-label={`下移${field.label}`} disabled={index === selected.length - 1} onClick={() => move(key, index + 1)}><ArrowDown size={14} /></button></div>}
            </div>;
          })}
        </div>
        <div className="task-filter-actions"><Button type="button" variant="ghost" size="sm" onClick={() => setDraft(defaults)}><RotateCcw size={14} />恢复默认字段</Button><span className="toolbar-spacer" /><Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>取消</Button><Button type="button" size="sm" onClick={() => void apply()}>{saving ? '同步中…' : '应用显示'}</Button></div>
        </fieldset>
      </PopoverContent>
    </Popover>
  </div>;
}
