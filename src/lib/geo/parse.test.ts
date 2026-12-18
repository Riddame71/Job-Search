import { describe, expect, it } from 'vitest';
import type { JobLocation } from '@/lib/types';
import { parseLocations, splitLocationText } from './parse';

/** Compact view of the first parsed location. */
function one(text: string, countryCode?: string) {
  const [l] = parseLocations([text], { countryCode });
  return l;
}
function brief(l: JobLocation) {
  return { city: l.city, state: l.stateCode ?? l.state, cc: l.countryCode, postal: l.postalCode, remote: l.isRemote };
}

describe('parseLocations — common formats', () => {
  const cases: [string, Partial<ReturnType<typeof brief>>][] = [
    ['San Francisco, CA', { city: 'San Francisco', state: 'CA', cc: 'US', remote: false }],
    ['San Francisco, California, United States', { city: 'San Francisco', state: 'CA', cc: 'US' }],
    ['London, England, United Kingdom', { city: 'London', state: 'ENG', cc: 'GB' }],
    ['Berlin, DE', { city: 'Berlin', cc: 'DE' }],
    ['US-CA-San Jose', { city: 'San Jose', state: 'CA', cc: 'US' }],
    ['Toronto, ON', { city: 'Toronto', state: 'ON', cc: 'CA' }],
    ['Bengaluru, Karnataka, India', { city: 'Bengaluru', state: 'KA', cc: 'IN' }],
    ['Dubai - United Arab Emirates', { city: 'Dubai', state: 'DU', cc: 'AE' }],
    ['10115 Berlin', { city: 'Berlin', cc: 'DE', postal: '10115' }],
    ['SW1A 1AA London', { city: 'London', cc: 'GB', postal: 'SW1A 1AA' }],
    ['NYC', { city: 'New York City', state: 'NY', cc: 'US' }],
    ['Hybrid - New York, NY', { city: 'New York City', state: 'NY', cc: 'US', remote: false }],
    ['Austin, Texas, US', { city: 'Austin', state: 'TX', cc: 'US' }],
    ['Mountain View, CA 94043', { city: 'Mountain View', state: 'CA', cc: 'US', postal: '94043' }],
    ['1600 Amphitheatre Parkway, Mountain View, CA 94043, USA', { city: 'Mountain View', cc: 'US', postal: '94043' }],
    ['Sydney NSW 2000', { city: 'Sydney', state: 'NSW', cc: 'AU', postal: '2000' }],
    ['M5V 3L9 Toronto', { city: 'Toronto', state: 'ON', cc: 'CA', postal: 'M5V 3L9' }],
    ['1012 AB Amsterdam', { city: 'Amsterdam', cc: 'NL', postal: '1012 AB' }],
    ['Amsterdam, North Holland, Netherlands', { city: 'Amsterdam', state: 'NH', cc: 'NL' }],
    ['São Paulo, SP, Brazil', { city: 'São Paulo', state: 'SP', cc: 'BR' }],
    ['Lahore, Punjab, Pakistan', { city: 'Lahore', state: 'PB', cc: 'PK' }],
    ['Riyadh, Saudi Arabia', { city: 'Riyadh', cc: 'SA' }],
    ['Singapore', { city: 'Singapore', cc: 'SG' }],
    ['Tokyo, Japan', { city: 'Tokyo', cc: 'JP' }],
    ['Germany, Berlin', { city: 'Berlin', cc: 'DE' }],
    ['Washington, DC', { city: 'Washington', state: 'DC', cc: 'US' }],
    ['On-site - Austin, TX', { city: 'Austin', state: 'TX', cc: 'US', remote: false }],
    ['Berlin (Hybrid)', { city: 'Berlin', cc: 'DE', remote: false }],
  ];
  for (const [input, expected] of cases) {
    it(input, () => expect(brief(one(input))).toMatchObject(expected));
  }
});

describe('parseLocations — native names, aliases and abbreviations', () => {
  const cases: [string, string, string][] = [
    ['München', 'Munich', 'DE'],
    ['München, Bayern, Deutschland', 'Munich', 'DE'],
    ['Köln', 'Köln', 'DE'],
    ['Cologne, Germany', 'Köln', 'DE'],
    ['Zürich', 'Zürich', 'CH'],
    ['Zurich, Switzerland', 'Zürich', 'CH'],
    ['Bangalore', 'Bengaluru', 'IN'],
    ['Bombay', 'Mumbai', 'IN'],
    ['Gurgaon, Haryana', 'Gurugram', 'IN'],
    ['Den Haag', 'The Hague', 'NL'],
    ['Wien', 'Vienna', 'AT'],
    ['Warszawa', 'Warsaw', 'PL'],
    ['Milano, Lombardia', 'Milan', 'IT'],
    ['Lisboa', 'Lisbon', 'PT'],
    ['CDMX', 'Mexico City', 'MX'],
    ['Saigon', 'Ho Chi Minh City', 'VN'],
    ['St. Louis, MO', 'St. Louis', 'US'],
    ['Ft. Lauderdale, FL', 'Fort Lauderdale', 'US'],
  ];
  for (const [input, city, cc] of cases) {
    it(`${input} → ${city}`, () => {
      const l = one(input);
      expect(l.city).toBe(city);
      expect(l.countryCode).toBe(cc);
    });
  }
});

