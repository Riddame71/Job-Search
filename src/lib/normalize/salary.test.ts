import { describe, expect, it } from 'vitest';
import type { ExchangeRates } from '@/lib/types';
import {
  findSalaryInText,
  normalizeCurrency,
  normalizePeriod,
  normalizeStructuredSalary,
  parseAmount,
  parseSalaryText,
  salaryToComparable,
} from './salary';

type Row = [string, string | null, number | null, number | null, string | null, string | null];

describe('parseSalaryText (salary fields)', () => {
  it.each<Row>([
    ['$120k–$150k/yr', null, 120_000, 150_000, 'USD', 'year'],
    ['£45,000 - £55,000 per annum', null, 45_000, 55_000, 'GBP', 'year'],
    ['€60.000–€75.000', null, 60_000, 75_000, 'EUR', 'year'],
    ['USD 100,000 to 120,000', null, 100_000, 120_000, 'USD', 'year'],
    ['120-150k', null, 120_000, 150_000, null, 'year'],
    ['$50/hr', null, 50, 50, 'USD', 'hour'],
    ['$25 - $30 per hour', null, 25, 30, 'USD', 'hour'],
    ['Up to £60k', null, null, 60_000, 'GBP', 'year'],
    ['From $80,000', null, 80_000, null, 'USD', 'year'],
    ['$100k+', null, 100_000, null, 'USD', 'year'],
    ['£400 - £500 per day', null, 400, 500, 'GBP', 'day'],
    ['€3.500 brutto pro Monat', null, 3_500, 3_500, 'EUR', 'month'],
    ['₹12-18 LPA', null, 1_200_000, 1_800_000, 'INR', 'year'],
    ['INR 8,00,000 - 12,00,000 per annum', null, 800_000, 1_200_000, 'INR', 'year'],
    ["CHF 120'000", null, 120_000, 120_000, 'CHF', 'year'],
    ['45 000 € brut annuel', null, 45_000, 45_000, 'EUR', 'year'],
    ['C$90,000 - C$110,000', null, 90_000, 110_000, 'CAD', 'year'],
    ['A$130k - A$150k + super', null, 130_000, 150_000, 'AUD', 'year'],
    ['$90,000 - $110,000', 'CA', 90_000, 110_000, 'CAD', 'year'],
    ['$90,000 - $110,000', 'AU', 90_000, 110_000, 'AUD', 'year'],
    ['¥5,000,000', 'JP', 5_000_000, 5_000_000, 'JPY', 'year'],
    ['¥300,000/month', 'CN', 300_000, 300_000, 'CNY', 'month'],
    ['R 25 000 per month', 'ZA', 25_000, 25_000, 'ZAR', 'month'],
    ['kr 45 000 per month', 'SE', 45_000, 45_000, 'SEK', 'month'],
    ['£2,500 pcm', null, 2_500, 2_500, 'GBP', 'month'],
    ['$1,200 weekly', null, 1_200, 1_200, 'USD', 'week'],
  ])('%s (country %s)', (text, cc, min, max, currency, period) => {
    const s = parseSalaryText(text, { countryCode: cc });
    expect(s).not.toBeNull();
    expect(s).toMatchObject({ min, max, currency, period, origin: 'structured' });
    expect(s!.raw).toBe(text);
  });

  it.each(['Competitive', 'DOE', 'Negotiable', 'Depends on experience', '', '5+ years', '$5M'])('"%s" → null', (text) => {
    expect(parseSalaryText(text)).toBeNull();
  });
});

describe('findSalaryInText (descriptions: currency AND pay context required)', () => {
  it.each([
    ['The base salary range for this role is $120,000 - $150,000.', 120_000, 150_000, 'USD', 'year'],
    ['Compensation: $120,000 - $150,000 base + equity', 120_000, 150_000, 'USD', 'year'],
    ['Pay: $25/hour, weekly payroll', 25, 25, 'USD', 'hour'],
    ['OTE £80k (base £50k)', 80_000, 80_000, 'GBP', 'year'],
    ['Salary Range\n€70,000 — €85,000 depending on experience', 70_000, 85_000, 'EUR', 'year'],
  ])('finds "%s"', (text, min, max, currency, period) => {
    expect(findSalaryInText(text)).toMatchObject({ min, max, currency, period, origin: 'description' });
  });

  it.each([
    'We hit $5M ARR last year and are growing fast.',
    'We raised $40M from top investors in our Series B.',
    'We have raised $500k seed. Salary competitive.',
    'Enjoy a $1,000 learning budget and a $500 home office allowance.',
    '401(k) matching up to $6,000.',
    'We serve 10,000 customers across 40 countries and pay attention to detail.',
    'Manage a portfolio of $200M in assets.',
    'Our customers process over $2 billion in payments annually.',
    'Salary: competitive, plus a $5,000 signing bonus.',
    'Salary 120000', // no currency marker
    '31-38.75 uur per week | Utrecht | Hybride | € 5.086-8.376 | Energie', // hours per week, not pay per week
    'een aantrekkelijk salaris tussen de € 3.112 tot € 4.189', // no period stated
  ])('rejects "%s"', (text) => {
    expect(findSalaryInText(text)).toBeNull();
  });
});

