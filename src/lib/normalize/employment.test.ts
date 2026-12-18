import { describe, expect, it } from 'vitest';
import { detectEmploymentTypes, employmentFromText, employmentFromTitle, mapEmploymentTypes } from './employment';

describe('mapEmploymentTypes (structured values)', () => {
  it.each([
    [['Full-time'], ['full_time']],
    [['FULL_TIME'], ['full_time']],
    [['full_time'], ['full_time']],
    [['Part-time'], ['part_time']],
    [['CONTRACTOR'], ['contract']],
    [['Permanent'], ['full_time']],
    [['Permanent', 'Part-time'], ['part_time']],
    [['Werkstudent'], ['part_time']],
    [['Praktikum'], ['internship']],
    [['Intern'], ['internship']],
    [['Temporary'], ['temporary']],
    [['Freelance'], ['freelance']],
    [['Apprenticeship'], ['apprenticeship']],
    [['Fixed-term contract'], ['contract']],
    [['Vollzeit'], ['full_time']],
    [['Full-time', 'Contract'], ['full_time', 'contract']],
    [['Other'], []],
  ])('%j → %j', (input, expected) => {
    expect(mapEmploymentTypes(input)).toEqual(expected);
  });

  it('ignores junk', () => {
    expect(mapEmploymentTypes(null)).toEqual([]);
    expect(mapEmploymentTypes([42, {}, ''])).toEqual([]);
  });
});

describe('employmentFromTitle', () => {
  it.each([
    ['Software Engineer (Contract)', ['contract']],
    ['Data Analyst - 6 month contract', ['contract']],
    ['Summer Intern 2027', ['internship']],
    ['Part-time Barista', ['part_time']],
    ['Contracts Manager', []],
    ['Contractor Relations Manager', []],
    ['Senior Product Manager', []],
    ['Internal Communications Lead', []],
  ])('%s → %j', (title, expected) => {
    expect(employmentFromTitle(title)).toEqual(expected);
  });
});

describe('employmentFromText / detectEmploymentTypes', () => {
  it('reads explicit statements only', () => {
    expect(employmentFromText('This is a full-time position based in Austin.')).toEqual(['full_time']);
    expect(employmentFromText('Employment type: Part-time')).toEqual(['part_time']);
    expect(employmentFromText('We work full-time on our mission to fix healthcare.')).toEqual([]);
  });

  it('structured values win over title and text', () => {
    expect(detectEmploymentTypes(['Full-time'], 'Engineer (Contract)', 'This is a part-time position.')).toEqual(['full_time']);
    expect(detectEmploymentTypes([], 'Engineer (Contract)', '')).toEqual(['contract']);
    expect(detectEmploymentTypes(undefined, 'Engineer', 'Nothing explicit here.')).toEqual([]);
  });
});
