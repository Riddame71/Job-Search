import { suggestLocations } from '@/lib/geo/suggest';
import type { LocationSuggestResponse } from '@/lib/types';

/** GET /api/locations?q=berl&limit=10 → location autocomplete (countries, states, cities, counties, postal codes, regions). */
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') ?? '').trim().slice(0, 100);
  const limit = Math.max(1, Math.min(25, Number(sp.get('limit')) || 10));
  if (!q) return Response.json({ results: [], providers: [] } satisfies LocationSuggestResponse);
  const res = await suggestLocations(q, limit, req.signal);
  return Response.json(res satisfies LocationSuggestResponse, {
    headers: { 'cache-control': 'public, max-age=3600, s-maxage=86400' },
  });
}
