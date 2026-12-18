'use client';
/**
 * Location chip autocomplete: instant offline matches (countries, regions)
 * merged with debounced network suggestions from GET /api/locations (cities,
 * states, counties, postal codes…). Chips can be moved to "excluded" and back.
 */
import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, MapPin, X } from 'lucide-react';
import { clsx } from 'clsx';
import type { LocationSelection, LocationSuggestResponse } from '@/lib/types';
import { suggestLocal } from '@/lib/geo/suggest-client';
import { useAppStore } from '@/store/app-store';
import { ChipCombobox } from './ChipCombobox';
import { FloatingPopover } from './floating';
import { locationOptionText, locationTag, mergeLocations, type ComboOption } from './search-utils';

const DEBOUNCE_MS = 150;
const MIN_REMOTE_CHARS = 2;
const CACHE_LIMIT = 80;

const NO_RESULTS: LocationSelection[] = [];

/** Session cache of network suggestions (query → results) so backspacing never refetches. */
const remoteCache = new Map<string, LocationSelection[]>();

interface RemoteState {
  q: string;
  status: 'done' | 'error';
  results: LocationSelection[];
}

function useRemoteLocations(q: string) {
  const key = q.toLowerCase();
  const [remote, setRemote] = useState<RemoteState | null>(null);
  const eligible = q.length >= MIN_REMOTE_CHARS;
  const cached = eligible ? remoteCache.get(key) : undefined;

  useEffect(() => {
    if (q.length < MIN_REMOTE_CHARS || remoteCache.has(q.toLowerCase())) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/locations?q=${encodeURIComponent(q)}&limit=10`, { signal: ctrl.signal })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json() as Promise<LocationSuggestResponse>;
        })
        .then((data) => {
          const results = Array.isArray(data?.results) ? data.results : [];
          remoteCache.set(q.toLowerCase(), results);
          if (remoteCache.size > CACHE_LIMIT) {
            const oldest = remoteCache.keys().next().value;
            if (oldest !== undefined) remoteCache.delete(oldest);
          }
          setRemote({ q, status: 'done', results });
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setRemote({ q, status: 'error', results: [] });
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  const current = remote && remote.q === q ? remote : null;
  return {
    results: cached ?? current?.results ?? NO_RESULTS,
    loading: eligible && !cached && !current,
    failed: !cached && current?.status === 'error',
  };
}

function toOption(l: LocationSelection): ComboOption {
  const t = locationOptionText(l);
  return { id: l.id, label: t.label, secondary: t.secondary, tag: locationTag(l) };
}

function LocationChip({
  loc,
  excluded,
  onRemove,
  onToggleExclude,
}: {
  loc: LocationSelection;
  excluded: boolean;
  onRemove: () => void;
  onToggleExclude: () => void;
}) {
  const kind = locationTag(loc);
  return (
    <span
      className={clsx(
        'inline-flex max-w-full items-center rounded-full text-xs font-semibold',
        excluded ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand',
      )}
    >
      <FloatingPopover
        label={`Options for ${loc.label}`}
        width={232}
        renderTrigger={(t) => (
          <button
            ref={t.ref}
            {...t.props}
            title={`${kind}${excluded ? ' · excluded' : ''} — click for options`}
            aria-label={`${loc.label}, ${kind}${excluded ? ', excluded' : ''}. Location options`}
            className="inline-flex min-w-0 max-w-[15rem] items-center gap-0.5 rounded-full py-0.5 pl-2.5 pr-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            {excluded && <span className="sr-only">Excluded: </span>}
            <span className={clsx('truncate', excluded && 'line-through decoration-1')}>{loc.label}</span>
            <ChevronDown className="h-3 w-3 flex-none opacity-70" aria-hidden />
          </button>
        )}
      >
        {(close) => (
          <div className="flex flex-col p-1 text-sm">
            <p className="truncate px-2 pb-1 pt-0.5 text-xs text-ink-muted">
              {loc.label} · {kind}
            </p>
            <button
              type="button"
              className="rounded-md px-2 py-1.5 text-left text-ink hover:bg-surface-2"
              onClick={() => {
                onToggleExclude();
                close(false);
              }}
            >
              {excluded ? 'Include this location instead' : 'Exclude this location'}
            </button>
            <button
              type="button"
              className="rounded-md px-2 py-1.5 text-left text-ink hover:bg-surface-2"
              onClick={() => {
                close(false);
                onRemove();
              }}
            >
              Remove
            </button>
          </div>
        )}
      </FloatingPopover>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${loc.label}`}
        className="mr-1 inline-flex h-4 w-4 flex-none items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/15"
      >
        <X className="h-3 w-3" aria-hidden />
      </button>
    </span>
  );
}

