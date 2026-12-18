/**
 * Application tracker — pure functions (PRD §10, §10.3).
 * OWNER: search-engine agent (L2).  Client-safe; persistence lives in ./idb.ts.
 *
 * - Records are keyed by the job id at the time of first tracking; `aliases`
 *   hold every id + canonical URL the vacancy is known by, so a job re-found
 *   through another source (or a merged copy) still shows its status.
 * - `appliedAt` is stamped on the first transition to 'applied' and kept
 *   through later stages (interviewing / offer / rejected); it is cleared when
 *   the user moves the job back to a pre-application status.
 * - Import validates the TrackerExport shape, sanitizes every string (only
 *   http(s) links survive; HTML is re-sanitized or dropped) and merges with
 *   "newer updatedAt wins".
 */
import {
  APPLICATION_STATUSES,
  EDUCATION_LEVELS,
  EMPLOYMENT_TYPES,
  EXPERIENCE_LEVELS,
  POSTED_BY,
  SALARY_PERIODS,
  VISA_STATUSES,
  type ApplicationStatus,
  type Job,
  type JobLocation,
  type RemoteType,
  type Salary,
  type Signal,
  type SourceRef,
  type TrackerExport,
  type TrackerRecord,
} from '@/lib/types';
import { formatSalary, STATUS_LABELS } from '@/lib/format';
import { canonicalUrl, isSpecificUrl, safeHttpUrl } from '@/lib/engine/url';

/** Statuses at or after applying (shown in "Applied jobs" and the CSV export). */
export const APPLIED_STAGES: ReadonlySet<ApplicationStatus> = new Set(['applied', 'interviewing', 'offer', 'rejected']);

export function isAppliedStage(status: ApplicationStatus | null | undefined): boolean {
  return !!status && APPLIED_STAGES.has(status);
}

/* ------------------------------------------------------------------ */
/* Aliases + lookup                                                    */
/* ------------------------------------------------------------------ */

type JobKeys = Pick<Job, 'id' | 'allIds' | 'url'> & Partial<Pick<Job, 'applyUrl' | 'sources'>>;

/** Every id + specific canonical URL a job is known by. */
export function jobAliases(job: JobKeys): string[] {
  const out = new Set<string>();
  if (job.id) out.add(job.id);
  for (const id of job.allIds ?? []) if (id) out.add(id);
  const addUrl = (u: string | null | undefined) => {
    const c = canonicalUrl(u);
    if (isSpecificUrl(c)) out.add(c);
  };
  addUrl(job.url);
  addUrl(job.applyUrl);
  for (const s of job.sources ?? []) {
    if (s.jobId) out.add(s.jobId);
    addUrl(s.url);
    addUrl(s.applyUrl);
  }
  return [...out];
}

export type TrackerIndex = Map<string, TrackerRecord>;

const indexCache = new WeakMap<Record<string, TrackerRecord>, TrackerIndex>();

/** id/alias/URL → record index for a tracker object (memoized per object identity). */
export function trackerIndex(tracker: Record<string, TrackerRecord>): TrackerIndex {
  const hit = indexCache.get(tracker);
  if (hit) return hit;
  const idx: TrackerIndex = new Map();
  // Direct record ids win over aliases of other records.
  for (const rec of Object.values(tracker)) {
    for (const a of rec.aliases ?? []) if (!idx.has(a)) idx.set(a, rec);
    for (const a of jobAliases(rec.job)) if (!idx.has(a)) idx.set(a, rec);
  }
  for (const rec of Object.values(tracker)) idx.set(rec.id, rec);
  indexCache.set(tracker, idx);
  return idx;
}

