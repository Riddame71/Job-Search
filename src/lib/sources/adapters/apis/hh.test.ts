import { describe, expect, it } from 'vitest';
import { hh, hhDate, mapHhVacancy, type HhVacancy } from './hh';
import { country, fakeContext, params } from './testing';

/** Shape per the hh.ru OpenAPI (GET /vacancies). */
const VAC: HhVacancy = {
  id: '112233445',
  name: 'Product manager (B2B SaaS)',
  area: { id: '1', name: 'Москва', url: 'https://api.hh.ru/areas/1' },
  salary: { from: 250000, to: 350000, currency: 'RUR', gross: false },
  address: { city: 'Москва', street: 'Тверская', raw: 'Москва, Тверская улица, 7' },
  published_at: '2026-12-16T12:00:00+0300',
  created_at: '2026-12-10T09:30:00+0300',
  archived: false,
  alternate_url: 'https://hh.ru/vacancy/112233445',
  apply_alternate_url: 'https://hh.ru/applicant/vacancy_response?vacancyId=112233445',
  employer: { id: '3529', name: 'Сбер', logo_urls: { '240': 'https://img.hhcdn.ru/employer-logo/240.png', original: 'https://img.hhcdn.ru/o.png' } },
  snippet: { requirement: 'Опыт работы <highlighttext>product</highlighttext> менеджером от 3 лет.', responsibility: 'Развитие продукта.' },
  schedule: { id: 'fullDay', name: 'Полный день' },
  work_format: [{ id: 'HYBRID', name: 'Гибрид' }],
  employment_form: { id: 'FULL', name: 'Полная' },
  experience: { id: 'between3And6', name: 'От 3 до 6 лет' },
  professional_roles: [{ id: '73', name: 'Менеджер продукта' }],
};

describe('hh', () => {
  it('maps salary (RUR → RUB, monthly), dates and work format', () => {
    expect(hhDate('2026-12-16T12:00:00+0300')).toBe('2026-12-16T09:00:00.000Z');
    const j = mapHhVacancy(VAC, 'RU')!;
    expect(j.salary).toEqual({ min: 250000, max: 350000, currency: 'RUB', period: 'month', raw: null });
    expect(j.postedAt).toBe('2026-12-10T06:30:00.000Z');
    expect(j.updatedAt).toBe('2026-12-16T09:00:00.000Z');
    expect(j.remote).toBe('hybrid');
    expect(j.employmentTypes).toEqual(['full_time']);
    expect(j.applyUrl).toContain('vacancy_response');
    expect(j.descriptionTruncated).toBe(true);
    expect(j.descriptionHtml).not.toContain('highlighttext');
    expect(j.countryCode).toBe('RU');
  });

  it('uses salary_range mode when present and skips archived vacancies', () => {
    const hourly = mapHhVacancy({ ...VAC, salary_range: { from: 900, to: null, currency: 'KZT', mode: { id: 'HOUR' } } }, 'KZ')!;
    expect(hourly.salary).toMatchObject({ min: 900, max: null, currency: 'KZT', period: 'hour' });
    expect(mapHhVacancy({ ...VAC, archived: true }, 'RU')).toBeNull();
  });

  it('sends a descriptive User-Agent and country areas', async () => {
    const { ctx, calls } = fakeContext(() => ({ items: [VAC], found: 1, pages: 1, page: 0 }));
    const res = await hh.search(params({ locations: [country('KZ', 'Kazakhstan')], maxAgeDays: 7 }), ctx);
    const u = new URL(calls[0].url);
    expect(u.searchParams.get('area')).toBe('40');
    expect(u.searchParams.get('period')).toBe('7');
    expect(u.searchParams.get('per_page')).toBe('100');
    expect(u.searchParams.get('page')).toBe('0');
    expect(calls[0].opts?.headers?.['hh-user-agent']).toMatch(/GlobalJobSearch/);
    expect(res.total).toBe(1);
    expect(res.jobs[0].countryCode).toBe('KZ');
  });
});
