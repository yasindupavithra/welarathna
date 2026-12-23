import { get } from '@vercel/blob';
import { metric } from '@vercel/functions';
import { bookingPathFor, isAdminRequest, readPrivateJson } from './_lib/store.mjs';

export async function GET(request) {
  try {
    if (!isAdminRequest(request)) {
      return new Response('Unauthorized', { status: 401 });
    }

    const url = new URL(request.url);
    const refId = String(url.searchParams.get('ref') || '').trim().toUpperCase();
    if (!/^TW-\d{6}$/.test(refId)) {
      return new Response('Invalid reference', { status: 400 });
    }

    const record = await readPrivateJson(bookingPathFor(refId));
    if (!record || !record.slipPath) {
      return new Response('Receipt not found', { status: 404 });
    }

    const file = await get(record.slipPath, { access: 'private', useCache: false });
    if (!file || file.statusCode !== 200 || !file.stream) {
      return new Response('Receipt file missing', { status: 404 });
    }

    metric('admin.slip_viewed', 1, { outcome: 'success' });
    return new Response(file.stream, {
      status: 200,
      headers: {
        'Content-Type': record.slipType || file.blob?.contentType || 'application/octet-stream',
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (err) {
    console.error('GET /api/admin-slip failed:', err);
    metric('admin.slip_viewed', 1, { outcome: 'error' });
    return new Response('Failed to load receipt', { status: 500 });
  }
}
