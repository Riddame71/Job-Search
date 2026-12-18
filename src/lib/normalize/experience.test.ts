import { describe, expect, it } from 'vitest';
import { detectExperience, extractYears, inferLevelFromTitle, mapExperienceLevel } from './experience';

describe('mapExperienceLevel (structured)', () => {
  it.each([
    ['Internship', 'internship'],
    ['Entry level', 'entry'],
    ['Junior', 'entry'],
    ['Associate', 'associate'],
    ['Mid-Senior level', 'mid_senior'],
    ['Mid Level', 'mid_senior'],
    ['Senior', 'senior'],
    ['Director', 'director'],
    ['Executive', 'executive'],
    ['mid_senior', 'mid_senior'],
    ['Not Applicable', null],
    ['', null],
  ])('%s → %s', (value, expected) => {
    expect(mapExperienceLevel(value)).toBe(expected);
  });
});

describe('inferLevelFromTitle', () => {
  it.each([
    ['Software Engineering Intern', 'internship'],
    ['Summer Internship - Marketing', 'internship'],
    ['Junior Frontend Developer', 'entry'],
    ['Graduate Analyst', 'entry'],
    ['Entry-Level Accountant', 'entry'],
    ['Associate Product Manager', 'associate'],
    ['Senior Software Engineer', 'senior'],
    ['Sr. Data Scientist', 'senior'],
    ['Staff Engineer', 'senior'],
    ['Principal Engineer', 'senior'],
    ['Lead Designer', 'senior'],
    ['Software Engineer III', 'senior'],
    ['Software Engineer I', 'entry'],
    ['Director of Product', 'director'],
    ['Head of Design', 'director'],
    ['VP of Engineering', 'executive'],
    ['Chief Technology Officer', 'executive'],
    ['CFO', 'executive'],
    ['Product Manager', null],
    ['Lead Generation Specialist', null],
    ['Staff Accountant', null],
    ['Customer Success Manager', null],
  ])('%s → %s', (title, expected) => {
    expect(inferLevelFromTitle(title)).toBe(expected);
  });
});

describe('extractYears', () => {
  it.each([
    ['3-5 years of experience in backend development', 3, 5],
    ['3–5 years’ experience', 3, 5],
    ['5+ years of professional experience', 5, null],
    ['At least 2 years of experience with React', 2, null],
    ['A minimum of 7 years of relevant experience', 7, null],
    ['Between 4 and 6 years of experience', 4, 6],
    ['8 or more years of experience leading teams', 8, null],
    ['Up to 2 years of experience', null, 2],
    ['5+ years in B2B sales', 5, null],
    ['Mindestens 3 Jahre Berufserfahrung', 3, null],
    ['7-10 Jahre Erfahrung als Process Engineer im Anlagenbau', 7, 10],
    ["3 à 5 ans d'expérience en assurance qualité", 3, 5],
  ])('%s → %s..%s', (text, min, max) => {
    const y = extractYears(text);
    expect(y).not.toBeNull();
    expect(y!.min).toBe(min);
    expect(y!.max).toBe(max);
    expect(y!.evidence).toBeTruthy();
  });

  it.each([
    'We have been growing for 10+ years.',
    'Founded 25 years ago, Acme is a leader in logistics.',
    'Our equity vests over 4 years.',
    'Join a team with 20 years of history in business.',
    'Python 3 and 2 GPUs per engineer.',
  ])('no requirement in "%s"', (text) => {
    expect(extractYears(text)).toBeNull();
  });
});

describe('detectExperience', () => {
  it('structured level wins and years are extracted', () => {
    const e = detectExperience({ structured: 'Entry level', title: 'Senior Engineer', text: 'You have 1-2 years of experience.' });
    expect(e).toMatchObject({ level: 'entry', origin: 'structured', yearsMin: 1, yearsMax: 2 });
  });

  it('infers from the title when nothing structured exists', () => {
    expect(detectExperience({ title: 'Senior Engineer', text: '' })).toMatchObject({ level: 'senior', origin: 'inferred' });
  });

  it('flags "no experience required" and implies entry level', () => {
    const e = detectExperience({ title: 'Warehouse Associate', text: 'No experience required — full training provided!' });
    expect(e.noExperienceRequired).toBe(true);
    expect(e.yearsMin).toBe(0);
  });

  it('falls back to required years for the level', () => {
    expect(detectExperience({ title: 'Software Engineer', text: '8+ years of experience building distributed systems.' }).level).toBe('senior');
    expect(detectExperience({ title: 'Software Engineer', text: '3+ years of experience.' }).level).toBe('mid_senior');
  });

  it('prefers the requirements section for years', () => {
    const e = detectExperience({
      title: 'Engineer',
      text: 'Acme has 15 years of experience in retail. You bring 4+ years of experience.',
      requirementsText: '4+ years of experience with Go',
    });
    expect(e.yearsMin).toBe(4);
  });

  it('returns nulls when nothing is known', () => {
    expect(detectExperience({ title: 'Product Manager', text: 'Join us!' })).toEqual({
      level: null, origin: null, yearsMin: null, yearsMax: null, noExperienceRequired: false, evidence: null,
    });
  });
});
