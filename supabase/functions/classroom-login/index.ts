// Supabase Edge Function: supabase/functions/classroom-login/index.ts
// Deploy with: supabase functions deploy classroom-login --no-verify-jwt

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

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
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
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

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    const byte = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    if (Number.isNaN(byte)) return new Uint8Array(0);
    out[i] = byte;
  }
  return out;
}

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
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
  const digest = sha256Bytes(combined);
  return bytesToHex(digest.subarray(0, 8));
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

function getDefaultPasswordForRole(role?: string): string {
  if (role === 'admin') return 'admin123';
  if (role === 'co_admin') return 'coadmin123';
  return 'student123';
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

function verifyPassword(inputPlain: string, storedPassword?: string | null, roleFallback?: string): boolean {
  const cleanInput = (inputPlain || '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim();
  if (!cleanInput) return false;
  const actualPlain = decryptPassword(storedPassword, roleFallback)
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
    .trim();
  if (!actualPlain) return false;
  return constantTimeEqual(cleanInput, actualPlain);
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
    if (pwdRaw && pwdRaw.trim()) encryptedPassword = pwdRaw.trim();
  }
  if (working.includes(MUST_CHANGE_PWD_MARKER_PREFIX)) {
    const [before, mcpRaw] = working.split(MUST_CHANGE_PWD_MARKER_PREFIX);
    working = before;
    if (mcpRaw) {
      const trimmed = mcpRaw.trim();
      if (trimmed === '1') mustChangePassword = true;
      else if (trimmed.startsWith('0')) {
        mustChangePassword = false;
        const [, stamp] = trimmed.split('~');
        if (stamp && stamp.trim()) passwordChangedAt = stamp.trim();
      }
    }
  }
  if (working.includes(USERNAME_MARKER_PREFIX)) {
    const [before, usrRaw] = working.split(USERNAME_MARKER_PREFIX);
    working = before;
    if (usrRaw && usrRaw.trim()) username = usrRaw.trim().toLowerCase();
  }
  if (working.includes(DEVICE_SESSION_MARKER_PREFIX)) {
    const [before, sesRaw] = working.split(DEVICE_SESSION_MARKER_PREFIX);
    working = before;
    if (sesRaw) {
      const [devId, tok, tsStr] = sesRaw.trim().split('~');
      if (devId) activeDeviceId = devId.trim();
      if (tok) activeSessionToken = tok.trim();
      const ts = Number(tsStr);
      if (Number.isFinite(ts) && ts > 0) sessionUpdatedAtMs = ts;
    }
  }
  if (working.includes(RULES_MARKER_PREFIX)) {
    const [cleanTitle, stamp] = working.split(RULES_MARKER_PREFIX);
    working = cleanTitle;
    rulesAccepted = true;
    if (stamp && stamp.trim()) rulesAcceptedAt = stamp.trim();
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

function buildUpdatedRawTitle(
  parsed: ReturnType<typeof parseProfileTitleMarkers>,
  nextDeviceId?: string,
  nextSessionToken?: string,
  nextSessionMs?: number
): string | null {
  let encoded = parsed.cleanTitle || '';
  if (parsed.rulesAccepted) {
    encoded += `${RULES_MARKER_PREFIX}${parsed.rulesAcceptedAt || new Date().toISOString()}`;
  }
  const devId = nextDeviceId ?? parsed.activeDeviceId;
  const sesTok = nextSessionToken ?? parsed.activeSessionToken;
  const sesMs = nextSessionMs ?? parsed.sessionUpdatedAtMs ?? Date.now();
  if (devId) {
    encoded += `${DEVICE_SESSION_MARKER_PREFIX}${devId}~${sesTok || ''}~${sesMs}`;
  }
  if (parsed.username) {
    encoded += `${USERNAME_MARKER_PREFIX}${parsed.username}`;
  }
  if (parsed.mustChangePassword) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}1`;
  } else if (parsed.passwordChangedAt) {
    encoded += `${MUST_CHANGE_PWD_MARKER_PREFIX}0~${parsed.passwordChangedAt}`;
  }
  if (parsed.encryptedPassword) {
    encoded += `${PASSWORD_ENC_MARKER_PREFIX}${parsed.encryptedPassword}`;
  }
  return encoded || null;
}

function generateSecureSessionToken(): string {
  const randomBytes = new Uint8Array(24);
  crypto.getRandomValues(randomBytes);
  return `ses_${crypto.randomUUID().replace(/-/g, '')}_${bytesToHex(randomBytes)}`;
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
    const rawIdentifier = String(body.identifier || '').trim();
    const rawPassword = String(body.password || '').trim();
    const expectedRole = body.expectedRole ? String(body.expectedRole).trim() : undefined;
    const deviceId = String(body.deviceId || 'dev_browser').trim();
    const forceTakeover = Boolean(body.forceTakeover);

    const compactId = rawIdentifier
      .normalize('NFC')
      .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '')
      .replace(/^@+/, '')
      .replace(/[,()"'\\]/g, '')
      .replace(/\s+/g, '')
      .toLowerCase();

    if (!compactId || !rawPassword) {
      return new Response(
        JSON.stringify({
          user: null,
          error: 'Username သို့မဟုတ် Email နှင့် Password ပြည့်စုံစွာ ရိုက်ထည့်ပေးပါ။',
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const isEmailInput = compactId.includes('@');
    const idLocalPart = isEmailInput ? compactId.split('@')[0].trim() : compactId;
    const filters = isEmailInput
      ? `email.ilike.%${compactId}%,username.ilike.%${idLocalPart}%,title.ilike.%||USR:${idLocalPart}%`
      : `username.ilike.%${compactId}%,title.ilike.%||USR:${compactId}%,email.ilike.%${compactId}@%`;

    const { data: rows, error: queryError } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .or(filters)
      .limit(25);

    if (queryError || !rows || rows.length === 0) {
      return new Response(
        JSON.stringify({
          user: null,
          error: 'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const exactCandidates = rows.filter((row: Record<string, unknown>) => {
      const parsedTitle = parseProfileTitleMarkers(String(row.title || ''));
      const rowEmail = String(row.email || '').trim().toLowerCase();
      const rowEmailLocal = rowEmail.includes('@') ? rowEmail.split('@')[0].trim() : '';
      const rowUsername =
        String(row.username || '').trim().toLowerCase() || parsedTitle.username || rowEmailLocal;
      if (isEmailInput) {
        return rowEmail === compactId || rowUsername === idLocalPart || rowEmailLocal === idLocalPart;
      }
      return rowUsername === compactId || rowEmailLocal === compactId || rowEmail === compactId;
    });

    if (exactCandidates.length === 0) {
      return new Response(
        JSON.stringify({
          user: null,
          error: 'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let matchedRow: Record<string, unknown> | null = null;
    let matchedTitleMeta: ReturnType<typeof parseProfileTitleMarkers> | null = null;

    for (const candidate of exactCandidates) {
      const role = String(candidate.role || 'student');
      const parsedTitle = parseProfileTitleMarkers(String(candidate.title || ''));
      const storedPwd =
        String(candidate.password || '').trim() ||
        parsedTitle.encryptedPassword ||
        getDefaultPasswordForRole(role);

      if (verifyPassword(rawPassword, storedPwd, role)) {
        matchedRow = candidate;
        matchedTitleMeta = parsedTitle;
        break;
      }
    }

    if (!matchedRow || !matchedTitleMeta) {
      return new Response(
        JSON.stringify({
          user: null,
          error: 'Username သို့မဟုတ် Email နှင့် Password မှားယွင်းနေပါသည်။ ကျေးဇူးပြု၍ ပြန်လည်စစ်ဆေးပြီး ဝင်ရောက်ပါ။',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const actualRole = String(matchedRow.role || 'student');
    if (expectedRole && actualRole !== expectedRole) {
      const expectedLabel =
        expectedRole === 'admin'
          ? 'Admin (ဆရာ)'
          : expectedRole === 'co_admin'
          ? 'Co-Admin (တွဲဖက်ဆရာ)'
          : 'Student (ကျောင်းသား)';
      return new Response(
        JSON.stringify({
          success: false,
          user: null,
          roleMismatchRole: actualRole,
          error: `🚫 ဝင်ရောက်ခွင့် မပြုပါ: ဤအကောင့်သည် ${actualRole.toUpperCase()} အကောင့် ဖြစ်ပါသည်။ ${expectedLabel} နေရာမှ ဝင်ရောက်၍ မရပါ။`,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const userId = String(matchedRow.id);
    const rulesAccepted = Boolean(matchedRow.rules_accepted || matchedTitleMeta.rulesAccepted);
    const mustChangePassword = Boolean(matchedTitleMeta.mustChangePassword);
    const existingDeviceId = matchedTitleMeta.activeDeviceId;

    // Enforce Single-Device Policy for Students on the Server
    if (
      actualRole === 'student' &&
      rulesAccepted &&
      !mustChangePassword &&
      existingDeviceId &&
      existingDeviceId !== 'LOGGED_OUT' &&
      existingDeviceId !== deviceId &&
      !forceTakeover
    ) {
      return new Response(
        JSON.stringify({
          success: false,
          user: null,
          deviceLocked: true,
          sessionLockedByOtherDevice: true,
          error:
            'ဤကျောင်းသားအကောင့်သည် အခြားစက် (Device) တစ်ခုတွင် လက်ရှိ Login ဝင်ရောက်သုံးစွဲနေပါသည်။ ကျောင်းသားအကောင့်တစ်ခုလျှင် စက်တစ်ခုတည်းသာ (1 Student Account = 1 Device Only) အသုံးပြုခွင့်ရှိပါသည်။',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const nowMs = Date.now();
    const sessionToken = generateSecureSessionToken();

    // Save session in public.user_sessions (for students, replace prior device sessions)
    if (actualRole === 'student') {
      await supabaseAdmin.from('user_sessions').delete().eq('user_id', userId);
    }
    await supabaseAdmin.from('user_sessions').upsert(
      [
        {
          session_token: sessionToken,
          user_id: userId,
          role: actualRole,
          device_id: deviceId,
          created_at: new Date(nowMs).toISOString(),
          expires_at: new Date(nowMs + 30 * 24 * 60 * 60 * 1000).toISOString(),
        },
      ],
      { onConflict: 'session_token' }
    );

    if (actualRole === 'student') {
      const updatedTitle = buildUpdatedRawTitle(matchedTitleMeta, deviceId, sessionToken, nowMs);
      await supabaseAdmin.from('profiles').update({ title: updatedTitle }).eq('id', userId);
    }

    const rawEmail = String(matchedRow.email || '').trim().toLowerCase();
    const emailLocalPart = rawEmail.includes('@') ? rawEmail.split('@')[0].trim() : '';
    const resolvedUsername =
      String(matchedRow.username || '').trim().toLowerCase() ||
      matchedTitleMeta.username ||
      emailLocalPart ||
      'user';

    // Sanitized user payload returned to browser: ZERO password field and ZERO ||PWD_ENC: in title
    const sanitizedUser = {
      id: userId,
      name: String(matchedRow.name || 'User'),
      username: resolvedUsername,
      email: rawEmail || `${resolvedUsername}@swanarh.edu`,
      role: actualRole,
      phone: String(matchedRow.phone || ''),
      avatar: actualRole === 'admin' ? String(matchedRow.avatar || '') : '',
      title: matchedTitleMeta.cleanTitle,
      gender: matchedRow.gender ? String(matchedRow.gender) : undefined,
      address: matchedRow.address ? String(matchedRow.address) : undefined,
      rulesAccepted,
      rulesAcceptedAt:
        (matchedRow.rules_accepted_at ? String(matchedRow.rules_accepted_at) : undefined) ||
        matchedTitleMeta.rulesAcceptedAt,
      mustChangePassword: matchedTitleMeta.mustChangePassword,
      passwordChangedAt: matchedTitleMeta.passwordChangedAt,
      activeDeviceId: actualRole === 'student' ? deviceId : matchedTitleMeta.activeDeviceId,
      activeSessionToken: sessionToken,
      sessionUpdatedAtMs: nowMs,
    };

    return new Response(
      JSON.stringify({
        success: true,
        user: sanitizedUser,
        sessionToken,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return new Response(
      JSON.stringify({ user: null, error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
