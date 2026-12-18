/**
 * normalizeJob(): RawJobInput → Job.  OWNER: normalization agent (L1b).
 * SERVER-ONLY (sanitize-html, geo datasets).
 *
 * Composes every detector of this folder into the unified Job model (PRD §12):
 * description sanitize/convert, dates, locations + workplace/remote scope (geo),
 * salary, visa, employment types, experience, education, flags (relocation,
 * clearance, equity, languages, English), poster (employer/agency), sections
 * and skills.
 *
 * Guarantees:
 * - Total: never throws, whatever the adapter hands in (every step is guarded).
 * - No fabrication (PRD §18): unknown values stay null / [] / 'unknown'.
 *   `updatedAt` is never used as `postedAt`; `applyUrl` is never a generic
 *   careers homepage.
 * - Fast: ~1–2 ms per job (dominated by HTML sanitization).
 */
import type { Job, JobLocation, RawJobInput, SourceRef } from '@/lib/types';
import type { SourceDefinition } from '@/lib/sources/types';
import { parseLocations } from '@/lib/geo/parse';
import { classifyRemote, type RemoteClassification } from '@/lib/geo/remote';
import { cleanInlineText, decodeEntities, decodeEscapedHtml, htmlToText, looksLikeHtml, prepareDescription, type PreparedDescription } from './html';
import { findDeadlineInText, parseDate, parseDeadline, parsePostedDate } from './dates';
import { findSalaryInText, normalizeStructuredSalary, parseSalaryText } from './salary';
import { detectVisa } from './visa';
import { detectEmploymentTypes } from './employment';
import { detectExperience, type ExperienceInfo } from './experience';
import { detectEducation } from './education';
import { detectEnglishSpeaking, detectEquity, detectLanguages, detectPostedBy, detectRelocation, detectSecurityClearance } from './flags';
import { extractSections } from './sections';
import { extractSkills } from './skills';
import { clip, safe, str, uniqCi } from './util';

const MAX_LOCATION_TEXTS = 60;
const MAX_LOCATIONS = 100;
const MAX_TAGS = 25;
const LOCATION_TEXT_SHOWN = 5;
const COMPANY_DESCRIPTION_MAX = 2_000;
/** Below this many characters a description is a snippet; source tags then also feed skill extraction. */
const SHORT_DESCRIPTION = 400;

const EMPTY_SIGNAL = { value: null, evidence: null } as const;
const EMPTY_SECTIONS = { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null };
const UNKNOWN_REMOTE: RemoteClassification = {
  remoteType: 'unknown',
  remoteScope: { type: 'unknown', countries: [], regions: [], raw: null },
  evidence: null,
};
/** Countries that write numeric dates month-first ("03/04/2026" = March 4). */
const MONTH_FIRST_COUNTRIES = new Set(['US', 'PH', 'FM', 'MH', 'PW', 'BZ']);

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

