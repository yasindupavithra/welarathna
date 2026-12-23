import crypto from 'node:crypto';
import { put, get, del, list } from '@vercel/blob';

const COOKIE_NAME = 'tw_admin_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 14; // 14 days

export const STANDARD_FEE = 3000;
export const ALLOWED_SLOTS = ['1000', '1130', '1400', '1600', '1830', '2030'];

function getSecret() {
  const s = process.env.ADMIN_SECRET;
  if (!s) throw new Error('ADMIN_SECRET is not configured');
  return s;
}

export function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken() {
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE;
  const payload = `admin.${exp}`;
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'admin') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');
  return timingSafeEqualStr(parts[2], expected);
}

export function parseCookieHeader(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function isAdminRequest(request) {
  try {
    const cookies = parseCookieHeader(request.headers.get('cookie'));
    return verifySessionToken(cookies[COOKIE_NAME]);
  } catch (err) {
    console.error('Admin auth check failed:', err);
    return false;
  }
}

export function buildAdminSetCookie(token) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_MAX_AGE}`;
}

export function buildAdminClearCookie() {
  return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`;
}

export function lockPathFor(dateIso, slotId) {
  return `locks/${dateIso}__${slotId}.json`;
}

export function bookingPathFor(refId) {
  return `bookings/${refId}.json`;
}

export async function readPrivateJson(pathname) {
  try {
    const result = await get(pathname, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    return JSON.parse(text);
  } catch (err) {
    if (err?.status === 404 || /not found/i.test(String(err?.message || ''))) {
      return null;
    }
    throw err;
  }
}

export async function listPrefixAll(prefix) {
  const all = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 500 });
    all.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return all;
}

export async function listLockedSlotKeys() {
  const blobs = await listPrefixAll('locks/');
  const keys = [];
  for (const b of blobs) {
    const m = /^locks\/(\d{4}-\d{2}-\d{2})__(\d{4})\.json$/.exec(b.pathname);
    if (m) keys.push(`${m[1]}__${m[2]}`);
  }
  return keys;
}

export async function acquireSlotLock(dateIso, slotId, payload) {
  try {
    return await put(lockPathFor(dateIso, slotId), JSON.stringify(payload), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: 'application/json'
    });
  } catch (err) {
    const msg = String(err?.message || '');
    if (/already exists|conflict|overwrite/i.test(msg)) {
      const conflictErr = new Error('SLOT_TAKEN');
      conflictErr.code = 'SLOT_TAKEN';
      throw conflictErr;
    }
    throw err;
  }
}

export async function setSlotLock(dateIso, slotId, payload) {
  return put(lockPathFor(dateIso, slotId), JSON.stringify(payload), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json'
  });
}

export async function releaseSlotLock(dateIso, slotId) {
  try {
    await del(lockPathFor(dateIso, slotId));
  } catch (err) {
    console.error('Failed to release lock:', dateIso, slotId, err);
  }
}

export async function saveBookingRecord(record) {
  return put(bookingPathFor(record.refId), JSON.stringify(record), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json'
  });
}

export async function saveSlipBlob(refId, ext, arrayBuffer, contentType) {
  const pathname = `slips/${refId}.${ext}`;
  await put(pathname, arrayBuffer, {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType
  });
  return pathname;
}

export async function fetchAllBookings() {
  const blobs = await listPrefixAll('bookings/');
  const records = await Promise.all(
    blobs.map(async (b) => {
      try {
        return await readPrivateJson(b.pathname);
      } catch (err) {
        console.error('Failed reading booking blob:', b.pathname, err);
        return null;
      }
    })
  );
  return records
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
}

export async function fetchBlockedLocks() {
  const blobs = await listPrefixAll('locks/');
  const locks = await Promise.all(
    blobs.map(async (b) => {
      try {
        const data = await readPrivateJson(b.pathname);
        if (data && data.status === 'blocked') {
          return data;
        }
        return null;
      } catch (err) {
        console.error('Failed reading lock blob:', b.pathname, err);
        return null;
      }
    })
  );
  return locks.filter(Boolean);
}
