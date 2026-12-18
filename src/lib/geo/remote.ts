/**
 * Workplace + remote-eligibility classification (client-safe, no datasets).
 * OWNER: geo agent (L1a).
 *
 * Workplace type — evidence in priority order:
 *   1. structured flag from the source            (Lever workplaceType, Ashby isRemote…)
 *   2. location strings                            ("Remote - US", "Hybrid - London", "On-site")
 *   3. title                                       ("Senior PM (Remote)", but not "Remote Sensing Analyst")
 *   4. remote-only source                          (Remotive, We Work Remotely…)
 *   5. tags                                        (['remote'])
 *   6. strong description phrases only             ("this is a fully remote role", "3 days a week in our office");
 *      a passing "remote-friendly culture" never makes a job remote.
 *   otherwise 'unknown'.
 *
 * Remote scope (remote jobs only) — location strings first, then the structured scope
 * text, the title, and strong description phrases ("must be based in the US",
 * "open to candidates in the EU", "work from anywhere in the world"). A restriction
 * always beats "worldwide" (boards often default to "Worldwide"), and a remote job
 * whose only geography is a physical location ("Remote" + "Berlin, Germany") is scoped
 * to that country. A remote job in the US is therefore never classified as worldwide.
 */
import type { JobLocation, RemoteScope, RemoteType } from '@/lib/types';
import { extractMarkers } from './markers';
import { scanPlaces } from './scan';

export interface RemoteInput {
  title: string;
  locations: JobLocation[];
  locationTexts: string[];
  descriptionText: string;
  /** Structured flag from source. */
  remote?: RemoteType | null;
  remoteScopeText?: string | null;
  /** The source only lists remote jobs. */
  remoteOnlySource?: boolean;
  tags?: string[];
}

export interface RemoteClassification {
  remoteType: RemoteType;
  remoteScope: RemoteScope;
  /** Where the workplace type came from, e.g. 'location: "Remote - US"'. null when unknown. */
  evidence: string | null;
}

/* ------------------------------------------------------------------ */
/* Workplace evidence                                                  */
/* ------------------------------------------------------------------ */

type Workplace = Exclude<RemoteType, 'unknown'>;

const TITLE_REMOTE_RE =
  /\b(?:remote(?!\s*[-–]?\s*(?:sensing|monitoring|patient|support|access|operations?|operators?|pilot(?:ing)?|controls?|systems?|devices?|management|infrastructure|desktop|services?|sites?|technicians?|tech|diagnostics|maintenance|connectivity|banking|learning|education|teaching|instruction|deposit|cameras?|surveillance|vehicles?|imaging|testing|inspection|sales\s+engineer)\b)|work\s+from\s+home|wfh|home[- ]based|telecommute)\b/i;
const TITLE_HYBRID_RE =
  /\bhybrid\b(?!\s*[-–]?\s*(?:cloud|apps?|mobile|integration|infrastructure|vehicles?|electric|systems?|engineer(?:ing)?|work\s+tools|events?|warfare|it)\b)/i;
const TITLE_ONSITE_RE = /\b(?:on[- ]?site|in[- ]office|office[- ]based)\b/i;

const REMOTE_TAGS = new Set(['remote', 'fully remote', '100 remote', 'remote only', 'remote job', 'remote work', 'work from home', 'wfh', 'telecommute', 'anywhere', 'worldwide', 'remote first', 'distributed']);
const HYBRID_TAGS = new Set(['hybrid', 'hybrid remote', 'hybrid work', 'flexible hybrid']);
const ONSITE_TAGS = new Set(['onsite', 'on site', 'in office', 'office based', 'in person']);

