import { describe, expect, it } from 'vitest';
import {
  agencyName,
  detectEnglishSpeaking,
  detectEquity,
  detectLanguages,
  detectPostedBy,
  detectRelocation,
  detectSecurityClearance,
} from './flags';

describe('detectRelocation', () => {
  it.each([
    'We offer a generous relocation package.',
    'Relocation assistance is available.',
    'We will help with your relocation to Amsterdam.',
    'Relocation support provided for candidates moving to Berlin.',
  ])('%s → true', (text) => {
    const s = detectRelocation(text);
    expect(s.value).toBe(true);
    expect(s.evidence).toBeTruthy();
  });

  it.each(['No relocation assistance is offered for this role.', 'Local candidates only; relocation is not provided.'])('%s → false', (text) => {
    expect(detectRelocation(text).value).toBe(false);
  });

  it.each(['Candidates must be willing to relocate to Denver.', 'Great team culture.'])('%s → null', (text) => {
    expect(detectRelocation(text)).toEqual({ value: null, evidence: null });
  });
});

describe('detectSecurityClearance', () => {
  it.each([
    'Active TS/SCI clearance with polygraph required.',
    'Must hold or be able to obtain a Secret security clearance.',
    'SC clearance is required for this role.',
    'Applicants must be eligible for DV clearance.',
    'Public Trust clearance required.',
  ])('%s → true', (text) => {
    expect(detectSecurityClearance(text).value).toBe(true);
  });

  it('prefers an informative sentence over a bare heading as evidence', () => {
    const s = detectSecurityClearance('SECURITY CLEARANCE\n\nDue to the nature of our work in the defence sector, candidates must be eligible to obtain and maintain the appropriate security clearance required for this position.');
    expect(s.value).toBe(true);
    expect(s.evidence).toMatch(/^Due to the nature/);
  });

  it('explicit "no clearance required" → false', () => {
    expect(detectSecurityClearance('No security clearance required.').value).toBe(false);
  });

  it.each(['Experience with customs clearance and freight forwarding.', 'End of season clearance sale!'])('%s → null', (text) => {
    expect(detectSecurityClearance(text).value).toBeNull();
  });
});

describe('detectEquity', () => {
  it.each([
    'Competitive salary and equity.',
    'Stock options in a fast-growing startup.',
    'RSUs vesting over four years.',
    'Generous ESOP for all employees.',
    'Meaningful equity package.',
  ])('%s → true', (text) => {
    expect(detectEquity(text).value).toBe(true);
  });

  it.each([
    'We value diversity, equity and inclusion.',
    'Join a leading private equity firm as an analyst.',
    'Experience in equity research is required.',
    'Health insurance and 401(k).',
    'Benefits include an employee stock purchase plan and tuition reimbursement.',
  ])('%s → null', (text) => {
    expect(detectEquity(text).value).toBeNull();
  });
});

describe('detectLanguages', () => {
  it.each([
    ['Fluent German is required.', ['German']],
    ['German (C1) and English (B2).', ['German', 'English']],
    ['Business-level Japanese required.', ['Japanese']],
    ['You are an Arabic speaker.', ['Arabic']],
    ['Native-level French.', ['French']],
    ['Fließende Deutsch- und Englischkenntnisse.', ['German', 'English']],
    ['Excellent written and spoken English.', ['English']],
    ['Proficiency in Mandarin Chinese.', ['Mandarin']],
    ['Sehr gute Deutsch- und gute Englischkenntnisse im technischen Umfeld.', ['German', 'English']],
    ['Deutsch fließend in Wort und Schrift.', ['German']],
    ['Du sprichst Deutsch auf C1-Niveau.', ['German']],
  ])('%s → %j', (text, expected) => {
    expect(detectLanguages(text)).toEqual(expected);
  });

  it('reads the title', () => {
    expect(detectLanguages('', 'Dutch Speaking Customer Support Agent')).toEqual(['Dutch']);
  });

  it.each([
    'Spanish is a plus.',
    'We serve the German-speaking market.',
    'Our French office is growing.',
    'Experience with Java and Python.',
  ])('no requirement in "%s"', (text) => {
    expect(detectLanguages(text)).toEqual([]);
  });
});

