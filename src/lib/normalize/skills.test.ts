import { describe, expect, it } from 'vitest';
import { SKILL_DICTIONARY_SIZE, extractSkills } from './skills';

describe('extractSkills', () => {
  it('has a ~300-term dictionary', () => {
    expect(SKILL_DICTIONARY_SIZE).toBeGreaterThanOrEqual(300);
  });

  it('finds canonical names, multi-word terms and aliases', () => {
    const skills = extractSkills('', 'Experience with machine learning, Google Cloud Platform, k8s, Postgres and node.js. CI/CD pipelines.');
    expect(skills).toEqual(expect.arrayContaining(['Machine Learning', 'GCP', 'Kubernetes', 'PostgreSQL', 'Node.js', 'CI/CD']));
  });

  it('accepts Go / R / C only next to other programming languages', () => {
    expect(extractSkills('', 'We use Python, Go and Java.')).toEqual(['Python', 'Go', 'Java']);
    expect(extractSkills('', 'Go to market with us and go further.')).not.toContain('Go');
    expect(extractSkills('', 'Strong R and Python skills.')).toEqual(expect.arrayContaining(['R', 'Python']));
    expect(extractSkills('', 'Grade R students.')).not.toContain('R');
    expect(extractSkills('', 'Embedded C/C++ development.')).toEqual(expect.arrayContaining(['C', 'C++']));
  });

  it('matches ambiguous words case-sensitively', () => {
    expect(extractSkills('', 'You excel at communication and have a swift response time.')).not.toEqual(expect.arrayContaining(['Excel']));
    expect(extractSkills('', 'You excel at communication and have a swift response time.')).not.toContain('Swift');
    expect(extractSkills('', 'Advanced Excel and Swift.')).toEqual(expect.arrayContaining(['Excel', 'Swift']));
    expect(extractSkills('', 'Each node in the graph.')).not.toContain('Node.js');
  });

  it('splits slash lists but keeps compound terms', () => {
    expect(extractSkills('', 'React/Redux, AWS/GCP, TCP/IP')).toEqual(expect.arrayContaining(['React', 'Redux', 'AWS', 'GCP', 'TCP/IP']));
  });

  it('does not join n-grams across punctuation', () => {
    expect(extractSkills('', 'We love machine. Learning is fun.')).not.toContain('Machine Learning');
  });

  it('ranks title skills first, then tags, then the description', () => {
    const skills = extractSkills('React Developer', 'You will use TypeScript and GraphQL.', ['Docker']);
    expect(skills.slice(0, 2)).toEqual(['React', 'Docker']);
    expect(skills).toEqual(expect.arrayContaining(['TypeScript', 'GraphQL']));
  });

  it('ignores all-caps English words in shouted text but keeps real acronyms', () => {
    expect(extractSkills('', 'JOIN THE REST OF OUR TEAM TODAY')).not.toContain('REST APIs');
    expect(extractSkills('', 'Design REST and GraphQL APIs; SQL, REST, SOAP.')).toEqual(expect.arrayContaining(['REST APIs', 'GraphQL', 'SOAP']));
  });

  it('handles empty input', () => {
    expect(extractSkills('', '')).toEqual([]);
  });

  it('dedupes aliases to one canonical name', () => {
    expect(extractSkills('', 'JavaScript (JS, ES6) and Javascript.')).toEqual(['JavaScript']);
  });
});
