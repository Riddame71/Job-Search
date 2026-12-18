import { describe, expect, it } from 'vitest';
import { compileTitleMatcher, titleMatchDetail, titleMatchScore } from './title-match';
import { normalizeTitleKey, tokenizeTitle } from './normalize-title';

const plain = { related: false, exact: false };
const related = { related: true, exact: false };
const exact = { related: false, exact: true };

describe('normalizeTitleKey', () => {
  it('expands abbreviations and folds case/diacritics', () => {
    expect(normalizeTitleKey('Sr. Product Mgr')).toBe('senior product manager');
    expect(normalizeTitleKey('VP Engineering')).toBe('vice president engineering');
    expect(normalizeTitleKey('Jr Software Eng')).toBe('junior software engineer');
    expect(normalizeTitleKey('Développeur Logiciel')).toBe('developpeur logiciel');
  });

  it('drops gender markers', () => {
    expect(normalizeTitleKey('Produktmanager (m/w/d)')).toBe('produktmanager');
    expect(normalizeTitleKey('Product Manager (f/m/x)')).toBe('product manager');
    expect(normalizeTitleKey('Softwareentwickler*in')).toBe('softwareentwickler');
    expect(normalizeTitleKey('Chef de projet (H/F)')).toBe('chef de projet');
  });

  it('protects tech tokens and joins compounds', () => {
    expect(normalizeTitleKey('C++ Developer')).toBe('cplusplus developer');
    expect(normalizeTitleKey('.NET Engineer')).toBe('dotnet engineer');
    expect(normalizeTitleKey('Front-End Developer')).toBe(normalizeTitleKey('Front End Developer'));
    expect(normalizeTitleKey('Frontend Developer')).toBe(normalizeTitleKey('Front-end developer'));
    expect(normalizeTitleKey('Full-Stack Engineer')).toBe('fullstack engineer');
    expect(normalizeTitleKey('FP&A Analyst')).toBe('financial planning and analysis analyst');
  });

  it('uses PM only in a known context', () => {
    expect(normalizeTitleKey('Senior PM')).toBe('senior pm');
    expect(normalizeTitleKey('PM, Product Growth')).toContain('product manager');
    expect(normalizeTitleKey('Construction Project PM')).toContain('project manager');
  });

  it('stems plurals but not -ing/-ion words', () => {
    expect(normalizeTitleKey('Sales Operations Analyst')).toBe('sale operation analyst');
    expect(normalizeTitleKey('Production Manager')).toBe('production manager');
    expect(normalizeTitleKey('Marketing Manager')).toBe('marketing manager');
    expect(normalizeTitleKey('Business Analyst')).toBe('business analyst');
  });

  it('splits segments on separators', () => {
    expect(tokenizeTitle('Manager, Product').segments).toEqual([['manager'], ['product']]);
    expect(tokenizeTitle('Product Manager - Payments (Remote)').segments).toEqual([['product', 'manager'], ['payment'], ['remote']]);
    expect(tokenizeTitle('Head of Product').inversionSegments).toEqual([['head'], ['product']]);
  });
});

describe('titleMatchScore — PRD examples', () => {
  const q = ['Product Manager'];

  it.each([
    'Product Manager',
    'Senior Product Manager',
    'Product Manager, Payments',
    'Manager, Product',
    'Sr. Product Manager',
    'Associate Product Manager',
    'Technical Product Manager',
    'Digital Product Manager',
    'Product Manager II',
    'Product Manager (m/w/d)',
    'Lead Product Manager - Checkout',
    'Senior Manager, Product',
    'Manager, Product Management',
    'Product and Program Manager',
    'PRODUCT MANAGER',
  ])('matches %s', (title) => {
    expect(titleMatchScore(title, q, plain)).toBeGreaterThan(0);
  });

  it.each([
    'Production Manager',
    'Product Marketing Manager',
    'Manager, Product Marketing',
    'Product Designer',
    'Project Manager',
    'Product Owner',
    'Marketing Manager',
    'Production Supervisor',
    'Senior Manager, Product Design',
    '',
  ])('does not match %s (related off)', (title) => {
    expect(titleMatchScore(title, q, plain)).toBe(0);
  });

  it('ranks exact > phrase > inverted', () => {
    const exactScore = titleMatchScore('Product Manager', q, plain);
    const phrase = titleMatchScore('Senior Product Manager', q, plain);
    const longer = titleMatchScore('Senior Product Manager, Payments Platform Team', q, plain);
    const inverted = titleMatchScore('Manager, Product', q, plain);
    expect(exactScore).toBe(1);
    expect(phrase).toBeGreaterThan(0.8);
    expect(phrase).toBeLessThan(1);
    expect(longer).toBeLessThan(phrase);
    expect(inverted).toBeGreaterThanOrEqual(0.6);
    expect(inverted).toBeLessThan(longer);
  });

  it('abbreviations in either side match', () => {
    expect(titleMatchScore('Senior Product Manager', ['Sr Product Mgr'], plain)).toBe(1);
    expect(titleMatchScore('Sr. Software Eng.', ['Senior Software Engineer'], plain)).toBe(1);
    expect(titleMatchScore('VP of Engineering', ['Vice President of Engineering'], plain)).toBe(1);
  });
});