describe('detectEnglishSpeaking', () => {
  const en =
    'We are looking for a software engineer who will join our team and help us build the next generation of our platform. ' +
    'You will work with product managers and designers to ship features that our customers love, and you will own them end to end.';
  const de =
    'Wir suchen eine engagierte Softwareentwicklerin oder einen engagierten Softwareentwickler, die oder der unser Team ' +
    'in München verstärkt und mit uns die nächste Generation unserer Plattform entwickelt. Du arbeitest eng mit dem Produktteam zusammen.';

  it('English text → true', () => expect(detectEnglishSpeaking(en)).toBe(true));
  it('German text → false', () => expect(detectEnglishSpeaking(de)).toBe(false));
  it('too little text → null', () => expect(detectEnglishSpeaking('Senior Engineer, Berlin')).toBeNull());
  it('explicit English working language → true', () => {
    expect(detectEnglishSpeaking(`${de} English is our working language.`)).toBe(true);
  });
});

describe('postedBy / agency detection', () => {
  it('source hint wins', () => {
    expect(detectPostedBy({ hint: 'agency', company: 'Acme', text: '', category: 'ats' }).value).toBe('agency');
    expect(detectPostedBy({ hint: 'employer', company: 'Hays', text: '', category: 'aggregator' }).value).toBe('employer');
  });

  it.each(['Hays', 'Hays plc', 'Randstad', 'Michael Page', 'Robert Half', 'Kelly Services', 'TEKsystems', 'Harnham', 'Acme Recruitment Ltd', 'Bright Staffing Solutions', 'Northern Talent Solutions', 'Apex Search Partners'])(
    '%s is an agency',
    (company) => {
      expect(agencyName(company)).toBe(company);
      expect(detectPostedBy({ company, text: '', category: 'aggregator' }).value).toBe('agency');
    },
  );

  it('employer disclaimers about recruitment agencies are not agency signals', () => {
    const text = 'Red Hat does not accept unsolicited resumes or CVs from recruitment agencies. We are not responsible for any fees related to unsolicited resumes except as required in a written contract between Red Hat and the recruitment agency.';
    expect(detectPostedBy({ company: 'Red Hat', text, category: 'aggregator' }).value).toBe('unknown');
    expect(detectPostedBy({ company: 'Red Hat', text, category: 'ats' }).value).toBe('employer');
  });

  it('an ad agency talking about its clients is not a recruiter', () => {
    expect(detectPostedBy({ company: 'VML', text: "You will drive content delivery across our client's portfolio.", category: 'aggregator' }).value).toBe('unknown');
  });

  it.each(['Kelly Moore Paints', 'Brunel University London', 'Sanderson Farms', 'Stripe', 'Volt Athletics'])('%s is not an agency', (company) => {
    expect(agencyName(company)).toBeNull();
  });

  it.each([
    'We are recruiting on behalf of our client, a leading fintech.',
    'Our client is a global bank looking for a risk analyst.',
    'Acme Talent is acting as an employment business in relation to this vacancy.',
    'We are delighted to be partnering with a fast-growing SaaS company.',
  ])('agency phrase: %s', (text) => {
    const r = detectPostedBy({ company: 'Acme Talent', text, category: 'aggregator' });
    expect(r.value).toBe('agency');
    expect(r.evidence).toBeTruthy();
  });

  it('ATS sources default to employer; aggregators without signals stay unknown', () => {
    expect(detectPostedBy({ company: 'Stripe', text: 'We build payments.', category: 'ats' }).value).toBe('employer');
    expect(detectPostedBy({ company: 'Stripe', text: 'We build payments.', category: 'aggregator' }).value).toBe('unknown');
    expect(detectPostedBy({ company: 'Stripe', text: 'On behalf of our client, we seek a PM.', category: 'ats' }).value).toBe('agency');
  });
});
