import { describe, expect, it } from 'vitest';
import { detectVisa, scanVisaStatements } from './visa';

describe('detectVisa — explicit positives', () => {
  it.each([
    'Visa sponsorship available for the right candidate.',
    'We sponsor visas for international hires.',
    'Relocating from abroad? We can sponsor.',
    'Sponsorship is available for this role.',
    'H-1B sponsorship provided.',
    'Skilled Worker visa sponsorship is offered for this position.',
    'We offer relocation and visa support.',
    'We provide visa support and a relocation package.',
    'We are able to offer visa sponsorship to successful applicants.',
    'This role is eligible for H-1B transfer.',
    'We are a licensed sponsor and will sponsor your visa.',
  ])('%s → offered', (text) => {
    const v = detectVisa(`About the role\nYou will build products.\n${text}\nApply now.`);
    expect(v.status).toBe('offered');
    expect(v.origin).toBe('description');
    expect(v.evidence.length).toBeGreaterThan(0);
    expect(v.evidence.length).toBeLessThanOrEqual(3);
    for (const e of v.evidence) expect(e.length).toBeLessThanOrEqual(240);
  });
});

describe('detectVisa — explicit negatives', () => {
  it.each([
    'Please note: no visa sponsorship is available for this position.',
    'We are unable to sponsor visas at this time.',
    'We are not able to sponsor work permits.',
    'The company cannot sponsor employment visas.',
    'We do not sponsor visas.',
    'Acme will not sponsor applicants for work visa status.',
    'Sponsorship is not available for this role.',
    'You must have the right to work in the UK without sponsorship.',
    'Candidates must be authorized to work in the United States without the need for employer sponsorship.',
    'We are not able to offer visa sponsorship for this role.',
    'Visa sponsorship: No',
    "Unfortunately we can't sponsor visas.",
    'Applicants requiring sponsorship will not be considered.',
    'No visa sponsorship available.',
  ])('%s → not_offered', (text) => {
    const v = detectVisa(`We are hiring an engineer.\n${text}`);
    expect(v.status).toBe('not_offered');
    expect(v.origin).toBe('description');
    expect(v.evidence.length).toBeGreaterThan(0);
  });
});

describe('detectVisa — conflicts, structured flags and absence', () => {
  it('never turns a conflict into offered and keeps both evidence sentences', () => {
    const v = detectVisa('Visa sponsorship available for senior roles. We are unable to sponsor visas for this position.');
    expect(v.status).toBe('not_offered');
    expect(v.evidence).toHaveLength(2);
    expect(v.evidence[0]).toMatch(/unable to sponsor/);
  });

  it('structured false wins', () => {
    expect(detectVisa('Visa sponsorship available.', false)).toMatchObject({ status: 'not_offered', origin: 'structured' });
  });

  it('structured true is offered unless the text explicitly says otherwise', () => {
    expect(detectVisa('Great team, great product.', true)).toMatchObject({ status: 'offered', origin: 'structured' });
    expect(detectVisa('We do not sponsor visas.', true).status).toBe('not_offered');
  });

  it.each([
    'Great team, remote-friendly culture, competitive salary.',
    'Candidates must be authorized to work in the US.',
    'We sponsor hackathons and local meetups.',
    'Our corporate sponsorship programme supports local charities.',
    'Will you now or in the future require visa sponsorship?',
    'We welcome applicants with or without visa sponsorship needs.',
    '',
  ])('unknown for "%s" (never inferred from absence)', (text) => {
    expect(detectVisa(text)).toEqual({ status: 'unknown', evidence: [], origin: null });
  });

  it('scanVisaStatements separates the two kinds', () => {
    const s = scanVisaStatements('We offer visa sponsorship. We cannot sponsor H-1B transfers.');
    expect(s.positive.length).toBe(1);
    expect(s.negative.length).toBe(1);
  });
});
