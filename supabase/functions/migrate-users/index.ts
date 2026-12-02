import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-migration-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const ENC_PREFIX = 'ENC_V1:';
const ENC_KEY_SEED = 'SwanArh_Classroom_OS_2026_AES_Key_v1!#987';

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    out[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return out;
}

function deriveKeyStreamByte(saltByte1: number, saltByte2: number, index: number): number {
  const seedChar = ENC_KEY_SEED.charCodeAt(index % ENC_KEY_SEED.length);
  const mix = ((seedChar * 31 + saltByte1 * 17 + saltByte2 * 13 + index * 7) ^ 0xa5) & 0xff;
  return mix;
}

/**
 * Decrypts legacy ENC_V1:<saltHex>:<cipherHex>:<tagHex> passwords if present in
 * `public.profiles.password` or `public.profiles.title` (`||PWD_ENC:...`).
 */
function decryptLegacyPasswordIfNeeded(stored: string | null | undefined): string {
  const trimmed = (stored || '').trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith(ENC_PREFIX)) return trimmed;

  const parts = trimmed.slice(ENC_PREFIX.length).split(':');
  if (parts.length < 2) return '';

  const saltBytes = hexToBytes(parts[0]);
  const cipherBytes = hexToBytes(parts[1]);
  if (!saltBytes || saltBytes.length < 2 || !cipherBytes) return '';

  const plainBytes = new Uint8Array(cipherBytes.length);
  for (let i = 0; i < cipherBytes.length; i++) {
    const ks = deriveKeyStreamByte(saltBytes[0], saltBytes[1], i);
    plainBytes[i] = cipherBytes[i] ^ ks;
  }

  try {
    return new TextDecoder().decode(plainBytes).trim();
  } catch {
    return '';
  }
}

/**
 * Extracts any legacy `||PWD_ENC:...` token from `public.profiles.title` and returns
 * both the extracted encrypted password and the cleaned title.
 */