export function LocationInput({ onSearch }: { onSearch: () => void }) {
  const [value, setValue] = useState('');
  const locations = useAppStore((s) => s.query.locations);
  const excluded = useAppStore((s) => s.query.excludedLocations);
  const addLocation = useAppStore((s) => s.addLocation);
  const removeLocation = useAppStore((s) => s.removeLocation);
  const addExcludedLocation = useAppStore((s) => s.addExcludedLocation);
  const removeExcludedLocation = useAppStore((s) => s.removeExcludedLocation);

  const q = value.trim();
  const local = useMemo(() => (q ? suggestLocal(q, 6) : []), [q]);
  const remote = useRemoteLocations(q);
  const merged = useMemo(() => {
    const chosen = new Set([...locations, ...excluded].map((l) => l.id));
    return mergeLocations([local, remote.results], chosen, 12);
  }, [local, remote.results, locations, excluded]);
  const options = useMemo(() => merged.map(toOption), [merged]);

  const add = (id: string) => {
    const loc = merged.find((l) => l.id === id);
    if (!loc) return;
    const s = useAppStore.getState().query;
    if (!s.locations.some((l) => l.id === loc.id) && !s.excludedLocations.some((l) => l.id === loc.id)) addLocation(loc);
    setValue('');
  };

  const include = (loc: LocationSelection) => {
    removeExcludedLocation(loc.id);
    addLocation(loc);
  };
  const exclude = (loc: LocationSelection) => {
    removeLocation(loc.id);
    addExcludedLocation(loc);
  };

  const chipCount = locations.length + excluded.length;

  return (
    <ChipCombobox
      label="Locations"
      placeholder="City, state, country, postal code or region"
      placeholderWithChips="Add another location"
      icon={<MapPin className="h-4 w-4" />}
      chipCount={chipCount}
      chips={
        <>
          {locations.map((l) => (
            <LocationChip key={l.id} loc={l} excluded={false} onRemove={() => removeLocation(l.id)} onToggleExclude={() => exclude(l)} />
          ))}
          {excluded.map((l) => (
            <LocationChip key={l.id} loc={l} excluded onRemove={() => removeExcludedLocation(l.id)} onToggleExclude={() => include(l)} />
          ))}
        </>
      }
      value={value}
      onValueChange={setValue}
      options={options}
      loading={remote.loading}
      loadingText="Searching places…"
      emptyText={remote.failed ? 'Place search is unavailable right now.' : 'No matching places found.'}
      hint={remote.failed && options.length > 0 ? 'Place search is unavailable right now — showing offline matches (countries and regions) only.' : null}
      onSelect={(o) => add(o.id)}
      onCommitText={() => {
        // Locations must be structured: Enter picks the best (first) match.
        if (options[0]) add(options[0].id);
      }}
      onEnterEmpty={onSearch}
      onRemoveLast={() => {
        const lastExcluded = excluded[excluded.length - 1];
        if (lastExcluded) removeExcludedLocation(lastExcluded.id);
        else {
          const last = locations[locations.length - 1];
          if (last) removeLocation(last.id);
        }
      }}
      minListWidth={300}
    />
  );
}
