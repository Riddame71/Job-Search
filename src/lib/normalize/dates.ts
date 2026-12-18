/**
 * Date parsing for job postings. Accepts ISO 8601, epoch seconds/ms,
 * "/Date(ms)/", RFC 2822, numeric dd/mm/yyyy (mm/dd for US), month-name dates
 * in English/German/French/Spanish, and explicit relative phrases
 * ("3 days ago", "Posted today", "vor 2 Tagen") relative to `now`.
 *
 * Never invents a date: anything unparseable, implausibly old or impossibly
 * far in the future returns null. Date-only values are anchored at 12:00 UTC
 * so they display as the same calendar day in (almost) every timezone.
 *
 * OWNER: normalization agent (L1b).
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Earliest plausible job-posting date. Placeholders like 0001-01-01 / 1970 are rejected. */
const MIN_DATE = Date.UTC(1995, 0, 1);

export interface DateParseOptions {
  /** Interpret ambiguous numeric dates (03/04/2026) as month-first (US). Default: day-first. */
  monthFirst?: boolean;
  /** Maximum accepted distance into the future in ms. Default 36h (clock/timezone skew). */
  maxFutureMs?: number;
  /** Earliest accepted timestamp (ms). Default 1995-01-01. */
  minTime?: number;
}

const MONTHS: Record<string, number> = {};
(
  [
    ['january', 'jan', 'januar', 'jänner', 'janvier', 'janv', 'enero', 'ene'],
    ['february', 'feb', 'februar', 'février', 'fevrier', 'févr', 'fevr', 'febrero'],
    ['march', 'mar', 'märz', 'maerz', 'mars', 'marzo', 'mär'],
    ['april', 'apr', 'avril', 'avr', 'abril', 'abr'],
    ['may', 'mai', 'mayo'],
    ['june', 'jun', 'juni', 'juin', 'junio'],
    ['july', 'jul', 'juli', 'juillet', 'juil', 'julio'],
    ['august', 'aug', 'août', 'aout', 'agosto', 'ago'],
    ['september', 'sep', 'sept', 'septembre', 'septiembre', 'setiembre'],
    ['october', 'oct', 'oktober', 'okt', 'octobre', 'octubre'],
    ['november', 'nov', 'novembre', 'noviembre'],
    ['december', 'dec', 'dezember', 'dez', 'décembre', 'decembre', 'déc', 'diciembre', 'dic'],
  ] as string[][]
).forEach((names, i) => names.forEach((n) => (MONTHS[n] = i)));

