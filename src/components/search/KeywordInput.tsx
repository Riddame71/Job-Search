'use client';
/** Free-text chip input (keywords, company names) with optional suggestions. Enter or comma adds a chip. */
import { useMemo, useState } from 'react';
import { Chip } from '@/components/ui/primitives';
import { ChipCombobox } from './ChipCombobox';
import { appendUnique, sameText, type ComboOption } from './search-utils';

export interface KeywordSuggestion {
  value: string;
  /** e.g. a facet count. */
  count?: number;
}

export function KeywordInput({
  label,
  values,
  onChange,
  placeholder,
  tone = 'brand',
  suggestions,
  describedBy,
  size = 'sm',
  commitOnComma = true,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  /** 'danger' renders exclusion chips (red, struck through). */
  tone?: 'brand' | 'danger';
  suggestions?: KeywordSuggestion[];
  describedBy?: string;
  size?: 'sm' | 'md';
  /** Comma separates entries (off for company names such as "Acme, Inc."). */
  commitOnComma?: boolean;
}) {
  const [text, setText] = useState('');

  const options = useMemo<ComboOption[]>(() => {
    if (!suggestions?.length) return [];
    const q = text.trim().toLowerCase();
    return suggestions
      .filter((s) => !values.some((v) => sameText(v, s.value)) && (!q || s.value.toLowerCase().includes(q)))
      .slice(0, 8)
      .map((s) => ({ id: `kw:${s.value.toLowerCase()}`, label: s.value, value: s.value, tag: s.count !== undefined ? String(s.count) : null }));
  }, [suggestions, text, values]);

  const commit = (texts: string[]) => {
    const next = appendUnique(values, texts);
    if (next.length !== values.length) onChange(next);
    setText('');
  };

  return (
    <ChipCombobox
      label={label}
      placeholder={placeholder}
      placeholderWithChips="Add more…"
      size={size}
      chipCount={values.length}
      chips={values.map((v) => (
        <Chip key={v} tone={tone} onRemove={() => onChange(values.filter((x) => x !== v))} removeLabel={`Remove ${v}`} title={v}>
          {v}
        </Chip>
      ))}
      value={text}
      onValueChange={setText}
      options={options}
      onSelect={(o) => commit([o.value ?? o.label])}
      onCommitText={commit}
      onRemoveLast={() => onChange(values.slice(0, -1))}
      commitOnComma={commitOnComma}
      commitOnBlur
      describedBy={describedBy}
      minListWidth={220}
    />
  );
}
