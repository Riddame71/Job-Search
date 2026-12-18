/**
 * Regenerate the source tables in README.md from the source registry.
 *   npx tsx scripts/sources-table.ts          # rewrite README.md between the SOURCES_TABLE markers
 *   npx tsx scripts/sources-table.ts --print  # print the Markdown only
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { ADAPTERS } from '@/lib/sources/registry';
import { UNAVAILABLE_SOURCES } from '@/lib/sources/unavailable';
import type { SourceDefinition } from '@/lib/sources/types';

const START = '<!-- SOURCES_TABLE -->';
const END = '<!-- /SOURCES_TABLE -->';

const METHOD: Record<SourceDefinition['method'], string> = {
  official_api: 'Official API',
  public_ats: 'Public ATS API',
  rss: 'RSS',
  feed: 'Public feed',
  html: 'Public page',
  third_party_api: 'Third-party API',
};

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

function coverage(d: SourceDefinition): string {
  if (d.countries === 'global') return d.remoteOnly ? 'Global (remote only)' : 'Global';
  const list = d.countries.length > 6 ? `${d.countries.slice(0, 6).join(', ')} +${d.countries.length - 6}` : d.countries.join(', ');
  return d.remoteOnly ? `${list} (remote only)` : list;
}

function tested(d: SourceDefinition): string {
  if (!d.tested) return 'Not live-tested (needs a key)';
  return d.tested.ok ? `Live-tested ${d.tested.date}` : `Failed ${d.tested.date}`;
}

function build(): string {
  const keyless = ADAPTERS.filter((a) => !a.def.requiresConfig);
  const keyed = ADAPTERS.filter((a) => a.def.requiresConfig);
  const lines: string[] = [START, ''];

  lines.push(`### Work without configuration (${keyless.length})`, '');
  lines.push('| Source | Method | Coverage | Status |', '| --- | --- | --- | --- |');
  for (const { def: d, companyCount } of keyless) {
    const name = companyCount ? `${d.name} (${companyCount} company boards)` : d.name;
    lines.push(`| [${cell(name)}](${d.homepage}) | ${METHOD[d.method]} | ${cell(coverage(d))} | ${tested(d)} |`);
  }

  lines.push('', `### Need an API key — free sign-up (${keyed.length})`, '');
  lines.push(
    'Add the variables to `.env.local` (local) or the Vercel project settings. They are read only on the server and never sent to the browser.',
    '',
  );
  lines.push('| Source | Coverage | Environment variables | Get a key |', '| --- | --- | --- | --- |');
  for (const { def: d } of keyed) {
    const cfg = d.requiresConfig!;
    lines.push(
      `| [${cell(d.name)}](${d.homepage}) | ${cell(coverage(d))} | ${cfg.env.map((e) => `\`${e}\``).join(', ')} | [Sign up](${cfg.signupUrl}) |`,
    );
  }

  lines.push('', `### Not integrated (${UNAVAILABLE_SOURCES.length})`, '');
  lines.push(
    'These sites are deliberately not searched. Each has a reason (no permitted public access, a discontinued API, or a technical block); the app lists them in the Sources tab.',
    '',
  );
  lines.push('<details><summary>Show the list</summary>', '', '| Site | Reason |', '| --- | --- |');
  for (const u of UNAVAILABLE_SOURCES) lines.push(`| [${cell(u.name)}](${u.homepage}) | ${cell(u.reason)} |`);
  lines.push('', '</details>', '', END);
  return lines.join('\n');
}

const md = build();
if (process.argv.includes('--print')) {
  console.log(md);
} else {
  const readme = readFileSync('README.md', 'utf8');
  const s = readme.indexOf(START);
  if (s < 0) throw new Error(`README.md has no ${START} marker`);
  const e = readme.indexOf(END, s);
  const next = readme.slice(0, s) + md + (e >= 0 ? readme.slice(e + END.length) : readme.slice(s + START.length));
  writeFileSync('README.md', next);
  console.log(`README.md updated: ${ADAPTERS.length} sources, ${UNAVAILABLE_SOURCES.length} not integrated.`);
}
