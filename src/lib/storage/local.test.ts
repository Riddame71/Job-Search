import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, DEFAULT_SETTINGS } from '@/lib/defaults';
import {
  filtersFromSettings,
  loadLastSearch,
  loadSettings,
  loadSourceHealth,
  loadTitleHistory,
  memoryStorage,
  pushTitleHistory,
  queryFromSettings,
  sanitizeDatePosted,
  sanitizeFilters,
  sanitizeSettings,
  saveLastSearch,
  saveSettings,
  saveSourceHealth,
  saveTitleHistory,
  STORAGE_KEYS,
  updateSourceHealth,
} from './local';
import { makeSelection } from '@/lib/engine/test-fixtures';

const NOW = new Date('2026-12-18T12:00:00.000Z');

describe('settings', () => {
  it('merges stored values over defaults and rejects invalid ones', () => {
    const s = sanitizeSettings({
      defaultDatePosted: 3,
      defaultSort: 'bogus',
      defaultWorkplace: ['remote', 'spaceship'],
      defaultCurrency: 'eur',
      theme: 'dark',
      density: 'tiny',
      preferredTitles: ['Product Manager', 'product manager', ''],
      customBoards: [{ ats: 'greenhouse', slug: 'acme' }, { ats: 'unknown-ats', slug: 'x' }, { ats: 'lever', slug: '' }],
      resultsPerPage: 5,
    });
    expect(s.defaultDatePosted).toBe(3);
    expect(s.defaultSort).toBe(DEFAULT_SETTINGS.defaultSort);
    expect(s.defaultWorkplace).toEqual(['remote']);
    expect(s.defaultCurrency).toBe('EUR');
    expect(s.theme).toBe('dark');
    expect(s.density).toBe(DEFAULT_SETTINGS.density);
    expect(s.preferredTitles).toEqual(['Product Manager']);
    expect(s.customBoards).toEqual([{ ats: 'greenhouse', slug: 'acme' }]);
    expect(s.resultsPerPage).toBe(DEFAULT_SETTINGS.resultsPerPage);
  });

  it('survives corrupt storage', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.settings]: '{not json' });
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips through storage under the key the theme script reads', () => {
    const storage = memoryStorage();
    saveSettings(storage, { ...DEFAULT_SETTINGS, theme: 'dark', density: 'compact' });
    expect(JSON.parse(storage.dump()['gjs:settings'])).toMatchObject({ theme: 'dark', density: 'compact' });
    expect(loadSettings(storage).theme).toBe('dark');
  });

  it('derives query/filter defaults from settings', () => {
    const berlin = makeSelection({ id: 'city:berlin', kind: 'city', name: 'Berlin', countryCode: 'DE' });
    const s = { ...DEFAULT_SETTINGS, preferredTitles: ['Data Scientist'], preferredLocations: [berlin], defaultDatePosted: 14, defaultWorkplace: ['remote' as const], relatedTitlesDefault: false, hideNotInterested: false, defaultCurrency: 'GBP' };
    const q = queryFromSettings(s);
    expect(q.titles).toEqual(['Data Scientist']);
    expect(q.locations).toEqual([berlin]);
    expect(q.advanced.relatedTitles).toBe(false);
    const f = filtersFromSettings(s);
    expect(f.datePosted).toBe(14);
    expect(f.workplace).toEqual(['remote']);
    expect(f.hideNotInterested).toBe(false);
    expect(f.salaryCurrency).toBe('GBP');
  });
});

describe('date posted + filters sanitizing', () => {
  it('accepts 1..14, any, older_than_14 only', () => {
    expect(sanitizeDatePosted(1, 7)).toBe(1);
    expect(sanitizeDatePosted(14, 7)).toBe(14);
    expect(sanitizeDatePosted(15, 7)).toBe(7);
    expect(sanitizeDatePosted(2.5, 7)).toBe(7);
    expect(sanitizeDatePosted('any', 7)).toBe('any');
    expect(sanitizeDatePosted('older_than_14', 7)).toBe('older_than_14');
    expect(sanitizeDatePosted('yesterday', 7)).toBe(7);
  });

  it('drops unknown enum values', () => {
    const f = sanitizeFilters({ workplace: ['remote', 'moon'], visa: ['offered', 'maybe'], salaryMin: -5, salaryCurrency: 'usd' });
    expect(f.workplace).toEqual(['remote']);
    expect(f.visa).toEqual(['offered']);
    expect(f.salaryMin).toBeNull();
    expect(f.salaryCurrency).toBe('USD');
    expect(f.hideNotInterested).toBe(DEFAULT_FILTERS.hideNotInterested);
  });
});

describe('last search', () => {
  it('round-trips query, filters and sort; bad versions are ignored', () => {
    const storage = memoryStorage();
    const query = { ...queryFromSettings(DEFAULT_SETTINGS), titles: ['Nurse'] };
    const filters = { ...DEFAULT_FILTERS, datePosted: 'older_than_14' as const };
    saveLastSearch(storage, { query, filters, sort: 'newest', savedAt: NOW.toISOString() });
    const last = loadLastSearch(storage, DEFAULT_SETTINGS);
    expect(last?.query.titles).toEqual(['Nurse']);
    expect(last?.filters.datePosted).toBe('older_than_14');
    expect(last?.sort).toBe('newest');
    storage.setItem(STORAGE_KEYS.lastSearch, JSON.stringify({ version: 9 }));
    expect(loadLastSearch(storage, DEFAULT_SETTINGS)).toBeNull();
  });
});

describe('title history', () => {
  it('most recent first, case-insensitive dedupe, capped at 50', () => {
    expect(pushTitleHistory(['Data Scientist', 'product manager'], ['Product Manager', 'UX Designer'])).toEqual(['Product Manager', 'UX Designer', 'Data Scientist']);
    const many = Array.from({ length: 60 }, (_, i) => `Title ${i}`);
    expect(pushTitleHistory(many, ['New'])).toHaveLength(50);
    const storage = memoryStorage();
    saveTitleHistory(storage, ['A', 'B']);
    expect(loadTitleHistory(storage)).toEqual(['A', 'B']);
  });
});

describe('source health', () => {
  it('records success counts and errors; other states leave it unchanged', () => {
    let h = updateSourceHealth({}, { sourceId: 's', status: 'ok', error: null, count: 12 }, NOW);
    expect(h.s).toEqual({ lastSuccessAt: NOW.toISOString(), lastErrorAt: null, lastError: null, lastCount: 12 });
    h = updateSourceHealth(h, { sourceId: 's', status: 'error', error: 'HTTP 500', count: 0 }, NOW);
    expect(h.s.lastError).toBe('HTTP 500');
    expect(h.s.lastCount).toBe(12);
    expect(updateSourceHealth(h, { sourceId: 's', status: 'unsupported', error: null, count: 0 }, NOW)).toBe(h);
    const storage = memoryStorage();
    saveSourceHealth(storage, h);
    expect(loadSourceHealth(storage)).toEqual(h);
  });
});