/** Find the record for a job: its id, any of its ids, or a canonical URL match. */
export function lookupTrackerRecord(tracker: Record<string, TrackerRecord>, job: JobKeys): TrackerRecord | undefined {
  const direct = tracker[job.id];
  if (direct) return direct;
  const idx = trackerIndex(tracker);
  if (!idx.size) return undefined;
  for (const a of jobAliases(job)) {
    const rec = idx.get(a);
    if (rec) return rec;
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Mutations (pure)                                                    */
/* ------------------------------------------------------------------ */

function mergeAliases(a: string[], b: string[]): string[] {
  return [...new Set([...(a ?? []), ...(b ?? [])])];
}

/** Snapshot stored with a record (plain data, safe to structured-clone into IndexedDB). */
export function snapshotJob(job: Job): Job {
  return JSON.parse(JSON.stringify(job)) as Job;
}

/** Create or update a record's status. */
export function applyStatus(existing: TrackerRecord | undefined, job: Job, status: ApplicationStatus, now: Date): TrackerRecord {
  const at = now.toISOString();
  if (!existing) {
    return {
      id: job.id,
      aliases: jobAliases(job),
      status,
      notes: '',
      job: snapshotJob(job),
      createdAt: at,
      updatedAt: at,
      appliedAt: status === 'applied' ? at : null,
      statusHistory: [{ status, at }],
    };
  }
  const changed = existing.status !== status;
  let appliedAt: string | null;
  if (isAppliedStage(status)) appliedAt = existing.appliedAt ?? (status === 'applied' ? at : null);
  else if (status === 'not_interested') appliedAt = existing.appliedAt; // withdrawn: keep the fact it was applied
  else appliedAt = null; // moved back before applying (e.g. un-ticked "Applied")
  return {
    ...existing,
    aliases: mergeAliases(existing.aliases, jobAliases(job)),
    status,
    job: snapshotJob(job),
    updatedAt: at,
    appliedAt,
    statusHistory: changed ? [...existing.statusHistory, { status, at }] : existing.statusHistory,
  };
}

export const MAX_NOTES_LENGTH = 20_000;

/** Create (status 'saved') or update a record's notes. */
export function applyNotes(existing: TrackerRecord | undefined, job: Job, notes: string, now: Date): TrackerRecord {
  const clean = sanitizeText(notes, MAX_NOTES_LENGTH, true);
  const base = existing ?? applyStatus(undefined, job, 'saved', now);
  return {
    ...base,
    aliases: mergeAliases(base.aliases, jobAliases(job)),
    notes: clean,
    job: existing ? snapshotJob(job) : base.job,
    updatedAt: now.toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

export function buildTrackerExport(records: TrackerRecord[], now: Date): TrackerExport {
  return {
    app: 'global-job-search',
    kind: 'tracker',
    version: 1,
    exportedAt: now.toISOString(),
    records: [...records].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0)),
  };
}

export function exportTrackerJson(records: TrackerRecord[], now: Date): string {
  return JSON.stringify(buildTrackerExport(records, now), null, 2);
}

/** Excel interprets cells starting with these as formulas (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/** RFC 4180 field: quote when needed, double quotes, neutralize formula injection. */
export function csvField(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function isoDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
}

export const CSV_COLUMNS = ['Title', 'Company', 'Location', 'Salary', 'Posted', 'Applied date', 'Status', 'Source', 'URL', 'Notes'] as const;

/** CSV of applied jobs (applied stages or ever-applied), BOM-prefixed for Excel, CRLF line endings. */
export function exportAppliedCsv(records: TrackerRecord[]): string {
  const rows = records
    .filter((r) => isAppliedStage(r.status) || !!r.appliedAt)
    .sort((a, b) => ((b.appliedAt ?? b.updatedAt) > (a.appliedAt ?? a.updatedAt) ? 1 : -1));
  const lines = [CSV_COLUMNS.join(',')];
  for (const r of rows) {
    const j = r.job;
    const sources = (j.sources?.length ? j.sources.map((s) => s.sourceName) : [j.sourceName]).filter(Boolean);
    lines.push(
      [
        j.title,
        j.company,
        j.locationText || (j.remoteType === 'remote' ? 'Remote' : ''),
        formatSalary(j.salary) ?? '',
        isoDate(j.postedAt),
        isoDate(r.appliedAt),
        STATUS_LABELS[r.status] ?? r.status,
        [...new Set(sources)].join('; '),
        j.url,
        r.notes,
      ]
        .map(csvField)
        .join(','),
    );
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/* ------------------------------------------------------------------ */
/* Import: validation + sanitization                                   */
/* ------------------------------------------------------------------ */

/** Removes control characters (keeps \n and \t when multiline) and caps length. */
export function sanitizeText(v: unknown, max: number, multiline = false): string {
  if (typeof v !== 'string') return '';
  const re = multiline ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
  return v.replace(re, multiline ? '' : ' ').trim().slice(0, max);
}

function textOrNull(v: unknown, max: number): string | null {
  const s = sanitizeText(v, max);
  return s ? s : null;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const t = typeof v === 'number' ? v : Date.parse(v);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function boolOrNull(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function listOf<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(v) ? [...new Set(v.filter((x): x is T => allowed.includes(x as T)))] : [];
}

function strings(v: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const s = sanitizeText(x, maxLen);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function signal(v: unknown): Signal {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { value: boolOrNull(o.value), evidence: textOrNull(o.evidence, 1000) };
}

function sanitizeLocation(v: unknown): JobLocation | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const countryCode = textOrNull(o.countryCode, 3);
  return {
    raw: sanitizeText(o.raw, 300),
    city: textOrNull(o.city, 120),
    county: textOrNull(o.county, 120),
    state: textOrNull(o.state, 120),
    stateCode: textOrNull(o.stateCode, 10),
    country: textOrNull(o.country, 120),
    countryCode: countryCode && /^[A-Za-z]{2}$/.test(countryCode) ? countryCode.toUpperCase() : null,
    postalCode: textOrNull(o.postalCode, 20),
    isRemote: o.isRemote === true,
  };
}

function sanitizeSalary(v: unknown): Salary | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const min = numOrNull(o.min);
  const max = numOrNull(o.max);
  const raw = textOrNull(o.raw, 200);
  if (min === null && max === null && !raw) return null;
  const currency = textOrNull(o.currency, 3);
  return {
    min,
    max,
    currency: currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : null,
    period: SALARY_PERIODS.includes(o.period as never) ? (o.period as Salary['period']) : null,
    raw,
    origin: o.origin === 'structured' ? 'structured' : 'description',
  };
}

function sanitizeSourceRef(v: unknown): SourceRef | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const sourceId = sanitizeText(o.sourceId, 80);
  const externalId = sanitizeText(o.externalId, 300);
  if (!sourceId) return null;
  return {
    sourceId,
    sourceName: sanitizeText(o.sourceName, 120) || sourceId,
    jobId: sanitizeText(o.jobId, 400) || `${sourceId}:${externalId}`,
    externalId,
    url: safeHttpUrl(o.url) ?? '',
    applyUrl: safeHttpUrl(o.applyUrl),
    postedAt: isoOrNull(o.postedAt),
  };
}

export type HtmlSanitizer = (html: string) => string;

const REMOTE_TYPES: readonly RemoteType[] = ['remote', 'hybrid', 'onsite', 'unknown'];

/**
 * Build a complete, safe Job from untrusted data. Missing facts stay unknown
 * (null / [] / 'unknown'); nothing is invented. Returns null without the
 * minimum identity (id + title).
 */
export function sanitizeJob(v: unknown, sanitizeHtml?: HtmlSanitizer): Job | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const id = sanitizeText(o.id, 400);
  const title = sanitizeText(o.title, 300);
  if (!id || !title) return null;
  const sourceId = sanitizeText(o.sourceId, 80) || id.split(':')[0] || 'unknown';
  const externalId = sanitizeText(o.externalId, 300) || id.slice(sourceId.length + 1) || id;
  const scope = (o.remoteScope && typeof o.remoteScope === 'object' ? o.remoteScope : {}) as Record<string, unknown>;
  const visa = (o.visa && typeof o.visa === 'object' ? o.visa : {}) as Record<string, unknown>;
  const sections = (o.sections && typeof o.sections === 'object' ? o.sections : {}) as Record<string, unknown>;
  const rawHtml = typeof o.descriptionHtml === 'string' ? o.descriptionHtml.slice(0, 300_000) : null;
  let descriptionHtml: string | null = null;
  if (rawHtml && sanitizeHtml) {
    try {
      descriptionHtml = sanitizeHtml(rawHtml) || null;
    } catch {
      descriptionHtml = null;
    }
  }
  const sources = Array.isArray(o.sources) ? o.sources.map(sanitizeSourceRef).filter((s): s is SourceRef => !!s).slice(0, 50) : [];
  const allIds = strings(o.allIds, 50, 400);
  const url = safeHttpUrl(o.url) ?? '';
  const job: Job = {
    id,
    sourceId,
    sourceName: sanitizeText(o.sourceName, 120) || sourceId,
    externalId,
    title,
    company: sanitizeText(o.company, 200),
    companyLogo: safeHttpUrl(o.companyLogo),
    companyWebsite: safeHttpUrl(o.companyWebsite),
    companyDescription: textOrNull(o.companyDescription, 5000),
    companyIndustry: textOrNull(o.companyIndustry, 120),
    companySize: textOrNull(o.companySize, 60),
    companyHeadquarters: textOrNull(o.companyHeadquarters, 200),
    department: textOrNull(o.department, 200),
    locationText: sanitizeText(o.locationText, 500),
    locations: Array.isArray(o.locations) ? o.locations.map(sanitizeLocation).filter((l): l is JobLocation => !!l).slice(0, 50) : [],
    remoteType: oneOf(o.remoteType, REMOTE_TYPES, 'unknown'),
    remoteScope: {
      type: oneOf(scope.type, ['worldwide', 'countries', 'regions', 'unknown'] as const, 'unknown'),
      countries: strings(scope.countries, 300, 3).filter((c) => /^[A-Za-z]{2}$/.test(c)).map((c) => c.toUpperCase()),
      regions: strings(scope.regions, 50, 40),
      raw: textOrNull(scope.raw, 300),
    },
    employmentTypes: listOf(o.employmentTypes, EMPLOYMENT_TYPES),
    experienceLevel: EXPERIENCE_LEVELS.includes(o.experienceLevel as never) ? (o.experienceLevel as Job['experienceLevel']) : null,
    experienceLevelOrigin: o.experienceLevelOrigin === 'structured' || o.experienceLevelOrigin === 'inferred' ? o.experienceLevelOrigin : null,
    yearsExperienceMin: numOrNull(o.yearsExperienceMin),
    yearsExperienceMax: numOrNull(o.yearsExperienceMax),
    noExperienceRequired: o.noExperienceRequired === true,
    salary: sanitizeSalary(o.salary),
    postedAt: isoOrNull(o.postedAt),
    updatedAt: isoOrNull(o.updatedAt),
    discoveredAt: isoOrNull(o.discoveredAt) ?? new Date(0).toISOString(),
    applicationDeadline: isoOrNull(o.applicationDeadline),
    visa: {
      status: oneOf(visa.status, VISA_STATUSES, 'unknown'),
      evidence: strings(visa.evidence, 10, 1000),
      origin: visa.origin === 'structured' || visa.origin === 'description' ? visa.origin : null,
    },
    relocation: signal(o.relocation),
    securityClearance: signal(o.securityClearance),
    equity: signal(o.equity),
    education: listOf(o.education, EDUCATION_LEVELS),
    languages: strings(o.languages, 20, 60),
    englishSpeaking: boolOrNull(o.englishSpeaking),
    descriptionHtml,
    descriptionText: sanitizeText(o.descriptionText, 200_000, true),
    descriptionTruncated: o.descriptionTruncated === true,
    sections: {
      responsibilities: strings(sections.responsibilities, 100, 2000),
      requirements: strings(sections.requirements, 100, 2000),
      preferred: strings(sections.preferred, 100, 2000),
      benefits: strings(sections.benefits, 100, 2000),
      about: textOrNull(sections.about, 5000),
    },
    skills: strings(o.skills, 100, 80),
    tags: strings(o.tags, 100, 80),
    postedBy: oneOf(o.postedBy, POSTED_BY, 'unknown'),
    easyApply: boolOrNull(o.easyApply),
    jobStatus: oneOf(o.jobStatus, ['open', 'closed', 'unknown'] as const, 'unknown'),
    url,
    applyUrl: safeHttpUrl(o.applyUrl),
    sources: sources.length ? sources : [{ sourceId, sourceName: sanitizeText(o.sourceName, 120) || sourceId, jobId: id, externalId, url, applyUrl: safeHttpUrl(o.applyUrl), postedAt: isoOrNull(o.postedAt) }],
    allIds: allIds.includes(id) ? allIds : [id, ...allIds],
    metadata: {},
  };
  return job;
}

export interface ParsedImport {
  records: TrackerRecord[];
  skipped: number;
  errors: string[];
}

const MAX_IMPORT_ERRORS = 20;

/** Validate + sanitize a TrackerExport JSON text. Never throws. */
export function parseTrackerImport(text: string, sanitizeHtml?: HtmlSanitizer): ParsedImport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { records: [], skipped: 0, errors: ['The file is not valid JSON.'] };
  }
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (o.app !== 'global-job-search' || o.kind !== 'tracker') {
    return { records: [], skipped: 0, errors: ['This file is not a Global Job Search tracker export.'] };
  }
  if (o.version !== 1) return { records: [], skipped: 0, errors: [`Unsupported export version: ${String(o.version)}.`] };
  if (!Array.isArray(o.records)) return { records: [], skipped: 0, errors: ['The export contains no records list.'] };

  const exportedAt = isoOrNull(o.exportedAt) ?? new Date().toISOString();
  const records: TrackerRecord[] = [];
  const errors: string[] = [];
  let skipped = 0;
  const fail = (i: number, msg: string) => {
    skipped++;
    if (errors.length < MAX_IMPORT_ERRORS) errors.push(`Record ${i + 1}: ${msg}`);
  };

  o.records.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return fail(i, 'not an object');
    const r = raw as Record<string, unknown>;
    const id = sanitizeText(r.id, 400);
    if (!id) return fail(i, 'missing id');
    if (!APPLICATION_STATUSES.includes(r.status as ApplicationStatus)) return fail(i, `unknown status "${String(r.status)}"`);
    const job = sanitizeJob(r.job, sanitizeHtml);
    if (!job) return fail(i, 'missing job details (id/title)');
    const createdAt = isoOrNull(r.createdAt) ?? exportedAt;
    const updatedAt = isoOrNull(r.updatedAt) ?? createdAt;
    const history = Array.isArray(r.statusHistory)
      ? r.statusHistory
          .map((h) => {
            const e = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>;
            const at = isoOrNull(e.at);
            return APPLICATION_STATUSES.includes(e.status as ApplicationStatus) && at ? { status: e.status as ApplicationStatus, at } : null;
          })
          .filter((h): h is { status: ApplicationStatus; at: string } => !!h)
          .slice(0, 200)
      : [];
    const status = r.status as ApplicationStatus;
    records.push({
      id,
      aliases: [...new Set([...strings(r.aliases, 100, 2048), ...jobAliases(job)])],
      status,
      notes: sanitizeText(r.notes, MAX_NOTES_LENGTH, true),
      job,
      createdAt,
      updatedAt,
      appliedAt: isoOrNull(r.appliedAt),
      statusHistory: history.length ? history : [{ status, at: updatedAt }],
    });
  });
  return { records, skipped, errors };
}

