'use client';
/** Job-title chip autocomplete (history → dictionary → related titles; custom titles allowed). */
import { useMemo, type RefObject } from 'react';
import { Briefcase } from 'lucide-react';
import { Chip } from '@/components/ui/primitives';
import { useAppStore } from '@/store/app-store';
import { suggestTitles } from '@/lib/search/titles';
import { ChipCombobox } from './ChipCombobox';
import { buildTitleOptions, normalizeTitle, sameText } from './search-utils';

export function TitleInput({
  value,
  onValueChange,
  inputRef,
  onSearch,
}: {
  value: string;
  onValueChange: (v: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Enter on an empty input runs the search. */
  onSearch: () => void;
}) {
  const titles = useAppStore((s) => s.query.titles);
  const history = useAppStore((s) => s.titleHistory);
  const addTitle = useAppStore((s) => s.addTitle);
  const removeTitle = useAppStore((s) => s.removeTitle);

  const options = useMemo(() => buildTitleOptions(value, history, titles, suggestTitles), [value, history, titles]);

  const add = (raw: string) => {
    const t = normalizeTitle(raw);
    if (!t) return;
    // Read fresh state: several titles may be committed in one event.
    if (!useAppStore.getState().query.titles.some((x) => sameText(x, t))) addTitle(t);
  };

  return (
    <ChipCombobox
      label="Job titles"
      inputId="title-search-input"
      placeholder="Job titles — e.g. Product Manager"
      placeholderWithChips="Add another title"
      icon={<Briefcase className="h-4 w-4" />}
      chipCount={titles.length}
      chips={titles.map((t) => (
        <Chip key={t} onRemove={() => removeTitle(t)} removeLabel={`Remove title ${t}`} title={t}>
          {t}
        </Chip>
      ))}
      value={value}
      onValueChange={onValueChange}
      options={options}
      onSelect={(o) => {
        add(o.value ?? o.label);
        onValueChange('');
      }}
      onCommitText={(texts) => {
        texts.forEach(add);
        onValueChange('');
      }}
      onEnterEmpty={onSearch}
      onRemoveLast={() => {
        const last = titles[titles.length - 1];
        if (last) removeTitle(last);
      }}
      inputRef={inputRef}
    />
  );
}