const MONTH_WORD = '([A-Za-zÀ-ÿ]{3,10})';
/** 17 December 2026 · 17th Dec. 2026 · 17. Dezember 2026 · 17 de diciembre de 2026 */
const DMY_NAME_RE = new RegExp(`(?:^|[^\\d])(\\d{1,2})(?:st|nd|rd|th|er|\\.)?\\s*(?:of\\s+|de\\s+)?${MONTH_WORD}\\.?,?\\s*(?:de\\s+)?(\\d{4}|'?\\d{2}(?!\\d))`, 'i');
/** December 17, 2026 · Dec 17 2026 */
const MDY_NAME_RE = new RegExp(`${MONTH_WORD}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i');
/** 17-Dec-2026 · 17-Dec-26 */
const DMY_DASH_RE = /(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/;
const NUMERIC_RE = /^(\d{1,2})([./-])(\d{1,2})\2(\d{4}|\d{2})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const YMD_RE = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/;
const ISO_LOCAL_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

/** Calendar date → noon UTC (null when the day does not exist). */
function utcDay(y: number, m: number, d: number): number | null {
  if (y < 100) y += 2000;
  if (m < 0 || m > 11 || d < 1 || d > daysInMonth(y, m)) return null;
  return Date.UTC(y, m, d, 12);
}

/** Relative phrases. Returns ms timestamp or null; undefined when the text is not relative. */
function parseRelative(s: string, now: number): number | null | undefined {
  const t = s.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^(?:posted|active|published|listed|added|reposted|updated|veröffentlicht|publié|publicado)\s*:?\s*/, '');
  if (/^(?:today|just now|just posted|new|moments? ago|a few (?:seconds|minutes) ago|heute|aujourd['’]hui|hoy|à l['’]instant|gerade eben)$/.test(t)) return now;
  if (/^(?:yesterday|gestern|hier|ayer)$/.test(t)) return now - DAY;
  if (/^(?:a few|few|several) (?:hours?) ago$/.test(t)) return now;

  let m = /^(?:about |over |around |approx\.? |~)?(\d{1,3}|an?|one)(\+)? ?(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|wks?|w|months?|mos?|mo)\.?(?: ago)?$/.exec(t);
  let lang: 'en' | 'de' | 'fr' | 'es' = 'en';
  if (!m) {
    m = /^vor (\d{1,3}|einem|einer)(\+)? (minuten?|stunden?|tag(?:en)?|wochen?|monat(?:en)?)$/.exec(t);
    lang = 'de';
  }
  if (!m) {
    m = /^il y a (\d{1,3}|un|une)(\+)? (minutes?|heures?|jours?|semaines?|mois)$/.exec(t);
    lang = 'fr';
  }
  if (!m) {
    m = /^hace (\d{1,3}|un|una)(\+)? (minutos?|horas?|d[ií]as?|semanas?|mes(?:es)?)$/.exec(t);
    lang = 'es';
  }
  if (!m) return undefined;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
  const unit = m[3];
  let ms: number;
  if (lang === 'en') {
    if (/^(?:minutes?|mins?|m)$/.test(unit)) ms = 60_000;
    else if (/^(?:hours?|hrs?|h)$/.test(unit)) ms = HOUR;
    else if (/^(?:days?|d)$/.test(unit)) ms = DAY;
    else if (/^(?:weeks?|wks?|w)$/.test(unit)) ms = 7 * DAY;
    else ms = 30 * DAY;
  } else if (/^(?:minut)/.test(unit)) ms = 60_000;
  else if (/^(?:stunde|heure|hora)/.test(unit)) ms = HOUR;
  else if (/^(?:tag|jour|d[ií]a)/.test(unit)) ms = DAY;
  else if (/^(?:woche|semaine|semana)/.test(unit)) ms = 7 * DAY;
  else ms = 30 * DAY;
  // "30+ days ago" → the posting is at least 30 days old; the bound is the
  // most precise statement the source makes (keeps age filters correct).
  return now - n * ms;
}

/** Month-name formats anywhere in the string (date only). */
function parseMonthName(s: string): number | null {
  let m = DMY_NAME_RE.exec(s);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase().replace(/\.$/, '')];
    if (mon !== undefined) {
      const y = Number(m[3].replace("'", ''));
      const t = utcDay(y, mon, Number(m[1]));
      if (t !== null) return t;
    }
  }
  m = MDY_NAME_RE.exec(s);
  if (m) {
    const mon = MONTHS[m[1].toLowerCase()];
    if (mon !== undefined) {
      const t = utcDay(Number(m[3]), mon, Number(m[2]));
      if (t !== null) return t;
    }
  }
  m = DMY_DASH_RE.exec(s);
  if (m) {
    const mon = MONTHS[m[2].toLowerCase()];
    if (mon !== undefined) return utcDay(Number(m[3]), mon, Number(m[1]));
  }
  return null;
}

/** Core parser: returns a ms timestamp (unvalidated range) or null. */
function parseToMs(value: unknown, now: number, opts: DateParseOptions): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Epoch seconds (≈1.7e9) vs milliseconds (≈1.7e12).
    return Math.abs(value) < 1e11 ? value * 1000 : value;
  }
  if (typeof value !== 'string') return null;
  const s = value
    .trim()
    .replace(/^(?:date posted|posting date|posted(?: on)?|published(?: on)?|listed(?: on)?|added(?: on)?|reposted(?: on)?|updated(?: on)?)\s*:?\s*/i, '');
  if (!s || s.length > 120) return null;

  // /Date(1734480000000)/ or /Date(1734480000000+0000)/ (legacy .NET JSON)
  let m = /^\/Date\((-?\d+)(?:[+-]\d{4})?\)\/$/.exec(s);
  if (m) return Number(m[1]) > 0 ? Number(m[1]) : null;
  // Pure digits: epoch seconds or ms.
  if (/^\d{9,13}$/.test(s)) return parseToMs(Number(s), now, opts);

  // ISO 8601. A date-time without offset is treated as UTC (deterministic on any server).
  m = ISO_DATE_RE.exec(s);
  if (m) return utcDay(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = ISO_LOCAL_RE.exec(s);
  if (m) {
    const t = Date.parse(`${m[1]}T${m[2]}Z`);
    return Number.isNaN(t) ? null : t;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : t;
  }
  m = YMD_RE.exec(s);
  if (m) return utcDay(Number(m[1]), Number(m[2]) - 1, Number(m[3]));

  const rel = parseRelative(s, now);
  if (rel !== undefined) return rel;

  // Numeric day/month/year. Dots are always day-first (DE/AT/CH/RU…).
  m = NUMERIC_RE.exec(s);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    let day: number;
    let month: number;
    if (m[2] === '.') [day, month] = [a, b];
    else if (a > 12) [day, month] = [a, b];
    else if (b > 12) [day, month] = [b, a];
    else if (opts.monthFirst) [day, month] = [b, a];
    else [day, month] = [a, b];
    const base = utcDay(Number(m[4]), month - 1, day);
    if (base === null) return null;
    if (m[5]) return base - 12 * HOUR + Number(m[5]) * HOUR + Number(m[6]) * 60_000 + Number(m[7] ?? 0) * 1000;
    return base;
  }

  // RFC 2822 / JS Date strings with a time: let the engine parse them (explicit zone or GMT).
  if (/\d{1,2}:\d{2}/.test(s) && /[A-Za-z]{3}/.test(s) && /\b(?:19|20)\d{2}\b/.test(s)) {
    const hasZone = /(?:\b(?:GMT|UTC|UT|Z|[ECMP][SD]T)\b|[+-]\d{2}:?\d{2}\b)/.test(s);
    const t = Date.parse(hasZone ? s : `${s} GMT`);
    if (!Number.isNaN(t)) return t;
  }

  const named = parseMonthName(s);
  if (named !== null) return named;

  // Last resort: engine parsing, but only with an explicit 4-digit year
  // (V8 turns "Dec 5" into 2001-12-05).
  if (/\b(?:19|20)\d{2}\b/.test(s)) {
    const t = Date.parse(s);
    if (!Number.isNaN(t)) return t;
  }
  return null;
}

/**
 * Parse a date value to an ISO string. Rejects dates before 1995 and dates
 * further than `maxFutureMs` (default 36h) after `now`.
 */
export function parseDate(value: unknown, now: Date, opts: DateParseOptions = {}): string | null {
  const nowMs = now.getTime();
  const t = parseToMs(value, nowMs, opts);
  if (t === null || !Number.isFinite(t)) return null;
  if (t < (opts.minTime ?? MIN_DATE)) return null;
  if (t > nowMs + (opts.maxFutureMs ?? 36 * HOUR)) return null;
  return new Date(t).toISOString();
}

/** Publication date: never in the future beyond skew. */
export function parsePostedDate(value: unknown, now: Date, monthFirst = false): string | null {
  return parseDate(value, now, { monthFirst });
}

/** Application deadline: may be up to 3 years ahead; past deadlines are kept (they are facts). */
export function parseDeadline(value: unknown, now: Date, monthFirst = false): string | null {
  return parseDate(value, now, { monthFirst, maxFutureMs: 3 * 366 * DAY });
}

const DEADLINE_LEAD_RE =
  /\b(?:application deadline|deadline for applications|deadline to apply|deadline|closing date(?: for applications)?|applications? (?:will )?close[sd]?(?: on)?|applications? (?:must|should) be (?:received|submitted) (?:by|before|no later than)|(?:please )?apply (?:by|before|no later than)|posting (?:closes|close date|end date)|job posting end date|this (?:posting|vacancy|position) (?:closes|will close)(?: on)?|bewerbungsfrist|bewerbungsschluss|einsendeschluss|date limite(?: de candidature)?|fecha l[íi]mite(?: de postulaci[óo]n)?|sluitingsdatum)\s*(?:is|:|-|–)?\s*(?:on\s+|by\s+|the\s+)?([^\n;]{6,48})/gi;

/**
 * Find an explicit application deadline in description text ("Closing date:
 * 31 January 2027", "Apply by 2027-01-15"). Requires an explicit year.
 * Returns ISO or null.
 */
export function findDeadlineInText(text: string, now: Date, monthFirst = false): string | null {
  if (!text || !/deadline|clos|apply (?:by|before|no later)|applications? (?:must|should)|frist|schluss|limite|sluitingsdatum/i.test(text)) return null;
  DEADLINE_LEAD_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = DEADLINE_LEAD_RE.exec(text)) && guard++ < 10) {
    const chunk = m[1];
    if (!/\d/.test(chunk) || !/(?:19|20)\d{2}|\d{1,2}[./-]\d{1,2}[./-]\d{2}\b/.test(chunk)) continue;
    const iso = /(\d{4}-\d{2}-\d{2})/.exec(chunk)?.[1];
    const numeric = /(\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))(?!\d)/.exec(chunk)?.[1];
    const t =
      (iso && parseDeadline(iso, now, monthFirst)) ||
      (numeric && parseDeadline(numeric, now, monthFirst)) ||
      (() => {
        const named = parseMonthName(chunk);
        return named === null ? null : parseDate(named, now, { maxFutureMs: 3 * 366 * DAY });
      })();
    if (t) return t;
  }
  return null;
}
