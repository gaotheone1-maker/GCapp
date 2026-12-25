// Netlify Function: proxies AI requests to the user's Hermes API server.
// Requires a valid Supabase session (Authorization header with JWT).
// Browser never sees HERMES_KEY. Reads HERMES_URL and HERMES_KEY from Netlify env vars.
// Server-side: sets model, limits request size and rate, allows only safe fields.

const MAX_REQUEST_BYTES = 64 * 1024; // 64 KB
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = 20; // 20 requests per minute per IP

let rateStore = new Map(); // ip -> { count, resetAt }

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

  const hermesUrl = process.env.HERMES_URL;
  const hermesKey = process.env.HERMES_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!hermesUrl || !hermesKey || !supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'AI not configured on server' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Require valid Supabase session ----------
  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Missing authorization header' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  const callerToken = authHeader.replace('Bearer ', '');
  const clientIp = req.headers.get('x-forwarded-for') || 'unknown';

  const { createClient } = await import('@supabase/supabase-js');
  const authClient = createClient(supabaseUrl, serviceRoleKey, {
    headers: { Authorization: `Bearer ${callerToken}` },
    auth: { autoRefreshToken: false, persistSession: false }
  });

  const { data: callerUser, error: callerErr } = await authClient.auth.getUser({ token: callerToken });
  if (callerErr || !callerUser) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Caller must be a member
  const { data: member } = await authClient
    .from('members')
    .select('role')
    .eq('id', callerUser.id)
    .single();

  if (!member) {
    return new Response(JSON.stringify({ error: 'Not a team member' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Rate limiting ----------
  const now = Date.now();
  const entry = rateStore.get(clientIp);
  if (!entry || now > entry.resetAt) {
    rateStore.set(clientIp, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count++;
    if (entry.count > RATE_LIMIT_MAX) {
      return new Response(JSON.stringify({ error: 'Rate limit exceeded. Try again later.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
      });
    }
  }

  // Record AI request in DB (best effort; service role bypasses RLS)
  try {
    await authClient.from('ai_requests').insert({
      ip: clientIp,
      user_id: callerUser.id,
      created_at: new Date().toISOString()
    });
  } catch (e) {
    // Non-fatal: rate limiting is in-memory, DB is a bonus log
  }

  // ---------- Request size limit ----------
  const contentLength = req.headers.get('content-length');
  if (contentLength && parseInt(contentLength, 10) > MAX_REQUEST_BYTES) {
    return new Response(JSON.stringify({ error: 'Request too large' }), {
      status: 413,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // ---------- Parse body and restrict allowed fields ----------
  let body;
  try {
    body = await req.json();
  } catch (e) {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // Server-side model: always 'hermes'. Ignore client-provided model.
  const allowedFields = ['messages', 'temperature', 'stream'];
  const safeBody = {
    model: 'hermes',
    messages: Array.isArray(body.messages) ? body.messages : [],
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.3,
    stream: body.stream !== false
  };

  // Validate messages structure
  if (!safeBody.messages.length || !safeBody.messages.every(m => m.role && m.content)) {
    return new Response(JSON.stringify({ error: 'Invalid messages format' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  try {
    const base = hermesUrl.endsWith('/') ? hermesUrl.slice(0, -1) : hermesUrl;
    const upstream = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${hermesKey}`
      },
      body: JSON.stringify(safeBody)
    });

    const data = await upstream.text();
    return new Response(data, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'Upstream AI unreachable' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }
};
