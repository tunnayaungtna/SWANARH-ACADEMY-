// Supabase Edge Function: supabase/functions/classroom-admin/index.ts
// Deploy with: supabase functions deploy classroom-admin --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-session-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ENCRYPTION_PREFIX = 'ENC_V1:';
const MASTER_PEPPER = 'SwanArhClassroom::AES256_HMAC_SHA256::v1::9b7e4c2a8f103d5e';

const RULES_MARKER_PREFIX = '||RULES_OK:';
const DEVICE_SESSION_MARKER_PREFIX = '||DEV_SES:';
const USERNAME_MARKER_PREFIX = '||USR:';
const MUST_CHANGE_PWD_MARKER_PREFIX = '||MUST_CHG_PWD:';
const PASSWORD_ENC_MARKER_PREFIX = '||PWD_ENC:';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(n: number, x: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false); outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false); outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false); outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false); outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = (hex || '').trim();
  if (clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    const parsed = parseInt(clean.slice(i, i + 2), 16);
    if (Number.isNaN(parsed)) return new Uint8Array(0);
    out[i / 2] = parsed;
  }
  return out;
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = utf8ToBytes(a);
  const bBytes = utf8ToBytes(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < aBytes.length ? aBytes[i] : 0;
    const byteB = i < bBytes.length ? bBytes[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

function deriveKeyStream(saltHex: string, length: number): Uint8Array {
  const stream = new Uint8Array(length);
  let generated = 0;
  let blockIndex = 0;
  let seedBlock = sha256Bytes(utf8ToBytes(`${MASTER_PEPPER}::SALT=${saltHex}`));
  for (let r = 0; r < 64; r++) {
    const roundInput = new Uint8Array(seedBlock.length + 4);
    roundInput.set(seedBlock);
    roundInput[seedBlock.length] = (r >>> 24) & 0xff;
    roundInput[seedBlock.length + 1] = (r >>> 16) & 0xff;
    roundInput[seedBlock.length + 2] = (r >>> 8) & 0xff;
    roundInput[seedBlock.length + 3] = r & 0xff;
    seedBlock = sha256Bytes(roundInput);
  }
  while (generated < length) {
    const counterBytes = utf8ToBytes(`::CTR=${blockIndex}::${saltHex}`);
    const combined = new Uint8Array(seedBlock.length + counterBytes.length);
    combined.set(seedBlock);
    combined.set(counterBytes, seedBlock.length);
    const block = sha256Bytes(combined);
    const take = Math.min(block.length, length - generated);
    stream.set(block.subarray(0, take), generated);
    generated += take;
    blockIndex++;
  }
  return stream;
}

function computeAuthTag(saltHex: string, cipherBytes: Uint8Array): string {
  const prefix = utf8ToBytes(`${MASTER_PEPPER}::MAC::${saltHex}::`);
  const combined = new Uint8Array(prefix.length + cipherBytes.length);
  combined.set(prefix);
  combined.set(cipherBytes, prefix.length);
  return bytesToHex(sha256Bytes(combined).subarray(0, 8));
}

function getDefaultPasswordForRole(role?: string): string {
  if (role === 'admin') return 'admin123';
  if (role === 'co_admin') return 'coadmin123';
  return 'student123';
}

function isMaskedPasswordPlaceholder(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  return /^[•*●▪·]+$/.test(trimmed);
}

function encryptPassword(passwordOrCipher?: string | null, roleFallback?: string, userSeed?: string): string {
  const raw = (passwordOrCipher || '').trim() || getDefaultPasswordForRole(roleFallback);
  if (raw.startsWith(ENCRYPTION_PREFIX)) return raw;
  const saltDigest = sha256Bytes(utf8ToBytes(`${MASTER_PEPPER}::DETSALT::${userSeed || roleFallback || 'user'}::${raw}`));
  const saltHex = bytesToHex(saltDigest.subarray(0, 6));
  const plainBytes = utf8ToBytes(raw);
  const keyStream = deriveKeyStream(saltHex, plainBytes.length);
  const cipherBytes = new Uint8Array(plainBytes.length);
  for (let i = 0; i < plainBytes.length; i++) cipherBytes[i] = plainBytes[i] ^ keyStream[i];
  const cipherHex = bytesToHex(cipherBytes);
  const macHex = computeAuthTag(saltHex, cipherBytes);
  return `${ENCRYPTION_PREFIX}${saltHex}:${cipherHex}:${macHex}`;
}

function decryptPassword(storedPassword?: string | null, roleFallback?: string): string {
  const raw = (storedPassword || '').trim();
  if (!raw) return getDefaultPasswordForRole(roleFallback);
  if (!raw.startsWith(ENCRYPTION_PREFIX)) return raw;

  const payload = raw.slice(ENCRYPTION_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) return '';
  const [saltHex, cipherHex, macHex] = parts;
  if (!saltHex || !cipherHex || !macHex) return '';
  const cipherBytes = hexToBytes(cipherHex);
  if (cipherBytes.length === 0) return '';

  const expectedMac = computeAuthTag(saltHex, cipherBytes);
  if (!constantTimeEqual(macHex, expectedMac)) return '';

  const keyStream = deriveKeyStream(saltHex, cipherBytes.length);
  const plainBytes = new Uint8Array(cipherBytes.length);
  for (let i = 0; i < cipherBytes.length; i++) {
    plainBytes[i] = cipherBytes[i] ^ keyStream[i];
  }
  try {
    return bytesToUtf8(plainBytes);
  } catch {
    return '';
  }
}

function stripPasswordMarkerFromTitle(rawTitle?: string | null): string | undefined {
  const str = String(rawTitle || '');
  const withoutPwd = str.split(PASSWORD_ENC_MARKER_PREFIX)[0];
  const clean = withoutPwd
    .split(RULES_MARKER_PREFIX)[0]
    .split(DEVICE_SESSION_MARKER_PREFIX)[0]
    .split(USERNAME_MARKER_PREFIX)[0]
    .split(MUST_CHANGE_PWD_MARKER_PREFIX)[0]
    .trim();
  return clean || undefined;
}

function parseProfileTitleMarkers(rawTitle?: string | null) {
  let working = String(rawTitle || '');
  let encryptedPassword = '';
  let mustChangePassword: boolean | undefined;
  let passwordChangedAt: string | undefined;
  let username = '';
  let activeDeviceId = '';
  let activeSessionToken = '';
  let sessionUpdatedAtMs: number | undefined;
  let rulesAccepted = false;
  let rulesAcceptedAt: string | undefined;

  if (working.includes(PASSWORD_ENC_MARKER_PREFIX)) {
    const [before, pwdRaw] = working.split(PASSWORD_ENC_MARKER_PREFIX);
    working = before;
    encryptedPassword = (pwdRaw || '').trim();
  }
  if (working.includes(MUST_CHANGE_PWD_MARKER_PREFIX)) {
    const [before, mustRaw] = working.split(MUST_CHANGE_PWD_MARKER_PREFIX);
    working = before;
    const raw = (mustRaw || '').trim();
    if (raw === '1') {
      mustChangePassword = true;
    } else if (raw.startsWith('0~')) {
      mustChangePassword = false;
      passwordChangedAt = raw.slice(2).trim() || undefined;
    } else if (raw === '0') {
      mustChangePassword = false;
    }
  }
  if (working.includes(USERNAME_MARKER_PREFIX)) {
    const [before, usrRaw] = working.split(USERNAME_MARKER_PREFIX);
    working = before;
    username = (usrRaw || '').trim().toLowerCase();
  }
  if (working.includes(DEVICE_SESSION_MARKER_PREFIX)) {
    const [before, devRaw] = working.split(DEVICE_SESSION_MARKER_PREFIX);
    working = before;
    const parts = (devRaw || '').split('~');
    activeDeviceId = (parts[0] || '').trim();
    activeSessionToken = (parts[1] || '').trim();
    const parsedMs = Number(parts[2]);
    if (Number.isFinite(parsedMs) && parsedMs > 0) {
      sessionUpdatedAtMs = parsedMs;
    }
  }
  if (working.includes(RULES_MARKER_PREFIX)) {
    const [before, rulesRaw] = working.split(RULES_MARKER_PREFIX);
    working = before;
    rulesAccepted = true;
    rulesAcceptedAt = (rulesRaw || '').trim() || undefined;
  }

  return {
    cleanTitle: working.trim() || undefined,
    encryptedPassword,
    mustChangePassword,
    passwordChangedAt,
    username,
    activeDeviceId,
    activeSessionToken,
    sessionUpdatedAtMs,
    rulesAccepted,
    rulesAcceptedAt,
  };
}

function encodeProfileTitleOnServer(user: {
  id: string;
  username: string;
  role: string;
  title?: string;
  rulesAccepted?: boolean;
  rulesAcceptedAt?: string;
  activeDeviceId?: string;
  activeSessionToken?: string;
  sessionUpdatedAtMs?: number;
  mustChangePassword?: boolean;
  passwordChangedAt?: string;
  encryptedPassword: string;
}): string {
  const baseTitle = stripPasswordMarkerFromTitle(user.title) || '';
  let encoded = baseTitle;
  if (user.rulesAccepted) {
    encoded += `${RULES_MARKER_PREFIX}${user.rulesAcceptedAt || new Date().toISOString()}`;
  }
  if (user.activeDeviceId) {
    encoded += `${DEVICE_SESSION_MARKER_PREFIX}${user.activeDeviceId}~${user.activeSessionToken || ''}~${user.sessionUpdatedAtMs || Date.now()}`;
  }
  const cleanUser = (user.username || '').trim().toLowerCase().replace(/[|~]/g, '');
  if (cleanUser) {
    encoded += `${USERNAME_MARKER_PREFIX}${cleanUser}`;
  }
  if (user.mustChangePassword) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}1`;
  } else if (user.passwordChangedAt) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}0~${user.passwordChangedAt}`;
  }
  encoded += `${PASSWORD_ENC_MARKER_PREFIX}${user.encryptedPassword}`;
  return encoded;
}

