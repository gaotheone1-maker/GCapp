// Netlify Function: server-side signup with invite code check.
// Browser never sees INVITE_CODE or SUPABASE_SERVICE_ROLE_KEY.
// Reads INVITE_CODE, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY from Netlify env vars.

export default async (req, context) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'content-type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      }
    });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  const inviteCode = process.env.INVITE_CODE;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!inviteCode || !supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Signup not configured on server' }), {
      status: 500,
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

  const { email, password, invite: clientInviteCode, name, role, title } = body;

  if (!email || !password || !name) {
    return new Response(JSON.stringify({ error: 'Email, password and name are required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Invite code check — server side, never sent to browser
  if (inviteCode && clientInviteCode !== inviteCode) {
    return new Response(JSON.stringify({ error: 'Wrong invite code. Ask your team lead.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    // Use Supabase admin API (service role) to create the user
    const { createClient } = require('@supabase/supabase-js');
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // Create user with email confirmation skipped (fake emails are used)
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,        // auto-confirm: no confirmation email sent
      user_metadata: { name, role, title }
    });

    if (error) throw error;

    return new Response(JSON.stringify({
      user: {
        id: data.user.id,
        email: data.user.email,
        name,
        role,
        title
      }
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || 'Signup failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
};
