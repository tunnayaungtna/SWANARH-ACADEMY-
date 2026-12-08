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

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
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
      return new Response(
        JSON.stringify({ success: false, error: 'Missing admin session token.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate caller session token in public.user_sessions
    const { data: sessionRow, error: sessionErr } = await supabaseAdmin
      .from('user_sessions')
      .select('session_token,user_id,role,expires_at')
      .eq('session_token', sessionToken)
      .maybeSingle();

    if (sessionErr || !sessionRow) {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid or expired session token.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (sessionRow.expires_at && new Date(String(sessionRow.expires_at)).getTime() < Date.now()) {
      return new Response(
        JSON.stringify({ success: false, error: 'Session token has expired.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const callerRole = String(sessionRow.role || '');
    if (callerRole !== 'admin' && callerRole !== 'co_admin') {
      return new Response(
        JSON.stringify({ success: false, error: 'Forbidden: Admin or Co-Admin privileges required.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'create_user' || action === 'upsert_user') {
      const payload = body.user || {};
      const targetRole = String(payload.role || 'student');
      if (callerRole === 'co_admin' && targetRole === 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Co-Admin cannot create or modify Primary Admin accounts.' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const userId = String(payload.id || `user-${targetRole}-${Date.now()}`);
      const username = String(payload.username || '').trim().toLowerCase();
      const email = String(payload.email || `${username}@swanarh.edu`).trim().toLowerCase();
      const encryptedPwd = encryptPassword(payload.password, targetRole, userId);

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

      const dbRow: Record<string, unknown> = {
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

      const { error: upsertErr } = await supabaseAdmin
        .from('profiles')
        .upsert([dbRow], { onConflict: 'id' });

      if (upsertErr) {
        return new Response(
          JSON.stringify({ success: false, error: upsertErr.message }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          user: {
            id: userId,
            name: dbRow.name,
            username,
            email,
            role: targetRole,
            phone: dbRow.phone,
            avatar: dbRow.avatar,
            title: stripPasswordMarkerFromTitle(payload.title),
            gender: payload.gender,
            address: payload.address,
            rulesAccepted: Boolean(payload.rulesAccepted),
            mustChangePassword: payload.mustChangePassword !== false,
          },
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'reset_password') {
      const targetUserId = String(body.targetUserId || body.userId || '').trim();
      const newPassword = String(body.newPassword || '').trim();
      if (!targetUserId || newPassword.length < 4) {
        return new Response(
          JSON.stringify({ success: false, error: 'Invalid targetUserId or password (min 4 chars).' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: targetRow, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetErr || !targetRow) {
        return new Response(
          JSON.stringify({ success: false, error: 'Target user not found.' }),
          { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (callerRole === 'co_admin' && String(targetRow.role) === 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Co-Admin cannot reset Primary Admin password.' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const targetRole = String(targetRow.role || 'student');
      const encryptedPwd = encryptPassword(newPassword, targetRole, targetUserId);
      const rawTitle = String(targetRow.title || '');
      const beforePwd = rawTitle.split(PASSWORD_ENC_MARKER_PREFIX)[0];
      const updatedTitle = `${beforePwd}${PASSWORD_ENC_MARKER_PREFIX}${encryptedPwd}`;

      const { error: updateErr } = await supabaseAdmin
        .from('profiles')
        .update({ title: updatedTitle })
        .eq('id', targetUserId);

      if (updateErr) {
        return new Response(
          JSON.stringify({ success: false, error: updateErr.message }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ success: true }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'delete_user') {
      const targetUserId = String(body.targetUserId || body.userId || '').trim();
      if (!targetUserId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing targetUserId.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: targetRow } = await supabaseAdmin
        .from('profiles')
        .select('id,role')
        .eq('id', targetUserId)
        .maybeSingle();

      if (callerRole === 'co_admin' && targetRow && String(targetRow.role) === 'admin') {
        return new Response(
          JSON.stringify({ success: false, error: 'Co-Admin cannot delete Primary Admin accounts.' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      await supabaseAdmin.from('user_sessions').delete().eq('user_id', targetUserId);
      const { error: delErr } = await supabaseAdmin.from('profiles').delete().eq('id', targetUserId);
      if (delErr) {
        return new Response(
          JSON.stringify({ success: false, error: delErr.message }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ success: true, deletedIds: [targetUserId] }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (action === 'delete_course') {
      const targetCourseId = String(body.targetCourseId || body.courseId || '').trim();
      if (!targetCourseId) {
        return new Response(
          JSON.stringify({ success: false, error: 'Missing targetCourseId.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { error: delCourseErr } = await supabaseAdmin
        .from('courses')
        .delete()
        .eq('id', targetCourseId);

      if (delCourseErr) {
        return new Response(
          JSON.stringify({ success: false, error: delCourseErr.message }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ success: true, deletedIds: [targetCourseId] }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: `Unsupported admin action: ${action}` }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
