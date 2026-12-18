import { getRates } from '@/lib/server/rates';

/** GET /api/rates → USD-based exchange rates (cached ~12h). 503 when no provider is reachable. */
export async function GET(req: Request) {
  void req.url;
  const rates = await getRates();
  if (!rates) return Response.json({ error: 'Exchange rates unavailable' }, { status: 503, headers: { 'cache-control': 'no-store' } });
  return Response.json(rates, { headers: { 'cache-control': 'public, max-age=3600, s-maxage=43200' } });
}
