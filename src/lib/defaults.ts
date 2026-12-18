/** Default values shared by the store, settings UI and storage. */
import type { AdvancedOptions, SearchFilters, SearchQuery, Settings } from '@/lib/types';

export const DEFAULT_ADVANCED: AdvancedOptions = {
  includeKeywords: [],
  includeMode: 'any',
  excludeKeywords: [],
  exactTitle: false,
  relatedTitles: true,
  searchIn: ['title', 'description', 'company', 'skills'],
  booleanQuery: '',
};

export const DEFAULT_QUERY: SearchQuery = {
  titles: [],
  locations: [],
  excludedLocations: [],
  includeRemote: true,
  advanced: DEFAULT_ADVANCED,
};

export const DEFAULT_FILTERS: SearchFilters = {
  datePosted: 7,
  includeUnknownDates: false,
  workplace: [],
  remoteScope: 'any',
  visa: [],
  employmentTypes: [],
  experienceLevels: [],
  noExperienceRequired: false,
  maxYearsExperience: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: 'USD',
  salaryPeriod: 'year',
  salaryDisclosure: 'all',
  companies: [],
  excludedCompanies: [],
  industries: [],
  companySizes: [],
  excludeAgencies: false,
  postedBy: [],
  education: [],
  englishSpeaking: false,
  languages: [],
  securityClearance: 'any',
  equity: false,
  relocation: false,
  hasDeadline: false,
  newlyDiscovered: false,
  easyApply: false,
  sources: [],
  hideNotInterested: true,
  hideApplied: false,
};

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  defaultDatePosted: 7,
  defaultSort: 'relevance',
  defaultWorkplace: [],
  preferredLocations: [],
  preferredTitles: [],
  excludedKeywords: [],
  excludedCompanies: [],
  defaultCurrency: 'USD',
  density: 'comfortable',
  theme: 'system',
  resultsPerPage: 50,
  relatedTitlesDefault: true,
  hideNotInterested: true,
  disabledSources: [],
  enabledSources: [],
  customBoards: [],
  autoSearchOnLoad: false,
};

/** "Newly discovered" = first seen within this window. */
export const NEW_JOB_WINDOW_HOURS = 24;
