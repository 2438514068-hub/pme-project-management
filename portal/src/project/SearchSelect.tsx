import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { Check, Search, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import './search-select.css';

type SelectOption = { value: string; label: string; disabled: boolean };

type SearchSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'multiple' | 'size'> & {
  /** Text announced by the search box inside the dropdown. */
  searchLabel?: string;
  searchPlaceholder?: string;
  searchTerms?: (optionValue: string) => readonly string[];
  emptyMessage?: string;
  children?: ReactNode;
};

function searchableText(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase();
}

/**
 * A native select with a searchable, height-limited popup.
 *
 * The real select stays in the DOM so existing forms, validation, refs and
 * controlled values keep working. Its popup is replaced by the button layered
 * over it.
 */
export const SearchSelect = forwardRef<HTMLSelectElement, SearchSelectProps>(function SearchSelect(
  {
    value,
    defaultValue,
    onChange,
    onBlur,
    children,
    className,
    style,
    disabled = false,
    id,
    name,
    required,
    searchLabel = '搜索下拉选项',
    searchPlaceholder = '输入关键词搜索',
    searchTerms,
    emptyMessage = '没有匹配的选项',
    ...rest
  },
  forwardedRef
) {
  const nativeRef = useRef<HTMLSelectElement>(null);
  useImperativeHandle(forwardedRef, () => nativeRef.current as HTMLSelectElement);

  const [options, setOptions] = useState<SelectOption[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [uncontrolledValue, setUncontrolledValue] = useState<string | null>(
    defaultValue === undefined ? null : String(defaultValue)
  );
  const searchRef = useRef<HTMLInputElement>(null);
  const instanceId = useId();
  const listId = `${id || 'search-select'}-${instanceId}-listbox`;

  const controlled = value !== undefined;
  const currentValue = controlled ? String(value ?? '') : uncontrolledValue ?? '';
  const selectedOption = options.find((option) => option.value === currentValue);
  const normalizedQuery = searchableText(query.trim());
  const words = normalizedQuery.split(/\s+/).filter(Boolean);
  const termsOf = (option: SelectOption) => searchTerms && option.value ? searchTerms(option.value) : [option.label, option.value];
  const filtered = options.filter((option) => {
    if (!words.length) return true;
    const haystack = searchableText(termsOf(option).join(' '));
    return words.every((word) => haystack.includes(word));
  });
  if (searchTerms && normalizedQuery) {
    const exact = (option: SelectOption) => Number(termsOf(option).some(term => searchableText(term.trim()) === normalizedQuery));
    filtered.sort((a, b) => exact(b) - exact(a));
  }

  // Reading the rendered native options supports literals, expressions,
  // fragments and custom option components without coupling to their shape.
  useLayoutEffect(() => {
    const native = nativeRef.current;
    if (!native) return;
    const nextOptions = Array.from(native.options).map((option) => ({
      value: option.value,
      label: option.label.trim() || option.textContent?.trim() || '',
      disabled: option.disabled,
    }));
    setOptions((previous) =>
      previous.length === nextOptions.length &&
      previous.every((item, index) => {
        const next = nextOptions[index];
        return item.value === next.value && item.label === next.label && item.disabled === next.disabled;
      })
        ? previous
        : nextOptions
    );
    if (!controlled && uncontrolledValue === null) setUncontrolledValue(native.value);
  });

  useEffect(() => {
    if (!open) return;
    const selectedIndex = filtered.findIndex((option) => option.value === currentValue && !option.disabled);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : Math.max(0, filtered.findIndex((option) => !option.disabled)));
    // Reset only when the popup opens; typing/search changes activeIndex separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    const active = document.getElementById(`${listId}-option-${activeIndex}`);
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, listId, open]);

  function handleOpenChange(nextOpen: boolean) {
    if (disabled && nextOpen) return;
    setOpen(nextOpen);
    if (nextOpen) {
      setQuery('');
    }
  }

  function selectOption(option: SelectOption | undefined) {
    if (!option || option.disabled) return;
    const native = nativeRef.current;
    if (!native) return;
    if (native.value !== option.value) native.value = option.value;
    if (!controlled) setUncontrolledValue(option.value);
    setOpen(false);
    setQuery('');
    onChange?.({
      target: native,
      currentTarget: native,
      type: 'change',
      bubbles: true,
      cancelable: false,
      defaultPrevented: false,
      isTrusted: false,
      timeStamp: Date.now(),
      preventDefault() {},
      stopPropagation() {},
      persist() {},
    } as unknown as ChangeEvent<HTMLSelectElement>);
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!filtered.some((option) => !option.disabled)) return;
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      let next = activeIndex;
      for (let count = 0; count < filtered.length; count += 1) {
        next = (next + direction + filtered.length) % filtered.length;
        if (!filtered[next].disabled) break;
      }
      if (!filtered[next].disabled) setActiveIndex(next);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      selectOption(filtered[activeIndex]);
    }
  }

  const ariaLabel = rest['aria-label'];
  const ariaLabelledBy = rest['aria-labelledby'];
  const ariaDescribedBy = rest['aria-describedby'];
  const ariaInvalid = rest['aria-invalid'];
  const triggerLabel = selectedOption?.label || '请选择';

  return (
    <span className="search-select" style={{ maxWidth: style?.maxWidth }}>
      <select
        {...rest}
        ref={nativeRef}
        id={undefined}
        name={name}
        value={controlled ? value : undefined}
        defaultValue={controlled ? undefined : defaultValue}
        disabled={disabled}
        required={required}
        aria-hidden="true"
        tabIndex={-1}
        className={className}
        style={{ ...style, pointerEvents: 'none' }}
        onChange={onChange}
      >
        {children}
      </select>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger
          type="button"
          id={id}
          role="combobox"
          aria-label={ariaLabel || (ariaLabelledBy ? undefined : triggerLabel)}
          aria-labelledby={ariaLabelledBy}
          aria-describedby={ariaDescribedBy}
          aria-invalid={ariaInvalid}
          aria-required={required}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          disabled={disabled}
          onBlur={(event) => {
            onBlur?.(event as unknown as React.FocusEvent<HTMLSelectElement>);
          }}
          className="search-select-hit"
          title={rest.title}
        >
          <span>{triggerLabel}</span>
        </PopoverTrigger>
        <PopoverContent
          className="search-select-popover"
          positionerClassName="search-select-positioner"
          align="start"
          side="bottom"
          sideOffset={4}
          initialFocus={searchRef}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              setOpen(false);
            }
          }}
        >
          <label className="search-select-search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              role="searchbox"
              aria-label={searchLabel}
              aria-controls={listId}
              aria-activedescendant={
                filtered[activeIndex] ? `${listId}-option-${activeIndex}` : undefined
              }
              placeholder={searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={handleSearchKeyDown}
            />
            {query && (
              <button
                type="button"
                aria-label="清空搜索"
                onClick={() => {
                  setQuery('');
                  setActiveIndex(0);
                  searchRef.current?.focus();
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            <span className="search-select-count" aria-hidden="true">
              {query.trim() ? `${filtered.length}/${options.length}` : options.length}
            </span>
          </label>
          <div className="search-select-list" id={listId} role="listbox" aria-label={ariaLabel || triggerLabel}>
            {filtered.length === 0 ? (
              <div className="search-select-empty">{emptyMessage}</div>
            ) : (
              filtered.map((option, index) => {
                const selected = option.value === currentValue;
                return (
                  <button
                    key={`${option.value}-${index}`}
                    id={`${listId}-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={option.disabled}
                    tabIndex={-1}
                    className={`search-select-option${index === activeIndex ? ' is-active' : ''}${selected ? ' is-selected' : ''}`}
                    onMouseMove={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onMouseDown={(event) => {
                      // Keep focus in the search field while selecting.
                      event.preventDefault();
                    }}
                    onClick={() => selectOption(option)}
                  >
                    <span>{option.label}</span>
                    {selected && <Check size={15} aria-hidden="true" />}
                  </button>
                );
              })
            )}
          </div>
          <span className="sr-only" role="status" aria-live="polite">
            {query.trim() ? `找到 ${filtered.length} 项` : ''}
          </span>
        </PopoverContent>
      </Popover>
    </span>
  );
});
