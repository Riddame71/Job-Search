import { describe, expect, it } from 'vitest';
import type { RemoteScope } from '@/lib/types';
import { applyHref, needsFullDescription, parseCalendarDate, remoteScopeLabel, safeHttpUrl, workplaceLabel, yearsLabel } from './labels';

const scope = (s: Partial<RemoteScope>): RemoteScope => ({ type: 'unknown', countries: [], regions: [], raw: null, ...s });

describe('workplaceLabel', () => {
  it('describes remote eligibility honestly', () => {
    expect(workplaceLabel({ remoteType: 'remote', remoteScope: scope({ type: 'countries', countries: ['US'] }) })).toBe('Remote — United States only');
    expect(workplaceLabel({ remoteType: 'remote', remoteScope: scope({ type: 'countries', countries: ['US', 'CA'] }) })).toBe(
      'Remote — United States or Canada only',
    );
    expect(workplaceLabel({ remoteType: 'remote', remoteScope: scope({ type: 'worldwide' }) })).toBe('Remote — worldwide');
    expect(workplaceLabel({ remoteType: 'remote', remoteScope: scope({ type: 'regions', regions: ['emea'] }) })).toBe('Remote — EMEA only');
    expect(workplaceLabel({ remoteType: 'remote', remoteScope: scope({}) })).toBe('Remote');
    expect(workplaceLabel({ remoteType: 'hybrid', remoteScope: scope({}) })).toBe('Hybrid');
    expect(workplaceLabel({ remoteType: 'onsite', remoteScope: scope({}) })).toBe('On-site');
    expect(workplaceLabel({ remoteType: 'unknown', remoteScope: scope({}) })).toBeNull();
  });

  it('returns null scope text when nothing is known', () => {
    expect(remoteScopeLabel(scope({ type: 'countries', countries: [] }))).toBeNull();
  });
});

describe('yearsLabel', () => {
  it('formats ranges and open bounds', () => {
    expect(yearsLabel(3, 5)).toBe('3–5 years');
    expect(yearsLabel(5, null)).toBe('5+ years');
    expect(yearsLabel(1, null)).toBe('1+ year');
    expect(yearsLabel(null, 2)).toBe('Up to 2 years');
    expect(yearsLabel(4, 4)).toBe('4+ years');
    expect(yearsLabel(null, null)).toBeNull();
  });
});

describe('urls', () => {
  it('only allows http(s) links', () => {
    expect(safeHttpUrl('https://a.example/x')).toBe('https://a.example/x');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('mailto:jobs@a.example')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
  });

  it('prefers the application URL and falls back to the posting', () => {
    expect(applyHref({ applyUrl: 'https://a.example/apply', url: 'https://a.example/job' })).toBe('https://a.example/apply');
    expect(applyHref({ applyUrl: null, url: 'https://a.example/job' })).toBe('https://a.example/job');
    expect(applyHref({ applyUrl: 'mailto:jobs@a.example', url: 'https://a.example/job' })).toBe('https://a.example/job');
  });
});

describe('needsFullDescription', () => {
  it('detects missing or truncated descriptions', () => {
    expect(needsFullDescription({ descriptionHtml: null, descriptionText: '', descriptionTruncated: false })).toBe(true);
    expect(needsFullDescription({ descriptionHtml: null, descriptionText: 'Snippet', descriptionTruncated: true })).toBe(true);
    expect(needsFullDescription({ descriptionHtml: '<p>Full</p>', descriptionText: 'Full', descriptionTruncated: false })).toBe(false);
  });
});

describe('parseCalendarDate', () => {
  it('treats date-only strings as local calendar dates', () => {
    const d = parseCalendarDate('2027-01-15');
    expect(d?.getFullYear()).toBe(2027);
    expect(d?.getMonth()).toBe(0);
    expect(d?.getDate()).toBe(15);
    expect(parseCalendarDate('garbage')).toBeNull();
  });
});
