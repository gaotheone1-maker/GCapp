// Netlify Function: Admin dashboard data
// POST /api/admin-dashboard
// Auth: Bearer Supabase JWT -> getUser -> members row -> must be Admin
// Returns one JSON object: { hermes, people, jobs, peopleScores }
// 30-second in-memory cache so refreshing does not hammer the database.
// Never returns HERMES_URL, HERMES_KEY, passwords, or password hashes.

let dashboardCache = null;
let dashboardCacheTs = 0;

// Page through listUsers so more than 50 people work.
async function listAllUsers(adminClient) {
  const allUsers = [];
  let page = 1;
  const perPage = 100;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error || !data || !data.users) break;
    allUsers.push(...data.users);
    if ((data.users || []).length < perPage) break;
    page++;
  }
  return allUsers;
}

// Check the Hermes API server without sending a chat completion.
// Never returns the URL or the key.
async function checkHermes(hermesUrl, hermesKey) {
  const result = { online: false, status: 'not_configured', ms: 0, checkedAt: new Date().toISOString() };
  if (!hermesUrl || !hermesKey) return result;
  const start = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const base = hermesUrl.endsWith('/') ? hermesUrl.slice(0, -1) : hermesUrl;
    const res = await fetch(`${base}/v1/models`, {
      headers: { 'Authorization': 'Bearer ' + hermesKey },
      signal: controller.signal
    });
    clearTimeout(timer);
    result.ms = Date.now() - start;
    if (res.status === 200) {
      result.online = true;
      result.status = 'online';
    } else if (res.status === 401 || res.status === 403) {
      result.status = 'key_rejected';
    } else {
      result.status = 'offline';
    }
  } catch (e) {
    result.ms = Date.now() - start;
    result.status = 'offline';
  }
  result.checkedAt = new Date().toISOString();
  return result;
}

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

  // Allow the client to skip the 30-second cache with { fresh: true }
  let fresh = false;
  try {
    const body = await req.clone().json();
    fresh = body && body.fresh === true;
  } catch (e) { /* no body or invalid json */ }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const hermesUrl = process.env.HERMES_URL;
  const hermesKey = process.env.HERMES_KEY;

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

  // 30-second in-memory cache (skip when client sends { fresh: true })
  const now = Date.now();
  if (!fresh && dashboardCache && now - dashboardCacheTs < 30000) {
    return new Response(JSON.stringify(dashboardCache), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
    });
  }

  // --- hermes ---
  const hermes = await checkHermes(hermesUrl, hermesKey);

  // --- people ---
  const { data: members } = await adminClient.from('members').select('*').order('name');
  const allUsers = await listAllUsers(adminClient);
  const infoById = {};
  (allUsers || []).forEach(u => { infoById[u.id] = u; });

  const people = (members || []).map(m => {
    const authUser = infoById[m.id] || {};
    const email = authUser.email || '';
    const username = email.split('@')[0];
    return {
      id: m.id,
      name: m.name || '',
      username: username,
      role: m.role || '',
      title: m.title || '',
      created_at: m.created_at || null,
      last_sign_in_at: authUser.last_sign_in_at || null
    };
  });

  // --- jobs ---
  const { data: jobs } = await adminClient.from('jobs').select('*').order('created_at', { ascending: false });
  const { data: reports } = await adminClient.from('reports').select('*');
  const { data: ndtRecords } = await adminClient.from('ndt_records').select('job_id');
  const { data: jobMessages } = await adminClient.from('job_messages').select('job_id, media_id');

  const reportsByJob = {};
  (reports || []).forEach(r => { reportsByJob[r.job_id] = r; });
  const ndtByJob = {};
  (ndtRecords || []).forEach(n => { if (!ndtByJob[n.job_id]) ndtByJob[n.job_id] = 0; ndtByJob[n.job_id]++; });
  const msgsByJob = {};
  (jobMessages || []).forEach(m => {
    if (!msgsByJob[m.job_id]) msgsByJob[m.job_id] = { withMedia: 0 };
    if (m.media_id) msgsByJob[m.job_id].withMedia++;
  });

  const jobsOut = (jobs || []).map(j => {
    const r = reportsByJob[j.id] || {};
    const items = [
      !!r.template_text,
      ((r.notes || '').trim().length > 20),
      ((ndtByJob[j.id] || 0) > 0),
      ((msgsByJob[j.id] && msgsByJob[j.id].withMedia) > 0),
      !!r.draft
    ];
    const pct = items.filter(Boolean).length * 20;
    return {
      id: j.id,
      name: j.title || '',
      readiness: {
        template: items[0],
        notes: items[1],
        ndt: items[2],
        photos: items[3],
        draft: items[4],
        pct: pct
      },
      reportStatus: r.status || null,
      updatedAt: r.updated_at || null
    };
  });

  // --- peopleScores ---
  const { data: allNdt } = await adminClient.from('ndt_records').select('uid');
  const { data: allMsgs } = await adminClient.from('job_messages').select('uid, media_id');
  const { data: allReports } = await adminClient.from('reports').select('draft_by, approved_by, draft, status');

  const scoreById = {};
  (members || []).forEach(m => {
    scoreById[m.id] = { id: m.id, name: m.name || '', ndt: 0, photos: 0, drafts: 0, approvals: 0, total: 0 };
  });
  const scoreByName = {};
  (members || []).forEach(m => { scoreByName[m.name] = scoreById[m.id]; });

  // Match by uid where a uid column exists, otherwise by name
  (allNdt || []).forEach(n => { if (n.uid && scoreById[n.uid]) scoreById[n.uid].ndt++; });
  (allMsgs || []).forEach(m => { if (m.media_id && m.uid && scoreById[m.uid]) scoreById[m.uid].photos++; });
  function normName(n) { return String(n || '').replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase(); }
  const scoreByNormName = {};
  (members || []).forEach(m => { scoreByNormName[normName(m.name)] = scoreById[m.id]; });
  (allReports || []).forEach(r => {
    if (r.draft) { const s = scoreByNormName[normName(r.draft_by)]; if (s) s.drafts++; }
    if (r.status === 'approved') { const s = scoreByNormName[normName(r.approved_by)]; if (s) s.approvals++; }
  });

  const peopleScores = Object.values(scoreById).map(s => {
    s.total = s.ndt + s.photos + s.drafts + s.approvals;
    return s;
  });

  const result = { hermes, people, jobs: jobsOut, peopleScores };

  dashboardCache = result;
  dashboardCacheTs = now;

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }
  });
};