describe('titleMatchScore — related titles', () => {
  it('matches related titles only when related=true, at ~0.5', () => {
    expect(titleMatchScore('Product Owner', ['Product Manager'], plain)).toBe(0);
    const s = titleMatchScore('Product Owner', ['Product Manager'], related);
    expect(s).toBeGreaterThan(0.4);
    expect(s).toBeLessThanOrEqual(0.55);
    expect(titleMatchScore('Senior Product Owner', ['Product Manager'], related)).toBeGreaterThan(0.4);
    expect(titleMatchScore('Product Lead', ['Product Manager'], related)).toBeGreaterThan(0.4);
  });

  it('does not treat Product Marketing Manager as related to Product Manager', () => {
    expect(titleMatchScore('Product Marketing Manager', ['Product Manager'], related)).toBe(0);
    expect(titleMatchScore('Production Manager', ['Product Manager'], related)).toBe(0);
  });

  it('matches Product Marketing Manager when the query is a related title of it', () => {
    expect(titleMatchScore('Product Marketing Manager', ['Product Marketing Lead'], related)).toBeGreaterThan(0.4);
  });

  it('keeps the seniority of the query for related titles', () => {
    expect(titleMatchScore('Senior Product Owner', ['Senior Product Manager'], related)).toBeGreaterThan(0.4);
    expect(titleMatchScore('Product Owner', ['Senior Product Manager'], related)).toBe(0);
  });

  it('never relates a title to its generalization', () => {
    expect(titleMatchScore('Nurse Manager', ['ICU Nurse'], related)).toBe(0);
    expect(titleMatchScore('Video Editor', ['Copy Editor'], related)).toBe(0);
  });

  it('reports the matched title and kind', () => {
    const d = titleMatchDetail('Product Owner', ['Data Analyst', 'Product Manager'], related);
    expect(d.kind).toBe('related');
    expect(d.matched).toBe('Product Owner');
    const p = titleMatchDetail('Senior Data Analyst', ['Data Analyst', 'Product Manager'], related);
    expect(p.kind).toBe('phrase');
    expect(p.matched).toBe('Data Analyst');
  });
});

describe('titleMatchScore — exact mode', () => {
  it('requires the phrase', () => {
    expect(titleMatchScore('Senior Product Manager', ['Product Manager'], exact)).toBeGreaterThan(0.8);
    expect(titleMatchScore('Manager, Product', ['Product Manager'], exact)).toBe(0);
    expect(titleMatchScore('Product and Program Manager', ['Product Manager'], exact)).toBe(0);
    expect(titleMatchScore('Product Owner', ['Product Manager'], { related: true, exact: true })).toBe(0);
    expect(titleMatchScore('Product Manager', ['Product Manager'], exact)).toBe(1);
  });
});

describe('titleMatchScore — other families', () => {
  it('business analyst', () => {
    const q = ['Business Analyst'];
    expect(titleMatchScore('Senior Business Analyst', q, plain)).toBeGreaterThan(0.8);
    expect(titleMatchScore('Business Analyst - Payments', q, plain)).toBeGreaterThan(0.8);
    expect(titleMatchScore('Analyst, Business Intelligence', q, plain)).toBe(0);
    expect(titleMatchScore('Business Systems Analyst', q, plain)).toBe(0);
    expect(titleMatchScore('Business Systems Analyst', q, related)).toBeGreaterThan(0.4);
  });

  it('software engineer', () => {
    const q = ['Software Engineer'];
    expect(titleMatchScore('Senior Software Engineer, Backend', q, plain)).toBeGreaterThan(0.8);
    expect(titleMatchScore('Engineer, Software', q, plain)).toBeGreaterThan(0.6);
    expect(titleMatchScore('Engineer, Software Test', q, plain)).toBe(0);
    expect(titleMatchScore('Software Engineering Manager', q, plain)).toBe(0);
    expect(titleMatchScore('SWE II', q, plain)).toBeGreaterThan(0.8);
  });

  it('multiple titles are OR', () => {
    const q = ['Product Manager', 'Business Analyst', 'Program Manager'];
    expect(titleMatchScore('Business Analyst', q, plain)).toBe(1);
    expect(titleMatchScore('Senior Programme Manager', q, plain)).toBeGreaterThan(0.8);
    expect(titleMatchScore('Data Scientist', q, plain)).toBe(0);
  });

  it('no query titles = no constraint', () => {
    expect(titleMatchScore('Anything', [], plain)).toBe(1);
    expect(titleMatchScore('Anything', ['   '], plain)).toBe(1);
  });

  it('seniority floats', () => {
    const q = ['Senior Product Manager'];
    expect(titleMatchScore('Product Manager, Senior', q, plain)).toBeGreaterThan(0.6);
    expect(titleMatchScore('Senior Technical Product Manager', q, plain)).toBeGreaterThan(0.6);
    expect(titleMatchScore('Product Manager', q, plain)).toBe(0);
  });
});

describe('compileTitleMatcher performance', () => {
  it('scores 3,000 titles quickly', () => {
    // Fresh (uncached) titles each round; the best of 3 rounds is asserted so a
    // busy machine (parallel test workers) does not make the budget flaky.
    const makeTitles = (round: number) =>
      Array.from({ length: 3000 }, (_, i) => `${['Senior', 'Lead', 'Staff', ''][i % 4]} ${['Product Manager', 'Software Engineer', 'Data Analyst', 'Designer', 'Production Lead'][i % 5]} ${round}-${i}`);
    const m = compileTitleMatcher(['Product Manager', 'Business Analyst', 'Data Analyst'], related);
    let best = Infinity;
    for (let round = 0; round < 3; round++) {
      const titles = makeTitles(round);
      const t0 = performance.now();
      let hits = 0;
      for (const t of titles) if (m(t).score > 0) hits++;
      best = Math.min(best, performance.now() - t0);
      expect(hits).toBeGreaterThan(1000);
    }
    expect(best).toBeLessThan(250);
  });
});
