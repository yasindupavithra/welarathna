import { metric } from '@vercel/functions';
import {
  buildAdminClearCookie,
  buildAdminSetCookie,
  isAdminRequest,
  signSessionToken,
  timingSafeEqualStr
} from './_lib/store.mjs';

export async function GET(request) {
  const authenticated = isAdminRequest(request);
  return Response.json(
    { ok: true, authenticated },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request) {
  try {
    const body = await request.json();
    const submittedPin = String(body?.pin || '').trim();
    const expectedPin = String(process.env.ADMIN_PIN || '').trim();

    if (!expectedPin) {
      console.error('ADMIN_PIN environment variable is missing.');
      return Response.json(
        { ok: false, error: 'Admin login is not configured.' },
        { status: 500 }
      );
    }

    if (!submittedPin || !timingSafeEqualStr(submittedPin, expectedPin)) {
      metric('admin.login', 1, { outcome: 'rejected' });
      return Response.json(
        { ok: false, error: 'Incorrect password. Please try again.' },
        { status: 401 }
      );
    }

    const token = signSessionToken();
    metric('admin.login', 1, { outcome: 'success' });

    return Response.json(
      { ok: true, authenticated: true },
      {
        headers: {
          'Set-Cookie': buildAdminSetCookie(token),
          'Cache-Control': 'no-store'
        }
      }
    );
  } catch (err) {
    console.error('POST /api/admin-auth failed:', err);
    metric('admin.login', 1, { outcome: 'error' });
    return Response.json(
      { ok: false, error: 'Login failed. Please try again.' },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  return Response.json(
    { ok: true, authenticated: false },
    {
      headers: {
        'Set-Cookie': buildAdminClearCookie(),
        'Cache-Control': 'no-store'
      }
    }
  );
}
