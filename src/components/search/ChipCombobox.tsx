'use client';
/**
 * Chip input with an autocomplete list (WAI-ARIA combobox + listbox).
 *
 * Keyboard: ↑/↓ move through suggestions, Enter adds the highlighted
 * suggestion (or the typed text / runs `onEnterEmpty` when empty), Tab accepts
 * the highlighted suggestion, Escape closes the list (then clears the text),
 * Backspace on an empty input removes the last chip.
 */
import { useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { clsx } from 'clsx';
import { Spinner } from '@/components/ui/primitives';
import { FloatingLayer, useFloatingPosition } from './floating';
import type { ComboOption } from './search-utils';

export type { ComboOption } from './search-utils';

export interface ChipComboboxProps {
  /** Accessible name of the input. */
  label: string;
  /** id for the input element (e.g. for global "/" focus shortcuts). */
  inputId?: string;
  placeholder?: string;
  /** Placeholder once at least one chip exists. */
  placeholderWithChips?: string;
  icon?: ReactNode;
  chips?: ReactNode;
  chipCount?: number;
  value: string;
  onValueChange: (v: string) => void;
  options: ComboOption[];
  /** Shows a spinner row (e.g. network suggestions pending). */
  loading?: boolean;
  loadingText?: string;
  /** Shown when the user typed something and there are no options (and not loading). */
  emptyText?: string | null;
  /** Extra muted row at the bottom of the list. */
  hint?: ReactNode;
  onSelect: (o: ComboOption) => void;
  /** Enter (no highlighted option) or comma with typed text. Receives one or more values. */
  onCommitText?: (texts: string[]) => void;
  /** Enter on an empty input. */
  onEnterEmpty?: () => void;
  /** Backspace on an empty input. */
  onRemoveLast?: () => void;
  /** Comma (or pasting comma-separated text) commits chips. */
  commitOnComma?: boolean;
  /** Leaving the input commits typed text (keyword-style inputs). */
  commitOnBlur?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  size?: 'md' | 'sm';
  className?: string;
  minListWidth?: number;
  describedBy?: string;
  disabled?: boolean;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <strong className="font-semibold">{text.slice(i, i + q.length)}</strong>
      {text.slice(i + q.length)}
    </>
  );
}

