import { listSources } from '@/lib/sources/registry';
import { UNAVAILABLE_SOURCES } from '@/lib/sources/unavailable';

/** GET /api/sources → registry metadata (never exposes secret values, only whether they are set). */
export async function GET(req: Request) {
  void req.url; // request-time route
  return Response.json(
    { sources: listSources(), unavailable: UNAVAILABLE_SOURCES },
    { headers: { 'cache-control': 'no-store' } },
  );
}
