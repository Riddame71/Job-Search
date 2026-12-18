import { parseSearchParams, runSourceSearch } from '@/lib/server/run-source';
import { getAdapter } from '@/lib/sources/registry';

/** Allow slow sources (many ATS boards) to finish; each adapter has its own tighter budget. */
export const maxDuration = 60;

/**
 * GET /api/search/:source?q=<JSON SourceSearchParams>
 * Always responds 200 with a SourceSearchResponse (errors are per-source data).
 */
export async function GET(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const { source } = await ctx.params;
  const params = parseSearchParams(new URL(req.url).searchParams.get('q'));
  const fwd = req.headers.get('x-forwarded-for');
  const client = {
    ip: (fwd ? fwd.split(',')[0].trim() : req.headers.get('x-real-ip')) || null,
    userAgent: req.headers.get('user-agent'),
  };
  const result = await runSourceSearch(source, params, req.signal, client);
  const ttl = getAdapter(source)?.def.cacheTtlSeconds ?? 0;
  const cacheable = result.status === 'ok' && ttl > 0;
  return Response.json(result, {
    headers: {
      'cache-control': cacheable
        ? `public, max-age=0, s-maxage=${ttl}, stale-while-revalidate=${Math.min(ttl, 300)}`
        : 'no-store',
    },
  });
}
