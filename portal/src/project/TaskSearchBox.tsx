import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';

/**
 * Keeps IME composition local and commits the final query after a short pause.
 * An external URL reset is reflected immediately without overwriting in-progress input.
 */
export function TaskSearchBox({
  value,
  onChange,
  delay = 300,
}: {
  value: string;
  onChange: (value: string) => void;
  delay?: number;
}) {
  const [draft, setDraft] = useState(value);
  const [composing, setComposing] = useState(false);
  const lastSent = useRef(value);
  const callback = useRef(onChange);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    callback.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (value !== lastSent.current) {
      lastSent.current = value;
      setDraft(value);
    }
  }, [value]);

  useEffect(() => {
    if (composing || draft === value || draft === lastSent.current) return;
    const currentTimer = setTimeout(() => {
      lastSent.current = draft;
      callback.current(draft);
    }, delay);
    timer.current = currentTimer;
    return () => clearTimeout(currentTimer);
  }, [composing, delay, draft, value]);

  const commit = (next: string) => {
    if (timer.current) clearTimeout(timer.current);
    lastSent.current = next;
    callback.current(next);
  };
  const clear = () => {
    setDraft('');
    commit('');
  };

  return (
    <label className="searchbox task-searchbox">
      <Search size={16} aria-hidden />
      <input
        type="search"
        aria-label="搜索任务"
        placeholder="搜索任务、人员、里程碑…"
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={event => {
          setComposing(false);
          setDraft(event.currentTarget.value);
        }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter' && draft !== value) {
            commit(draft);
          }
          if (event.key === 'Escape' && draft) clear();
        }}
      />
      {draft && (
        <button type="button" aria-label="清空搜索" onClick={clear}>
          ×
        </button>
      )}
    </label>
  );
}
