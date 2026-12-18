/** Pure helpers for the search bar (unit-tested in search-utils.test.ts). */
import type { LocationKind, LocationSelection } from '@/lib/types';
import type { TitleSuggestion } from '@/lib/search/titles';

export interface ComboOption {
  /** Unique within one list. */
  id: string;
  /** Text shown in the list. */
  label: string;
  /** Value committed when chosen (defaults to label). */
  value?: string;
  /** Muted text after the label (e.g. "California, United States"). */
  secondary?: string | null;
  /** Small uppercase tag on the right (e.g. "City", "Recent"). */
  tag?: string | null;
}

const MAX_TITLE_LENGTH = 120;

/** Collapse whitespace, trim and cap length. */
export function normalizeTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LENGTH);
}

/** Case- and whitespace-insensitive equality. */
export function sameText(a: string, b: string): boolean {
  return normalizeTitle(a).toLowerCase() === normalizeTitle(b).toLowerCase();
}

/** Adds values that are not already present (case-insensitive), keeping order. */
export function appendUnique(values: string[], additions: string[]): string[] {
  const out = [...values];
  for (const raw of additions) {
    const v = normalizeTitle(raw);
    if (v && !out.some((x) => sameText(x, v))) out.push(v);
  }
  return out;
}

/**
 * Title autocomplete options: with an empty query the user's history; otherwise
 * `suggest()` results (history → dictionary → related) minus already selected
 * titles, plus an explicit `Add "…"` option for custom titles.
 */
export function buildTitleOptions(
  q: string,
  history: string[],
  selected: string[],
  suggest: (q: string, history: string[], limit?: number) => TitleSuggestion[],
  limit = 8,
): ComboOption[] {
  const query = normalizeTitle(q);
  const isSelected = (t: string) => selected.some((s) => sameText(s, t));
  const out: ComboOption[] = [];
  const keys = new Set<string>();
  const push = (title: string, kind: TitleSuggestion['kind'], relatedTo?: string) => {
    const clean = normalizeTitle(title);
    const key = clean.toLowerCase();
    if (!clean || keys.has(key) || isSelected(clean) || out.length >= limit) return;
    keys.add(key);
    out.push({
      id: `title:${key}`,
      label: kind === 'custom' ? `Add "${clean}"` : clean,
      value: clean,
      tag: kind === 'history' ? 'Recent' : kind === 'related' ? 'Related' : kind === 'custom' ? 'Custom' : null,
      secondary: kind === 'related' && relatedTo ? `Related to ${relatedTo}` : null,
    });
  };
  if (!query) {
    for (const t of history) push(t, 'history');
    return out;
  }
  for (const s of suggest(query, history, limit + selected.length)) push(s.title, s.kind, s.relatedTo);
  if (!isSelected(query) && !keys.has(query.toLowerCase())) {
    out.push({ id: `title-custom:${query.toLowerCase()}`, label: `Add "${query}"`, value: query, tag: 'Custom' });
  }
  return out;
}

export const LOCATION_KIND_LABELS: Record<LocationKind, string> = {
  country: 'Country',
  state: 'State / province',
  city: 'City',
  county: 'County',
  postal: 'Postal code',
  region: 'Region',
};

/** Short kind label for a location row/chip: the dataset subtype ("Province", "Emirate") when known. */
export function locationTag(l: Pick<LocationSelection, 'kind' | 'subtype'>): string {
  return l.subtype?.trim() || LOCATION_KIND_LABELS[l.kind];
}

/** Splits a location label into a primary name and muted context ("Berlin" + "Germany"). */
export function locationOptionText(l: LocationSelection): { label: string; secondary: string | null } {
  const label = (l.label || l.name || '').trim();
  if (l.kind === 'region') {
    const n = l.countryCodes.length;
    return { label, secondary: n ? `${n} ${n === 1 ? 'country' : 'countries'}` : null };
  }
  const name = (l.name || '').trim();
  if (name && label !== name && label.toLowerCase().startsWith(name.toLowerCase())) {
    const rest = label.slice(name.length).replace(/^[\s,–-]+/, '').trim();
    return { label: name, secondary: rest || null };
  }
  return { label, secondary: null };
}

/** Merge location suggestions by id (first occurrence wins), skipping ids already chosen. */
export function mergeLocations(lists: LocationSelection[][], excludeIds: Set<string>, limit = 12): LocationSelection[] {
  const out: LocationSelection[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const l of list) {
      if (!l?.id || seen.has(l.id) || excludeIds.has(l.id)) continue;
      seen.add(l.id);
      out.push(l);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