const NEGATION_BEFORE_RE = /\b(?:not|no|never|isn'?t|aren'?t|cannot|can'?t|without|nor|neither)\b[^.;!?]{0,25}$/i;

const DESC_REMOTE_RES: RegExp[] = [
  /\bthis\s+is\s+an?\s+(?:fully\s+|100\s?%\s+|completely\s+|entirely\s+|permanently\s+)?remote\s+(?:role|position|job|opportunity|contract)\b/i,
  /\b(?:this|the)\s+(?:role|position|job|opportunity)\s+is\s+(?:a\s+)?(?:fully\s+|100\s?%\s+|completely\s+|entirely\s+|permanently\s+)?remote\b(?!\s*[-–]?\s*(?:friendly|first|eligible\s+for\s+part))/i,
  /\b(?:fully|100\s?%|completely|entirely)\s+remote\b(?![- ](?:friendly|first\s+culture))/i,
  /\bremote[- ]only\s+(?:role|position|job|team|company)\b/i,
  /\byou\s+(?:can|will|may)\s+work\s+(?:fully\s+|100\s?%\s+)?remotely\s+from\s+anywhere\b/i,
  /\bwork\s+from\s+anywhere\b/i,
];
const DESC_HYBRID_RES: RegExp[] = [
  /\bthis\s+is\s+an?\s+hybrid\s+(?:role|position|job|opportunity)\b/i,
  /\b(?:this|the)\s+(?:role|position|job)\s+is\s+(?:a\s+)?hybrid\b/i,
  /\bhybrid\s+(?:role|position|working|work\s+(?:model|arrangement|schedule|setup|policy|pattern)|model|schedule|arrangement|basis|setup|pattern|policy)\b/i,
  /\b(?:\d|one|two|three|four)\s*(?:\+\s*)?(?:or\s+more\s+)?days?\s+(?:a|per|each|every)\s+week\s+(?:in|at|from)\s+(?:the|our|an?)\s+(?:office|hub|studio|workplace)\b/i,
  /\b(?:in|at)\s+(?:the|our)\s+office\s+(?:\d|one|two|three|four)\s+(?:days?|times)\s+(?:a|per|each)\s+week\b/i,
];
const DESC_ONSITE_RES: RegExp[] = [
  /\bthis\s+is\s+an?\s+(?:on[- ]?site|in[- ]office|office[- ]based|in[- ]person)\s+(?:role|position|job|opportunity)\b/i,
  /\b(?:this|the)\s+(?:role|position|job)\s+is\s+(?:fully\s+|100\s?%\s+)?(?:on[- ]?site|in[- ]office|office[- ]based|in[- ]person)\b/i,
  /\b(?:fully|100\s?%)\s+(?:on[- ]?site|in[- ]office|office[- ]based)\b/i,
  /\b(?:this|the)\s+(?:role|position|job)\s+is\s+not\s+(?:a\s+)?remote\b/i,
  /\bthis\s+is\s+not\s+a\s+remote\s+(?:role|position|job|opportunity)\b/i,
  /\b(?:remote\s+work(?:ing)?|working\s+remotely)\s+is\s+not\s+(?:possible|available|an\s+option|offered|supported)\b/i,
  /\bno\s+remote\s+(?:work|option|working|possibilities)\b/i,
  /\b(?:5|five)\s+days\s+(?:a|per)\s+week\s+(?:in|at|on)\s+(?:the|our)\s+(?:office|site)\b/i,
  /\bmust\s+(?:be\s+able\s+to\s+)?work\s+(?:on[- ]?site|in\s+(?:the|our)\s+office)\s+(?:full[- ]time|five\s+days|5\s+days|every\s+day|daily)\b/i,
];

/** First non-negated match of any pattern in text. */
function findPhrase(text: string, patterns: RegExp[]): string | null {
  for (const re of patterns) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = g.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 40), m.index);
      if (!NEGATION_BEFORE_RE.test(before)) return m[0];
    }
  }
  return null;
}

function workplaceFromLocations(texts: string[], locations: JobLocation[]): { type: Workplace; raw: string } | null {
  let remote: string | null = null;
  let hybrid: string | null = null;
  let onsite: string | null = null;
  for (const t of texts) {
    const mk = extractMarkers(t);
    if (mk.hybrid) hybrid ??= t;
    else if (mk.remote || mk.worldwide) remote ??= t;
    else if (mk.onsite) onsite ??= t;
  }
  if (!remote) {
    const r = locations.find((l) => l.isRemote);
    if (r) remote = r.raw;
  }
  // Any remote option makes the job available remotely ("New York, NY; Remote").
  if (remote) return { type: 'remote', raw: remote };
  if (hybrid) return { type: 'hybrid', raw: hybrid };
  if (onsite) return { type: 'onsite', raw: onsite };
  return null;
}

