import { metric } from '@vercel/functions';
import { bookingPathFor, readPrivateJson } from './_lib/store.mjs';

export async function GET(request) {
  const startedAt = performance.now();
  try {
    const url = new URL(request.url);
    const ref = String(url.searchParams.get('ref') || '').trim().toUpperCase();

    if (!/^TW-\d{6}$/.test(ref)) {
      return Response.json(
        { ok: false, error: 'Please enter a valid booking reference (e.g. TW-482910).' },
        { status: 400 }
      );
    }

    const record = await readPrivateJson(bookingPathFor(ref));
    if (!record) {
      return Response.json(
        { ok: false, error: 'No booking found with that reference number.' },
        { status: 404 }
      );
    }

    metric('booking_status.checked', 1, { outcome: 'success' });
    return Response.json(
      {
        ok: true,
        booking: {
          refId: record.refId,
          status: record.status,
          dateFullLabel: record.dateFullLabel,
          timeLabel: record.timeLabel,
          method: record.method,
          fee: record.fee,
          confirmedAt: record.confirmedAt || null
        }
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('GET /api/status failed:', err);
    metric('booking_status.checked', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Unable to check booking status right now.' },
      { status: 500 }
    );
  } finally {
    metric('booking_status.duration_ms', performance.now() - startedAt);
  }
}
