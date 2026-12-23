import crypto from 'node:crypto';
import { metric } from '@vercel/functions';
import {
  ALLOWED_SLOTS,
  STANDARD_FEE,
  acquireSlotLock,
  releaseSlotLock,
  saveBookingRecord,
  saveSlipBlob
} from './_lib/store.mjs';

const ALLOWED_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

const MAX_SLIP_BYTES = 4 * 1024 * 1024; // 4 MB (under 4.5 MB function payload limit)

function sanitizeText(v, maxLen = 200) {
  return String(v || '').trim().slice(0, maxLen);
}

export async function POST(request) {
  const startedAt = performance.now();
  let lockAcquired = false;
  let dateIso = '';
  let slotId = '';

  try {
    const form = await request.formData();

    dateIso = sanitizeText(form.get('dateIso'), 16);
    const dateFullLabel = sanitizeText(form.get('dateFullLabel'), 80);
    slotId = sanitizeText(form.get('slotId'), 10);
    const timeLabel = sanitizeText(form.get('timeLabel'), 30);
    const clientName = sanitizeText(form.get('clientName'), 100);
    const clientWhatsApp = sanitizeText(form.get('clientWhatsApp'), 40);
    const clientEmail = sanitizeText(form.get('clientEmail'), 120);
    const method = sanitizeText(form.get('method') || 'Zoom', 50);
    const note = sanitizeText(form.get('note'), 600);
    const receipt = form.get('receipt');

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso) || !ALLOWED_SLOTS.includes(slotId)) {
      return Response.json(
        { ok: false, error: 'Please choose a valid session date and time.' },
        { status: 400 }
      );
    }

    if (!clientName || !clientWhatsApp) {
      return Response.json(
        { ok: false, error: 'Please enter your full name and WhatsApp number.' },
        { status: 400 }
      );
    }

    if (!receipt || typeof receipt === 'string' || typeof receipt.arrayBuffer !== 'function') {
      return Response.json(
        { ok: false, error: 'Please upload your bank-transfer payment slip (JPG, PNG, WebP or PDF).' },
        { status: 400 }
      );
    }

    const ext = ALLOWED_MIME[receipt.type];
    if (!ext) {
      return Response.json(
        { ok: false, error: 'Only JPG, PNG, WebP images or PDF bank slips are accepted.' },
        { status: 400 }
      );
    }

    if (receipt.size <= 0 || receipt.size > MAX_SLIP_BYTES) {
      return Response.json(
        { ok: false, error: 'Payment slip must be under 4 MB.' },
        { status: 400 }
      );
    }

    const refId = `TW-${crypto.randomInt(100000, 999999)}`;
    const nowIso = new Date().toISOString();

    // 1. Atomic slot lock — prevents double-booking even under concurrent requests
    try {
      await acquireSlotLock(dateIso, slotId, {
        refId,
        dateIso,
        slotId,
        timeLabel,
        status: 'pending',
        createdAt: nowIso
      });
      lockAcquired = true;
    } catch (lockErr) {
      if (lockErr?.code === 'SLOT_TAKEN') {
        metric('bookings.created', 1, { outcome: 'conflict' });
        return Response.json(
          {
            ok: false,
            code: 'SLOT_TAKEN',
            error: 'This time slot was just reserved by someone else. Please pick another open time.'
          },
          { status: 409 }
        );
      }
      throw lockErr;
    }

    // 2. Store payment slip privately in Vercel Blob (Singapore sin1)
    const buffer = await receipt.arrayBuffer();
    const slipPath = await saveSlipBlob(refId, ext, buffer, receipt.type);

    // 3. Persist booking record
    const record = {
      refId,
      status: 'pending',
      createdAt: nowIso,
      dateIso,
      dateFullLabel: dateFullLabel || dateIso,
      slotId,
      timeLabel: timeLabel || slotId,
      fee: STANDARD_FEE,
      clientName,
      clientWhatsApp,
      clientEmail,
      method,
      note,
      slipPath,
      slipType: receipt.type,
      slipName: sanitizeText(receipt.name || `slip.${ext}`, 120)
    };

    await saveBookingRecord(record);
    metric('bookings.created', 1, { outcome: 'success' });

    return Response.json(
      {
        ok: true,
        refId: record.refId,
        status: record.status,
        dateFullLabel: record.dateFullLabel,
        timeLabel: record.timeLabel,
        fee: record.fee
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('POST /api/book failed:', err);
    if (lockAcquired && dateIso && slotId) {
      await releaseSlotLock(dateIso, slotId);
    }
    metric('bookings.created', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Something went wrong saving your booking. Please try again.' },
      { status: 500 }
    );
  } finally {
    metric('bookings.duration_ms', performance.now() - startedAt);
  }
}
