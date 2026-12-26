// Netlify Function: server-side signup with invite code check.
// Browser never sees INVITE_CODE or SUPABASE_SERVICE_ROLE_KEY.
// Reads INVITE_CODE, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY from Netlify env vars.
// Rate limits: block after 5 wrong invite codes from one IP in 15 minutes.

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
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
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

  const { email, password, inviteCode: clientInviteCode, name, role, title } = body;

  if (!email || !password || !name) {
    return new Response(JSON.stringify({ error: 'Email, password and name are required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Client IP for rate limiting
  const clientIp = context.ip || 'unknown';

  const { createClient } = await import('@supabase/supabase-js');
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });

  // ---------- Rate limiting ----------
  const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { data: attempts } = await admin.from('signup_attempts')
    .select('*')
    .eq('ip', clientIp)
    .eq('success', false)
    .gte('created_at', fifteenMinAgo);

  const failures = attempts ? attempts.length : 0;
  if (failures >= 5) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Too many failed attempts. Try again in 15 minutes.' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Invite code validation ----------
  // Invite code must be at least 12 characters
  if (!clientInviteCode || clientInviteCode.length < 12) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Invite code is too short. Ask your team lead.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Invite code check — server side, never sent to browser
  if (clientInviteCode !== inviteCode) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Wrong invite code. Ask your team lead.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Role validation ----------
  // Sign-up may only create Inspector, NDT, or Office — never Admin.
  const allowedRoles = ['Inspector', 'NDT', 'Office'];
  if (!role || !allowedRoles.includes(role)) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Invalid role. Choose Inspector, NDT, or Office.' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Email / password validation ----------
  // Email is built from username + @example.com on the client; validate server-side.
  const emailSuffix = '@example.com';
  if (!email || !email.endsWith(emailSuffix)) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Invalid email address.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
  const username = email.slice(0, -emailSuffix.length);
  if (username.length < 3 || username.length > 20 || !/^[a-z0-9]+$/.test(username)) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Username must be 3 to 20 lowercase letters or digits.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
  if (!password || password.length < 8) {
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: 'Password must be at least 8 characters.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    // Use Supabase admin API (service role) to create the user
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,        // auto-confirm: no confirmation email sent
      user_metadata: { name, role, title }
    });

    if (error) throw error;

    // Create the members row (the profile). The service role key bypasses RLS.
    const { error: memberErr } = await admin.from('members').insert({
      id: data.user.id,
      name: name.slice(0, 40),
      role: role,
      title: (title || '').slice(0, 40),
      created_at: new Date().toISOString()
    });
    if (memberErr) {
      // Roll back the auth user if the profile row could not be created.
      await admin.auth.admin.deleteUser(data.user.id);
      throw memberErr;
    }

    // Record successful signup attempt
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: true,
      created_at: new Date().toISOString()
    });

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
    // Record failed signup attempt
    await admin.from('signup_attempts').insert({
      ip: clientIp,
      success: false,
      created_at: new Date().toISOString()
    });
    return new Response(JSON.stringify({ error: err.message || 'Signup failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
};