export interface MergeImportResult {
  next: Record<string, TrackerRecord>;
  /** Records that must be written to storage. */
  changed: TrackerRecord[];
  added: number;
  updated: number;
  skipped: number;
}

/** Merge imported records into the tracker: match by id/alias, newer updatedAt wins. */
export function mergeTrackerImport(current: Record<string, TrackerRecord>, imported: TrackerRecord[]): MergeImportResult {
  const next: Record<string, TrackerRecord> = { ...current };
  const changed = new Map<string, TrackerRecord>();
  let added = 0;
  let updated = 0;
  let skipped = 0;
  // alias → record id, kept current while merging (the import may contain duplicates).
  const index = new Map<string, string>();
  const indexRecord = (r: TrackerRecord) => {
    for (const a of [...(r.aliases ?? []), ...jobAliases(r.job)]) if (!index.has(a)) index.set(a, r.id);
    index.set(r.id, r.id);
  };
  for (const r of Object.values(next)) indexRecord(r);

  for (const rec of imported) {
    let existingId = index.get(rec.id);
    if (!existingId) {
      for (const a of [...rec.aliases, ...jobAliases(rec.job)]) {
        existingId = index.get(a);
        if (existingId) break;
      }
    }
    const existing = existingId ? next[existingId] : undefined;
    if (!existing) {
      next[rec.id] = rec;
      changed.set(rec.id, rec);
      indexRecord(rec);
      added++;
      continue;
    }
    if (Date.parse(rec.updatedAt) <= Date.parse(existing.updatedAt)) {
      skipped++;
      continue;
    }
    const history = [...existing.statusHistory, ...rec.statusHistory]
      .filter((h, i, arr) => arr.findIndex((x) => x.status === h.status && x.at === h.at) === i)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const merged: TrackerRecord = {
      ...rec,
      id: existing.id,
      aliases: mergeAliases(existing.aliases, rec.aliases),
      createdAt: existing.createdAt < rec.createdAt ? existing.createdAt : rec.createdAt,
      appliedAt: rec.appliedAt ?? (isAppliedStage(rec.status) ? existing.appliedAt : null),
      statusHistory: history,
    };
    next[existing.id] = merged;
    changed.set(existing.id, merged);
    indexRecord(merged);
    updated++;
  }
  return { next, changed: [...changed.values()], added, updated, skipped };
}
