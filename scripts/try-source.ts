/**
 * Live-test a source adapter end-to-end (adapter → normalize → prefilter), exactly like the API route.
 *   npx tsx scripts/try-source.ts <sourceId> "<title1>|<title2>" [countryCode] [maxAgeDays]
 * Example: npx tsx scripts/try-source.ts remotive "product manager|business analyst"
 */
import { runSourceSearch, DEFAULT_PARAMS } from '@/lib/server/run-source';
import type { LocationSelection } from '@/lib/types';

async function main() {
  const [sourceId, titlesArg = '', country, days] = process.argv.slice(2);
  if (!sourceId) {
    console.error('usage: tsx scripts/try-source.ts <sourceId> "<title|title>" [countryCode] [maxAgeDays]');
    process.exit(1);
  }
  const locations: LocationSelection[] = country
    ? [{ id: `country:${country.toUpperCase()}`, kind: 'country', label: country.toUpperCase(), name: country.toUpperCase(), countryCode: country.toUpperCase(), countryName: null, stateCode: null, stateName: null, county: null, city: null, postalCode: null, regionId: null, countryCodes: [country.toUpperCase()], lat: null, lon: null }]
    : [];
  const res = await runSourceSearch(sourceId, {
    ...DEFAULT_PARAMS,
    titles: titlesArg ? titlesArg.split('|').map((s) => s.trim()).filter(Boolean) : [],
    locations,
    maxAgeDays: days ? Number(days) : 30,
  });
  console.log(JSON.stringify({ status: res.status, count: res.jobs.length, total: res.total, hasMore: res.hasMore, durationMs: res.durationMs, requests: res.requests, error: res.error, warnings: res.warnings }, null, 2));
  for (const j of res.jobs.slice(0, 5)) {
    console.log('---');
    console.log(JSON.stringify({ id: j.id, title: j.title, company: j.company, locationText: j.locationText, locations: j.locations, remoteType: j.remoteType, remoteScope: j.remoteScope, postedAt: j.postedAt, salary: j.salary, employmentTypes: j.employmentTypes, experienceLevel: j.experienceLevel, visa: j.visa, url: j.url, applyUrl: j.applyUrl, descLen: j.descriptionText.length, truncated: j.descriptionTruncated }, null, 2));
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
