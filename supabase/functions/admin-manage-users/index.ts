// ============================================================================
// Supabase Edge Function: admin-manage-users
// Deploy with: supabase functions deploy admin-manage-users
// Required Secrets (automatically available in Supabase Edge Functions):
//   - SUPABASE_URL
//   - SUPABASE_ANON_KEY
//   - SUPABASE_SERVICE_ROLE_KEY
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type UserRole = 'admin' | 'co_admin' | 'student';

interface CreateUserPayload {
  action: 'create_user';
  email: string;
  password: string;
  name: string;
  username: string;
  role: UserRole;
  phone?: string;
  avatar?: string;
  title?: string;
  gender?: 'male' | 'female' | 'other';
  address?: string;
}

interface ResetPasswordPayload {
  action: 'reset_password';
  targetUserId: string;
  newPassword: string;
}

interface DeleteUserPayload {
  action: 'delete_user';
  targetUserId: string;
}

type AdminManageUsersPayload =
  | CreateUserPayload
  | ResetPasswordPayload
  | DeleteUserPayload;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return jsonResponse(
        { success: false, error: 'Server configuration error: missing Supabase environment variables.' },
        500
      );
    }

    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');
    if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
      return jsonResponse({ success: false, error: 'Missing Authorization Bearer token.' }, 401);
    }

    // 1. Verify caller identity via Supabase Auth JWT
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const {
      data: { user: callerAuthUser },
      error: callerAuthError,
    } = await userClient.auth.getUser();

    if (callerAuthError || !callerAuthUser) {
      return jsonResponse({ success: false, error: 'Invalid or expired authentication session.' }, 401);
    }

    // 2. Service-role client for privileged Auth & Profile operations
    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 3. Verify caller role in public.profiles
    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from('profiles')
      .select('id, role, username, email')
      .eq('id', callerAuthUser.id)
      .single();

    if (
      callerProfileError ||
      !callerProfile ||
      (callerProfile.role !== 'admin' && callerProfile.role !== 'co_admin')
    ) {
      return jsonResponse(
        { success: false, error: 'Forbidden: Only Admin and Co-Admin accounts can manage users.' },
        403
      );
    }

    const callerRole = callerProfile.role as UserRole;
    const body = (await req.json()) as AdminManageUsersPayload;

    // ========================================================================
    // ACTION 1: create_user (Admin / Co-Admin creating Student, Co-Admin, Admin)
    // ========================================================================
    if (body.action === 'create_user') {
      const targetRole: UserRole = body.role || 'student';

      if (callerRole === 'co_admin' && targetRole === 'admin') {
        return jsonResponse(
          { success: false, error: 'Forbidden: Co-Admin cannot create Primary Admin accounts.' },
          403
        );
      }

      const cleanEmail = (body.email || '').trim().toLowerCase();
      const cleanUsername = (body.username || '').trim().replace(/^@+/, '').toLowerCase();
      const cleanName = (body.name || '').trim();
      const cleanPassword = (body.password || '').trim();

      if (!cleanEmail || !cleanUsername || !cleanName || cleanPassword.length < 4) {
        return jsonResponse(
          {
            success: false,
            error: 'Name, username, email, and a password of at least 4 characters are required.',
          },
          400
        );
      }

      // Check duplicate username or email in public.profiles
      const { data: existingProfiles } = await adminClient
        .from('profiles')
        .select('id, username, email')
        .or(`username.ilike.${cleanUsername},email.ilike.${cleanEmail}`)
        .limit(1);

      if (Array.isArray(existingProfiles) && existingProfiles.length > 0) {
        return jsonResponse(
          {
            success: false,
            error: `Username "@${cleanUsername}" or email "${cleanEmail}" already exists.`,
          },
          409
        );
      }

      // Create user in Supabase Auth (auth.users)
      const { data: createdAuth, error: createAuthError } =
        await adminClient.auth.admin.createUser({
          email: cleanEmail,
          password: cleanPassword,
          email_confirm: true,
          user_metadata: {
            name: cleanName,
            username: cleanUsername,
            role: targetRole,
          },
        });

      if (createAuthError || !createdAuth.user) {
        return jsonResponse(
          {
            success: false,
            error: createAuthError?.message || 'Failed to create user in Supabase Auth.',
          },
          400
        );
      }

      const authUserId = createdAuth.user.id;
      const rawTitle = (body.title || '').trim();
      const encodedTitle = `${rawTitle}||USR:${cleanUsername}||MUST_CHG_PWD:1`;

      const profileRow = {
        id: authUserId,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: targetRole,
        phone: (body.phone || '+95 9 000 000000').trim(),
        avatar: targetRole === 'admin' ? body.avatar || 'preset:mentor-1' : '',
        title: encodedTitle,
        gender: body.gender || 'male',
        address: body.address ? body.address.trim() : null,
        rules_accepted: false,
        updated_at: new Date().toISOString(),
      };

      const { error: upsertProfileError } = await adminClient
        .from('profiles')
        .upsert(profileRow, { onConflict: 'id' });

      if (upsertProfileError) {
        // Rollback auth user if profile creation failed
        await adminClient.auth.admin.deleteUser(authUserId);
        return jsonResponse(
          {
            success: false,
            error: `Failed to insert profile row: ${upsertProfileError.message}`,
          },
          500
        );
      }

      return jsonResponse({
        success: true,
        user: {
          id: authUserId,
          name: cleanName,
          username: cleanUsername,
          email: cleanEmail,
          role: targetRole,
          phone: profileRow.phone,
          avatar: profileRow.avatar,
          title: rawTitle || undefined,
          gender: profileRow.gender,
          address: profileRow.address || undefined,
          mustChangePassword: true,
          rulesAccepted: false,
        },
      });
    }

    // ========================================================================
    // ACTION 2: reset_password (Admin / Co-Admin resetting user's Auth password)
    // ========================================================================
    if (body.action === 'reset_password') {
      const targetUserId = (body.targetUserId || '').trim();
      const newPassword = (body.newPassword || '').trim();

      if (!targetUserId || newPassword.length < 4) {
        return jsonResponse(
          { success: false, error: 'targetUserId and a password of at least 4 characters are required.' },
          400
        );
      }

      const { data: targetProfile, error: targetErr } = await adminClient
        .from('profiles')
        .select('id, role')
        .eq('id', targetUserId)
        .single();

      if (targetErr || !targetProfile) {
        return jsonResponse({ success: false, error: 'Target user profile not found.' }, 404);
      }

      if (callerRole === 'co_admin' && targetProfile.role === 'admin') {
        return jsonResponse(
          { success: false, error: 'Forbidden: Co-Admin cannot reset a Primary Admin password.' },
          403
        );
      }

      const { error: updateAuthErr } = await adminClient.auth.admin.updateUserById(
        targetUserId,
        { password: newPassword }
      );

      if (updateAuthErr) {
        return jsonResponse({ success: false, error: updateAuthErr.message }, 400);
      }

      return jsonResponse({ success: true, targetUserId });
    }

    // ========================================================================
    // ACTION 3: delete_user (Admin / Co-Admin deleting a user from Auth & DB)
    // ========================================================================
    if (body.action === 'delete_user') {
      const targetUserId = (body.targetUserId || '').trim();
      if (!targetUserId) {
        return jsonResponse({ success: false, error: 'targetUserId is required.' }, 400);
      }

      const { data: targetProfile } = await adminClient
        .from('profiles')
        .select('id, role')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetProfile) {
        if (callerRole === 'co_admin' && targetProfile.role === 'admin') {
          return jsonResponse(
            { success: false, error: 'Forbidden: Co-Admin cannot delete a Primary Admin account.' },
            403
          );
        }

        if (targetProfile.role === 'admin') {
          const { count } = await adminClient
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('role', 'admin');
          if ((count ?? 1) <= 1) {
            return jsonResponse(
              { success: false, error: 'Cannot delete the last remaining Primary Admin account.' },
              400
            );
          }
        }
      }

      // Delete from public.profiles first
      await adminClient.from('profiles').delete().eq('id', targetUserId);

      // Delete from Supabase Auth (auth.users)
      const { error: deleteAuthErr } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (deleteAuthErr && !deleteAuthErr.message.toLowerCase().includes('not found')) {
        return jsonResponse({ success: false, error: deleteAuthErr.message }, 400);
      }

      return jsonResponse({ success: true, targetUserId });
    }

    return jsonResponse({ success: false, error: 'Unsupported action.' }, 400);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonResponse({ success: false, error: message }, 500);
  }
});