describe('normalizeStructuredSalary', () => {
  it('infers the currency of a per-country source and a yearly period for annual-sized figures', () => {
    expect(normalizeStructuredSalary({ min: 30_000, max: 40_000 }, { sourceCountryCode: 'GB' })).toMatchObject({
      min: 30_000, max: 40_000, currency: 'GBP', period: 'year', origin: 'structured',
    });
  });

  it('accepts numeric strings and source period words', () => {
    expect(normalizeStructuredSalary({ min: '25' as unknown as number, max: '30' as unknown as number, currency: 'usd', period: 'HOUR' })).toMatchObject({
      min: 25, max: 30, currency: 'USD', period: 'hour',
    });
  });

  it('treats zeros as unknown and keeps text-only salaries out', () => {
    expect(normalizeStructuredSalary({ min: 0, max: 0, raw: 'Competitive' })).toBeNull();
  });

  it('drops a period contradicted by the figures but keeps the figures', () => {
    expect(normalizeStructuredSalary({ min: 50_000, max: 60_000, currency: 'USD', period: 'hour' })).toMatchObject({
      min: 50_000, max: 60_000, period: null,
    });
  });

  it('swaps reversed ranges and parses raw text when numbers are missing', () => {
    expect(normalizeStructuredSalary({ min: 90_000, max: 70_000, currency: 'EUR', period: 'year' })).toMatchObject({ min: 70_000, max: 90_000 });
    expect(normalizeStructuredSalary({ raw: '$100k - $120k' })).toMatchObject({ min: 100_000, max: 120_000, currency: 'USD', origin: 'structured' });
  });

  it('does not invent a currency', () => {
    expect(normalizeStructuredSalary({ min: 50_000, max: 70_000 })).toMatchObject({ currency: null });
  });
});

describe('helpers', () => {
  it.each([
    ['120k', 120_000],
    ['1.5m', 1_500_000],
    ['45,000', 45_000],
    ['60.000', 60_000],
    ["120'000", 120_000],
    ['12,00,000', 1_200_000],
    ['3.5', 3.5],
  ])('parseAmount(%s) = %d', (raw, value) => {
    expect(parseAmount(raw)).toBe(value);
  });

  it.each([
    ['yearly', 'year'], ['annual', 'year'], ['per annum', 'year'], ['p.a.', 'year'], ['YEAR', 'year'],
    ['hourly', 'hour'], ['HOUR', 'hour'], ['/hr', 'hour'], ['monthly', 'month'], ['pcm', 'month'],
    ['daily', 'day'], ['day rate', 'day'], ['weekly', 'week'], ['fortnightly', null],
  ])('normalizePeriod(%s) = %s', (p, expected) => {
    expect(normalizePeriod(p)).toBe(expected);
  });

  it.each([
    ['$', null, 'USD'], ['$', 'CA', 'CAD'], ['$', 'MX', 'MXN'], ['$', 'SG', 'SGD'], ['C$', null, 'CAD'], ['A$', null, 'AUD'],
    ['S$', null, 'SGD'], ['HK$', null, 'HKD'], ['NZ$', null, 'NZD'], ['R$', null, 'BRL'], ['MX$', null, 'MXN'], ['₹', null, 'INR'],
    ['£', null, 'GBP'], ['€', null, 'EUR'], ['¥', null, 'JPY'], ['¥', 'CN', 'CNY'], ['usd', null, 'USD'], ['EUR', null, 'EUR'],
    ['dollars', null, null], ['XYZ', null, null],
  ])('normalizeCurrency(%s, %s) = %s', (c, cc, expected) => {
    expect(normalizeCurrency(c, cc)).toBe(expected);
  });
});

describe('salaryToComparable', () => {
  const rates: ExchangeRates = { base: 'USD', rates: { USD: 1, EUR: 0.9, GBP: 0.8 }, fetchedAt: '2026-12-18T00:00:00Z', provider: 'test' };

  it('converts hourly USD to yearly USD (2080 h)', () => {
    const s = parseSalaryText('$25 - $30 per hour')!;
    expect(salaryToComparable(s, 'USD', 'year', rates)).toEqual({ min: 52_000, max: 62_400 });
  });

  it('converts GBP/year to EUR/month using USD-based rates', () => {
    const s = parseSalaryText('£45,000 - £55,000 per annum')!;
    const out = salaryToComparable(s, 'EUR', 'month', rates)!;
    expect(out.min).toBeCloseTo(4218.75, 2);
    expect(out.max).toBeCloseTo(5156.25, 2);
  });

  it('returns null when the currency, period or rate is unknown', () => {
    expect(salaryToComparable({ min: 100, max: 200, currency: null, period: 'year', raw: null, origin: 'structured' }, 'USD', 'year', rates)).toBeNull();
    expect(salaryToComparable({ min: 100, max: 200, currency: 'USD', period: null, raw: null, origin: 'structured' }, 'USD', 'year', rates)).toBeNull();
    expect(salaryToComparable({ min: 100, max: 200, currency: 'JPY', period: 'year', raw: null, origin: 'structured' }, 'USD', 'year', rates)).toBeNull();
    expect(salaryToComparable({ min: null, max: null, currency: 'USD', period: 'year', raw: null, origin: 'structured' }, 'USD', 'year', rates)).toBeNull();
  });
});
