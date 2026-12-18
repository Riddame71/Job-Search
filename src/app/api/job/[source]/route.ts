import { runSourceDetails } from '@/lib/server/run-source';
import { errorMessage } from '@/lib/server/http';
import type { JobDetailsResponse } from '@/lib/types';

export const maxDuration = 30;

/** GET /api/job/:source?id=<externalId> → full job details when the source supports it. */
export async function GET(req: Request, ctx: { params: Promise<{ source: string }> }) {
  const { source } = await ctx.params;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return Response.json({ job: null, error: 'Missing id' } satisfies JobDetailsResponse, { status: 400 });
  try {
    const job = await runSourceDetails(source, id);
    return Response.json({ job, error: job ? null : 'Details not available for this source' } satisfies JobDetailsResponse, {
      headers: { 'cache-control': job ? 'public, max-age=0, s-maxage=1800' : 'no-store' },
    });
  } catch (err) {
    return Response.json({ job: null, error: errorMessage(err) } satisfies JobDetailsResponse);
  }
}