const BARE_DOMAIN_RE = /^(?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}(?::\d{2,5})?(?:[/?#]\S*)?$/i;

/**
 * Absolute http(s) URL or null. Protocol-relative ("//host/x") and bare
 * domains ("acme.com", "www.acme.com/jobs") get https://. Relative paths,
 * javascript:, data: and anything unparsable are rejected (never rendered).
 */
export function cleanUrl(value: unknown, opts: { allowMailto?: boolean } = {}): string | null {
  let s = str(value).trim();
  if (!s || s.length > 4_000 || /\s/.test(s.replace(/ /g, '%20'))) return null;
  if (s.indexOf('&') !== -1) s = decodeEntities(s);
  if (s.startsWith('//')) s = `https:${s}`;
  else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (!BARE_DOMAIN_RE.test(s)) return null;
    s = `https://${s}`;
  }
  try {
    const u = new URL(s.replace(/ /g, '%20'));
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.hostname.includes('.') || u.hostname === 'localhost' ? u.href : null;
    if (opts.allowMailto && u.protocol === 'mailto:' && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(decodeURIComponent(u.pathname))) return u.href;
  } catch {
    /* invalid URL */
  }
  return null;
}

/** Comparable form of a URL: lowercase host, no hash, no trailing slash. */
function urlKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`;
  } catch {
    return url;
  }
}

const GENERIC_CAREERS_PATH_RE =
  /^\/(?:[a-z]{2}(?:[-_][a-z]{2})?\/)?(?:(?:company|about|about-us|en)\/)?(?:careers?|jobs?|join(?:-us)?|work-with-us|vacancies|openings|opportunities|positions|apply|karriere|stellenangebote|jobs-und-karriere|carrieres?|emplois?|empleos?|empleo|trabaja-con-nosotros|lavora-con-noi|vacatures|werken-bij)?\/?$/i;
const TRACKING_PARAM_RE = /^(?:utm_\w+|ref|referrer|source|src|lang|locale|hl|gclid|fbclid)$/i;

/** A careers homepage / board root rather than a specific vacancy (golden rule: never an applyUrl). */
export function isGenericCareersUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'mailto:') return false;
    if (u.hash.length > 2) return false; // SPA routes ("#/jobs/123")
    if (!GENERIC_CAREERS_PATH_RE.test(u.pathname)) return false;
    for (const key of u.searchParams.keys()) if (!TRACKING_PARAM_RE.test(key)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Direct application URL when distinct from the posting URL and specific to the vacancy. */
function cleanApplyUrl(value: unknown, postingUrl: string): string | null {
  const apply = cleanUrl(value, { allowMailto: true });
  if (!apply) return null;
  if (postingUrl && urlKey(apply) === urlKey(postingUrl)) return null;
  if (isGenericCareersUrl(apply)) return null;
  return apply;
}

/* ------------------------------------------------------------------ */
/* Small field cleaners                                                */
/* ------------------------------------------------------------------ */

/** Short single-line text or null. */
function inlineOrNull(value: unknown, max: number): string | null {
  const s = str(value);
  if (!s) return null;
  return cleanInlineText(s, max) || null;
}

/** Company "about" text: HTML or text → plain text (paragraphs kept), clipped. */
function companyText(value: unknown): string | null {
  const s = str(value).trim();
  if (!s) return null;
  const text = looksLikeHtml(s)
    ? htmlToText(decodeEscapedHtml(s))
    : decodeEntities(s).replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return text ? clip(text, COMPANY_DESCRIPTION_MAX) : null;
}

/** Array of strings from an adapter field that might be a string, an array or junk. */
function stringList(value: unknown, maxLen: number, maxItems: number): string[] {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  const out: string[] = [];
  for (const v of list) {
    if (out.length >= maxItems * 2) break;
    const s = typeof v === 'string' ? cleanInlineText(v, maxLen) : typeof v === 'number' ? String(v) : '';
    if (s) out.push(s);
  }
  return uniqCi(out).slice(0, maxItems);
}

/** Stable short hash (FNV-1a) — only used when an adapter forgot the external id. */
function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `h${(h >>> 0).toString(36)}`;
}

function isoCountry(value: unknown): string | null {
  const s = str(value).trim();
  return /^[A-Za-z]{2}$/.test(s) ? s.toUpperCase() : null;
}

/* ------------------------------------------------------------------ */
/* Locations                                                           */
/* ------------------------------------------------------------------ */

/** Display string: the raw strings (deduped), capped with "+N more"; "Remote" for remote jobs without one. */
export function buildLocationText(texts: string[], locations: JobLocation[], remoteType: Job['remoteType']): string {
  let parts = uniqCi(texts);
  if (!parts.length) parts = uniqCi(locations.map((l) => l.raw).filter((r) => typeof r === 'string' && r.trim() !== ''));
  if (!parts.length) return remoteType === 'remote' ? 'Remote' : '';
  if (parts.length <= LOCATION_TEXT_SHOWN) return parts.join(' · ');
  return `${parts.slice(0, LOCATION_TEXT_SHOWN - 1).join(' · ')} +${parts.length - (LOCATION_TEXT_SHOWN - 1)} more`;
}

/** The one country the job is in (source guarantee first, else a single unambiguous parsed country). */
function primaryCountry(sourceCountry: string | null, locations: JobLocation[]): string | null {
  if (sourceCountry) return sourceCountry;
  let cc: string | null = null;
  for (const l of locations) {
    if (!l.countryCode) continue;
    if (cc && cc !== l.countryCode) return null;
    cc = l.countryCode;
  }
  return cc;
}

/* ------------------------------------------------------------------ */
/* normalizeJob                                                        */
/* ------------------------------------------------------------------ */

/**
 * Normalize one adapter record. `now` is the fetch time (relative dates such
 * as "3 days ago" resolve against it; it becomes `discoveredAt`).
 */
export function normalizeJob(raw: RawJobInput, def: SourceDefinition, now: Date): Job {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RawJobInput>;
  const nowDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const sourceId = str(def?.id) || 'unknown';
  const sourceName = str(def?.name) || sourceId;

  // Identity & core fields.
  const title = safe(() => cleanInlineText(str(r.title), 300), '');
  const company = safe(() => cleanInlineText(str(r.company), 200), '');
  const url = safe(() => cleanUrl(r.url), null) ?? '';
  const externalId = str(r.externalId).trim() || hashId(`${url}|${title}|${company}`);
  const id = `${sourceId}:${externalId}`;
  const applyUrl = safe(() => cleanApplyUrl(r.applyUrl, url), null);

  // Description.
  const desc = safe<PreparedDescription>(() => prepareDescription(str(r.descriptionHtml), str(r.descriptionText)), { html: null, text: '', clipped: false });
  const text = desc.text;
  const titleAndText = title ? `${title}\n${text}` : text;
  const tags = safe(() => stringList(r.tags, 60, MAX_TAGS), []);

  // Locations & workplace.
  const sourceCountry = isoCountry(r.countryCode);
  const locationTexts = safe(() => stringList(r.locations, 200, MAX_LOCATION_TEXTS), []);
  const locations = safe(
    () =>
      parseLocations(locationTexts, {
        countryCode: sourceCountry,
        city: inlineOrNull(r.city, 100),
        state: inlineOrNull(r.state, 100),
        postalCode: inlineOrNull(r.postalCode, 20),
      }).slice(0, MAX_LOCATIONS),
    [] as JobLocation[],
  );
  const remote = safe(
    () =>
      classifyRemote({
        title,
        locations,
        locationTexts,
        descriptionText: text,
        remote: r.remote === 'remote' || r.remote === 'hybrid' || r.remote === 'onsite' ? r.remote : null,
        remoteScopeText: inlineOrNull(r.remoteScopeText, 200),
        remoteOnlySource: !!def?.remoteOnly,
        tags,
      }),
    UNKNOWN_REMOTE,
  );
  const locationText = safe(() => buildLocationText(locationTexts, locations, remote.remoteType), '');
  const country = primaryCountry(sourceCountry, locations);
  const monthFirst = country ? MONTH_FIRST_COUNTRIES.has(country) : false;

  // Salary: structured fields → salary text field → description (strict).
  const salary = safe(
    () =>
      normalizeStructuredSalary(r.salary, { countryCode: country, sourceCountryCode: sourceCountry }) ??
      (str(r.salaryText) ? parseSalaryText(str(r.salaryText), { countryCode: country, origin: 'structured' }) : null) ??
      findSalaryInText(text, { countryCode: country }),
    null,
  );

  // Dates (postedAt only from the original publication date; updatedAt never substitutes).
  let postedAt = safe(() => parsePostedDate(r.postedAt, nowDate, monthFirst), null);
  if (postedAt && Date.parse(postedAt) > nowDate.getTime()) postedAt = nowDate.toISOString(); // clock skew tolerance
  const updatedAt = safe(() => parseDate(r.updatedAt, nowDate, { monthFirst }), null);
  const applicationDeadline = safe(
    () => parseDeadline(r.applicationDeadline, nowDate, monthFirst) ?? findDeadlineInText(text, nowDate, monthFirst),
    null,
  );

  // Content analysis.
  const sections = safe(() => extractSections(desc.html), { ...EMPTY_SECTIONS });
  const requirementsText = sections.requirements.length ? sections.requirements.concat(sections.preferred).join('\n') : null;
  const experience = safe<ExperienceInfo>(
    () => detectExperience({ structured: r.experienceLevel, title, text, requirementsText }),
    { level: null, origin: null, yearsMin: null, yearsMax: null, noExperienceRequired: false, evidence: null },
  );
  const education = safe(() => detectEducation(text), { levels: [], evidence: [] });
  const visa = safe(
    () => detectVisa(titleAndText, typeof r.visaSponsorship === 'boolean' ? r.visaSponsorship : null),
    { status: 'unknown' as const, evidence: [], origin: null },
  );
  const postedBy = safe(
    () => detectPostedBy({ hint: r.postedBy ?? null, company, text, category: def?.category ?? 'aggregator' }),
    { value: 'unknown' as const, evidence: null },
  );

  const sourceRef: SourceRef = { sourceId, sourceName, jobId: id, externalId, url, applyUrl, postedAt };
  const metadata = r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata) ? { ...r.metadata } : {};
  // Provenance of derived facts that have no evidence field of their own (UI may show "why").
  const evidence: Record<string, string | string[]> = {};
  if (postedBy.evidence) evidence.postedBy = postedBy.evidence;
  if (experience.evidence) evidence.experience = experience.evidence;
  if (education.evidence.length) evidence.education = education.evidence;
  if (remote.evidence) evidence.remote = remote.evidence;
  if (Object.keys(evidence).length) metadata._evidence = evidence;

  return {
    id,
    sourceId,
    sourceName,
    externalId,

    title,
    company,
    companyLogo: safe(() => cleanUrl(r.companyLogo), null),
    companyWebsite: safe(() => cleanUrl(r.companyWebsite), null),
    companyDescription: safe(() => companyText(r.companyDescription), null),
    companyIndustry: safe(() => inlineOrNull(r.companyIndustry, 120), null),
    companySize: safe(() => inlineOrNull(r.companySize, 60), null),
    companyHeadquarters: safe(() => inlineOrNull(r.companyHeadquarters, 160), null),
    department: safe(() => inlineOrNull(r.department, 160), null),

    locationText,
    locations,
    remoteType: remote.remoteType,
    remoteScope: remote.remoteScope,

    employmentTypes: safe(() => detectEmploymentTypes(r.employmentTypes, title, text), []),
    experienceLevel: experience.level,
    experienceLevelOrigin: experience.origin,
    yearsExperienceMin: experience.yearsMin,
    yearsExperienceMax: experience.yearsMax,
    noExperienceRequired: experience.noExperienceRequired,

    salary,

    postedAt,
    updatedAt,
    discoveredAt: nowDate.toISOString(),
    applicationDeadline,

    visa,
    relocation: safe(() => detectRelocation(titleAndText), { ...EMPTY_SIGNAL }),
    securityClearance: safe(() => detectSecurityClearance(titleAndText), { ...EMPTY_SIGNAL }),
    equity: safe(() => detectEquity(titleAndText), { ...EMPTY_SIGNAL }),
    education: education.levels,
    languages: safe(() => detectLanguages(text, title), []),
    englishSpeaking: safe(() => detectEnglishSpeaking(text), null),

    descriptionHtml: desc.html,
    descriptionText: text,
    descriptionTruncated: r.descriptionTruncated === true || desc.clipped,
    sections,
    // Source tags are often keyword-matched upstream ("rest of the team" → "REST"); they only
    // contribute skills when the description is too short to speak for itself.
    skills: safe(() => extractSkills(title, text, text.length < SHORT_DESCRIPTION ? tags : []), []),
    tags,

    postedBy: postedBy.value,
    easyApply: typeof r.easyApply === 'boolean' ? r.easyApply : null,
    jobStatus: 'open',

    url,
    applyUrl,

    sources: [sourceRef],
    allIds: [id],
    metadata,
  };
}
