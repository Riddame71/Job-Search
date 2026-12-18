/** Display labels + formatting helpers shared by all UI components. */
import type {
  ApplicationStatus,
  DatePosted,
  EducationLevel,
  EmploymentType,
  ExperienceLevel,
  PostedBy,
  RemoteType,
  Salary,
  SalaryPeriod,
  SortOption,
  VisaStatus,
} from '@/lib/types';

export const WORKPLACE_LABELS: Record<RemoteType, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
  unknown: 'Not specified',
};

export const EMPLOYMENT_LABELS: Record<EmploymentType, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  temporary: 'Temporary',
  freelance: 'Freelance',
  internship: 'Internship',
  apprenticeship: 'Apprenticeship',
};

export const EXPERIENCE_LABELS: Record<ExperienceLevel, string> = {
  internship: 'Internship',
  entry: 'Entry level',
  associate: 'Associate',
  mid_senior: 'Mid-Senior level',
  senior: 'Senior',
  director: 'Director',
  executive: 'Executive',
};

export const VISA_LABELS: Record<VisaStatus, string> = {
  offered: 'Visa sponsorship offered',
  not_offered: 'No visa sponsorship',
  unknown: 'Sponsorship not mentioned',
};

export const EDUCATION_LABELS: Record<EducationLevel, string> = {
  none_required: 'No degree required',
  high_school: 'High school',
  associate_degree: 'Associate degree',
  bachelor: "Bachelor's degree",
  master: "Master's degree",
  phd: 'PhD / Doctorate',
};

export const POSTED_BY_LABELS: Record<PostedBy, string> = {
  employer: 'Direct employer',
  agency: 'Recruitment agency',
  unknown: 'Unknown poster',
};

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
  interested: 'Interested',
  saved: 'Saved',
  applied: 'Applied',
  interviewing: 'Interviewing',
  rejected: 'Rejected',
  offer: 'Offer received',
  not_interested: 'Not interested',
};

/** Tailwind classes per status (badge style). */
export const STATUS_STYLES: Record<ApplicationStatus, string> = {
  interested: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  saved: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  applied: 'bg-applied-soft text-applied',
  interviewing: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300',
  rejected: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
  offer: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  not_interested: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
};

export const SORT_LABELS: Record<SortOption, string> = {
  relevance: 'Most relevant',
  newest: 'Newest first',
  oldest: 'Oldest first',
  salary_desc: 'Highest salary',
  salary_asc: 'Lowest salary',
  discovered: 'Recently discovered',
};

export const PERIOD_LABELS: Record<SalaryPeriod, string> = {
  year: 'per year',
  month: 'per month',
  week: 'per week',
  day: 'per day',
  hour: 'per hour',
};

const PERIOD_SHORT: Record<SalaryPeriod, string> = { year: '/yr', month: '/mo', week: '/wk', day: '/day', hour: '/hr' };

export function datePostedLabel(d: DatePosted): string {
  if (d === 'any') return 'Any time';
  if (d === 'older_than_14') return 'Older than 14 days';
  if (d === 1) return 'Past 24 hours';
  return `Past ${d} days`;
}

/** "2h ago", "3d ago", "Dec 3" — null → "Date unknown". */
export function formatRelative(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return 'Date unknown';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return 'Date unknown';
  const diff = now.getTime() - t;
  const min = Math.round(diff / 60000);
  if (diff < 0) return 'Just now';
  if (min < 60) return min <= 1 ? 'Just now' : `${min}m ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Parse ISO strings; date-only values (YYYY-MM-DD) are treated as local calendar dates, not UTC midnight. */
function parseIsoLocal(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const d = parseIsoLocal(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function compactMoney(n: number, currency: string | null): string {
  const cur = currency ?? '';
  try {
    if (cur) {
      return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: cur,
        notation: n >= 10000 ? 'compact' : 'standard',
        maximumFractionDigits: n >= 10000 ? 1 : n < 100 ? 2 : 0,
      }).format(n);
    }
  } catch {
    /* unknown currency code */
  }
  const num = new Intl.NumberFormat(undefined, { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n);
  return cur ? `${cur} ${num}` : num;
}

/** Formats the ORIGINAL advertised salary, e.g. "$120K–$150K/yr". null when no figures. */
export function formatSalary(s: Salary | null | undefined): string | null {
  if (!s) return null;
  if (s.min == null && s.max == null) return s.raw ?? null;
  const period = s.period ? PERIOD_SHORT[s.period] : '';
  if (s.min != null && s.max != null && s.min !== s.max) {
    return `${compactMoney(s.min, s.currency)}–${compactMoney(s.max, s.currency)}${period}`;
  }
  const v = (s.min ?? s.max)!;
  const prefix = s.min != null && s.max == null ? 'From ' : s.max != null && s.min == null ? 'Up to ' : '';
  return `${prefix}${compactMoney(v, s.currency)}${period}`;
}

export function hostname(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

/** Deterministic pastel hue for logo placeholders. */
export function hueFor(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 360;
  return h;
}
