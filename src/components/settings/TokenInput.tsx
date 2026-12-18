'use client';
/**
 * Chip list editor: type and press Enter (or comma) to add, Backspace on an
 * empty field removes the last chip, pasting a comma/line separated list adds
 * them all. Optional synchronous suggestions (combobox).
 */
import { useId, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Chip, cx } from '@/components/ui/primitives';
import { SuggestionList } from './SuggestionList';

function clean(v: string): string {
  return v.trim().replace(/\s+/g, ' ');
}

export function TokenInput({
  id,
  values,
  onChange,
  placeholder,
  label,
  suggest,
  tone = 'brand',
  maxItems = 100,
  disabled,
}: {
  id?: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  /** Accessible name of the text field. */
  label: string;
  suggest?: (q: string) => string[];
  tone?: 'brand' | 'danger' | 'neutral';
  maxItems?: number;
  disabled?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const lower = useMemo(() => new Set(values.map((v) => v.toLowerCase())), [values]);
  const suggestions = useMemo(() => {
    const q = clean(text);
    if (!suggest || !q) return [];
    return suggest(q)
      .filter((s) => !lower.has(s.toLowerCase()))
      .slice(0, 8);
  }, [suggest, text, lower]);
  const showList = open && suggestions.length > 0;

  const addMany = (raw: string[]) => {
    const next = [...values];
    const seen = new Set(lower);
    for (const r of raw) {
      const v = clean(r);
      if (!v || seen.has(v.toLowerCase()) || next.length >= maxItems) continue;
      seen.add(v.toLowerCase());
      next.push(v);
    }
    if (next.length !== values.length) onChange(next);
    setText('');
    setActive(-1);
  };

  const remove = (v: string) => onChange(values.filter((x) => x !== v));

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1));
    } else if (e.key === 'Enter') {
      if (!text.trim() && active < 0) return;
      e.preventDefault();
      addMany([showList && active >= 0 ? suggestions[active] : text]);
    } else if (e.key === ',') {
      if (!text.trim()) return;
      e.preventDefault();
      addMany([text]);
    } else if (e.key === 'Backspace' && !text && values.length) {
      remove(values[values.length - 1]);
    } else if (e.key === 'Escape' && showList) {
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const data = e.clipboardData.getData('text');
    if (!/[,\n;]/.test(data)) return;
    e.preventDefault();
    addMany(data.split(/[,\n;]/));
  };

  return (
    <div>
      {values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {values.map((v) => (
            <Chip key={v} tone={tone} onRemove={disabled ? undefined : () => remove(v)} removeLabel={`Remove ${v}`}>
              {v}
            </Chip>
          ))}
        </div>
      )}
      <div className="relative">
        <input
          id={inputId}
          type="text"
          value={text}
          disabled={disabled || values.length >= maxItems}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          placeholder={values.length >= maxItems ? `Limit of ${maxItems} reached` : placeholder}
          aria-label={label}
          role={suggest ? 'combobox' : undefined}
          aria-autocomplete={suggest ? 'list' : undefined}
          aria-expanded={suggest ? showList : undefined}
          aria-controls={suggest && showList ? listId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-opt-${active}` : undefined}
          className={cx(
            'h-9 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none disabled:opacity-60',
          )}
        />
        {showList && (
          <SuggestionList
            id={listId}
            items={suggestions}
            activeIndex={active}
            getKey={(s) => s}
            render={(s) => s}
            onPick={(s) => addMany([s])}
            onHover={setActive}
          />
        )}
      </div>
      <p className="mt-1 text-xs text-ink-faint">Press Enter or comma to add. Paste a comma-separated list to add several.</p>
    </div>
  );
}
