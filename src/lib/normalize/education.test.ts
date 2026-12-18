import { describe, expect, it } from 'vitest';
import { detectEducation } from './education';

describe('detectEducation', () => {
  it.each([
    ["Bachelor's degree in Computer Science or related field.", ['bachelor']],
    ['BS/MS in Computer Science.', ['bachelor', 'master']],
    ['B.Sc. in Engineering required', ['bachelor']],
    ["Master's degree in Finance preferred.", ['master']],
    ['MBA from a top school is a plus.', ['master']],
    ['PhD in Machine Learning, Statistics or a related field.', ['phd']],
    ['High school diploma or GED required.', ['high_school']],
    ["Associate's degree in Nursing.", ['associate_degree']],
    ['No degree required — we care about skills.', ['none_required']],
    ['A university degree (Bachelor or Master) in Economics', ['bachelor', 'master']],
  ])('%s → %j', (text, expected) => {
    const r = detectEducation(text);
    expect(r.levels).toEqual(expected);
    expect(r.evidence.length).toBeGreaterThan(0);
  });

  it.each([
    'Advanced MS Excel and MS Office skills.',
    'We offer tuition reimbursement for a master’s degree.',
    'Our team includes PhDs from top universities.',
    'Great benefits and a friendly team.',
    '',
  ])('no requirement in "%s"', (text) => {
    expect(detectEducation(text).levels).toEqual([]);
  });
});
