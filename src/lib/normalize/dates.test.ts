import { describe, expect, it } from 'vitest';
import { findDeadlineInText, parseDate, parseDeadline, parsePostedDate } from './dates';

const NOW = new Date('2026-12-18T10:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

describe('parsePostedDate — absolute formats', () => {
  it.each([
    ['2026-12-10T08:00:00Z', '2026-12-10T08:00:00.000Z'],
    ['2026-12-10T08:00:00+02:00', '2026-12-10T06:00:00.000Z'],
    ['2026-12-10T08:00:00', '2026-12-10T08:00:00.000Z'],
    ['2026-12-10', '2026-12-10T12:00:00.000Z'],
    ['2026/12/10', '2026-12-10T12:00:00.000Z'],
    ['Tue, 15 Dec 2026 10:00:00 GMT', '2026-12-15T10:00:00.000Z'],
    ['15 December 2026', '2026-12-15T12:00:00.000Z'],
    ['December 15, 2026', '2026-12-15T12:00:00.000Z'],
    ['Dec 15, 2026', '2026-12-15T12:00:00.000Z'],
    ['15.12.2026', '2026-12-15T12:00:00.000Z'],
    ['/Date(1765800000000)/', new Date(1765800000000).toISOString()],
    ['Posted on 2026-12-01', '2026-12-01T12:00:00.000Z'],
  ])('%s', (input, expected) => {
    expect(parsePostedDate(input, NOW)).toBe(expected);
  });

  it('accepts epoch seconds and milliseconds (numbers and digit strings)', () => {
    expect(parsePostedDate(1765800000, NOW)).toBe(new Date(1765800000 * 1000).toISOString());
    expect(parsePostedDate(1765800000000, NOW)).toBe(new Date(1765800000000).toISOString());
    expect(parsePostedDate('1765800000', NOW)).toBe(new Date(1765800000 * 1000).toISOString());
  });

  it('accepts Date objects', () => {
    expect(parsePostedDate(new Date('2026-12-01T00:00:00Z'), NOW)).toBe('2026-12-01T00:00:00.000Z');
  });

  it('reads numeric dates day-first by default and month-first for US sources', () => {
    expect(parsePostedDate('03/04/2026', NOW)).toBe('2026-04-03T12:00:00.000Z');
    expect(parsePostedDate('03/04/2026', NOW, true)).toBe('2026-03-04T12:00:00.000Z');
    // Unambiguous: 13 cannot be a month.
    expect(parsePostedDate('13/04/2026', NOW, true)).toBe('2026-04-13T12:00:00.000Z');
    expect(parsePostedDate('04/13/2026', NOW)).toBe('2026-04-13T12:00:00.000Z');
  });
});

describe('parsePostedDate — relative phrases', () => {
  it.each([
    ['Posted today', 0],
    ['just now', 0],
    ['yesterday', 1],
    ['3 days ago', 3],
    ['Posted 2 weeks ago', 14],
    ['1 month ago', 30],
    ['vor 2 Tagen', 2],
    ['il y a 3 jours', 3],
    ['hace 5 días', 5],
  ])('%s', (input, days) => {
    const out = parsePostedDate(input, NOW);
    expect(out).not.toBeNull();
    expect(Math.abs(Date.parse(out!) - Date.parse(ago(days)))).toBeLessThanOrEqual(DAY);
  });

  it('hours ago resolves precisely', () => {
    expect(parsePostedDate('5 hours ago', NOW)).toBe(new Date(NOW.getTime() - 5 * 3_600_000).toISOString());
  });

  it('"30+ days ago" is a lower bound (at least 30 days old)', () => {
    const out = parsePostedDate('30+ days ago', NOW);
    expect(out).not.toBeNull();
    expect(Date.parse(out!)).toBeLessThanOrEqual(Date.parse(ago(30)));
  });
});

describe('parsePostedDate — rejects bad values (never fabricates)', () => {
  it.each([
    ['', null],
    ['   ', null],
    ['ASAP', null],
    ['Competitive', null],
    ['2031-01-01', null], // far future
    ['1990-05-01', null], // before the web job-board era
    ['32/13/2026', null],
    ['2026-02-30', null],
  ])('%s → null', (input, expected) => {
    expect(parsePostedDate(input, NOW)).toBe(expected);
  });

  it('rejects junk types', () => {
    expect(parsePostedDate({}, NOW)).toBeNull();
    expect(parsePostedDate(NaN, NOW)).toBeNull();
    expect(parsePostedDate(null, NOW)).toBeNull();
    expect(parsePostedDate(new Date('invalid'), NOW)).toBeNull();
  });

  it('tolerates a small clock skew into the future but not more', () => {
    expect(parsePostedDate('2026-12-18T20:00:00Z', NOW)).toBe('2026-12-18T20:00:00.000Z');
    expect(parsePostedDate('2026-12-22T20:00:00Z', NOW)).toBeNull();
  });
});

describe('deadlines', () => {
  it('parseDeadline accepts future dates up to a few years ahead', () => {
    expect(parseDeadline('2027-01-31', NOW)).toBe('2027-01-31T12:00:00.000Z');
    expect(parseDeadline('2035-01-31', NOW)).toBeNull();
  });

  it('parseDate (updatedAt) uses the same parser', () => {
    expect(parseDate('2026-12-17T08:00:00Z', NOW)).toBe('2026-12-17T08:00:00.000Z');
  });

  it.each([
    ['Closing date: 31 January 2027', '2027-01-31T12:00:00.000Z'],
    ['Applications close on 15 January 2027.', '2027-01-15T12:00:00.000Z'],
    ['Please apply by 2027-02-01 at the latest.', '2027-02-01T12:00:00.000Z'],
    ['Application deadline: January 10, 2027', '2027-01-10T12:00:00.000Z'],
    ['Bewerbungsfrist: 15.01.2027', '2027-01-15T12:00:00.000Z'],
  ])('finds "%s"', (text, expected) => {
    expect(findDeadlineInText(`We are hiring a nurse.\n${text}\nThanks!`, NOW)).toBe(expected);
  });

  it('does not guess a deadline without an explicit year or lead phrase', () => {
    expect(findDeadlineInText('Apply by Friday!', NOW)).toBeNull();
    expect(findDeadlineInText('Founded on 1 January 2015, we now have 300 people.', NOW)).toBeNull();
  });
});