function workplaceFromTitle(title: string): { type: Workplace; raw: string } | null {
  const h = TITLE_HYBRID_RE.exec(title);
  if (h) return { type: 'hybrid', raw: h[0] };
  const r = TITLE_REMOTE_RE.exec(title);
  if (r) return { type: 'remote', raw: r[0] };
  const o = TITLE_ONSITE_RE.exec(title);
  if (o) return { type: 'onsite', raw: o[0] };
  return null;
}

function workplaceFromTags(tags: string[]): { type: Workplace; raw: string } | null {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const t of tags) if (HYBRID_TAGS.has(norm(t))) return { type: 'hybrid', raw: t };
  for (const t of tags) if (REMOTE_TAGS.has(norm(t))) return { type: 'remote', raw: t };
  for (const t of tags) if (ONSITE_TAGS.has(norm(t))) return { type: 'onsite', raw: t };
  return null;
}

function workplaceFromDescription(text: string): { type: Workplace; raw: string } | null {
  if (!text) return null;
  const onsite = findPhrase(text, DESC_ONSITE_RES);
  if (onsite) return { type: 'onsite', raw: onsite };
  const hybrid = findPhrase(text, DESC_HYBRID_RES);
  if (hybrid) return { type: 'hybrid', raw: hybrid };
  const remote = findPhrase(text, DESC_REMOTE_RES);
  if (remote) return { type: 'remote', raw: remote };
  return null;
}

/* ------------------------------------------------------------------ */
/* Scope evidence                                                      */
/* ------------------------------------------------------------------ */

interface ScopeEvidence {
  worldwide: boolean;
  countries: string[];
  regions: string[];
  raw: string | null;
}

const EMPTY = (): ScopeEvidence => ({ worldwide: false, countries: [], regions: [], raw: null });

function addUnique(into: string[], xs: string[]) {
  for (const x of xs) if (!into.includes(x)) into.push(x);
}

/** Exclusion clauses ("Worldwide (except US)", "outside the EU") are not eligibility. */
const EXCEPT_RE = /\b(?:except|excluding|excl\.?|not\s+(?:available|open)\s+(?:in|to)|outside(?:\s+of)?|other\s+than|apart\s+from|but\s+not)\b.*$/i;

/** Scope from one short location/scope string: "Remote - US", "USA only", "Anywhere in Europe", "EMEA". */
export function scopeFromText(text: string): ScopeEvidence {
  const ev = EMPTY();
  if (!text) return ev;
  const cleaned = text.replace(EXCEPT_RE, ' ');
  const mk = extractMarkers(cleaned);
  const found = scanPlaces(mk.rest, { codes: true });
  if (found.countries.length || found.regions.length) {
    addUnique(ev.countries, found.countries);
    addUnique(ev.regions, found.regions);
    ev.raw = text.trim();
  } else if (mk.worldwide) {
    ev.worldwide = true;
    ev.raw = text.trim();
  }
  return ev;
}