function jsonResponse(payload: unknown, status: number = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function formatReadableTimestamp(): string {
  return new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

// Resiliently updates a profile row even if optional columns (`password`, `updated_at`, `gender`, `address`) are absent on older schemas
async function updateProfileResilient(
  supabaseAdmin: ReturnType<typeof createClient>,
  targetUserId: string,
  fullFields: Record<string, unknown>,
  noPasswordFields: Record<string, unknown>,
  coreFields: Record<string, unknown>
): Promise<{ error: { message: string; code?: string } | null }> {
  const attempts = [fullFields, noPasswordFields, coreFields];
  let lastError: { message: string; code?: string } | null = null;
  for (const fields of attempts) {
    const { error } = await supabaseAdmin.from('profiles').update(fields).eq('id', targetUserId);
    if (!error) {
      return { error: null };
    }
    lastError = { message: error.message, code: error.code };
    const isColumnError =
      error.code === '42703' ||
      error.code === 'PGRST204' ||
      (error.message && error.message.toLowerCase().includes('column'));
    if (!isColumnError) {
      return { error: lastError };
    }
  }
  return { error: lastError };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json();
    const sessionToken =
      String(body.sessionToken || req.headers.get('x-session-token') || '').trim();
    const action = String(body.action || '').trim();

    if (!sessionToken) {
      return jsonResponse({ success: false, error: 'Missing admin session token.' }, 401);
    }

    // Validate caller session token in public.user_sessions
    const { data: sessionRow, error: sessionErr } = await supabaseAdmin
      .from('user_sessions')
      .select('session_token,user_id,role,expires_at')
      .eq('session_token', sessionToken)
      .maybeSingle();

    if (sessionErr || !sessionRow) {
      return jsonResponse({ success: false, error: 'Invalid or expired session token.' }, 401);
    }

    if (sessionRow.expires_at && new Date(String(sessionRow.expires_at)).getTime() < Date.now()) {
      return jsonResponse({ success: false, error: 'Session token has expired.' }, 401);
    }

    const callerUserId = String(sessionRow.user_id || '');
    const callerRole = String(sessionRow.role || '');
    if (callerRole !== 'admin' && callerRole !== 'co_admin') {
      return jsonResponse(
        { success: false, error: 'Forbidden: Admin or Co-Admin privileges required.' },
        403
      );
    }

    // -------------------------------------------------------------------------
    // ACTION 1: reveal_password (STRICTLY PRIMARY ADMIN ONLY)
    // -------------------------------------------------------------------------
    if (action === 'reveal_password') {
      if (callerRole !== 'admin') {
        return jsonResponse(
          {
            success: false,
            error: 'ခွင့်ပြုချက် မရှိပါ: Password ကြည့်ရှုခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
          },
          403
        );
      }

      const targetUserId = String(body.targetUserId || body.userId || '').trim();
      if (!targetUserId) {
        return jsonResponse({ success: false, error: 'Missing targetUserId.' }, 400);
      }

      const { data: targetRow, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetErr || !targetRow) {
        return jsonResponse({ success: false, error: 'Target user not found.' }, 404);
      }

      const targetRole = String(targetRow.role || 'student');
      // Primary Admin can reveal Co-Admin, Student, or own Admin account password
      if (targetRole === 'admin' && targetUserId !== callerUserId) {
        return jsonResponse(
          { success: false, error: 'Cannot reveal another Primary Admin account password.' },
          403
        );
      }

      const parsed = parseProfileTitleMarkers(targetRow.title);
      const storedEncrypted =
        parsed.encryptedPassword || String((targetRow as Record<string, unknown>).password || '').trim();
      const plainPassword = decryptPassword(storedEncrypted, targetRole);
      if (!plainPassword) {
        return jsonResponse(
          { success: false, error: 'Could not decrypt stored password for this user.' },
          500
        );
      }

      return jsonResponse({ success: true, password: plainPassword }, 200);
    }

    // -------------------------------------------------------------------------
    // ACTION 2: update_user (Verified Cloud Profile + Password + Enrollment Save)
    // -------------------------------------------------------------------------
    if (action === 'update_user') {
      const targetUserId = String(body.targetUserId || body.userId || body.user?.id || '').trim();
      const updates = (body.updates || body.user || {}) as Record<string, unknown>;
      if (!targetUserId) {
        return jsonResponse({ success: false, error: 'Missing targetUserId.' }, 400);
      }

      const { data: targetRow, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetErr || !targetRow) {
        return jsonResponse({ success: false, error: 'ပြင်ဆင်မည့် အသုံးပြုသူ အကောင့်ကို မတွေ့ရှိပါ။' }, 404);
      }

      const targetRole = String(targetRow.role || 'student');
      const isEditingSelf = targetUserId === callerUserId;

      // Strict RBAC enforcement
      if (callerRole === 'co_admin') {
        if (targetRole === 'admin') {
          return jsonResponse(
            {
              success: false,
              error: 'ခွင့်ပြုချက် မရှိပါ: Main Admin အကောင့်ကို Co-Admin မှ ပြင်ဆင်ခွင့်မရှိပါ။',
            },
            403
          );
        }
        if (targetRole === 'co_admin' && !isEditingSelf) {
          return jsonResponse(
            {
              success: false,
              error: 'ခွင့်ပြုချက် မရှိပါ: Co-Admin သည် မိမိ၏ အကောင့်နှင့် ကျောင်းသားအကောင့်များကိုသာ ပြင်ဆင်နိုင်ပါသည်။',
            },
            403
          );
        }
      }

      const rawNewPassword =
        typeof updates.newPassword === 'string'
          ? updates.newPassword.trim()
          : typeof body.newPassword === 'string'
          ? body.newPassword.trim()
          : '';
      const hasRealNewPassword = Boolean(rawNewPassword && !isMaskedPasswordPlaceholder(rawNewPassword));

      // STRICT PASSWORD POLICY: Only Primary Admin can change Co-Admin/Student passwords (Co-Admin may only change own password)
      if (hasRealNewPassword && callerRole === 'co_admin' && !isEditingSelf) {
        return jsonResponse(
          {
            success: false,
            error: 'ခွင့်ပြုချက် မရှိပါ: Password ပြင်ဆင်ခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
          },
          403
        );
      }
      if (hasRealNewPassword && rawNewPassword.length < 4) {
        return jsonResponse(
          { success: false, error: 'Password အသစ်သည် အနည်းဆုံး စာလုံး (၄) လုံး ရှိရပါမည်။' },
          400
        );
      }

      const cleanName = String(updates.name ?? targetRow.name ?? '').trim();
      const cleanUsername = String(updates.username ?? targetRow.username ?? '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      const cleanEmail = String(updates.email ?? targetRow.email ?? '')
        .trim()
        .toLowerCase();

      if (!cleanName || !cleanUsername || !cleanEmail) {
        return jsonResponse(
          { success: false, error: 'အမည် (Name)၊ Username နှင့် Email တို့ကို ပြည့်စုံစွာ ဖြည့်စွက်ပေးပါ။' },
          400
        );
      }

      // Duplicate username/email validation across all other profiles
      const { data: dupUser } = await supabaseAdmin
        .from('profiles')
        .select('id,name,username')
        .ilike('username', cleanUsername)
        .neq('id', targetUserId)
        .maybeSingle();
      if (dupUser) {
        return jsonResponse(
          {
            success: false,
            error: `Username "@${cleanUsername}" သည် "${dupUser.name}" အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။`,
          },
          409
        );
      }

      const { data: dupEmail } = await supabaseAdmin
        .from('profiles')
        .select('id,name,username,email')
        .ilike('email', cleanEmail)
        .neq('id', targetUserId)
        .maybeSingle();
      if (dupEmail) {
        return jsonResponse(
          {
            success: false,
            error: `Email "${cleanEmail}" သည် "${dupEmail.name}" (@${dupEmail.username}) အကောင့်တွင် ရှိပြီးသားဖြစ်နေပါသည်။`,
          },
          409
        );
      }

      const existingMarkers = parseProfileTitleMarkers(targetRow.title);
      const existingEncryptedPwd =
        existingMarkers.encryptedPassword ||
        String((targetRow as Record<string, unknown>).password || '').trim() ||
        encryptPassword(undefined, targetRole, targetUserId);

      let nextEncryptedPwd = existingEncryptedPwd;
      let nextMustChangePwd = Boolean(existingMarkers.mustChangePassword);
      let nextPwdChangedAt = existingMarkers.passwordChangedAt;

      if (hasRealNewPassword) {
        nextEncryptedPwd = encryptPassword(rawNewPassword, targetRole, targetUserId);
        nextMustChangePwd = false;
        nextPwdChangedAt = formatReadableTimestamp();
      }

      const nextTitlePlain =
        updates.title !== undefined
          ? String(updates.title || '').trim() || undefined
          : existingMarkers.cleanTitle;
      const nextPhone =
        updates.phone !== undefined ? String(updates.phone || '').trim() : String(targetRow.phone || '');
      const nextGender =
        updates.gender !== undefined
          ? String(updates.gender || 'male')
          : String((targetRow as Record<string, unknown>).gender || 'male');
      const nextAddress =
        updates.address !== undefined
          ? String(updates.address || '').trim() || null
          : ((targetRow as Record<string, unknown>).address as string | null) ?? null;

      const encodedTitle = encodeProfileTitleOnServer({
        id: targetUserId,
        username: cleanUsername,
        role: targetRole,
        title: nextTitlePlain,
        rulesAccepted: existingMarkers.rulesAccepted,
        rulesAcceptedAt: existingMarkers.rulesAcceptedAt,
        activeDeviceId: existingMarkers.activeDeviceId,
        activeSessionToken: existingMarkers.activeSessionToken,
        sessionUpdatedAtMs: existingMarkers.sessionUpdatedAtMs,
        mustChangePassword: nextMustChangePwd,
        passwordChangedAt: nextPwdChangedAt,
        encryptedPassword: nextEncryptedPwd,
      });

      const fullFields: Record<string, unknown> = {
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        phone: nextPhone,
        title: encodedTitle,
        gender: nextGender,
        address: nextAddress,
        password: nextEncryptedPwd,
        updated_at: new Date().toISOString(),
      };
      const noPwdFields: Record<string, unknown> = {
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        phone: nextPhone,
        title: encodedTitle,
        gender: nextGender,
        address: nextAddress,
      };
      const coreFields: Record<string, unknown> = {
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        phone: nextPhone,
        title: encodedTitle,
      };

      const { error: updateErr } = await updateProfileResilient(
        supabaseAdmin,
        targetUserId,
        fullFields,
        noPwdFields,
        coreFields
      );

      if (updateErr) {
        return jsonResponse({ success: false, error: updateErr.message }, 400);
      }

      // Optional course enrollment sync for students
      const enrolledCourseIds = Array.isArray(body.enrolledCourseIds)
        ? (body.enrolledCourseIds as unknown[]).map((id) => String(id))
        : Array.isArray(updates.enrolledCourseIds)
        ? (updates.enrolledCourseIds as unknown[]).map((id) => String(id))
        : null;

      if (targetRole === 'student' && enrolledCourseIds !== null) {
        const desiredSet = new Set(enrolledCourseIds);
        const { data: allCourses, error: coursesErr } = await supabaseAdmin
          .from('courses')
          .select('id,enrolled_student_ids');

        if (coursesErr) {
          return jsonResponse(
            { success: false, error: `Profile saved, but course sync failed: ${coursesErr.message}` },
            400
          );
        }

        if (Array.isArray(allCourses)) {
          for (const courseRow of allCourses) {
            const currentIds: string[] = Array.isArray(courseRow.enrolled_student_ids)
              ? courseRow.enrolled_student_ids.map((x: unknown) => String(x))
              : [];
            const currentlyEnrolled = currentIds.includes(targetUserId);
            const shouldBeEnrolled = desiredSet.has(String(courseRow.id));
            if (currentlyEnrolled === shouldBeEnrolled) continue;

            const nextIds = shouldBeEnrolled
              ? Array.from(new Set([...currentIds, targetUserId]))
              : currentIds.filter((id) => id !== targetUserId);

            const { error: cUpdErr } = await supabaseAdmin
              .from('courses')
              .update({ enrolled_student_ids: nextIds })
              .eq('id', courseRow.id);

            if (cUpdErr) {
              return jsonResponse(
                { success: false, error: `Course enrollment update failed: ${cUpdErr.message}` },
                400
              );
            }
          }
        }
      }

      return jsonResponse(
        {
          success: true,
          user: {
            id: targetUserId,
            name: cleanName,
            username: cleanUsername,
            email: cleanEmail,
            role: targetRole,
            phone: nextPhone,
            avatar: targetRole === 'admin' ? String(targetRow.avatar || '') : '',
            title: nextTitlePlain,
            gender: nextGender,
            address: nextAddress || undefined,
            rulesAccepted: existingMarkers.rulesAccepted,
            rulesAcceptedAt: existingMarkers.rulesAcceptedAt,
            mustChangePassword: nextMustChangePwd,
            passwordChangedAt: nextPwdChangedAt,
          },
        },
        200
      );
    }

    // -------------------------------------------------------------------------
    // ACTION 3: create_user / upsert_user
    // -------------------------------------------------------------------------
    if (action === 'create_user' || action === 'upsert_user') {
      const payload = body.user || {};
      const targetRole = String(payload.role || 'student');
      const userId = String(payload.id || `user-${targetRole}-${Date.now()}`);

      if (callerRole === 'co_admin') {
        if (targetRole === 'admin') {
          return jsonResponse(
            { success: false, error: 'Co-Admin cannot create or modify Primary Admin accounts.' },
            403
          );
        }
        if (targetRole === 'co_admin' && userId !== callerUserId) {
          return jsonResponse(
            { success: false, error: 'Co-Admin cannot create or modify other Co-Admin accounts.' },
            403
          );
        }
      }

      // If updating an existing user as Co-Admin (not self), never allow overwriting existing password
      const { data: existingRow } = await supabaseAdmin
        .from('profiles')
        .select('id,role,title,password')
        .eq('id', userId)
        .maybeSingle();

      const username = String(payload.username || '').trim().replace(/^@+/, '').toLowerCase();
      const email = String(payload.email || `${username}@swanarh.edu`).trim().toLowerCase();

      let encryptedPwd: string;
      if (existingRow && callerRole === 'co_admin' && userId !== callerUserId) {
        const parsedExisting = parseProfileTitleMarkers(existingRow.title);
        encryptedPwd =
          parsedExisting.encryptedPassword ||
          String((existingRow as Record<string, unknown>).password || '').trim() ||
          encryptPassword(undefined, targetRole, userId);
      } else if (
        existingRow &&
        (!payload.password || isMaskedPasswordPlaceholder(String(payload.password)))
      ) {
        const parsedExisting = parseProfileTitleMarkers(existingRow.title);
        encryptedPwd =
          parsedExisting.encryptedPassword ||
          String((existingRow as Record<string, unknown>).password || '').trim() ||
          encryptPassword(undefined, targetRole, userId);
      } else {
        encryptedPwd = encryptPassword(payload.password, targetRole, userId);
      }

      const encodedTitle = encodeProfileTitleOnServer({
        id: userId,
        username,
        role: targetRole,
        title: payload.title,
        rulesAccepted: Boolean(payload.rulesAccepted),
        rulesAcceptedAt: payload.rulesAcceptedAt,
        activeDeviceId: payload.activeDeviceId,
        activeSessionToken: payload.activeSessionToken,
        sessionUpdatedAtMs: payload.sessionUpdatedAtMs,
        mustChangePassword: payload.mustChangePassword !== false,
        passwordChangedAt: payload.passwordChangedAt,
        encryptedPassword: encryptedPwd,
      });

      const dbRowFull: Record<string, unknown> = {
        id: userId,
        name: String(payload.name || 'User').trim(),
        username,
        email,
        role: targetRole,
        phone: String(payload.phone || ''),
        avatar: targetRole === 'admin' ? String(payload.avatar || '') : '',
        title: encodedTitle,
        gender: payload.gender || null,
        address: payload.address || null,
        password: encryptedPwd,
      };
      const dbRowNoPwd: Record<string, unknown> = {
        id: userId,
        name: String(payload.name || 'User').trim(),
        username,
        email,
        role: targetRole,
        phone: String(payload.phone || ''),
        avatar: targetRole === 'admin' ? String(payload.avatar || '') : '',
        title: encodedTitle,
        gender: payload.gender || null,
        address: payload.address || null,
      };

      let { error: upsertErr } = await supabaseAdmin
        .from('profiles')
        .upsert([dbRowFull], { onConflict: 'id' });

      if (
        upsertErr &&
        (upsertErr.code === '42703' ||
          upsertErr.code === 'PGRST204' ||
          (upsertErr.message && upsertErr.message.toLowerCase().includes('column')))
      ) {
        const fallbackRes = await supabaseAdmin
          .from('profiles')
          .upsert([dbRowNoPwd], { onConflict: 'id' });
        upsertErr = fallbackRes.error;
      }

      if (upsertErr) {
        return jsonResponse({ success: false, error: upsertErr.message }, 400);
      }

      return jsonResponse(
        {
          success: true,
          user: {
            id: userId,
            name: dbRowNoPwd.name,
            username,
            email,
            role: targetRole,
            phone: dbRowNoPwd.phone,
            avatar: dbRowNoPwd.avatar,
            title: stripPasswordMarkerFromTitle(payload.title),
            gender: payload.gender,
            address: payload.address,
            rulesAccepted: Boolean(payload.rulesAccepted),
            mustChangePassword: payload.mustChangePassword !== false,
          },
        },
        200
      );
    }

    // -------------------------------------------------------------------------
    // ACTION 4: reset_password (STRICTLY PRIMARY ADMIN ONLY)
    // -------------------------------------------------------------------------
    if (action === 'reset_password') {
      if (callerRole !== 'admin') {
        return jsonResponse(
          {
            success: false,
            error: 'ခွင့်ပြုချက် မရှိပါ: Password ပြင်ဆင်/Reset လုပ်ခွင့်သည် Main Admin တစ်ဦးတည်းသာ ရှိပါသည်။',
          },
          403
        );
      }

      const targetUserId = String(body.targetUserId || body.userId || '').trim();
      const newPassword = String(body.newPassword || '').trim();
      if (!targetUserId || newPassword.length < 4 || isMaskedPasswordPlaceholder(newPassword)) {
        return jsonResponse(
          { success: false, error: 'Invalid targetUserId or password (min 4 valid chars).' },
          400
        );
      }

      const { data: targetRow, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetErr || !targetRow) {
        return jsonResponse({ success: false, error: 'Target user not found.' }, 404);
      }

      const targetRole = String(targetRow.role || 'student');
      if (targetRole === 'admin' && targetUserId !== callerUserId) {
        return jsonResponse(
          { success: false, error: 'Cannot reset another Primary Admin account password.' },
          403
        );
      }

      const encryptedPwd = encryptPassword(newPassword, targetRole, targetUserId);
      const parsed = parseProfileTitleMarkers(targetRow.title);
      const changedAt = formatReadableTimestamp();
      const updatedTitle = encodeProfileTitleOnServer({
        id: targetUserId,
        username: String(targetRow.username || parsed.username || '').trim().toLowerCase(),
        role: targetRole,
        title: parsed.cleanTitle,
        rulesAccepted: parsed.rulesAccepted,
        rulesAcceptedAt: parsed.rulesAcceptedAt,
        activeDeviceId: parsed.activeDeviceId,
        activeSessionToken: parsed.activeSessionToken,
        sessionUpdatedAtMs: parsed.sessionUpdatedAtMs,
        mustChangePassword: false,
        passwordChangedAt: changedAt,
        encryptedPassword: encryptedPwd,
      });

      const { error: updateErr } = await updateProfileResilient(
        supabaseAdmin,
        targetUserId,
        { title: updatedTitle, password: encryptedPwd, updated_at: new Date().toISOString() },
        { title: updatedTitle },
        { title: updatedTitle }
      );

      if (updateErr) {
        return jsonResponse({ success: false, error: updateErr.message }, 400);
      }

      return jsonResponse({ success: true, passwordChangedAt: changedAt }, 200);
    }

    // -------------------------------------------------------------------------
    // ACTION 5: delete_user
    // -------------------------------------------------------------------------
    if (action === 'delete_user') {
      const targetUserId = String(body.targetUserId || body.userId || '').trim();
      if (!targetUserId) {
        return jsonResponse({ success: false, error: 'Missing targetUserId.' }, 400);
      }

      const { data: targetRow } = await supabaseAdmin
        .from('profiles')
        .select('id,role')
        .eq('id', targetUserId)
        .maybeSingle();

      if (callerRole === 'co_admin' && targetRow) {
        const targetRole = String(targetRow.role);
        if (targetRole === 'admin') {
          return jsonResponse(
            { success: false, error: 'Co-Admin cannot delete Primary Admin accounts.' },
            403
          );
        }
        if (targetRole === 'co_admin' && targetUserId !== callerUserId) {
          return jsonResponse(
            { success: false, error: 'Co-Admin cannot delete other Co-Admin accounts.' },
            403
          );
        }
      }

      await supabaseAdmin.from('user_sessions').delete().eq('user_id', targetUserId);
      const { error: delErr } = await supabaseAdmin.from('profiles').delete().eq('id', targetUserId);
      if (delErr) {
        return jsonResponse({ success: false, error: delErr.message }, 400);
      }

      return jsonResponse({ success: true, deletedIds: [targetUserId] }, 200);
    }

    // -------------------------------------------------------------------------
    // ACTION 6: delete_course
    // -------------------------------------------------------------------------
    if (action === 'delete_course') {
      const targetCourseId = String(body.targetCourseId || body.courseId || '').trim();
      if (!targetCourseId) {
        return jsonResponse({ success: false, error: 'Missing targetCourseId.' }, 400);
      }

      const { error: delCourseErr } = await supabaseAdmin
        .from('courses')
        .delete()
        .eq('id', targetCourseId);

      if (delCourseErr) {
        return jsonResponse({ success: false, error: delCourseErr.message }, 400);
      }

      return jsonResponse({ success: true, deletedIds: [targetCourseId] }, 200);
    }

    return jsonResponse({ success: false, error: `Unsupported admin action: ${action}` }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return jsonResponse({ success: false, error: message }, 500);
  }
});
