import { describe, expect, it } from 'vitest';
import { parseLocations } from './parse';
import { classifyRemote, scopeFromDescription, scopeFromText, type RemoteInput } from './remote';

/** Build a RemoteInput the way the normalizer does (parse locations first). */
function input(locs: string[], extra: Partial<RemoteInput> = {}): RemoteInput {
  return { title: 'Product Manager', locations: parseLocations(locs), locationTexts: locs, descriptionText: '', ...extra };
}
const classify = (locs: string[], extra: Partial<RemoteInput> = {}) => classifyRemote(input(locs, extra));

describe('classifyRemote — scope from location strings', () => {
  const cases: [string, string, string[], string[]][] = [
    // [location, scope type, countries, regions]
    ['Remote - US', 'countries', ['US'], []],
    ['Remote, Canada', 'countries', ['CA'], []],
    ['Remote (UK)', 'countries', ['GB'], []],
    ['USA Only (Remote)', 'countries', ['US'], []],
    ['Anywhere in Europe', 'regions', [], ['europe']],
    ['Remote (EMEA)', 'regions', [], ['emea']],
    ['Remote - LATAM', 'regions', [], ['latam']],
    ['Remote - APAC', 'regions', [], ['apac']],
    ['Remote - EU', 'regions', [], ['eu']],
    ['Worldwide', 'worldwide', [], []],
    ['Anywhere', 'worldwide', [], []],
    ['Remote (Global)', 'worldwide', [], []],
    ['Work from anywhere', 'worldwide', [], []],
  ];
  for (const [loc, type, countries, regions] of cases) {
    it(`${loc} → ${type}`, () => {
      const r = classify([loc]);
      expect(r.remoteType).toBe('remote');
      expect(r.remoteScope.type).toBe(type);
      expect(r.remoteScope.countries).toEqual(countries);
      expect(r.remoteScope.regions).toEqual(regions);
    });
  }
  it('a remote job in the US is never worldwide', () => {
    expect(classify(['Remote - United States']).remoteScope).toMatchObject({ type: 'countries', countries: ['US'] });
    expect(classify(['Remote, USA'], { remoteScopeText: 'Worldwide' }).remoteScope.type).toBe('countries');
  });
  it('multiple remote countries are combined', () => {
    expect(classify(['Remote - US; Remote - Canada']).remoteScope.countries).toEqual(['US', 'CA']);
    expect(classify(['Remote - US, Canada']).remoteScope.countries).toEqual(['US', 'CA']);
  });
  it('time-zone requirements are not country restrictions', () => {
    expect(classify(['Remote (US time zones)']).remoteScope.type).toBe('unknown');
  });
  it('keeps the phrase that established the scope', () => {
    expect(classify(['Remote - US']).remoteScope.raw).toBe('Remote - US');
  });
});

describe('classifyRemote — workplace type', () => {
  it('structured flag wins', () => {
    expect(classify(['Remote - US'], { remote: 'hybrid' }).remoteType).toBe('hybrid');
    expect(classify(['Berlin'], { remote: 'onsite' })).toMatchObject({ remoteType: 'onsite', evidence: 'structured' });
  });
  it('hybrid and on-site location strings', () => {
    expect(classify(['Hybrid - New York, NY']).remoteType).toBe('hybrid');
    expect(classify(['Berlin (Hybrid)']).remoteType).toBe('hybrid');
    expect(classify(['On-site - Austin, TX']).remoteType).toBe('onsite');
    expect(classify(['Remote/Hybrid - London']).remoteType).toBe('hybrid');
  });
  it('a plain city is unknown, not on-site', () => {
    expect(classify(['Berlin, Germany']).remoteType).toBe('unknown');
  });
  it('one remote option among physical locations makes the job remote', () => {
    const r = classify(['New York, NY', 'Remote']);
    expect(r.remoteType).toBe('remote');
    expect(r.remoteScope).toMatchObject({ type: 'countries', countries: ['US'] });
  });
  it('title markers, but not "Remote Sensing"', () => {
    expect(classify(['Berlin'], { title: 'Senior Product Manager (Remote)' }).remoteType).toBe('remote');
    expect(classify(['Denver, CO'], { title: 'Remote Sensing Scientist' }).remoteType).toBe('unknown');
    expect(classify([], { title: 'Hybrid Cloud Engineer' }).remoteType).toBe('unknown');
    expect(classify([], { title: 'Account Executive (Hybrid)' }).remoteType).toBe('hybrid');
  });
  it('title scope: "Engineer (Remote - Europe)"', () => {
    expect(classify([], { title: 'Engineer (Remote - Europe)' }).remoteScope).toMatchObject({ type: 'regions', regions: ['europe'] });
  });
  it('remote-only sources and tags', () => {
    expect(classify([], { remoteOnlySource: true }).remoteType).toBe('remote');
    expect(classify([], { tags: ['Remote'] }).remoteType).toBe('remote');
    expect(classify(['Hybrid - Paris'], { remoteOnlySource: true }).remoteType).toBe('hybrid');
  });
  it('strong description phrases only', () => {
    expect(classify([], { descriptionText: 'We have a remote-friendly culture and offices in Berlin.' }).remoteType).toBe('unknown');
    expect(classify([], { descriptionText: 'This is a fully remote role on our platform team.' }).remoteType).toBe('remote');
    expect(classify([], { descriptionText: 'You will work 3 days per week in our office in Munich.' }).remoteType).toBe('hybrid');
    expect(classify([], { descriptionText: 'This is an on-site position at our plant.' }).remoteType).toBe('onsite');
    expect(classify([], { descriptionText: 'Please note: this is not a remote role.' }).remoteType).toBe('onsite');
    expect(classify([], { descriptionText: 'We are not a fully remote company.' }).remoteType).toBe('unknown');
  });
  it('a remote job located at a physical place is scoped to that country', () => {
    const r = classify(['San Francisco, CA'], { remote: 'remote' });
    expect(r.remoteScope).toMatchObject({ type: 'countries', countries: ['US'] });
  });
  it('non-remote jobs have no remote scope', () => {
    expect(classify(['Hybrid - Berlin']).remoteScope.type).toBe('unknown');
  });
});