/** Strong description phrases that restrict where candidates may live. */
const DESC_RESTRICT_RES: RegExp[] = [
  /\b(?:must|should|need\s+to|needs\s+to|required\s+to|have\s+to|has\s+to)\s+(?:be\s+)?(?:currently\s+|permanently\s+|physically\s+)?(?:based|located|living|residing|reside|live|resident|domiciled|situated)\s+(?:in|within|inside)\s+(?:the\s+|one\s+of\s+the\s+following\s+(?:countries|locations)\s*:?\s*)?([^.;!?\n]{2,120})/gi,
  /\b(?:only\s+)?(?:open|available)\s+(?:only\s+)?to\s+(?:candidates|applicants|residents|people|those|individuals|professionals|talent|anyone)\s+(?:who\s+(?:are|live|reside)\s+)?(?:currently\s+)?(?:based\s+|located\s+|living\s+|residing\s+)?(?:in|within|from)\s+(?:the\s+)?([^.;!?\n]{2,120})/gi,
  /\b(?:candidates|applicants|you)\s+(?:must|should|need\s+to)\s+be\s+(?:based|located|living|residing)\s+in\s+(?:the\s+)?([^.;!?\n]{2,120})/gi,
  /\b(?:fully\s+|100\s?%\s+)?remote\s+(?:position|role|job|opportunity)?\s*(?:within|in|across|throughout|from\s+anywhere\s+in)\s+(?:the\s+)?([^.;!?\n,]{2,80})/gi,
  /\b(?:work|working)\s+remotely\s+(?:from\s+)?(?:anywhere\s+)?(?:within|in|across|from)\s+(?:the\s+)?([^.;!?\n,]{2,80})/gi,
  /\b(?:work|working)\s+(?:remotely\s+)?from\s+anywhere\s+(?:in|within|across)\s+(?:the\s+)?([^.;!?\n,]{2,80})/gi,
  /\b(?:legally\s+)?(?:authori[sz]ed|eligible|permitted|entitled)\s+to\s+work\s+(?:in|within)\s+(?:the\s+)?([^.;!?\n,]{2,80})/gi,
  /\bwe\s+(?:can\s+|are\s+able\s+to\s+)?(?:only\s+)?(?:hire|employ|recruit)\s+(?:people\s+|candidates\s+|employees\s+|talent\s+)?(?:in|from|within)\s+(?:the\s+)?([^.;!?\n]{2,120})/gi,
  /\b(?:candidates|applicants|residents)\s+(?:based\s+)?in\s+(?:the\s+)?([^.;!?\n,]{2,60}?)\s+only\b/gi,
  /\b([A-Z][\w.]*(?:\s+[A-Z][\w.]*){0,3})[\s-]+(?:residents|citizens|based\s+candidates)\s+only\b/g,
];
const DESC_WORLDWIDE_RES: RegExp[] = [
  /\b(?:work|working)\s+(?:remotely\s+)?from\s+anywhere(?:\s+in\s+the\s+world)?\b(?!\s+(?:in|within)\s+(?!the\s+world))/i,
  /\banywhere\s+in\s+the\s+world\b/i,
  /\bregardless\s+of\s+(?:your\s+)?(?:location|where\s+you\s+(?:live|are|reside))\b/i,
  /\bno\s+matter\s+where\s+you\s+(?:are|live|reside)\b/i,
  /\b(?:we\s+)?(?:hire|hiring|recruit)\s+(?:talent\s+|people\s+)?(?:from\s+)?(?:anywhere|worldwide|globally|all\s+over\s+the\s+world)\b/i,
  /\bopen\s+to\s+(?:candidates|applicants)\s+(?:worldwide|globally|from\s+anywhere|from\s+all\s+over\s+the\s+world)\b/i,
  /\blocation[- ]independent\b/i,
  /\b(?:fully\s+)?remote\s*\(?\s*(?:worldwide|global)\s*\)?/i,
];

/** Scope from strong description phrases (sentence windows only, never the whole text). */
export function scopeFromDescription(text: string): ScopeEvidence {
  const ev = EMPTY();
  if (!text) return ev;
  const sample = text.length > 20000 ? text.slice(0, 20000) : text;
  for (const re of DESC_RESTRICT_RES) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(sample))) {
      const before = sample.slice(Math.max(0, m.index - 40), m.index);
      if (NEGATION_BEFORE_RE.test(before)) continue;
      const window = m[1].replace(EXCEPT_RE, ' ');
      const found = scanPlaces(window);
      if (found.countries.length || found.regions.length) {
        addUnique(ev.countries, found.countries);
        addUnique(ev.regions, found.regions);
        ev.raw ??= m[0].trim().slice(0, 160);
      }
    }
  }
  if (!ev.countries.length && !ev.regions.length) {
    const w = findPhrase(sample, DESC_WORLDWIDE_RES);
    if (w) {
      ev.worldwide = true;
      ev.raw = w.trim();
    }
  }
  return ev;
}

