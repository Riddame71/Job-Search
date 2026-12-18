'use client';
/**
 * Location chips with autocomplete: instant offline countries/regions
 * (suggestLocal) merged with GET /api/locations (cities, states, counties,
 * postal codes). Requests are debounced and stale ones aborted.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MapPin } from 'lucide-react';
import type { LocationSelection, LocationSuggestResponse } from '@/lib/types';
import { suggestLocal } from '@/lib/geo/suggest-client';
import { Chip, Spinner, cx } from '@/components/ui/primitives';
import { SuggestionList } from './SuggestionList';

const KIND_LABELS: Record<LocationSelection['kind'], string> = {
  country: 'Country',
  state: 'State / province',
  city: 'City',
  county: 'County',
  postal: 'Postal code',
  region: 'Region',
};

const DEBOUNCE_MS = 250;

export function LocationPicker({
  values,
  onChange,
  label,
  placeholder = 'Add a country, region, state or city',
  disabled,
}: {
  values: LocationSelection[];
  onChange: (values: LocationSelection[]) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const inputId = useId();
  const listId = `${inputId}-list`;
  const [text, setText] = useState('');
  const [remote, setRemote] = useState<LocationSelection[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = timer;
    const c = ctrl;
    return () => {
      if (t.current) clearTimeout(t.current);
      c.current?.abort();
    };
  }, []);

  const selectedIds = useMemo(() => new Set(values.map((v) => v.id)), [values]);
  const options = useMemo(() => {
    const q = text.trim();
    if (!q) return [];
    const seen = new Set<string>();
    const out: LocationSelection[] = [];
    for (const l of [...suggestLocal(q, 6), ...remote]) {
      if (seen.has(l.id) || selectedIds.has(l.id)) continue;
      seen.add(l.id);
      out.push(l);
      if (out.length >= 10) break;
    }
    return out;
  }, [text, remote, selectedIds]);

  const fetchSuggestions = (q: string) => {
    if (timer.current) clearTimeout(timer.current);
    ctrl.current?.abort();
    if (q.length < 2) {
      setRemote([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      const c = new AbortController();
      ctrl.current = c;
      try {
        const res = await fetch(`/api/locations?q=${encodeURIComponent(q)}&limit=8`, { signal: c.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as LocationSuggestResponse;
        if (c.signal.aborted) return;
        setRemote(Array.isArray(data.results) ? data.results : []);
        setError(null);
      } catch {
        if (c.signal.aborted) return;
        setRemote([]);
        setError('Detailed location suggestions are unavailable right now — countries and regions still work.');
      } finally {
        if (!c.signal.aborted) setLoading(false);
      }
    }, DEBOUNCE_MS);
  };

  const pick = (loc: LocationSelection) => {
    if (!selectedIds.has(loc.id)) onChange([...values, loc]);
    setText('');
    setRemote([]);
    setActive(-1);
    setLoading(false);
    ctrl.current?.abort();
  };

  const showList = open && text.trim().length > 0 && (options.length > 0 || loading || !!error);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === 'ArrowUp' && options.length) {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
    } else if (e.key === 'Enter') {
      if (!options.length) return;
      e.preventDefault();
      pick(options[active >= 0 ? active : 0]);
    } else if (e.key === 'Escape' && showList) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Backspace' && !text && values.length) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div>
      {values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {values.map((l) => (
            <Chip key={l.id} onRemove={disabled ? undefined : () => onChange(values.filter((x) => x.id !== l.id))} removeLabel={`Remove ${l.label}`} title={KIND_LABELS[l.kind]}>
              {l.label}
            </Chip>
          ))}
        </div>
      )}
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" aria-hidden />
        <input
          id={inputId}
          type="text"
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
            fetchSuggestions(e.target.value.trim());
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder={placeholder}
          aria-label={label}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={showList ? listId : undefined}
          aria-activedescendant={showList && active >= 0 ? `${listId}-opt-${active}` : undefined}
          autoComplete="off"
          className={cx(
            'h-9 w-full rounded-md border border-line-strong bg-surface pl-8 pr-8 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none disabled:opacity-60',
          )}
        />
        {loading && <Spinner className="absolute right-2.5 top-1/2 -translate-y-1/2" label="Loading suggestions" />}
        {showList && (
          <SuggestionList
            id={listId}
            items={options}
            activeIndex={active}
            getKey={(l) => l.id}
            onPick={pick}
            onHover={setActive}
            render={(l) => (
              <span className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate">{l.label}</span>
                <span className="flex-none text-xs text-ink-faint">{l.subtype || KIND_LABELS[l.kind]}</span>
              </span>
            )}
            footer={error ?? (loading && options.length === 0 ? 'Searching locations…' : options.length === 0 ? 'No matching locations' : undefined)}
          />
        )}
      </div>
    </div>
  );
}
