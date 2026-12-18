import { describe, expect, it } from 'vitest';
import { mapUsaJobsItem, usaLocationNames, usajobs, type UsaItem } from './usajobs';
import { city, country, fakeContext, params, state } from './testing';

/** Shape per https://developer.usajobs.gov/api-reference/get-api-search */
const ITEM: UsaItem = {
  MatchedObjectId: '812345600',
  MatchedObjectDescriptor: {
    PositionID: 'VA-26-12345',
    PositionTitle: 'Supervisory IT Program Manager',
    PositionURI: 'https://www.usajobs.gov:443/job/812345600',
    ApplyURI: ['https://www.usajobs.gov:443/job/812345600/apply'],
    PositionLocationDisplay: 'Washington, District of Columbia',
    PositionLocation: [
      { LocationName: 'Washington, District of Columbia', CountryCode: 'United States', CountrySubDivisionCode: 'District of Columbia', CityName: 'Washington, District of Columbia', Longitude: -77.03, Latitude: 38.89 },
    ],
    OrganizationName: 'Veterans Affairs, Office of Information and Technology',
    DepartmentName: 'Department of Veterans Affairs',
    JobCategory: [{ Name: 'Information Technology Management', Code: '2210' }],
    JobGrade: [{ Code: 'GS' }],
    PositionSchedule: [{ Name: 'Full-time', Code: '1' }],
    PositionOfferingType: [{ Name: 'Permanent', Code: '15317' }],
    QualificationSummary: 'You must have one year of specialized experience...',
    PositionRemuneration: [{ MinimumRange: '163964.0', MaximumRange: '191900.0', RateIntervalCode: 'PA', Description: 'Per Year' }],
    PositionStartDate: '2026-12-15T00:00:00.0000',
    PositionEndDate: '2027-01-05T23:59:59.9970',
    PublicationStartDate: '2026-12-15T00:00:00.0000',
    ApplicationCloseDate: '2027-01-05T23:59:59.9970',
    UserArea: {
      Details: {
        JobSummary: 'This position is located in the Office of Information and Technology.',
        WhoMayApply: { Name: 'Current federal employees', Code: '' },
        LowGrade: '15',
        HighGrade: '15',
        MajorDuties: ['Leads IT program planning.', 'Supervises staff.'],
        Education: 'There is no educational substitute.',
        Requirements: 'U.S. Citizenship required.',
        SecurityClearance: 'Top Secret',
        DrugTestRequired: 'False',
        TeleworkEligible: true,
        RemoteIndicator: false,
        HiringPath: ['fed-competitive'],
        TotalOpenings: '1',
      },
      IsRadialSearch: false,
    },
  },
};

describe('usajobs', () => {
  it('maps remuneration, dates, telework and clearance', () => {
    const j = mapUsaJobsItem(ITEM)!;
    expect(j.externalId).toBe('812345600');
    expect(j.title).toBe('Supervisory IT Program Manager');
    expect(j.company).toBe('Veterans Affairs, Office of Information and Technology');
    expect(j.department).toBe('Department of Veterans Affairs');
    expect(j.url).toBe('https://www.usajobs.gov:443/job/812345600');
    expect(j.applyUrl).toBe('https://www.usajobs.gov:443/job/812345600/apply');
    expect(j.salary).toEqual({ min: 163964, max: 191900, currency: 'USD', period: 'year', raw: 'Per Year' });
    expect(j.postedAt).toBe('2026-12-15');
    expect(j.applicationDeadline).toBe('2027-01-05');
    expect(j.remote).toBe('hybrid');
    expect(j.countryCode).toBe('US');
    expect(j.employmentTypes).toEqual(['Full-time', 'Permanent']);
    expect(j.metadata?.securityClearance).toBe('Top Secret');
    expect(j.descriptionHtml).toContain('<li>Leads IT program planning.</li>');
    expect(j.descriptionHtml).toContain('Security clearance: Top Secret');
    expect(j.postedBy).toBe('employer');
  });

  it('marks RemoteIndicator jobs as remote', () => {
    const remote = structuredClone(ITEM);
    remote.MatchedObjectDescriptor!.UserArea!.Details!.RemoteIndicator = true;
    expect(mapUsaJobsItem(remote)!.remote).toBe('remote');
  });

  it('sends the documented headers and parameters', async () => {
    const { ctx, calls } = fakeContext(() => ({ SearchResult: { SearchResultCount: 1, SearchResultCountAll: 1, SearchResultItems: [ITEM] } }), {
      USAJOBS_API_KEY: 'key',
      USAJOBS_EMAIL: 'me@example.com',
    });
    const res = await usajobs.search(params({ locations: [city('Austin', 'US', 'United States', 'TX', 'Texas'), state('Virginia', 'US', 'United States', 'VA')], maxAgeDays: 7, workplace: ['remote'] }), ctx);
    const u = new URL(calls[0].url);
    expect(u.host).toBe('data.usajobs.gov');
    expect(u.searchParams.get('Keyword')).toBe('product manager');
    expect(u.searchParams.get('LocationName')).toBe('Austin, TX;Virginia');
    expect(u.searchParams.get('DatePosted')).toBe('7');
    expect(u.searchParams.get('RemoteIndicator')).toBe('True');
    expect(calls[0].opts?.headers).toMatchObject({ 'user-agent': 'me@example.com', 'authorization-key': 'key' });
    expect(res.jobs).toHaveLength(1);
    expect(res.total).toBe(1);
  });

  it('is US-only and needs both env vars', () => {
    expect(usajobs.supports!(params({ locations: [country('DE', 'Germany')] })).ok).toBe(false);
    expect(usajobs.isConfigured!({ USAJOBS_API_KEY: 'k' })).toBe(false);
    expect(usaLocationNames({ locations: [country('US', 'United States')] })).toBeNull();
  });
});
