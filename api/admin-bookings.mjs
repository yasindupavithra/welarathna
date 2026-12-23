import { metric } from '@vercel/functions';
import {
  ALLOWED_SLOTS,
  bookingPathFor,
  fetchAllBookings,
  fetchBlockedLocks,
  isAdminRequest,
  readPrivateJson,
  releaseSlotLock,
  saveBookingRecord,
  setSlotLock
} from './_lib/store.mjs';

export async function GET(request) {
  const startedAt = performance.now();
  try {
    if (!isAdminRequest(request)) {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const [bookings, blocked] = await Promise.all([
      fetchAllBookings(),
      fetchBlockedLocks()
    ]);

    metric('admin.bookings_list', 1, { outcome: 'success' });
    return Response.json(
      { ok: true, bookings, blocked },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('GET /api/admin-bookings failed:', err);
    metric('admin.bookings_list', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Unable to load bookings.' },
      { status: 500 }
    );
  } finally {
    metric('admin.bookings_list_duration_ms', performance.now() - startedAt);
  }
}

export async function POST(request) {
  const startedAt = performance.now();
  try {
    if (!isAdminRequest(request)) {
      return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const action = String(body?.action || '');

    if (action === 'confirm' || action === 'reject') {
      const refId = String(body?.refId || '').trim().toUpperCase();
      if (!/^TW-\d{6}$/.test(refId)) {
        return Response.json({ ok: false, error: 'Invalid booking reference.' }, { status: 400 });
      }

      const record = await readPrivateJson(bookingPathFor(refId));
      if (!record) {
        return Response.json({ ok: false, error: 'Booking not found.' }, { status: 404 });
      }

      const nowIso = new Date().toISOString();

      if (action === 'confirm') {
        record.status = 'confirmed';
        record.confirmedAt = nowIso;
        await Promise.all([
          saveBookingRecord(record),
          setSlotLock(record.dateIso, record.slotId, {
            refId: record.refId,
            dateIso: record.dateIso,
            slotId: record.slotId,
            timeLabel: record.timeLabel,
            status: 'confirmed',
            confirmedAt: nowIso
          })
        ]);
        metric('admin.booking_action', 1, { outcome: 'confirmed' });
      } else {
        record.status = 'rejected';
        record.rejectedAt = nowIso;
        await Promise.all([
          saveBookingRecord(record),
          releaseSlotLock(record.dateIso, record.slotId)
        ]);
        metric('admin.booking_action', 1, { outcome: 'rejected' });
      }

      return Response.json({ ok: true, booking: record });
    }

    if (action === 'block' || action === 'unblock') {
      const dateIso = String(body?.dateIso || '').trim();
      const slotId = String(body?.slotId || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !ALLOWED_SLOTS.includes(slotId)) {
        return Response.json({ ok: false, error: 'Invalid date or time slot.' }, { status: 400 });
      }

      if (action === 'block') {
        await setSlotLock(dateIso, slotId, {
          dateIso,
          slotId,
          status: 'blocked',
          createdAt: new Date().toISOString()
        });
        metric('admin.slot_action', 1, { outcome: 'blocked' });
      } else {
        await releaseSlotLock(dateIso, slotId);
        metric('admin.slot_action', 1, { outcome: 'unblocked' });
      }

      return Response.json({ ok: true, dateIso, slotId, action });
    }

    return Response.json({ ok: false, error: 'Unknown action.' }, { status: 400 });
  } catch (err) {
    console.error('POST /api/admin-bookings failed:', err);
    metric('admin.booking_action', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Action failed. Please try again.' },
      { status: 500 }
    );
  } finally {
    metric('admin.action_duration_ms', performance.now() - startedAt);
  }
}
