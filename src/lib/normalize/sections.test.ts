import { describe, expect, it } from 'vitest';
import { extractSections } from './sections';
import { textToHtml } from './html';
import { classifyHeading } from './headings';

describe('classifyHeading', () => {
  it.each([
    ['Responsibilities', 'responsibilities'],
    ["What you'll do", 'responsibilities'],
    ['Your role', 'responsibilities'],
    ['Key duties:', 'responsibilities'],
    ['The Role', 'responsibilities'],
    ['Requirements', 'requirements'],
    ['Qualifications', 'requirements'],
    ["What you'll bring", 'requirements'],
    ['Who you are', 'requirements'],
    ['Must have', 'requirements'],
    ['Skills & experience', 'requirements'],
    ['Nice to have', 'preferred'],
    ['Preferred qualifications', 'preferred'],
    ['Bonus points', 'preferred'],
    ['Desirable', 'preferred'],
    ['Benefits', 'benefits'],
    ['Perks', 'benefits'],
    ['What we offer', 'benefits'],
    ['About us', 'about'],
    ['About the company', 'about'],
    ['Who we are', 'about'],
    ['About Acme', 'about'],
    ['Apply now', null],
    ['Our tech stack', null],
  ])('%s → %s', (heading, expected) => {
    expect(classifyHeading(heading)).toBe(expected);
  });
});

describe('extractSections', () => {
  it('reads h1–h6 headings with lists', () => {
    const s = extractSections(
      '<h2>About us</h2><p>Acme builds rockets. We are 50 people.</p>' +
        '<h3>Responsibilities</h3><ul><li>Design engines</li><li>Test prototypes</li></ul>' +
        '<h3>Requirements</h3><ul><li>BSc in Engineering</li><li>3+ years of experience</li></ul>' +
        '<h3>Nice to have</h3><ul><li>Rust</li></ul>' +
        '<h3>Benefits</h3><ul><li>Equity</li><li>Free lunch</li></ul>',
    );
    expect(s).toEqual({
      responsibilities: ['Design engines', 'Test prototypes'],
      requirements: ['BSc in Engineering', '3+ years of experience'],
      preferred: ['Rust'],
      benefits: ['Equity', 'Free lunch'],
      about: 'Acme builds rockets. We are 50 people.',
    });
  });

  it('reads <p><strong>Heading</strong></p> and bold-only headings', () => {
    const s = extractSections('<p><strong>What you will do:</strong></p><ul><li>Ship features</li></ul><p><b>What we offer</b></p><ul><li>Remote work</li></ul>');
    expect(s.responsibilities).toEqual(['Ship features']);
    expect(s.benefits).toEqual(['Remote work']);
  });

  it('splits inline bold labels followed by content', () => {
    const s = extractSections('<p><strong>Requirements:</strong> Strong SQL skills. Experience with dbt.</p>');
    expect(s.requirements).toEqual(['Strong SQL skills.', 'Experience with dbt.']);
  });

  it('works on plain-text descriptions via textToHtml (lines ending with ":")', () => {
    const html = textToHtml('Your role:\n- Build APIs\n- Mentor engineers\n\nQualifications:\n- 5+ years of Go\n\nPerks:\n- Gym');
    const s = extractSections(html);
    expect(s.responsibilities).toEqual(['Build APIs', 'Mentor engineers']);
    expect(s.requirements).toEqual(['5+ years of Go']);
    expect(s.benefits).toEqual(['Gym']);
  });

  it('ends a section at an unknown heading', () => {
    const s = extractSections('<h3>Requirements</h3><ul><li>SQL</li></ul><h3>How to apply</h3><ul><li>Send your CV</li></ul>');
    expect(s.requirements).toEqual(['SQL']);
  });

  it('caps items at 25 and dedupes', () => {
    const items = Array.from({ length: 40 }, (_, i) => `<li>Item ${i}</li>`).join('');
    const s = extractSections(`<h3>Responsibilities</h3><ul>${items}<li>Item 0</li></ul>`);
    expect(s.responsibilities).toHaveLength(25);
    expect(new Set(s.responsibilities).size).toBe(25);
  });

  it('returns empty sections when there are no headings or no HTML', () => {
    const empty = { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null };
    expect(extractSections('<p>Just a paragraph about a job.</p><ul><li>One</li></ul>')).toEqual(empty);
    expect(extractSections(null)).toEqual(empty);
  });
});