export function ChipCombobox({
  label,
  inputId,
  placeholder,
  placeholderWithChips,
  icon,
  chips,
  chipCount = 0,
  value,
  onValueChange,
  options,
  loading = false,
  loadingText = 'Searching…',
  emptyText,
  hint,
  onSelect,
  onCommitText,
  onEnterEmpty,
  onRemoveLast,
  commitOnComma = false,
  commitOnBlur = false,
  inputRef,
  size = 'md',
  className,
  minListWidth = 260,
  describedBy,
  disabled,
}: ChipComboboxProps) {
  const baseId = useId();
  const listId = `${baseId}-list`;
  const ownInputRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? ownInputRef;
  const [anchorEl, setAnchorEl] = useState<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [active, setActive] = useState(-1);

  const hasText = value.trim().length > 0;
  const showEmpty = !!emptyText && hasText && !loading && options.length === 0;
  const open = focused && !dismissed && !disabled && (options.length > 0 || (loading && hasText) || showEmpty || (!!hint && hasText));
  const activeIndex = open && active < options.length ? active : -1;
  useFloatingPosition(anchorEl, panelRef, open, { width: 'anchor', minWidth: minListWidth, maxHeight: 360 });

  const optionId = (i: number) => `${baseId}-opt-${i}`;
  const moveTo = (i: number) => {
    setActive(i);
    setDismissed(false);
    if (i >= 0) document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  };
  const choose = (o: ComboOption) => {
    onSelect(o);
    setActive(-1);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setActive(-1);
    setDismissed(false);
    if (commitOnComma && onCommitText && v.includes(',')) {
      const parts = v.split(',');
      const rest = parts.pop() ?? '';
      const done = parts.map((p) => p.trim()).filter(Boolean);
      if (done.length) onCommitText(done);
      onValueChange(rest.trimStart());
      return;
    }
    onValueChange(v);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    switch (e.key) {
      case 'ArrowDown':
        if (!options.length) return;
        e.preventDefault();
        moveTo(!open || activeIndex + 1 >= options.length ? 0 : activeIndex + 1);
        break;
      case 'ArrowUp':
        if (!options.length) return;
        e.preventDefault();
        moveTo(!open || activeIndex < 0 ? options.length - 1 : activeIndex - 1);
        break;
      case 'Enter':
        e.preventDefault();
        if (activeIndex >= 0) choose(options[activeIndex]);
        else if (hasText) onCommitText?.([value.trim()]);
        else onEnterEmpty?.();
        break;
      case 'Tab':
        if (activeIndex >= 0 && !e.shiftKey) choose(options[activeIndex]);
        break;
      case 'Escape':
        if (open) {
          e.preventDefault();
          e.stopPropagation();
          setDismissed(true);
          setActive(-1);
        } else if (hasText) {
          e.preventDefault();
          e.stopPropagation();
          onValueChange('');
        }
        break;
      case 'Backspace':
        if (!value && onRemoveLast && chipCount > 0) {
          e.preventDefault();
          onRemoveLast();
        }
        break;
      case ',':
        if (commitOnComma && hasText && onCommitText) {
          e.preventDefault();
          onCommitText([value.trim()]);
        }
        break;
    }
  };

  return (
    <div className={clsx('relative min-w-0', className)}>
      <div
        ref={setAnchorEl}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !disabled) {
            e.preventDefault();
            input.current?.focus();
          }
        }}
        className={clsx(
          'flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-line-strong bg-surface transition-colors',
          'focus-within:border-brand focus-within:ring-1 focus-within:ring-brand',
          size === 'sm' ? 'min-h-9 px-2 py-1' : 'min-h-11 px-3 py-1.5',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        {icon && (
          <span className="flex-none text-ink-faint" aria-hidden>
            {icon}
          </span>
        )}
        {chips}
        <input
          ref={input}
          id={inputId}
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={open && options.length ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-describedby={describedBy}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          placeholder={chipCount > 0 ? (placeholderWithChips ?? '') : placeholder}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setActive(-1);
            setDismissed(false);
            if (commitOnBlur && hasText) onCommitText?.([value.trim()]);
          }}
          className={clsx(
            // The surrounding box shows focus (focus-within ring); suppress the global :focus-visible outline.
            'min-w-[9ch] flex-1 bg-transparent text-sm text-ink outline-none! placeholder:text-ink-faint disabled:cursor-not-allowed',
            size === 'sm' ? 'h-7' : 'h-8',
          )}
        />
      </div>
      <FloatingLayer
        open={open}
        ref={panelRef}
        // Keep focus in the input when the list (or its scrollbar) is clicked.
        onMouseDown={(e) => e.preventDefault()}
        className="scroll-thin overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-pop"
      >
        {options.length > 0 && (
          <ul role="listbox" id={listId} aria-label={`${label} suggestions`}>
            {options.map((o, i) => (
              <li
                key={o.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === activeIndex}
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => {
                  if (active !== i) setActive(i);
                }}
                onClick={() => choose(o)}
                className={clsx(
                  'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm',
                  i === activeIndex ? 'bg-brand-soft' : 'hover:bg-surface-2',
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-ink">
                    <Highlight text={o.label} query={value} />
                  </span>
                  {o.secondary && <span className="ml-1.5 text-xs text-ink-muted">{o.secondary}</span>}
                </span>
                {o.tag && (
                  <span className="flex-none rounded bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                    {o.tag}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {loading && hasText && (
          <div role="status" className="flex items-center gap-2 px-3 py-1.5 text-xs text-ink-muted">
            <Spinner className="h-3.5 w-3.5" label="" />
            {loadingText}
          </div>
        )}
        {showEmpty && <div className="px-3 py-1.5 text-xs text-ink-muted">{emptyText}</div>}
        {hint && hasText && <div className="border-t border-line px-3 pb-1 pt-1.5 text-[11px] text-ink-faint">{hint}</div>}
      </FloatingLayer>
    </div>
  );
}