function extractLegacyPasswordFromTitle(rawTitle: string | null | undefined): {
  cleanTitle: string | null;
  extractedPassword: string;
} {
  if (!rawTitle) return { cleanTitle: null, extractedPassword: '' };
  let working = String(rawTitle);
  let extractedPassword = '';

  const pwdMatch = working.match(/\|\|PWD_ENC:([^|]+)/);
  if (pwdMatch && pwdMatch[1]) {
    extractedPassword = decryptLegacyPasswordIfNeeded(pwdMatch[1].trim());
    working = working.replace(/\|\|PWD_ENC:[^|]+/g, '');
  }

  const trimmed = working.trim();
  return {
    cleanTitle: trimmed || null,
    extractedPassword,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !supabaseServiceRoleKey) {
      return new Response(
        JSON.stringify({ error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Security Gate: Only allow execution when called with:
    // 1) Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>, OR
    // 2) An authenticated Admin user's JWT in Authorization: Bearer <JWT>
    const authHeader = req.headers.get('Authorization') || '';
    const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();

    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    let isAuthorized = bearerToken === supabaseServiceRoleKey;

    if (!isAuthorized && bearerToken && supabaseAnonKey) {
      const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user: callerUser },
      } = await callerClient.auth.getUser();

      if (callerUser) {
        const { data: callerProfile } = await adminClient
          .from('profiles')
          .select('role')
          .eq('id', callerUser.id)
          .maybeSingle();

        if (callerProfile?.role === 'admin') {
          isAuthorized = true;
        }
      }
    }

    if (!isAuthorized) {
      return new Response(
        JSON.stringify({
          error:
            'Unauthorized: Call this function with your SUPABASE_SERVICE_ROLE_KEY in the Authorization Bearer header (or while signed in as an Admin).',
        }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 1. Fetch all existing rows from public.profiles
    const { data: profiles, error: profilesErr } = await adminClient
      .from('profiles')
      .select('*');

    if (profilesErr) {
      return new Response(
        JSON.stringify({ error: `Failed to query public.profiles: ${profilesErr.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. List all existing Auth users (paginated) so we can detect already-migrated emails
    const existingAuthByEmail = new Map<string, string>();
    let page = 1;
    const perPage = 1000;
    while (true) {
      const { data: listData, error: listErr } = await adminClient.auth.admin.listUsers({
        page,
        perPage,
      });
      if (listErr || !listData?.users || listData.users.length === 0) break;
      for (const u of listData.users) {
        if (u.email) {
          existingAuthByEmail.set(u.email.trim().toLowerCase(), u.id);
        }
      }
      if (listData.users.length < perPage) break;
      page++;
    }

    const summary = {
      totalProfiles: (profiles || []).length,
      createdInAuth: 0,
      alreadyExistedUpdated: 0,
      usedDefaultPasswordCount: 0,
      failedCount: 0,
      results: [] as Array<{
        profileId: string;
        authUserId?: string;
        username: string;
        email: string;
        role: string;
        status: 'created' | 'updated_existing' | 'failed';
        usedDefaultPassword: boolean;
        error?: string;
      }>,
    };

    for (const row of profiles || []) {
      const profileId = String(row.id || '').trim();
      const rawUsername = String(row.username || '')
        .trim()
        .replace(/^@+/, '')
        .toLowerCase();
      const username = rawUsername || `user_${profileId.slice(-6)}`;
      const rawEmail = String(row.email || '').trim().toLowerCase();
      const email = rawEmail && rawEmail.includes('@') ? rawEmail : `${username}@swanarh.edu`;
      const name = String(row.name || username).trim();
      const role =
        row.role === 'admin' || row.role === 'co_admin' ? String(row.role) : 'student';
      const phone = String(row.phone || '+95 9 000 000000').trim();
      const gender = String(row.gender || 'male').trim();
      const address = row.address ? String(row.address).trim() : undefined;

      // Resolve password:
      // 1) Check row.password (plaintext or ENC_V1:...) if the column still exists
      // 2) Check row.title for legacy ||PWD_ENC:...
      // 3) Fallback to 'student123' if missing or shorter than 6 characters (Supabase Auth minimum length)
      const fromPasswordCol = decryptLegacyPasswordIfNeeded(
        typeof row.password === 'string' ? row.password : ''
      );
      const { cleanTitle, extractedPassword } = extractLegacyPasswordFromTitle(
        typeof row.title === 'string' ? row.title : null
      );

      const candidatePassword = (fromPasswordCol || extractedPassword).trim();
      const usedDefaultPassword = candidatePassword.length < 6;
      const finalPassword = usedDefaultPassword ? 'student123' : candidatePassword;
      if (usedDefaultPassword) {
        summary.usedDefaultPasswordCount++;
      }

      const userMetadata = {
        name,
        username,
        role,
        phone,
        title: cleanTitle || undefined,
        gender,
        address,
        legacy_profile_id: profileId,
      };

      const existingAuthId = existingAuthByEmail.get(email);

      if (existingAuthId) {
        const { error: updateAuthErr } = await adminClient.auth.admin.updateUserById(
          existingAuthId,
          {
            password: finalPassword,
            email_confirm: true,
            user_metadata: userMetadata,
          }
        );

        if (updateAuthErr) {
          summary.failedCount++;
          summary.results.push({
            profileId,
            authUserId: existingAuthId,
            username,
            email,
            role,
            status: 'failed',
            usedDefaultPassword,
            error: updateAuthErr.message,
          });
          continue;
        }

        // Clean any legacy ||PWD_ENC: from public.profiles.title
        if (cleanTitle !== row.title) {
          await adminClient
            .from('profiles')
            .update({ title: cleanTitle, email, username })
            .eq('id', profileId);
        }

        summary.alreadyExistedUpdated++;
        summary.results.push({
          profileId,
          authUserId: existingAuthId,
          username,
          email,
          role,
          status: 'updated_existing',
          usedDefaultPassword,
        });
      } else {
        // If profileId is already a valid UUID, preserve it as the Auth user's UUID;
        // otherwise let Supabase Auth generate a UUID and we update/link the profile.
        const isUuid =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            profileId
          );

        const { data: createdAuth, error: createAuthErr } =
          await adminClient.auth.admin.createUser({
            ...(isUuid ? { id: profileId } : {}),
            email,
            password: finalPassword,
            email_confirm: true,
            user_metadata: userMetadata,
          });

        if (createAuthErr || !createdAuth?.user) {
          summary.failedCount++;
          summary.results.push({
            profileId,
            username,
            email,
            role,
            status: 'failed',
            usedDefaultPassword,
            error: createAuthErr?.message || 'Unknown error creating Auth user',
          });
          continue;
        }

        const newAuthId = createdAuth.user.id;
        existingAuthByEmail.set(email, newAuthId);

        // Clean any legacy ||PWD_ENC: from public.profiles.title
        if (cleanTitle !== row.title || email !== row.email) {
          await adminClient
            .from('profiles')
            .update({ title: cleanTitle, email, username })
            .eq('id', profileId);
        }

        summary.createdInAuth++;
        summary.results.push({
          profileId,
          authUserId: newAuthId,
          username,
          email,
          role,
          status: 'created',
          usedDefaultPassword,
        });
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: `Migration complete: ${summary.createdInAuth} created, ${summary.alreadyExistedUpdated} updated, ${summary.failedCount} failed.`,
        ...summary,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