describe('classifyRemote — structured scope text and descriptions', () => {
  it('scope text: "USA only", "Americas, EMEA", "UK / Europe", "Worldwide"', () => {
    expect(scopeFromText('USA only').countries).toEqual(['US']);
    expect(scopeFromText('Americas, EMEA').regions).toEqual(['americas', 'emea']);
    const ukEu = scopeFromText('UK / Europe');
    expect(ukEu.countries).toEqual(['GB']);
    expect(ukEu.regions).toEqual(['europe']);
    expect(scopeFromText('Worldwide').worldwide).toBe(true);
    expect(scopeFromText('Worldwide (except US)')).toMatchObject({ worldwide: true, countries: [] });
  });
  it('scope text applies when locations carry none', () => {
    expect(classify(['Remote'], { remoteScopeText: 'Europe only' }).remoteScope).toMatchObject({ type: 'regions', regions: ['europe'] });
    expect(classify(['Remote'], { remoteScopeText: 'Worldwide' }).remoteScope.type).toBe('worldwide');
  });
  it('description restrictions', () => {
    expect(scopeFromDescription('Candidates must be based in the United States.').countries).toEqual(['US']);
    expect(scopeFromDescription('This role is open to candidates located in the EU.').regions).toEqual(['eu']);
    expect(scopeFromDescription('You must be authorized to work in the UK.').countries).toEqual(['GB']);
    expect(scopeFromDescription('We can only hire in the following countries: Germany, Poland and Spain.').countries).toEqual(['DE', 'PL', 'ES']);
    expect(scopeFromDescription('US residents only.').countries).toEqual(['US']);
    expect(scopeFromDescription('This is a remote position within Canada, reporting to our CTO.').countries).toEqual(['CA']);
  });
  it('description worldwide phrases', () => {
    expect(scopeFromDescription('Fully remote, work from anywhere in the world.').worldwide).toBe(true);
    expect(scopeFromDescription('We hire globally, regardless of your location.').worldwide).toBe(true);
    expect(scopeFromDescription('Work from anywhere in Europe.')).toMatchObject({ worldwide: false, regions: ['europe'] });
  });
  it('the pronoun "us" is not the United States', () => {
    expect(scopeFromDescription('You must be located in a place that works for us.').countries).toEqual([]);
    expect(scopeFromDescription('Join us anywhere in the world!').worldwide).toBe(true);
  });
  it('description restriction beats a default "Worldwide" location', () => {
    const r = classify(['Worldwide'], { descriptionText: 'Applicants must reside in the US or Canada.' });
    expect(r.remoteScope).toMatchObject({ type: 'countries', countries: ['US', 'CA'] });
  });
  it('a remote job with no evidence keeps an unknown scope (never assumed worldwide)', () => {
    expect(classify(['Remote']).remoteScope.type).toBe('unknown');
  });
});