describe('parseLocations — ambiguity is resolved by context', () => {
  it('Paris alone → France; Paris, TX → Texas', () => {
    expect(brief(one('Paris'))).toMatchObject({ city: 'Paris', cc: 'FR' });
    expect(brief(one('Paris, TX'))).toMatchObject({ city: 'Paris', state: 'TX', cc: 'US' });
  });
  it('London → GB; London, ON → Canada', () => {
    expect(one('London').countryCode).toBe('GB');
    expect(brief(one('London, ON'))).toMatchObject({ city: 'London', state: 'ON', cc: 'CA' });
  });
  it('bare codes: Berlin, DE → Germany but Wilmington, DE → Delaware', () => {
    expect(one('Berlin, DE').countryCode).toBe('DE');
    expect(brief(one('Wilmington, DE'))).toMatchObject({ city: 'Wilmington', state: 'DE', cc: 'US' });
  });
  it('Toronto, CA → Canada but San Diego, CA → California', () => {
    expect(one('Toronto, CA').countryCode).toBe('CA');
    expect(brief(one('San Diego, CA'))).toMatchObject({ state: 'CA', cc: 'US' });
  });
  it('Cambridge, MA → Massachusetts; Cambridge alone → GB (largest)', () => {
    expect(brief(one('Cambridge, MA'))).toMatchObject({ state: 'MA', cc: 'US' });
    expect(one('Cambridge').countryCode).toBe('GB');
  });
  it('country hint wins for ambiguous names', () => {
    expect(brief(one('Cambridge', 'US'))).toMatchObject({ city: 'Cambridge', cc: 'US' });
    expect(brief(one('Birmingham', 'US'))).toMatchObject({ state: 'AL', cc: 'US' });
  });
  it('Perth, WA → Western Australia (not Washington)', () => {
    expect(brief(one('Perth, WA'))).toMatchObject({ city: 'Perth', state: 'WA', cc: 'AU' });
  });
  it('"Atlanta, Georgia" → US state, "Georgia" alone → the country', () => {
    expect(brief(one('Atlanta, Georgia'))).toMatchObject({ city: 'Atlanta', state: 'GA', cc: 'US' });
    expect(one('Georgia').countryCode).toBe('GE');
  });
  it('LinkedIn-style "<state>, United States" means the state', () => {
    expect(brief(one('Washington, United States'))).toMatchObject({ city: null, state: 'WA', cc: 'US' });
    expect(brief(one('New York, United States'))).toMatchObject({ city: null, state: 'NY', cc: 'US' });
    expect(brief(one('Quebec, Canada'))).toMatchObject({ city: null, state: 'QC', cc: 'CA' });
  });
  it('city-states keep the city: Berlin, Germany / Dubai', () => {
    expect(brief(one('Berlin, Germany'))).toMatchObject({ city: 'Berlin', cc: 'DE' });
    expect(brief(one('Dubai'))).toMatchObject({ city: 'Dubai', cc: 'AE' });
  });
  it('unknown small town keeps the published name with the known state', () => {
    expect(brief(one('Malvern, PA'))).toMatchObject({ city: 'Malvern', state: 'PA', cc: 'US' });
  });
  it('region names are never read as towns (Apac, Uganda)', () => {
    expect(brief(one('APAC'))).toMatchObject({ city: null, cc: null });
    expect(brief(one('EMEA'))).toMatchObject({ city: null, cc: null });
  });
});

describe('parseLocations — remote markers', () => {
  it('Remote - US → remote entry in the US', () => {
    expect(brief(one('Remote - US'))).toMatchObject({ city: null, cc: 'US', remote: true });
  });
  it('Remote (EMEA) → remote, no country', () => {
    expect(brief(one('Remote (EMEA)'))).toMatchObject({ cc: null, remote: true });
  });
  it('Remote, Canada / Remote (UK) / Remote in Germany / Germany (Remote) / Remote/US', () => {
    expect(one('Remote, Canada').countryCode).toBe('CA');
    expect(one('Remote (UK)').countryCode).toBe('GB');
    expect(one('Remote in Germany').countryCode).toBe('DE');
    expect(one('Germany (Remote)').countryCode).toBe('DE');
    expect(brief(one('Remote/US'))).toMatchObject({ cc: 'US', remote: true });
  });
  it('Worldwide / Anywhere → remote without a country, even on a per-country source', () => {
    expect(brief(one('Worldwide', 'US'))).toMatchObject({ cc: null, remote: true });
    expect(brief(one('Anywhere'))).toMatchObject({ cc: null, remote: true });
  });
  it('time-zone qualifiers are not places', () => {
    expect(brief(one('Remote - US time zones'))).toMatchObject({ cc: null, remote: true });
  });
  it('home based - UK', () => {
    expect(brief(one('Home based - UK'))).toMatchObject({ cc: 'GB', remote: true });
  });
});

