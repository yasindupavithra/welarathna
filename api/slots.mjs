import { metric } from '@vercel/functions';
import { listLockedSlotKeys } from './_lib/store.mjs';

export async function GET() {
  const startedAt = performance.now();
  try {
    const locked = await listLockedSlotKeys();
    metric('slots.fetched', 1, { outcome: 'success' });
    return Response.json(
      { ok: true, locked },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err) {
    console.error('GET /api/slots failed:', err);
    metric('slots.fetched', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Unable to load live availability.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  } finally {
    metric('slots.duration_ms', performance.now() - startedAt);
  }
}
