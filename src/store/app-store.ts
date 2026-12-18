'use client';
/**
 * App store implementation.  OWNER: search-engine agent (L2).
 * TEMPORARY STUB — satisfies the AppStore contract with minimal behaviour.
 */
import { create } from 'zustand';
import type { AppStore } from './types';
import { DEFAULT_FILTERS, DEFAULT_QUERY, DEFAULT_SETTINGS } from '@/lib/defaults';

export const useAppStore = create<AppStore>()((set, get) => ({
  hydrated: false,
  init: async () => set({ hydrated: true }),

  settings: DEFAULT_SETTINGS,
  updateSettings: (patch) => set({ settings: { ...get().settings, ...patch } }),
  resetSettings: () => set({ settings: DEFAULT_SETTINGS }),

  query: DEFAULT_QUERY,
  addTitle: (t) => set({ query: { ...get().query, titles: [...get().query.titles, t] }, isStale: true }),
  removeTitle: (t) => set({ query: { ...get().query, titles: get().query.titles.filter((x) => x !== t) }, isStale: true }),
  setTitles: (titles) => set({ query: { ...get().query, titles }, isStale: true }),
  addLocation: (l) => set({ query: { ...get().query, locations: [...get().query.locations, l] }, isStale: true }),
  removeLocation: (id) => set({ query: { ...get().query, locations: get().query.locations.filter((l) => l.id !== id) }, isStale: true }),
  addExcludedLocation: (l) => set({ query: { ...get().query, excludedLocations: [...get().query.excludedLocations, l] } }),
  removeExcludedLocation: (id) =>
    set({ query: { ...get().query, excludedLocations: get().query.excludedLocations.filter((l) => l.id !== id) } }),
  setIncludeRemote: (v) => set({ query: { ...get().query, includeRemote: v } }),
  setAdvanced: (patch) => set({ query: { ...get().query, advanced: { ...get().query.advanced, ...patch } } }),
  filters: DEFAULT_FILTERS,
  setFilters: (patch) => set({ filters: { ...get().filters, ...patch } }),
  resetFilters: () => set({ filters: DEFAULT_FILTERS }),
  sort: 'relevance',
  setSort: (sort) => set({ sort }),
  titleHistory: [],

  search: async () => {},
  cancelSearch: () => {},
  loadMore: async () => {},
  searching: false,
  searchId: 0,
  hasSearched: false,
  lastSearchAt: null,
  isStale: false,
  sourceStatus: {},
  jobs: [],

  selectedJobId: null,
  selectJob: (id) => set({ selectedJobId: id }),
  details: {},
  loadDetails: async () => {},

  tracker: {},
  setStatus: async () => {},
  setNotes: async () => {},
  removeTracked: async () => {},
  exportTrackerJson: () => '{}',
  exportAppliedCsv: () => '',
  importTrackerJson: async () => ({ added: 0, updated: 0, skipped: 0, errors: [] }),
  clearTracker: async () => {},

  seen: {},

  sources: [],
  unavailableSources: [],
  sourcesLoaded: false,
  sourcesError: null,
  loadSources: async () => {},
  sourceHealth: {},
  isSourceEnabled: () => true,
  setSourceEnabled: () => {},

  rates: null,

  view: 'search',
  setView: (view) => set({ view }),
  mobilePane: 'list',
  setMobilePane: (mobilePane) => set({ mobilePane }),
}));