function scopeFromLocations(texts: string[], locations: JobLocation[]): ScopeEvidence {
  const ev = EMPTY();
  const raws: string[] = [];
  const remoteLocs = locations.filter((l) => l.isRemote);
  for (const l of remoteLocs) {
    if (l.countryCode) {
      addUnique(ev.countries, [l.countryCode]);
      raws.push(l.raw);
      continue;
    }
    const s = scopeFromText(l.raw);
    addUnique(ev.countries, s.countries);
    addUnique(ev.regions, s.regions);
    if (s.countries.length || s.regions.length) raws.push(l.raw);
    else if (s.worldwide) {
      ev.worldwide = true;
      raws.push(l.raw);
    }
  }
  // Texts the parser did not see (or that were not parsed) still count.
  const parsedRaw = new Set(locations.map((l) => l.raw));
  for (const t of texts) {
    if (!t || parsedRaw.has(t) || locations.some((l) => t.includes(l.raw))) continue;
    const mk = extractMarkers(t);
    if (!mk.remote && !mk.worldwide) continue;
    const s = scopeFromText(t);
    addUnique(ev.countries, s.countries);
    addUnique(ev.regions, s.regions);
    if (s.countries.length || s.regions.length || s.worldwide) raws.push(t);
    if (s.worldwide) ev.worldwide = true;
  }
  ev.raw = raws.length ? [...new Set(raws)].join('; ') : null;
  return ev;
}

function scopeFromTitle(title: string): ScopeEvidence {
  // Only the qualifier next to a remote marker: "PM (Remote - Europe)", "Engineer, Remote US".
  const m = /\bremote\b\s*[-–—:,/(\[]?\s*([^)\]|]{2,40})/i.exec(title) ?? /[([]\s*([^)\]]{2,40}?)\s*[-–—,/]?\s*remote\s*[)\]]/i.exec(title);
  if (!m) return EMPTY();
  return scopeFromText(`Remote - ${m[1]}`);
}

function hasRestriction(e: ScopeEvidence) {
  return e.countries.length > 0 || e.regions.length > 0;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function classifyRemote(input: RemoteInput): RemoteClassification {
  const texts = (input.locationTexts ?? []).filter((t) => typeof t === 'string' && t.trim());
  const locations = input.locations ?? [];
  const title = input.title ?? '';
  const description = input.descriptionText ?? '';

  /* ---- workplace type ---- */
  let remoteType: RemoteType = 'unknown';
  let evidence: string | null = null;
  const structured = input.remote && input.remote !== 'unknown' ? input.remote : null;
  if (structured) {
    remoteType = structured;
    evidence = 'structured';
  } else {
    const fromLoc = workplaceFromLocations(texts, locations);
    const fromTitle = fromLoc ? null : workplaceFromTitle(title);
    const fromTags = fromLoc || fromTitle || input.remoteOnlySource ? null : workplaceFromTags(input.tags ?? []);
    const hit =
      fromLoc ??
      fromTitle ??
      (input.remoteOnlySource ? { type: 'remote' as const, raw: 'remote-only source' } : null) ??
      fromTags ??
      workplaceFromDescription(description);
    if (hit) {
      remoteType = hit.type;
      const where = fromLoc ? 'location' : fromTitle ? 'title' : hit.raw === 'remote-only source' ? 'source' : fromTags ? 'tag' : 'description';
      evidence = where === 'source' ? 'remote-only source' : `${where}: "${hit.raw.trim().slice(0, 120)}"`;
    }
  }

  /* ---- scope (remote only) ---- */
  const scope: RemoteScope = { type: 'unknown', countries: [], regions: [], raw: null };
  if (remoteType === 'remote') {
    const levels = [
      scopeFromLocations(texts, locations),
      scopeFromText(input.remoteScopeText ?? ''),
      scopeFromTitle(title),
      scopeFromDescription(description),
    ];
    const restricted = levels.find(hasRestriction);
    if (restricted) {
      scope.countries = restricted.countries;
      scope.regions = restricted.regions;
      scope.type = restricted.regions.length ? 'regions' : 'countries';
      scope.raw = restricted.raw;
    } else {
      const ww = levels.find((e) => e.worldwide);
      if (ww) {
        scope.type = 'worldwide';
        scope.raw = ww.raw;
      } else {
        // A remote role listed at a physical place is scoped to that country.
        const physical = locations.filter((l) => !l.isRemote && l.countryCode);
        const ccs = [...new Set(physical.map((l) => l.countryCode!))];
        if (ccs.length) {
          scope.type = 'countries';
          scope.countries = ccs;
          scope.raw = physical.map((l) => l.raw).join('; ');
        }
      }
    }
  }
  if (scope.raw === null && input.remoteScopeText && remoteType === 'remote' && scope.type === 'unknown') {
    scope.raw = input.remoteScopeText;
  }
  return { remoteType, remoteScope: scope, evidence };
}
