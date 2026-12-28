// Netlify Function: admin-only role changes and member removal.
// Browser never sees SUPABASE_SERVICE_ROLE_KEY.
// Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from Netlify env vars.
// Caller must send their Supabase JWT in the Authorization header.
// Only an Admin can change roles (to Inspector/NDT/Office — never Admin) or remove people.

export default async (req, context) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type, authorization',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      }
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Admin not configured on server' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Verify the caller is authenticated and is an Admin
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const callerToken = authHeader.replace('Bearer ', '');

  const { createClient } = await import('@supabase/supabase-js');
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const { data, error: callerErr } = await adminClient.auth.getUser(callerToken);
  const callerUser = data?.user;
  if (callerErr || !callerUser) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Check caller's role — must be Admin
  const { data: callerMember } = await adminClient
    .from('members')
    .select('role')
    .eq('id', callerUser.id)
    .single();

  if (!callerMember || callerMember.role !== 'Admin') {
    return new Response(JSON.stringify({ error: 'Admin only' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  let body;
  try {
    body = await req.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const { action, targetUserId, newRole, name, title } = body;

  if (!targetUserId) {
    return new Response(JSON.stringify({ error: 'Target user ID is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Admin cannot demote or remove themselves
  if (targetUserId === callerUser.id) {
    return new Response(JSON.stringify({ error: 'Cannot change your own role or remove yourself' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    if (action === 'updateProfile') {
      if (!name || !name.trim()) {
        return new Response(JSON.stringify({ error: 'Name is required' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      const cleanName = name.trim().slice(0, 80);
      const cleanTitle = title ? String(title).trim().slice(0, 80) : '';
      const { error } = await adminClient
        .from('members')
        .update({ name: cleanName, title: cleanTitle })
        .eq('id', targetUserId);
      if (error) throw error;
      return new Response(JSON.stringify({ ok: true, message: 'Profile updated' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (action === 'changeRole') {
      const allowedRoles = ['Inspector', 'NDT', 'Office'];
      if (!newRole || !allowedRoles.includes(newRole)) {
        return new Response(JSON.stringify({ error: 'Role must be Inspector, NDT, or Office' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      // Never allow setting Admin via this function
      if (newRole === 'Admin') {
        return new Response(JSON.stringify({ error: 'Admin role cannot be assigned here' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }

      const { error } = await adminClient
        .from('members')
        .update({ role: newRole })
        .eq('id', targetUserId);

      if (error) throw error;

      return new Response(JSON.stringify({ ok: true, message: 'Role updated' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (action === 'removePerson') {
      // Delete the member row (ON DELETE CASCADE on auth.users would NOT apply here
      // because we're deleting from members, not from auth.users).
      // To fully remove a person, also delete the auth user via admin API.
      const { error: delErr } = await adminClient
        .from('members')
        .delete()
        .eq('id', targetUserId);

      if (delErr) throw delErr;

      // Also remove the auth account so they cannot sign in again
      await adminClient.auth.admin.deleteUser(targetUserId);

      return new Response(JSON.stringify({ ok: true, message: 'Person removed' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    if (action === 'resetPassword') {
      const { newPassword } = body;
      if (!newPassword || newPassword.length < 8) {
        return new Response(JSON.stringify({ error: 'Password must be at least 8 characters' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
        });
      }
      // Admin sets a temporary password. The server never logs it.
      const { error: updErr } = await adminClient.auth.admin.updateUser(targetUserId, {
        password: newPassword
      });
      if (updErr) throw updErr;

      return new Response(JSON.stringify({ ok: true, message: 'Password reset. Tell the member the new password.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }

    return new Response(JSON.stringify({ error: 'Unknown action' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || 'Admin action failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
};