describe('parseLocations — multiple locations', () => {
  it('splits on ; | " / " and " or "', () => {
    expect(splitLocationText('Berlin; Munich | Hamburg')).toEqual(['Berlin', 'Munich', 'Hamburg']);
    expect(splitLocationText('London / Paris')).toEqual(['London', 'Paris']);
    expect(splitLocationText('New York, NY or Remote')).toEqual(['New York, NY', 'Remote']);
    expect(splitLocationText('Remote/US')).toEqual(['Remote/US']);
  });
  it('comma lists of peers become several locations', () => {
    const locs = parseLocations(['London, Paris, Berlin']);
    expect(locs.map((l) => l.countryCode)).toEqual(['GB', 'FR', 'DE']);
    expect(parseLocations(['US, Canada']).map((l) => l.countryCode)).toEqual(['US', 'CA']);
  });
  it('"Paris, France, London, UK" keeps two cities', () => {
    const locs = parseLocations(['Paris, France, London, UK']);
    expect(locs.map((l) => `${l.city}/${l.countryCode}`)).toEqual(['Paris/FR', 'London/GB']);
  });
  it('several source strings + de-duplication', () => {
    const locs = parseLocations(['Berlin, Germany', 'Berlin, DE', 'Remote - US']);
    expect(locs).toHaveLength(2);
  });
  it('Multiple locations → nothing invented', () => {
    expect(brief(one('Multiple locations'))).toEqual({ city: null, state: null, cc: null, postal: null, remote: false });
  });
});

describe('parseLocations — counties, metros, hints', () => {
  it('fills the county from the dataset', () => {
    expect(one('San Jose, CA').county).toBe('Santa Clara County');
    expect(one('London').county).toBe('Greater London');
  });
  it('Orange County, CA → county', () => {
    expect(one('Orange County, CA')).toMatchObject({ county: 'Orange County', stateCode: 'CA', countryCode: 'US', city: null });
  });
  it('metro areas: Greater Boston Area, Bay Area, Dallas-Fort Worth Metroplex', () => {
    expect(brief(one('Greater Boston Area'))).toMatchObject({ city: 'Boston', state: 'MA', cc: 'US' });
    expect(brief(one('Bay Area'))).toMatchObject({ city: null, state: 'CA', cc: 'US' });
    expect(brief(one('Dallas-Fort Worth Metroplex'))).toMatchObject({ city: 'Dallas', state: 'TX' });
  });
  it('builds a location from structured hints when no text exists', () => {
    const [l] = parseLocations([], { countryCode: 'DE', city: 'Hamburg' });
    expect(brief(l)).toMatchObject({ city: 'Hamburg', cc: 'DE' });
    expect(parseLocations([], {})).toEqual([]);
  });
  it('per-country hint applies to placeless "Remote"', () => {
    expect(brief(one('Remote', 'GB'))).toMatchObject({ cc: 'GB', remote: true });
  });
  it('never invents a postal code from street numbers', () => {
    expect(one('Floor 5, 221B Baker Street, London').postalCode).toBeNull();
  });
  it('returns copies (callers may mutate)', () => {
    const a = one('Berlin');
    a.city = 'X';
    expect(one('Berlin').city).toBe('Berlin');
  });
});

describe('parseLocations — performance', () => {
  it('parses 10k location strings quickly (index built once)', () => {
    parseLocations(['warm-up, CA']);
    const cities = ['San Francisco', 'Austin', 'Berlin', 'London', 'Toronto', 'Paris', 'Munich', 'Bangalore', 'Dubai', 'Sydney'];
    const suffix = ['', ', CA', ', TX', ', Germany', ', United Kingdom', ', ON', ' (Remote)', ' - Hybrid', ', India', ', NSW'];
    const inputs: string[] = [];
    for (let i = 0; i < 10_000; i++) inputs.push(`${cities[i % 10]}${suffix[(i * 7) % 10]} ${i}`);
    const t0 = performance.now();
    for (const s of inputs) parseLocations([s]);
    const ms = performance.now() - t0;
    // Unique strings (no memo hits). Target ≈0.05 ms/string; generous bound for CI noise.
    expect(ms / inputs.length).toBeLessThan(0.25);
    console.log(`parseLocations: ${(ms / inputs.length).toFixed(4)} ms/string over ${inputs.length} unique strings`);
  });
});
