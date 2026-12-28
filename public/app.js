// QC Integration App — standalone version (no Claude)
// Storage + live chat: Supabase
// AI: /api/ai (Netlify Function) -> your Hermes API server
// Downloads: browser file download
// PWA: service worker registered below

(() => {
'use strict';

const $ = id => document.getElementById(id);
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const k in props) {
    const v = props[k];
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    e.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
};

// ---------- config from env ----------
const MAX_FILE_MB = 30;

// ---------- Supabase client ----------
const { createClient } = supabase;
const supabaseUrl = '__SUPABASE_URL__';
const supabaseAnonKey = '__SUPABASE_ANON_KEY__';
let sb = null;
if (supabaseUrl && supabaseAnonKey) {
  sb = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true }
  });
}

// ---------- state ----------
const S = {
  uid: null, me: null, user: null, accessToken: null,
  jobs: [], job: null, view: 'home', chan: 'Everyone',
  jobMsgs: [], chanMsgs: [], ndt: [], rep: null, members: [],
  subsJob: [], subChan: null,
  ai: { turns: [], busy: false, ctl: null },
  pending: null, sending: false, gen: false, armDraft: null, dirty: {},
  firstSnap: true, dialV: 0, siteKey: null, usage: null
};

const ROLES = { Inspector: 'Inspector', NDT: 'NDT', Office: 'Office', Admin: 'Admin' };
const RCOL = { Inspector: 'var(--insp)', NDT: 'var(--ndt)', Office: 'var(--off)' };
const CH = { job: 'This job', Everyone: 'Everyone', 'NDT team': 'NDT team', Office: 'Office' };

// ---------- icons ----------
const IC = {
  home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  gauge: '<circle cx="12" cy="13" r="8"/><path d="M12 13l4-5"/><path d="M12 5v2"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="2"/><path d="M15 10l6-3v10l-6-3"/>',
  clip: '<path d="M20 11l-8 8a5 5 0 01-7-7l9-9a3.5 3.5 0 015 5l-9 9a2 2 0 01-3-3l8-8"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12l5 5 9-10"/>'
};
const svg = (k, s = 20) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;
const fillIcons = (root) => {
  (root || document).querySelectorAll('[data-i]').forEach(el => {
    if (el.dataset.done) return;
    el.dataset.done = '1';
    el.insertAdjacentHTML('afterbegin', svg(el.dataset.i, +el.dataset.s || 20));
  });
};

const initials = n => (n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const fmtTime = ts => {
  const d = new Date(ts), n = new Date();
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === n.toDateString() ? t : d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + t;
};
const fmtMB = b => (b / 1048576).toFixed(b > 1048576 * 100 ? 0 : 1) + ' MB';
const ago = ts => {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return Math.floor(s / 86400) + ' d ago';
};
const roleChip = r => h('span', { class: 'chip r-' + (ROLES[r] ? r : 'Inspector'), text: ROLES[r] || 'Team' });

// ---------- toast ----------
let toastT = null;
const toast = m => {
  const t = $('toast');
  t.replaceChildren(h('div', { class: 'glass' }, h('i', { html: null }), m));
  t.firstChild.firstChild.innerHTML = svg('check', 14);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.replaceChildren(), 3200);
};

// ---------- PWA: register service worker ----------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------- Supabase helpers ----------
const dbErr = e => {
  const c = e && e.code;
  if (c === 'invalid_argument') return 'You can read this but not change it.';
  if (c === 'quota_exceeded') return 'Storage is full.';
  if (c === 'revoked' || c === 'not_granted') return 'Your access ended. Reload the page.';
  return 'Network problem. Check your signal and try again.';
};
const assetErr = e => {
  const c = e && e.code;
  if (c === 'too_large') return 'File is too big. Keep clips under 30 seconds.';
  if (c === 'unsupported_type') return 'That file type is not supported.';
  if (c === 'quota_or_state') return 'Photo and clip storage is full.';
  if (c === 'rate_limited') return 'Too many uploads at once. Wait a moment.';
  return 'Upload failed. Check your signal and try again.';
};

// signed URL for private storage
const signedUrl = async (path) => {
  if (!sb || !path) return null;
  const { data } = await sb.storage.from('uploads').createSignedUrl(path, 3600);
  return data ? data.signedUrl : null;
};

// upload file to Supabase Storage, returns storage path
const uploadFile = async (blob, fileName) => {
  if (!sb) throw new Error('Storage not available');
  const filePath = `${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const { error } = await sb.storage.from('uploads').upload(filePath, blob, { cacheControl: '3600', upsert: false });
  if (error) throw error;
  return filePath;
};

// ---------- auth ----------
let authInitiated = false;

const signUp = async (email, password, inviteCode, name, role, title) => {
  if (!sb) throw new Error('Supabase not configured');
  // Invite code is checked server-side in /api/signup — never in the browser
  const res = await fetch('/api/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, inviteCode: inviteCode || '', name, role, title })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Signup failed');
  return data;
};

const signIn = async (email, password) => {
  if (!sb) throw new Error('Supabase not configured');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
};

const signOut = async () => {
  if (sb) await sb.auth.signOut();
  S.uid = null; S.me = null; S.user = null;
  $('auth').hidden = false;
  $('shell').hidden = true;
};

// listen to auth changes
if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') {
      if (session) {
        S.user = session.user;
        S.uid = session.user.id;
        S.accessToken = session.access_token;
      }
      if (event === 'SIGNED_IN') {
        setTimeout(() => { if (!S.me) loadProfile(); }, 0);
      }
    } else if (event === 'SIGNED_OUT') {
      S.uid = null; S.me = null; S.user = null;
      $('auth').hidden = false;
      $('shell').hidden = true;
    }
  });
}

let profilePromise = null;

// Race a promise against a 10-second ceiling; timeouts reject.
const withTimeout = (ms, p) => {
  let t;
  const onTimeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([p, onTimeout]).then(
    v => { clearTimeout(t); return v; },
    e => { clearTimeout(t); throw e; }
  );
};

// One in-flight profile lookup at a time: boot() and the SIGNED_IN event
// share the same promise, so the query and enterApp() run only once.
const loadProfile = async () => {
  if (!S.uid) return;
  if (profilePromise) return profilePromise;
  profilePromise = (async () => {
    try {
      const { data, error } = await withTimeout(10000, sb.from('members').select('*').eq('id', S.uid).single());
      if (data) {
        S.me = { uid: S.uid, name: data.name, role: data.role, title: data.title || '' };
        showAdminNav();
        enterApp(false);
      } else if (error && error.code === 'PGRST116') {
        showAuth('create');
      } else {
        showAuth('signin', 'Couldn\'t sign you in, try again');
      }
    } catch (e) {
      showAuth('signin', 'Couldn\'t sign you in, try again');
    } finally {
      profilePromise = null;
    }
  })();
  return profilePromise;
};

// ---------- auth screens ----------
const showAuth = (kind, msg) => {
  const card = $('authCard');
  card.replaceChildren();
  card.append(h('div', { class: 'badge' }, h('img', { src: 'logo.png', alt: 'Gao Creative Studios' })));
  if (kind === 'loading') {
    card.append(h('h2', { text: 'Opening your site log…' }), h('p', { class: 'hint', text: 'Signing you in.' }));
  } else if (kind === 'create') {
    let role = 'Inspector';
    card.append(
      h('h2', { text: 'Create your profile' }),
      h('p', { class: 'hint', text: 'This is how your team sees you on site.' }),
      h('label', { class: 'l', for: 'auName', text: 'Your name' }),
      h('input', { id: 'auName', type: 'text', placeholder: 'Name and surname', autocomplete: 'name' }),
      h('label', { class: 'l', for: 'auUsername', text: 'Username' }),
      h('input', { id: 'auUsername', type: 'text', placeholder: 'gao', autocomplete: 'username' }),
      h('label', { class: 'l', for: 'auPassword', text: 'Password' }),
      pwField('auPassword', 'Choose a password', 'new-password'),
      h('label', { class: 'l', for: 'auInvite', text: 'Team invite code' }),
      h('input', { id: 'auInvite', type: 'text', placeholder: 'Ask your team lead', autocomplete: 'off' }),
      h('label', { class: 'l', for: 'auTitle', text: 'Job title (optional)' }),
      h('input', { id: 'auTitle', type: 'text', placeholder: 'Trainee inspector', autocomplete: 'off' }),
      h('label', { class: 'l', text: 'Your team' })
    );
    const seg = h('div', { class: 'seg' });
    card.append(seg);
    // Sign-up may only create Inspector, NDT, or Office — never Admin.
    const signupRoles = Object.entries(ROLES).filter(([k]) => k !== 'Admin');
    signupRoles.forEach(([r, label]) => {
      seg.append(h('button', {
        type: 'button', 'data-r': r, text: ROLES[r],
        'aria-pressed': role === r ? 'true' : 'false',
        onclick: () => {
          role = r;
          [...seg.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.r === role ? 'true' : 'false'));
        }
      }));
    });
    const note = h('p', { class: 'status' });
    const btn = h('button', {
      class: 'btn', type: 'button', style: 'width:100%;margin-top:16px',
      text: 'Create profile and enter',
      onclick: async () => {
        const name = $('auName').value.trim();
        const username = $('auUsername').value.trim();
        const email = username + '@example.com';
        const password = $('auPassword').value.trim();
        const invite = $('auInvite').value.trim();
        if (!name || !username || !password) { $('auName').focus(); return; }
        btn.disabled = true; note.textContent = '';
        try {
          await signUp(email, password, invite, name, role, $('auTitle').value.trim());
          toast('Account created. Sign in now.');
          showAuth('signin');
        } catch (e) {
          btn.disabled = false;
          note.textContent = e.message || dbErr(e);
        }
      }
    });
    card.append(btn, note);

    // sign in link
    const signinLink = h('p', { class: 'hint', style: 'margin-top:12px;text-align:center' });
    signinLink.innerHTML = 'Already have an account? <button type="button" id="gotoSignin" style="background:none;border:0;color:var(--m2);cursor:pointer">Sign in</button>';
    card.append(signinLink);
    $('gotoSignin').onclick = () => showAuth('signin');
  } else if (kind === 'signin') {
    card.append(
      h('h2', { text: 'Sign in' }),
      h('p', { class: 'hint', text: 'Enter your username and password.' }),
      h('label', { class: 'l', for: 'siUsername', text: 'Username' }),
      h('input', { id: 'siUsername', type: 'text', placeholder: 'gao', autocomplete: 'username' }),
      h('label', { class: 'l', for: 'siPassword', text: 'Password' }),
      pwField('siPassword', 'Your password', 'current-password')
    );
    const note = h('p', { class: 'status', text: msg || '' });
    const btn = h('button', {
      class: 'btn', type: 'button', style: 'width:100%;margin-top:16px',
      text: 'Sign in',
      onclick: async () => {
        const username = $('siUsername').value.trim();
        const email = username + '@example.com';
        const password = $('siPassword').value.trim();
        if (!username || !password) { $('siUsername').focus(); return; }
        btn.disabled = true; note.textContent = '';
        try {
          await signIn(email, password);
        } catch (e) {
          btn.disabled = false;
          note.textContent = e.message || dbErr(e);
        }
      }
    });
    card.append(btn, note);
    const signupLink = h('p', { class: 'hint', style: 'margin-top:12px;text-align:center' });
    signupLink.innerHTML = 'New here? <button type="button" id="gotoSignup" style="background:none;border:0;color:var(--m2);cursor:pointer">Create profile</button>';
    card.append(signupLink);
    $('gotoSignup').onclick = () => showAuth('create');
  }
  $('auth').hidden = false;
};

const enterApp = (fresh) => {
  $('auth').hidden = true;
  $('shell').hidden = false;
  fillIcons();
  renderMe();
  const sh = $('shell');
  sh.classList.add('intro');
  setTimeout(() => sh.classList.remove('intro'), 3200);
  moveInd(); setTimeout(moveInd, 400);
  initDial(); buildNdtForm(); startTilt();
  loadJobs();
  loadMembers();
  resubChan();
  renderChips();
  renderHome();
  setTimeout(() => animDial(readiness().pct), 700);
  if (fresh) toast('Welcome, ' + firstName()); else toast('Welcome back, ' + firstName());
};

const firstName = () => S.me ? S.me.name.split(' ')[0] : '';
const renderMe = () => {
  const b = $('meBtn');
  b.textContent = S.me ? initials(S.me.name) : '?';
  b.style.setProperty('--rc', S.me ? RCOL[S.me.role] : '#fff');
};

// ---------- jobs ----------
const loadJobs = async () => {
  if (!sb) return;
  const { data, error } = await sb.from('jobs').select('*').order('created_at', { ascending: false }).limit(100);
  if (error) { toast(dbErr(error)); return; }
  S.jobs = (data || []).map(j => ({ id: j.id, ...j }));
  renderJobs();
  if (!S.job) {
    const open = S.jobs.find(j => j.status !== 'closed');
    if (open) openJob(open.id, true);
  }
  renderHome();
};

const renderJobs = () => {
  const box = $('jobList');
  box.replaceChildren();
  $('jobEmpty').hidden = S.jobs.length > 0;
  S.jobs.forEach(j => {
    const closed = j.status === 'closed';
    box.append(h('button', {
      class: 'jr' + (closed ? ' closed' : ''),
      type: 'button',
      onclick: () => { openJob(j.id); closeSheet('jobsSheet'); }
    },
      h('span', { class: 'ico g', html: null }),
      h('span', { class: 'tx' },
        h('b', { text: j.title || 'Untitled job' }),
        h('small', { text: [j.client, j.unit].filter(Boolean).join(' · ') || 'No client set' })
      ),
      h('span', { class: 'pill' + (closed ? ' draft' : ''), text: closed ? 'Closed' : 'Open' })
    ));
    box.lastChild.firstChild.innerHTML = svg('gauge', 22);
  });
};

const updateJobHead = () => {
  const j = jobById(S.job);
  if (!j) return;
  $('jobBtnT').textContent = j.title || 'Untitled job';
  const b = $('jClose');
  b.hidden = false;
  b.textContent = j.status === 'closed' ? 'Reopen current job' : 'Close current job';
};

const jobById = id => S.jobs.find(j => j.id === id) || null;

$('jobForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('jobTitle').value.trim();
  if (!title) return;
  if (!sb) { toast('Database not available.'); return; }
  sb.from('jobs').insert([{
    title, client: $('jobClient').value.trim(), unit: $('jobUnit').value.trim(),
    status: 'open', created_by: S.me ? S.me.name : ''
  }]).then(() => {
    $('jobForm').reset();
    $('newJob').open = false;
    closeSheet('jobsSheet');
    loadJobs().then(() => {
      const newJob = S.jobs[0];
      if (newJob) { openJob(newJob.id); S.chan = 'job'; resubChan(); setView('home'); }
    });
  }).catch(er => toast(dbErr(er)));
});

$('jClose').addEventListener('click', () => {
  const j = jobById(S.job);
  if (!j) return;
  if (!sb) return;
  sb.from('jobs').update({ status: j.status === 'closed' ? 'open' : 'closed' }).eq('id', j.id)
    .catch(e => toast(dbErr(e)));
});

const unsubJob = () => {
  S.subsJob.forEach(u => { try { u(); } catch (e) {} });
  S.subsJob = [];
  S.jobMsgs = []; S.ndt = []; S.rep = null; S.siteKey = null; S.dirty = {};
};

const openJob = (id, quiet) => {
  unsubJob();
  S.job = id; S.firstSnap = true; S.chan = 'job';
  updateJobHead(); renderReport(); renderNdt(); renderHome();
  const base = 'jobs/' + id;
  if (!sb) return;
  S.subsJob.push(sb.from(base + '/messages').on('*', () => {
    refreshJobMsgs();
  }));
  // Simpler: poll-ish via initial load + realtime would need postgres changes.
  // Use a one-time fetch + listen on channel_messages for cross-job.
  loadJobData(id);
  const j = jobById(id);
  if (!quiet && j) toast((j.title || 'Job') + ' opened');
};

const loadJobData = async (id) => {
  if (!sb) return;
  const [mRes, nRes, rRes] = await Promise.all([
    sb.from('job_messages').select('*').eq('job_id', id).order('created_at', { ascending: true }).limit(200),
    sb.from('ndt_records').select('*').eq('job_id', id).order('created_at', { ascending: true }).limit(100),
    sb.from('reports').select('*').eq('job_id', id).single()
  ]);
  S.jobMsgs = (mRes.data || []).map(d => ({ id: d.id, ...d }));
  S.ndt = (nRes.data || []).map(d => ({ id: d.id, ...d }));
  S.rep = rRes.data || {};
  renderNdt(); renderReport(); renderHome();
};

// ---------- home ----------
const readiness = () => {
  const r = S.rep || {};
  const media = S.jobMsgs.some(d => d.mediaId);
  const items = [
    ['Template', !!r.template_text],
    ['Notes', (r.notes || '').trim().length > 20],
    ['NDT', S.ndt.length > 0],
    ['Photos', media],
    ['Draft', !!r.draft]
  ];
  return { items, pct: S.job ? items.filter(x => x[1]).length * 20 : 0 };
};

const initDial = () => {
  const g = $('ticks');
  g.replaceChildren();
  for (let i = 0; i <= 30; i++) {
    const a = (135 + 270 * i / 30) * Math.PI / 180;
    const long = i % 5 === 0;
    const r1 = long ? 68 : 74, r2 = 84;
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    l.setAttribute('x1', 130 + r1 * Math.cos(a));
    l.setAttribute('y1', 130 + r1 * Math.sin(a));
    l.setAttribute('x2', 130 + r2 * Math.cos(a));
    l.setAttribute('y2', 130 + r2 * Math.sin(a));
    l.setAttribute('stroke', 'rgba(255,255,255,.28)');
    l.setAttribute('stroke-width', long ? 2.4 : 1.6);
    l.setAttribute('stroke-linecap', 'round');
    l.dataset.p = i / 30 * 100;
    g.append(l);
  }
};

const paintDial = v => {
  $('arc').setAttribute('stroke-dasharray', v + ' 100');
  $('arcG').setAttribute('stroke-dasharray', v + ' 100');
  const a = (135 + 2.7 * v) * Math.PI / 180;
  $('knob').setAttribute('cx', 130 + 104 * Math.cos(a));
  $('knob').setAttribute('cy', 130 + 104 * Math.sin(a));
  $('ticks').childNodes.forEach(l => l.setAttribute('stroke', (+l.dataset.p <= v && v > 0) ? '#fff' : 'rgba(255,255,255,.28)'));
  $('dialVal').textContent = Math.round(v) + '%';
};

let dialRaf = 0;
const animDial = (to) => {
  cancelAnimationFrame(dialRaf);
  const from = S.dialV, t0 = performance.now(), d = 700;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { S.dialV = to; paintDial(to); return; }
  const step = t => {
    const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 3);
    S.dialV = from + (to - from) * e;
    paintDial(S.dialV);
    if (k < 1) dialRaf = requestAnimationFrame(step);
  };
  dialRaf = requestAnimationFrame(step);
};

const renderSite = () => {
  const media = $('siteMedia');
  const last = [...S.jobMsgs].reverse().find(d => d.mediaId);
  const key = last ? last.id : 'none:' + (S.job || '');
  if (key === S.siteKey) { updateAgo(last); return; }
  const first = S.siteKey === null;
  S.siteKey = key;
  media.replaceChildren();
  if (!last) {
    media.append(h('div', { class: 'none' }, h('span', { html: null }), h('span', { text: S.job ? 'No photos or clips yet. Post one in the job chat.' : 'Open a job to see its latest photo.' })));
    media.firstChild.firstChild.innerHTML = svg('camera', 30);
    $('siteTitle').textContent = (jobById(S.job) || {}).title || 'Latest from site';
    $('siteSub').textContent = '';
    $('siteAgo').textContent = 'No photos yet';
  } else {
    const m = last;
    signedUrl(m.media_id).then(src => {
      if (m.media_type === 'video') media.append(h('video', { src, muted: true, loop: true, autoplay: true, playsinline: true }));
      else media.append(h('img', { src, alt: m.text || 'Latest site photo', loading: 'lazy' }));
    });
    $('siteTitle').textContent = (jobById(S.job) || {}).title || 'Latest from site';
    $('siteSub').textContent = (m.text ? m.text + ' · ' : '') + m.author;
    updateAgo(last);
  }
  if (!first) {
    const t = $('siteTile');
    t.classList.remove('wipe'); void t.offsetWidth; t.classList.add('wipe');
    setTimeout(() => t.classList.remove('wipe'), 950);
  }
};

const updateAgo = last => { if (last) $('siteAgo').textContent = 'Latest · ' + ago(last.created_at || last.ts); };

$('siteTile').addEventListener('click', () => {
  const last = [...S.jobMsgs].reverse().find(d => d.mediaId);
  if (!last) { setView('chat'); return; }
  openBox(last);
});
$('siteTile').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('siteTile').click(); } });

const openBox = (m) => {
  const b = $('box');
  signedUrl(m.media_id).then(src => {
    b.replaceChildren(m.media_type === 'video'
      ? h('video', { src, controls: true, autoplay: true, playsinline: true })
      : h('img', { src, alt: m.text || 'Photo, full size' }));
    b.hidden = false;
  });
};
const closeBox = () => { const b = $('box'); b.hidden = true; b.replaceChildren(); };
$('box').addEventListener('click', e => { if (e.target.tagName !== 'VIDEO') closeBox(); });

const renderHome = () => {
  const j = jobById(S.job), has = !!j;
  $('noJob').hidden = has;
  $('jcT').textContent = has ? (j.title || 'Untitled job') : 'No job open';
  $('jcS').textContent = has ? ([j.client, j.unit].filter(Boolean).join(' · ') || 'Tap to switch job') : 'Tap to choose a job';
  if (!has) $('jobBtnT').textContent = 'Jobs';
  renderSite();
  const rd = readiness();
  $('checks').replaceChildren(...rd.items.map(([n, ok]) => {
    const li = h('li', { class: ok ? 'on' : '' });
    li.innerHTML = (ok ? svg('check', 13) : '') + '';
    li.append(n);
    return li;
  }));
  if (Math.abs(S.dialV - rd.pct) > .5 && S.view === 'home') animDial(rd.pct);
  else if (S.view !== 'home') { S.dialV = rd.pct; paintDial(rd.pct); }
  const r = S.rep || {};
  const st = r.status === 'approved' ? ['ok', 'Approved'] : r.draft ? ['draft', 'Draft'] : ['', 'Not started'];
  const ds = $('dialSt');
  ds.className = 'st ' + st[0];
  ds.lastChild.textContent = has ? st[1] : 'No job';
  $('ndtStat').textContent = S.ndt.length + (S.ndt.length === 1 ? ' record' : ' records');
  $('ndtSub').textContent = S.ndt.length ? (S.ndt[0].method || 'Calibration') : 'None yet';
  $('repStat').textContent = has ? st[1] : 'No job';
  $('repCard').classList.toggle('on', r.status === 'approved');
  $('repSub').textContent = r.status === 'approved' ? 'Ready for the client' : r.draft ? 'Needs checking' : (r.template_text ? 'Ready to draft' : 'Needs a template');
  const msgs = S.jobMsgs.slice(-3);
  const ul = $('cpList');
  ul.replaceChildren();
  if (!msgs.length) ul.append(h('li', { text: has ? 'No messages in this job yet.' : 'Open a job to see its chat.' }));
  msgs.forEach(d => {
    ul.append(h('li', {}, h('b', { text: d.author + ': ' }), d.text || (d.media_type === 'video' ? '[video clip]' : '[photo]')));
  });
  const lastM = S.jobMsgs[S.jobMsgs.length - 1];
  $('cpWhen').textContent = lastM ? ago(lastM.created_at || lastM.ts) : '';
  $('cpEq').classList.toggle('live', !!lastM && Date.now() - (lastM.created_at || lastM.ts) < 120000);
  renderStore();
};

const renderStore = () => {
  const u = S.usage;
  if (!u) { $('storeTxt').textContent = sb ? 'Checking' : 'Not available'; return; }
  const p = Math.min(100, u.bytes / u.maxBytes * 100);
  $('storeFill').style.width = Math.max(4, p) + '%';
  $('storeTxt').textContent = fmtMB(u.bytes) + ' of ' + fmtMB(u.maxBytes);
};

// refresh storage usage
const refreshUsage = async () => {
  if (!sb) return;
  try {
    const { data } = await sb.storage.from('uploads').list('', { limit: 1 });
    // Supabase doesn't return total usage directly; approximate by listing
    const { data: files } = await sb.storage.from('uploads').list('', { limit: 1000 });
    const bytes = (files || []).reduce((sum, f) => sum + (f.metadata ? f.metadata.size : 0), 0);
    S.usage = { bytes, maxBytes: 1024 * 1024 * 1024 }; // 1GB free tier approx
    renderStore();
  } catch (e) {}
};
setInterval(() => {
  const c = $('clock');
  if (c) c.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const last = [...S.jobMsgs].reverse().find(d => d.mediaId);
  updateAgo(last);
  const l = S.jobMsgs[S.jobMsgs.length - 1];
  if (l) $('cpWhen').textContent = ago(l.created_at || l.ts);
}, 1000);

// ---------- chat ----------
const msgEls = new Map();
const chanPath = c => c === 'job' ? (S.job ? 'job_messages?job_id=eq.' + S.job : null) : 'channel_messages?channel=eq.' + c;
const chatDocs = () => S.chan === 'job' ? S.jobMsgs : S.chanMsgs;

const renderChips = () => {
  const box = $('chanChips');
  box.replaceChildren();
  Object.keys(CH).forEach(k => {
    box.append(h('button', {
      type: 'button', 'aria-pressed': S.chan === k ? 'true' : 'false',
      disabled: k === 'job' && !S.job,
      style: k === 'job' && !S.job ? 'opacity:.4' : null,
      text: k === 'job' && S.job ? (jobById(S.job) || {}).title || 'This job' : CH[k],
      onclick: () => {
        if (k === 'job' && !S.job) { toast('Open a job first.'); return; }
        S.chan = k; S.firstSnap = true; resubChan(); renderChips(); resetChat(); syncMsgs(chatDocs()); scrollMsgs(true);
      }
    }));
  });
};

let realtimeChan = null;
const resubChan = () => {
  if (realtimeChan) {
    sb.removeChannel(realtimeChan);
    realtimeChan = null;
  }
  S.chanMsgs = [];
  if (!sb) return;
  loadChanMsgs();
  // Realtime subscription for new messages
  realtimeChan = sb.channel('chat-' + S.chan);
  realtimeChan.on('postgres_changes', {
    event: 'INSERT',
    schema: 'public',
    table: S.chan === 'job' ? 'job_messages' : 'channel_messages',
    filter: S.chan === 'job' ? 'job_id=eq.' + S.job : 'channel=eq.' + S.chan
  }, payload => {
    const row = payload.new;
    const doc = { id: row.id, ...row };
    if (S.chan === 'job') S.jobMsgs.push(doc); else S.chanMsgs.push(doc);
    if (S.chan === (S.chan === 'job' ? 'job' : S.chan)) {
      syncMsgs(chatDocs());
      renderHome();
    }
  });
  realtimeChan.subscribe();
};

const loadChanMsgs = async () => {
  if (!sb) return;
  let query;
  if (S.chan === 'job') {
    query = sb.from('job_messages').select('*').eq('job_id', S.job).order('created_at', { ascending: true }).limit(200);
  } else {
    query = sb.from('channel_messages').select('*').eq('channel', S.chan).order('created_at', { ascending: true }).limit(200);
  }
  const { data } = await query;
  if (S.chan === 'job') S.jobMsgs = (data || []).map(d => ({ id: d.id, ...d }));
  else S.chanMsgs = (data || []).map(d => ({ id: d.id, ...d }));
  syncMsgs(chatDocs());
};

const resetChat = () => {
  msgEls.forEach(el => el.remove());
  msgEls.clear();
  $('msgEmpty').hidden = false;
};

const nearBottom = () => {
  const l = $('msgList');
  return l.scrollHeight - l.scrollTop - l.clientHeight < 140;
};

const scrollMsgs = f => {
  const l = $('msgList');
  if (f || nearBottom()) l.scrollTop = l.scrollHeight;
};

const buildMsg = (id, m) => {
  const mine = S.me && (m.uid ? m.uid === S.uid : (m.author === S.me.name && m.role === S.me.role));
  const body = h('div');
  if (m.text) body.append(h('p', { text: m.text }));
  if (m.media_id) {
    const srcPromise = signedUrl(m.media_id);
    srcPromise.then(src => {
      if (m.media_type === 'video') body.append(h('video', { src, controls: true, playsinline: true, preload: 'metadata' }));
      else {
        const img = h('img', { src, alt: m.text || 'Photo from site', loading: 'lazy' });
        img.addEventListener('click', () => openBox(m));
        body.append(img);
      }
    });
  }
  const el = h('article', { class: 'msg' + (mine ? ' me' : '') },
    h('div', { class: 'meta' },
      h('span', { class: 'name', text: m.author || 'Unknown' }),
      roleChip(m.role),
      h('span', { class: 'time', text: fmtTime(m.created_at || m.ts) })
    ),
    body
  );
  if (mine) {
    const path = S.chan === 'job' ? 'job_messages' : 'channel_messages';
    const d = h('button', { class: 'del', type: 'button', text: 'Delete' });
    const delWithConfirm = () => {
      sb.from(path).delete().eq('id', id).then(() => {
        // removed from UI by realtime or refetch
      }).catch(e => toast(dbErr(e)));
    };
    twoTap(d, 'Tap again to delete', delWithConfirm);
    el.append(d);
  }
  return el;
};

const syncMsgs = docs => {
  const stick = S.firstSnap || nearBottom();
  const ids = new Set(docs.map(d => d.id));
  msgEls.forEach((el, id) => { if (!ids.has(id)) { el.remove(); msgEls.delete(id); } });
  const list = $('msgList');
  let prev = null;
  docs.forEach(d => {
    let el = msgEls.get(d.id);
    if (!el) { el = buildMsg(d.id, d.data ? d.data : d); msgEls.set(d.id, el); }
    let want = prev ? prev.nextSibling : list.firstChild;
    if (want && want.id === 'msgEmpty') want = want.nextSibling;
    if (el !== want) list.insertBefore(el, want);
    prev = el;
  });
  $('msgEmpty').hidden = docs.length > 0;
  if (stick && S.view === 'chat') { scrollMsgs(true); S.firstSnap = false; }
};

// ---------- chat media ----------
const okImg = /^image\/(jpeg|png|webp|gif)$/;

const shrink = file => createImageBitmap(file, { imageOrientation: 'from-image' }).then(bmp => {
  const sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * sc));
  c.height = Math.max(1, Math.round(bmp.height * sc));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
}).then(b => (b && b.size < file.size) ? b : (okImg.test(file.type) ? file : b))
  .catch(() => okImg.test(file.type) ? file : null);

const pick = file => {
  if (!file) return;
  if (!sb) { toast('Storage not available.'); return; }
  if (/^image\//.test(file.type)) {
    $('sendNote').textContent = 'Preparing photo…';
    shrink(file).then(b => {
      $('sendNote').textContent = 'Keep clips under 30 seconds.';
      if (!b) { toast('That photo format is not supported. Try the camera button.'); return; }
      clearPending();
      S.pending = { blob: b, type: b.type || 'image/jpeg', kind: 'image', url: URL.createObjectURL(b) };
      renderPending();
    });
  } else if (/^video\//.test(file.type) || /\.(mp4|mov|webm)$/i.test(file.name)) {
    if (file.size > 31 * 1048576) { toast('That clip is ' + fmtMB(file.size) + '. Keep clips under 30 seconds (about 30 MB).'); return; }
    const t = /^video\/(mp4|webm)$/.test(file.type) ? file.type : 'video/mp4';
    clearPending();
    S.pending = { blob: file, type: t, kind: 'video', url: URL.createObjectURL(file) };
    renderPending();
  } else toast('Use a photo or a video clip.');
};

const clearPending = () => {
  if (S.pending) { try { URL.revokeObjectURL(S.pending.url); } catch (e) {} }
  S.pending = null;
  renderPending();
};

const renderPending = () => {
  const p = $('preview');
  p.replaceChildren();
  if (!S.pending) { p.hidden = true; return; }
  p.hidden = false;
  p.append(S.pending.kind === 'video'
    ? h('video', { src: S.pending.url, muted: true, playsinline: true, preload: 'metadata' })
    : h('img', { src: S.pending.url, alt: 'Photo to send' }),
    h('span', { text: (S.pending.kind === 'video' ? 'Clip' : 'Photo') + ' ready · ' + fmtMB(S.pending.blob.size) }),
    h('button', { class: 'btn ghost sm', type: 'button', text: 'Remove', onclick: clearPending })
  );
};

[['bPhoto', 'fPhoto'], ['bVideo', 'fVideo'], ['bFile', 'fFile']].forEach(([b, f]) => {
  $(b).addEventListener('click', () => $(f).click());
  $(f).addEventListener('change', e => { const x = e.target.files && e.target.files[0]; e.target.value = ''; pick(x); });
});

$('msgText').addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = Math.min(120, this.scrollHeight) + 'px';
});

const setSending = on => {
  S.sending = on;
  $('bSend').disabled = on;
  $('bSend').textContent = on ? 'Sending' : 'Send';
};

const send = async () => {
  if (S.sending) return;
  const text = $('msgText').value.trim();
  if (!text && !S.pending) return;
  const path = S.chan === 'job' ? 'job_messages' : 'channel_messages';
  if (S.chan === 'job' && !S.job) { toast('Open a job first, or pick another channel.'); return; }
  setSending(true);
  const p = S.pending;
  let mediaId = null, mediaType = null;
  if (p) {
    $('sendNote').textContent = 'Uploading ' + fmtMB(p.blob.size) + '…';
    try {
      const filePath = await uploadFile(p.blob, p.kind === 'video' ? 'clip.mp4' : 'photo.jpg');
      mediaId = filePath;
      mediaType = p.kind;
    } catch (e) {
      $('sendNote').textContent = 'Keep clips under 30 seconds.';
      toast(assetErr(e));
      setSending(false);
      return;
    }
  }
  const row = {
    author: S.me.name,
    role: S.me.role,
    uid: S.uid,
    text,
    media_id: mediaId,
    media_type: mediaType,
    created_at: new Date().toISOString()
  };
  if (S.chan === 'job') row.job_id = S.job; else row.channel = S.chan;
  try {
    await sb.from(path).insert([row]);
    $('msgText').value = '';
    $('msgText').style.height = '46px';
    clearPending();
    $('sendNote').textContent = 'Keep clips under 30 seconds.';
    S.firstSnap = true;
    if (S.chan === 'job') loadJobData(S.job); else loadChanMsgs();
    refreshUsage();
  } catch (e) {
    $('sendNote').textContent = 'Keep clips under 30 seconds.';
    toast(dbErr(e));
  }
  setSending(false);
};

$('bSend').addEventListener('click', send);

// ---------- NDT ----------
const NDT = [
  ['method', 'Method', 'select', ['UT thickness', 'UT flaw detection', 'MT (magnetic particle)', 'PT (dye penetrant)', 'RT (radiography)', 'ET (eddy current)', 'Hardness', 'Other']],
  ['date', 'Calibration date', 'date'],
  ['instrument', 'Instrument (make and model)', 'text'],
  ['serial', 'Serial number', 'text'],
  ['probe', 'Probe / transducer', 'text'],
  ['block', 'Calibration block / reference standard', 'text'],
  ['settings', 'Settings (velocity, zero, range, gain…)', 'textarea'],
  ['tech', 'Technician', 'text'],
  ['cert', 'Certificate / level number', 'text'],
  ['notes', 'Readings and remarks', 'textarea']
];

const today = () => {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
};

const buildNdtForm = () => {
  const f = $('ndtForm');
  if (f.children.length) return;
  NDT.forEach(x => {
    const id = 'ndt_' + x[0];
    f.append(h('label', { class: 'l', for: id, text: x[1] }));
    if (x[2] === 'select') f.append(h('select', { id }, x[3].map(o => h('option', { value: o, text: o }))));
    else if (x[2] === 'textarea') f.append(h('textarea', { id, rows: 3 }));
    else f.append(h('input', { id, type: x[2] === 'date' ? 'date' : 'text' }));
  });
  f.append(h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { class: 'btn', type: 'submit', text: 'Save record' })));
  f.addEventListener('submit', e => {
    e.preventDefault();
    if (!S.job) { toast('Open a job first.'); return; }
    const rec = { job_id: S.job, ts: Date.now(), by: S.me.name, by_role: S.me.role, uid: S.uid };
    NDT.forEach(x => { rec[x[0]] = $('ndt_' + x[0]).value.trim(); });
    rec.date = $('ndt_date').value || null;
    if (!sb) { toast('Database not available.'); return; }
    sb.from('ndt_records').insert([rec]).then(() => {
      ['instrument', 'serial', 'probe', 'block', 'settings', 'notes'].forEach(k => { $('ndt_' + k).value = ''; });
      $('ndtWrap').open = false;
      toast('Calibration record saved.');
      loadJobData(S.job);
    }).catch(er => toast(dbErr(er)));
  });
  fillNdtDefaults();
};

const fillNdtDefaults = () => {
  if (!$('ndt_date')) return;
  if (!$('ndt_date').value) $('ndt_date').value = today();
  if (S.me && !$('ndt_tech').value) $('ndt_tech').value = S.me.name;
};

const renderNdt = () => {
  const box = $('ndtList');
  box.replaceChildren();
  fillNdtDefaults();
  $('ndtEmpty').hidden = S.ndt.length > 0 || !S.job;
  if (!S.job) { box.append(h('p', { class: 'empty', text: 'Open a job to see its calibration records.' })); return; }
  S.ndt.forEach(d => {
    const r = d;
    const dl = h('dl', { class: 'kv' });
    NDT.forEach(x => { if (x[0] === 'method' || x[0] === 'date' || !r[x[0]]) return; dl.append(h('dt', { text: x[1].split(' (')[0] }), h('dd', { text: r[x[0]]})); });
    const card = h('div', { class: 'c card' },
      h('div', { class: 'row' },
        h('h3', { text: r.method || 'Calibration' }),
        roleChip(r.by_role || 'NDT'),
        h('span', { class: 'savedat', text: r.date || fmtTime(r.created_at || r.ts) })
      ),
      dl
    );
    if (S.me && (r.uid ? r.uid === S.uid : r.by === S.me.name)) {
      const del = h('button', { class: 'btn ghost sm', type: 'button', text: 'Delete', style: 'margin-top:10px' });
      twoTap(del, 'Tap again to delete', () => {
        sb.from('ndt_records').delete().eq('id', r.id).then(() => { loadJobData(S.job); }).catch(e => toast(dbErr(e)));
      });
      card.append(del);
    }
    box.append(card);
  });
};

// ---------- report ----------
let repQ = Promise.resolve();
const saveRep = patch => {
  const job = S.job;
  if (!sb || !job) return Promise.reject({ code: 'unavailable' });
  repQ = repQ.catch(() => {}).then(() =>
    sb.from('reports').upsert({ job_id: job, uid: S.uid, ...patch, updated_at: new Date().toISOString() })
  );
  return repQ;
};

const setIfIdle = (id, val, key) => {
  const el = $(id);
  if (S.dirty[key] || document.activeElement === el) return;
  if (el.value !== val) el.value = val;
};

const renderReport = () => {
  const r = S.rep || {};
  $('tplName').textContent = r.template_text ? (r.template_name || 'Pasted template') + ' · ' + r.template_text.length + ' characters' : 'No template yet';
  setIfIdle('tplText', r.template_text || '', 'tpl');
  setIfIdle('notes', r.notes || '', 'notes');
  if (!S.gen) setIfIdle('draft', r.draft || '', 'draft');
  const pill = $('repPill');
  if (r.draft) {
    pill.hidden = false;
    const ok = r.status === 'approved';
    pill.textContent = ok ? 'Approved' : 'Draft';
    pill.className = 'pill' + (ok ? '' : ' draft');
  } else pill.hidden = true;
  if (!S.armDraft) $('bGen').textContent = S.gen ? 'Drafting…' : (r.draft ? 'Redraft with AI' : 'Draft report with AI');
  $('bGen').disabled = !S.job || S.gen;
  if (!S.gen) $('genNote').textContent = !S.job ? 'Open a job first.' : (r.draftBy ? 'Last drafted by ' + r.draft_by + ' · ' + fmtTime(r.draft_ts) : '');
  $('bApprove').disabled = !r.draft || r.status === 'approved';
  $('apprNote').textContent = r.status === 'approved' ? 'Approved by ' + r.approved_by + ' · ' + fmtTime(r.approved_ts) : (r.draft ? 'Not approved yet.' : '');
};

$('bTpl').addEventListener('click', () => $('tplFile').click());
$('tplFile').addEventListener('change', e => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  readTemplate(f).then(txt => {
    if (!txt.trim()) throw new Error('That file has no readable text. Paste the template text instead.');
    txt = txt.slice(0, 60000);
    $('tplText').value = txt;
    S.dirty.tpl = false;
    return saveRep({ template_name: f.name, template_text: txt }).then(() => toast('Template loaded.'));
  }).catch(err => toast(err && err.message ? err.message : 'Could not read that file. Paste the text instead.'));
});
$('tplText').addEventListener('input', () => { S.dirty.tpl = true; });
$('bTplSave').addEventListener('click', () => {
  const t = $('tplText').value.trim().slice(0, 60000);
  saveRep({ template_name: (S.rep && S.rep.template_name) || 'Pasted template', template_text: t })
    .then(() => { S.dirty.tpl = false; toast('Template saved.'); })
    .catch(e => toast(dbErr(e)));
});

// Use built-in Zwane GVI Rev 03 template
$('bTplZwane').addEventListener('click', () => {
  $('tplText').value = ZWANE_GVI_REV03_TEMPLATE;
  S.dirty.tpl = true;
  toast('Zwane GVI Rev 03 template loaded.');
});

// Show template reference sheet (placeholders only)
$('bTplRef').addEventListener('click', () => {
  renderTplRef();
  openSheet('tplRefSheet');
});

// Export PDF: render draft into print-friendly A4 view and trigger browser print
$('bPdf').addEventListener('click', () => {
  const t = $('draft').value.trim();
  if (!t) { toast('Nothing to export yet.'); return; }
  renderPdfView(t);
  const pv = $('pdfView');
  pv.hidden = false;
  // Give the DOM a moment to render, then print
  setTimeout(() => {
    window.print();
    setTimeout(() => { pv.hidden = true; }, 1000);
  }, 100);
});

// ---------- Zwane GVI Rev 03 helpers ----------

// Render the template reference sheet with placeholder-only content
function renderTplRef() {
  const box = $('tplRefContent');
  box.replaceChildren();
  const tpl = ZWANE_GVI_REV03_TEMPLATE;
  const lines = tpl.split('\n');
  let curSection = null;
  lines.forEach(line => {
    if (line === 'ZWANE GVI REV 03 — VISUAL INSPECTION REPORT') {
      box.append(h('div', { class: 'tpl-ref-header' },
        h('p', { class: 'tpl-ref-title', text: 'Zwane GVI Rev 03 — Visual Inspection Report' }),
        h('p', { class: 'tpl-ref-sub', text: 'Sample form — placeholder values only' })
      ));
      return;
    }
    if (line.match(/^[A-Z][A-Za-z ,()'-]+:$/) && line.length < 60 && !line.includes('[')) {
      // Section title
      curSection = h('div', { class: 'tpl-ref-section' });
      box.append(curSection);
      curSection.append(h('div', { class: 'tpl-ref-section-title', text: line.replace(':', '') }));
      return;
    }
    if (curSection && line.trim() === '') return;
    if (line.startsWith('[') && line.endsWith(']')) {
      // Placeholder field line
      const key = line.slice(1, -1);
      const row = h('div', { class: 'tpl-ref-field-row' });
      row.append(h('div', { class: 'tpl-ref-field' },
        h('b', { text: key + ':' }),
        h('span', { text: '[' + key + ']' })
      ));
      if (curSection) curSection.append(row); else box.append(row);
      return;
    }
    if (line.startsWith('RESULTS')) {
      curSection = h('div', { class: 'tpl-ref-section' });
      box.append(curSection);
      curSection.append(h('div', { class: 'tpl-ref-section-title', text: 'Results' }));
      const res = h('div', { class: 'tpl-ref-results' });
      curSection.append(res);
      ['Element 1', 'Element 2', 'Element 3'].forEach(el => {
        const r = h('div', { class: 'tpl-ref-result-row' });
        r.append(h('div', { class: 'tpl-ref-result-elem', text: el + ':' }));
        r.append(h('div', { class: 'tpl-ref-result-val', text: '[' + el.toLowerCase() + ' result]' }));
        res.append(r);
      });
      return;
    }
    if (curSection) {
      curSection.append(h('div', { class: 'tpl-ref-text-line', text: line }));
    } else {
      box.append(h('div', { class: 'tpl-ref-text-line', text: line }));
    }
  });
}

// Populate the PDF print view from a draft text string
function renderPdfView(draftText) {
  const lines = draftText.split('\n');
  const set = (id, val) => { const el = $(id); if (el) el.textContent = val || ''; };
  // Map draft lines to PDF fields by looking for "Label: value" patterns
  const parsed = {};
  lines.forEach(l => {
    const m = l.match(/^([A-Za-z ]+):\s*(.*)$/);
    if (m) parsed[m[1].trim().toLowerCase()] = m[2].trim();
  });
  set('pdfReportNo', parsed['report no'] || '[Report No]');
  set('pdfDate', parsed['date'] || '[Date]');
  set('pdfSheet', parsed['sheet'] || '[Sheet]');
  set('pdfClient', parsed['client'] || '[Client]');
  set('pdfSite', parsed['site'] || '[Site]');
  set('pdfUnit', parsed['unit'] || '[Unit]');
  set('pdfElevation', parsed['elevation'] || '[Elevation]');
  set('pdfJobNo', parsed['job no'] || '[Job No]');
  set('pdfRequestNo', parsed['request no'] || '[Request No]');
  set('pdfManufacturer', parsed['manufacturer'] || '[Manufacturer]');
  set('pdfMaterial', parsed['material'] || '[Material]');
  set('pdfSurfacePrep', parsed['surface prep method'] || '[Surface prep method]');
  set('pdfDesignTemp', parsed['design temp'] || '[Design temp]');
  set('pdfDesignWt', parsed['design wt'] || '[Design WT]');
  set('pdfSerialNo', parsed['serial number'] || '[Serial number]');
  set('pdfDescription', parsed['description'] || '[Description]');
  set('pdfDimensions', parsed['dimensions'] || '[Dimensions]');
  set('pdfDrawingNo', parsed['drawing no'] || '[Drawing No]');
  set('pdfProcedures', parsed['procedure(s)'] || '[Procedure(s)]');
  set('pdfDesignPressure', parsed['design pressure'] || '[Design pressure]');
  set('pdfMinT', parsed['min t'] || '[Min T]');
  set('pdfDesignCode', parsed['design code'] || '[Design code]');
  set('pdfTorch', parsed['torch'] || '[Torch]');
  set('pdfDepthGauge', parsed['depth gauge'] || '[Depth gauge]');
  set('pdfWeldingGauge', parsed['welding gauge'] || '[Welding gauge]');
  set('pdfOther', parsed['other'] || '[Other]');
  set('pdfLightMeter', parsed['light meter make/serial'] || '[Light meter make/serial]');
  set('pdfLightMeasurement', parsed['light measurement'] || '[Light measurement]');
  set('pdfWtMeter', parsed['wt meter'] || '[WT meter]');
  set('pdfStepwedge', parsed['stepwedge'] || '[Stepwedge]');
  set('pdfProbeFreq', parsed['probe frequency'] || '[Probe frequency]');
  set('pdfInspectionMirror', parsed['inspection mirror'] || '[Inspection mirror]');
  set('pdfLimitation', parsed['limitation of inspection'] || '[Limitation of inspection]');
  set('pdfRisk', parsed['risk'] || '[Risk]');
  set('pdfNote', parsed['note'] || '[Note]');

  // Results section
  const resultsBox = $('pdfResults');
  resultsBox.replaceChildren();
  let inResults = false;
  lines.forEach(l => {
    if (l.trim() === 'RESULTS') { inResults = true; return; }
    if (inResults && l.trim() && !l.startsWith('[')) {
      const parts = l.split(':');
      if (parts.length >= 2) {
        const r = h('div', { class: 'pdf-result-row' });
        r.append(h('div', { class: 'pdf-result-elem', text: parts[0].trim() + ':' }));
        r.append(h('div', { class: 'pdf-result-val', text: parts.slice(1).join(':').trim() }));
        resultsBox.append(r);
      }
    }
  });
  if (resultsBox.children.length === 0) {
    resultsBox.append(h('div', { class: 'pdf-result-row' },
      h('div', { class: 'pdf-result-elem', text: '[Element 1]:' }),
      h('div', { class: 'pdf-result-val', text: '[Result]' })
    ));
  }

  // Sign-off names from draft if present
  set('pdfInspName', parsed['inspector — name'] || parsed['name'] || '[Name]');
  set('pdfSupName', parsed['supervisor — name'] || '[Name]');
  set('pdfClientName', parsed['client — name'] || '[Name]');
  set('pdfAiaName', parsed['aia — name'] || '[Name]');
}

const readTemplate = f => {
  if (/\.docx$/i.test(f.name)) {
    if (!window.JSZip) return Promise.reject(new Error('Word reader did not load. Paste the template text instead.'));
    return f.arrayBuffer().then(b => JSZip.loadAsync(b)).then(z => {
      const x = z.file('word/document.xml');
      if (!x) throw new Error('That is not a Word .docx file.');
      return x.async('string');
    }).then(docxText);
  }
  if (/\.(txt|md|csv)$/i.test(f.name)) return f.text();
  return Promise.reject(new Error('Use a Word .docx or text file. For an old .doc file, open it in Word and Save As .docx.'));
};

const docxText = xml => {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const body = doc.getElementsByTagNameNS('*', 'body')[0];
  if (!body) return '';
  const out = [], skip = { pPr: 1, rPr: 1, tblPr: 1, sectPr: 1, tcPr: 1, trPr: 1, instrText: 1, delText: 1 };
  const kids = n => [...n.children];
  const run = n => {
    let s = '';
    kids(n).forEach(c => {
      const l = c.localName;
      if (skip[l]) return;
      if (l === 't') s += c.textContent;
      else if (l === 'tab') s += '\t';
      else if (l === 'br' || l === 'cr') s += '\n';
      else s += run(c);
    });
    return s;
  };
  const walk = n => kids(n).forEach(c => {
    const l = c.localName;
    if (l === 'p') out.push(run(c));
    else if (l === 'tbl') kids(c).filter(x => x.localName === 'tr').forEach(tr =>
      out.push(kids(tr).filter(x => x.localName === 'tc').map(tc =>
        kids(tc).filter(x => x.localName === 'p').map(run).filter(Boolean).join(' / ')
      ).join(' | '))
    );
    else if (l === 'sdt' || l === 'sdtContent') walk(c);
  });
  walk(body);
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

let notesT = null;
$('notes').addEventListener('input', () => {
  S.dirty.notes = true;
  $('notesSaved').textContent = 'Typing…';
  clearTimeout(notesT);
  notesT = setTimeout(() => {
    const v = $('notes').value;
    saveRep({ notes: v }).then(() => {
      if ($('notes').value === v) S.dirty.notes = false;
      $('notesSaved').textContent = 'Saved ' + fmtTime(Date.now());
    }).catch(e => { $('notesSaved').textContent = 'Not saved'; toast(dbErr(e)); });
  }, 900);
});
$('draft').addEventListener('input', () => { S.dirty.draft = true; });
$('bSaveDraft').addEventListener('click', () => {
  saveRep({ draft: $('draft').value, status: 'draft', approved_by: null, approved_ts: null })
    .then(() => { S.dirty.draft = false; toast('Draft saved. It needs approval again.'); })
    .catch(e => toast(dbErr(e)));
});
$('bApprove').addEventListener('click', () => {
  if (S.dirty.draft) { toast('Save your changes first.'); return; }
  saveRep({
    status: 'approved',
    approved_by: S.me.name + ' (' + ROLES[S.me.role] + ')',
    approved_ts: Date.now()
  }).catch(e => toast(dbErr(e)));
});
$('bCopy').addEventListener('click', () => {
  const t = $('draft').value;
  if (!t.trim()) return;
  const done = () => toast('Copied.');
  const fb = () => { $('draft').focus(); $('draft').select(); try { document.execCommand('copy') ? done() : toast('Press and hold the text to copy it.'); } catch (e) { toast('Press and hold the text to copy it.'); } };
  try { navigator.clipboard.writeText(t).then(done, fb); } catch (e) { fb(); }
});

const clean = t => t.replace(/\*\*/g, '').replace(/__/g, '');

const jobData = () => {
  const j = jobById(S.job) || {};
  const r = S.rep || {};
  const chat = S.jobMsgs.slice(-80).map(d => {
    const m = d;
    const med = m.media_id ? '[' + (m.media_type === 'video' ? 'video clip' : 'photo') + ' attached' + (m.text ? ', no caption' : '') + '] ' : '';
    return '[' + fmtTime(m.created_at || m.ts) + '] ' + m.author + ' (' + (ROLES[m.role] || 'Team') + '): ' + med + (m.text || '');
  }).join('\n');
  const ndt = S.ndt.slice().reverse().map(d => {
    const x = d;
    return NDT.map(f => x[f[0]] ? f[1] + ': ' + x[f[0]] : '').filter(Boolean).join('\n');
  }).join('\n---\n');
  return { j, r, chat, ndt };
};

const buildPrompt = () => {
  const { j, chat, ndt } = jobData();
  const tpl = $('tplText').value.trim().slice(0, 60000);
  const notes = $('notes').value.trim();
  const todayStr = new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  const isZwane = tpl.includes('ZWANE GVI REV 03');
  const zwaneRules = isZwane ? [
    '7. This is a Zwane GVI Rev 03 form. Only use facts present in the job notes, chat, NDT records and template fields.',
    '8. Write N/A only if the notes explicitly say N/A. For anything missing, write NOT PROVIDED.',
    '9. Never invent measurements, serial numbers, report numbers or names.',
    '10. Leave all signature and approval lines blank: write Signature: ____.'
  ].join('\\n') : '';
  return [
    'You are drafting a plant inspection report for an inspection team working on boilers and pressure equipment in South Africa. A qualified inspector will review everything you write.',
    '',
    'RULES',
    '1. Follow the client template below exactly: same headings, same order, same fields. ' + (tpl ? '' : '(No template was supplied, so use these sections: Job details, Scope of inspection, Equipment inspected, Methods and instruments, Findings, NDT results, Recommendations, Conclusion.) '),
    '2. Fill each field only from the SOURCE MATERIAL. Never invent measurements, dates, names, serial numbers, certificate numbers or findings.',
    '3. Where the template asks for something the source material does not contain, write [MISSING: what is needed] in that spot.',
    '4. Use formal, concise inspection language. Keep every measurement with its unit exactly as given.',
    '5. Write plain text only. Put each section heading on its own line starting with "# ". Do not use Markdown tables, bold or bullets with asterisks. Write table rows as "Label<TAB>Value" lines with a real tab character between columns.',
    '6. After the report, add a final section "# REVIEWER CHECKLIST" listing every [MISSING] item, conflicts and any point needing the inspector judgement.',
    zwaneRules,
    '',
    'TODAY: ' + todayStr,
    '',
    'JOB',
    'Name: ' + (j.title || '') + '\nClient: ' + (j.client || '') + '\nPlant / unit: ' + (j.unit || ''),
    '',
    'CLIENT TEMPLATE',
    tpl || '(none supplied)',
    '',
    'INSPECTOR NOTES',
    notes || '(none)',
    '',
    'NDT CALIBRATION RECORDS',
    ndt || '(none)',
    '',
    'SITE CHAT LOG (oldest first, photos and clips are listed but you cannot see them)',
    chat || '(none)'
  ].join('\n');
};

// Zwane GVI Rev 03 built-in template (generic placeholders only — no real client data)
const ZWANE_GVI_REV03_TEMPLATE = `ZWANE GVI REV 03 — VISUAL INSPECTION REPORT

Report No: [Report No]
Date: [Date]
Client: [Client]
Site: [Site]
Unit: [Unit]
Sheet: [Sheet]

Elevation: [Elevation]
Job No: [Job No]
Request No: [Request No]

Manufacturer: [Manufacturer]
Material: [Material]
Surface prep method: [Surface prep method]
Design temp: [Design temp]
Design WT: [Design WT]
Serial number: [Serial number]
Description: [Description]
Dimensions: [Dimensions]
Drawing No: [Drawing No]
Procedure(s): [Procedure(s)]
Design pressure: [Design pressure]
Min T: [Min T]
Design code: [Design code]

Equipment used:
Torch: [Torch]
Depth gauge: [Depth gauge]
Welding gauge: [Welding gauge]
Other: [Other]
Light meter make/serial: [Light meter make/serial]
Light measurement: [Light measurement]
WT meter: [WT meter]
Stepwedge: [Stepwedge]
Probe frequency: [Probe frequency]
Inspection mirror: [Inspection mirror]

Visual inspection was carried out on the above mentioned component with the following results:

RESULTS
[Element 1]: [Result]
[Element 2]: [Result]
[Element 3]: [Result]

Limitation of inspection: [Limitation of inspection]
Risk: [Risk]
Note: [Note]

SIGN-OFF
Inspector — Qualification: [Qualification] | Name: [Name] | Signature: ____ | Date signed: [Date signed]
Supervisor — Name: [Name] | Signature: ____
Client — Name: [Name] | Signature: ____
AIA — Name: [Name] | Signature: ____`;

// AI call via /api/ai (Netlify Function) -> Hermes server
async function authHeaders() {
  const { data } = await sb.auth.getSession();
  const token = data && data.session ? data.session.access_token : '';
  return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
}

const aiFetch = async (prompt, signal, onText) => {
  const res = await fetch('/api/ai', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({
      model: 'hermes',
      messages: [{ role: 'user', content: prompt }],
      stream: false,
      temperature: 0.3
    }),
    signal
  });
  if (!res.ok) {
    if (res.status === 401) {
      const err = new Error("Your session expired. Sign out and sign in again.");
      err.code = 'session_expired';
      throw err;
    }
    if (res.status === 500 || res.status === 502) {
      const err = new Error("The AI is offline right now. Try again later.");
      err.code = 'ai_offline';
      throw err;
    }
    const err = new Error('AI server error');
    err.code = 'upstream_error';
    throw err;
  }
  const json = await res.json();
  const text = json.choices?.[0]?.message?.content;
  if (!text) {
    const err = new Error('AI server error');
    err.code = 'upstream_error';
    throw err;
  }
  if (onText) onText({ text });
  return { text, truncated: false };
};

const setGen = on => {
  S.gen = on;
  $('bStop').hidden = !on;
  $('bGen').disabled = on || !S.job;
  $('bGen').textContent = on ? 'Drafting…' : ($('draft').value ? 'Redraft with AI' : 'Draft report with AI');
};

$('bStop').addEventListener('click', () => {
  // Abort via fetch signal handled by caller; here just set flag
  S.gen = false;
});

$('bGen').addEventListener('click', () => {
  if (!S.job || S.gen) return;
  const b = $('bGen');
  if ($('draft').value.trim() && !S.armDraft) {
    b.textContent = 'Tap again to replace the draft';
    b.classList.add('armed');
    S.armDraft = setTimeout(() => { S.armDraft = null; b.classList.remove('armed'); renderReport(); }, 3500);
    return;
  }
  if (S.armDraft) { clearTimeout(S.armDraft); S.armDraft = null; b.classList.remove('armed'); }
  if (!$('tplText').value.trim() && !$('notes').value.trim() && !S.jobMsgs.length && !S.ndt.length) {
    toast('Add a template, some notes or chat messages first.');
    return;
  }
  const job = S.job;
  const out = $('draft');
  setGen(true);
  $('genNote').textContent = 'Thinking…';
  out.value = '';
  S.dirty.draft = false;
  const controller = new AbortController();
  S.gen = controller;
  aiFetch(buildPrompt(), controller.signal, u => {
    out.value = clean(u.text);
    $('genNote').textContent = 'Writing…';
  }).then(r => {
    const txt = clean(r.text);
    out.value = txt;
    S.gen = false;
    setGen(false);
    $('genNote').textContent = r.truncated ? 'The draft was cut short. Shorten the template or notes and redraft.' : 'Done. Read it through before approving.';
    if (job === S.job) {
      saveRep({ draft: txt, status: 'draft', draft_by: S.me.name, draft_ts: Date.now(), approved_by: null, approved_ts: null })
        .catch(e => toast('Draft not saved to the job: ' + dbErr(e)));
    }
  }).catch(e => {
    S.gen = false;
    setGen(false);
    if (e && e.text) out.value = clean(e.text);
    else if (S.rep && S.rep.draft) out.value = S.rep.draft;
    $('genNote').textContent = e && e.code === 'cancelled' ? 'Stopped. Nothing was saved.' : (aiMsg(e) || 'The AI could not answer. Try again.');
    S.dirty.draft = !!(e && e.text);
  });
});

const makeDocx = text => {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const paras = text.split(/\r?\n/).map(line => {
    const head = /^#{1,3}\s/.test(line);
    if (head) line = line.replace(/^#{1,3}\s+/, '');
    const rpr = head ? '<w:rPr><w:b/><w:sz w:val="26"/></w:rPr>' : '';
    const runs = line.split('\t').map(seg => '<w:r>' + rpr + '<w:t xml:space="preserve">' + esc(seg) + '</w:t></w:r>').join('<w:r><w:tab/></w:r>');
    return '<w:p>' + (head ? '<w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr>' : '') + runs + '</w:p>';
  }).join('');
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + paras + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>');
  return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
};

$('bDocx').addEventListener('click', () => {
  const t = $('draft').value;
  if (!t.trim()) return;
  const j = jobById(S.job) || {};
  const name = ('Inspection report ' + (j.title || '')).replace(/[^A-Za-z0-9 _-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) + '.docx';
  makeDocx(t).then(b => {
    const url = URL.createObjectURL(b);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Report saved.');
  }).catch(e => toast('Could not create the Word file. Use Copy instead.'));
});

// ---------- AI assistant ----------
const AI_CHIPS = ['What is missing from this report?', 'Summarise the findings so far', 'Suggest recommendations', 'Check my notes for gaps', 'Explain this in simple terms'];

const aiRules = () => 'You are the site assistant inside an inspection team\'s app (boilers and pressure equipment, South Africa). You help inspectors, NDT technicians and office staff. Be brief and practical, in plain English a school leaver can follow. You can read the job data below but you cannot see photos or clips. Never invent measurements, dates, names, certificate numbers or standard clauses. If something is not in the data, say so. For any pass, fail or safety decision, say that a qualified inspector must decide. Keep answers under 150 words unless asked for more. The person asking is ' + (S.me ? S.me.name + ' (' + ROLES[S.me.role] + ')' : 'a team member') + '.';

const aiContext = () => {
  if (!S.job) return 'JOB DATA\nNo job is open. You can still answer general questions.';
  const { j, r, chat, ndt } = jobData();
  const rd = readiness();
  return [
    'JOB DATA',
    'Job: ' + (j.title || '') + ' | Client: ' + (j.client || '') + ' | Plant: ' + (j.unit || ''),
    'Report inputs: ' + rd.items.map(x => x[0] + (x[1] ? ' yes' : ' no')).join(', ') + '. Status: ' + (r.status === 'approved' ? 'approved' : r.draft ? 'draft' : 'not started'),
    '',
    'Template (start):', (r.template_text || '(none)').slice(0, 1500),
    '', 'Inspector notes:', (r.notes || '(none)').slice(0, 3000),
    '', 'NDT records:', ndt || '(none)',
    '', 'Recent chat:', chat.split('\n').slice(-40).join('\n') || '(none)'
  ].join('\n');
};

const aiRender = () => {
  const box = $('aiMsgs');
  box.replaceChildren();
  if (!S.ai.turns.length) box.append(h('div', { class: 'b a', text: 'Hi ' + firstName() + '. Ask me about ' + (S.job ? 'this job' : 'inspections') + ': what is missing from the report, what the notes add up to, or what a result could mean.' }));
  S.ai.turns.forEach(t => box.append(h('div', { class: 'b ' + (t.role === 'user' ? 'u' : 'a'), text: t.content })));
  box.scrollTop = box.scrollHeight;
};

const openAI = () => {
  $('aiCtx').textContent = S.job ? 'Reading: ' + ((jobById(S.job) || {}).title || 'this job') : 'No job open';
  const c = $('aiChips');
  c.replaceChildren(...AI_CHIPS.map(q => h('button', { type: 'button', text: q, onclick: () => aiAsk(q) })));
  aiRender();
  openSheet('aiSheet');
  setTimeout(() => $('aiText').focus(), 250);
};

const aiMsg = e => {
  const c = e && e.code;
  return ({
    not_granted: 'AI access was declined. Try again.',
    rate_limited: 'Too many requests. Wait a minute and try again.',
    prompt_too_large: 'Too much material to read at once. Shorten the template or notes.',
    refused: 'The assistant declined this request. Change the wording and try again.',
    session_expired: 'Your session expired. Sign out and sign in again.',
    empty_completion: 'Nothing came back. Try again.',
    ai_offline: 'The AI is offline right now. Try again later.',
    upstream_error: 'Connection problem. The AI server may be offline. Check that this computer is on.'
  }[c]) || 'The AI could not answer. Try again.';
};

const aiAsk = async (q) => {
  q = (q || '').trim();
  if (!q || S.ai.busy) return;
  S.ai.turns.push({ role: 'user', content: q });
  $('aiText').value = '';
  $('aiText').style.height = '46px';
  aiRender();
  S.ai.busy = true;
  $('aiSend').disabled = true;
  $('aiNote').textContent = '';
  const bub = h('div', { class: 'b a', text: 'Thinking…' });
  $('aiMsgs').append(bub);
  $('aiMsgs').scrollTop = $('aiMsgs').scrollHeight;
  const controller = new AbortController();
  S.ai.ctl = controller;
  const input = [{ role: 'user', content: aiRules() + '\n\n' + aiContext() }].concat(S.ai.turns.slice(-12));
  try {
    // For the assistant, send as a single prompt (non-streaming) to keep it simple
    const res = await fetch('/api/ai', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({
        model: 'hermes',
        messages: input,
        stream: false,
        temperature: 0.3
      }),
      signal: controller.signal
    });
    if (!res.ok) throw new Error('AI server error');
    const data = await res.json();
    const txt = data.choices && data.choices[0] ? data.choices[0].message.content : '';
    S.ai.turns.push({ role: 'assistant', content: txt });
  } catch (e) {
    if (controller.signal.aborted) { bub.remove(); return; }
    bub.remove();
    $('aiNote').textContent = aiMsg(e);
  }
  S.ai.busy = false;
  S.ai.ctl = null;
  $('aiSend').disabled = false;
  aiRender();
};

$('aiSend').addEventListener('click', () => aiAsk($('aiText').value));
$('aiText').addEventListener('input', function () {
  this.style.height = 'auto';
  this.style.height = Math.min(120, this.scrollHeight) + 'px';
});
$('aiText').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) {
    e.preventDefault();
    aiAsk($('aiText').value);
  }
});

// ---------- navigation ----------
const moveInd = () => {
  const el = $('dock').querySelector('.t[aria-current=page]');
  const ind = $('ind');
  if (!el || !el.offsetWidth) return;
  ind.style.left = el.offsetLeft + 'px';
  ind.style.width = el.offsetWidth + 'px';
};
addEventListener('resize', moveInd);

const setView = v => {
  S.view = v;
  [['home', 'vHome'], ['chat', 'vChat'], ['ndt', 'vNdt'], ['rep', 'vRep'], ['admin', 'vAdmin']].forEach(([k, id]) => { $(id).hidden = k !== v; });
  $('dock').querySelectorAll('.t').forEach(b => { if (b.dataset.v === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  moveInd();
  const w = $('win');
  w.classList.remove('dip'); void w.offsetWidth; w.classList.add('dip');
  if (v === 'chat') {
    if (S.chan === 'job' && !S.job) S.chan = 'Everyone';
    renderChips(); syncMsgs(chatDocs()); scrollMsgs(true);
  }
  if (v === 'home') animDial(readiness().pct);
  if (v === 'admin') fetchAdminDashboard();
};

$('dock').addEventListener('click', e => { const b = e.target.closest('.t'); if (b) setView(b.dataset.v); });
$('orb').addEventListener('click', openAI);
$('jobBtn').addEventListener('click', () => openSheet('jobsSheet'));
$('nojobBtn').addEventListener('click', () => openSheet('jobsSheet'));
$('jobCard').addEventListener('click', e => {
  if (e.target.closest('#jcGo')) { ripple($('jobCard'), e); if (S.job) { S.chan = 'job'; resubChan(); setView('chat'); renderChips(); } else openSheet('jobsSheet'); return; }
  openSheet('jobsSheet');
});
$('ndtCard').addEventListener('click', () => setView('ndt'));
$('repCard').addEventListener('click', () => setView('rep'));
$('dialGear').addEventListener('click', () => setView('rep'));
$('dialCore').addEventListener('click', () => setView('rep'));
$('cpGo').addEventListener('click', () => { if (S.job) S.chan = 'job'; resubChan(); setView('chat'); renderChips(); });

const ripple = (el, e) => {
  const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2;
  const s = h('span', { class: 'rip' });
  s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  el.append(s);
  setTimeout(() => s.remove(), 900);
};

// tilt (desktop)
const startTilt = () => {
  if (!matchMedia('(min-width:901px) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches) return;
  let tx = 0, ty = 0, cx = 0, cy = 0;
  const w = $('win');
  addEventListener('pointermove', e => { tx = (e.clientX / innerWidth - .5) * 2; ty = (e.clientY / innerHeight - .5) * 2; });
  const loop = () => {
    cx += (tx - cx) * .05; cy += (ty - cy) * .05;
    w.style.transform = `perspective(1600px) rotateY(${(cx * 2.4).toFixed(3)}deg) rotateX(${(-cy * 1.8).toFixed(3)}deg)`;
    requestAnimationFrame(loop);
  };
  if (!$('shell').classList.contains('intro')) loop(); else setTimeout(loop, 1500);
};

// ---------- sheets ----------
const openSheet = id => { $(id).hidden = false; };
const closeSheet = id => { $(id).hidden = true; };
document.addEventListener('click', e => {
  const c = e.target.closest('[data-close]');
  if (c) closeSheet(c.dataset.close);
  if (e.target.classList && e.target.classList.contains('sheet')) e.target.hidden = true;
});
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.sheet').forEach(s => { s.hidden = true; });
    if (!$('box').hidden) closeBox();
  }
});

// ---------- profile sheet ----------
const renderPeople = () => {
  const ul = $('people');
  ul.replaceChildren();
  if (!S.members.length) { ul.append(h('li', { class: 'hint', text: 'Nobody else has created a profile yet.' })); return; }
  S.members.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(m => {
    const li = h('li', {},
      h('span', { class: 'mav', text: initials(m.name) }),
      h('span', { class: 'tx' }, h('b', { text: m.name || 'Unnamed' }), h('small', { text: m.title || '' })),
      roleChip(m.role)
    );
    // admin (first signed-in user) can remove others
    if (m.id !== S.uid) {
      const rm = h('button', { class: 'btn ghost sm', type: 'button', text: 'Remove' });
      twoTap(rm, 'Sure?', () => {
        sb.from('members').delete().eq('id', m.id).catch(e => toast(dbErr(e)));
      });
      li.append(rm);
    }
    // Admin can reset a member's password (temporary, never logged)
    if (S.me && S.me.role === 'Admin' && m.id !== S.uid) {
      const rp = h('button', { class: 'btn ghost sm', type: 'button', text: 'Reset password' });
      twoTap(rp, 'Set temp password?', async () => {
        const newPassword = prompt('Enter a temporary password (8+ characters):');
        if (!newPassword || newPassword.length < 8) { toast('Password must be at least 8 characters.'); return; }
        fetch('/api/admin', {
          method: 'POST',
          headers: await authHeaders(),
          body: JSON.stringify({ action: 'resetPassword', targetUserId: m.id, newPassword })
        }).then(async res => {
          if (!res.ok) { const d = await res.json().catch(() => ({})); toast(d.error || 'Reset failed'); return; }
          toast('Password reset. Tell the member the new password.');
        }).catch(e => toast('Reset failed: ' + e.message));
      });
      li.append(rp);
    }
    ul.append(li);
  });
};

const loadMembers = async () => {
  if (!sb) return;
  const { data } = await sb.from('members').select('*').order('name');
  S.members = (data || []).map(d => ({ id: d.id, ...d }));
  renderPeople();
};

$('meBtn').addEventListener('click', () => {
  if (!S.me) return;
  $('pfName').value = S.me.name;
  $('pfTitle').value = S.me.title || '';
  $('pfRole').replaceChildren(h('div', { class: 'role-text', text: S.me.role }));
  $('pfSave').onclick = async () => {
    const name = $('pfName').value.trim();
    if (!name) { $('pfName').focus(); return; }
    const p = { name: name.slice(0, 40), title: $('pfTitle').value.trim().slice(0, 40) };
    try {
      const { error } = await sb.from('members').update({ name: p.name, title: p.title }).eq('id', S.uid);
      if (error) throw error;
      S.me = { uid: S.uid, name: p.name, role: S.me.role, title: p.title };
      renderMe();
      closeSheet('meSheet');
      toast('Profile saved.');
    } catch (e) { toast(dbErr(e)); }
  };
  renderPeople();
  openSheet('meSheet');
});

const segRole = (box, get, set) => {
  box.replaceChildren();
  Object.keys(ROLES).forEach(r => {
    box.append(h('button', {
      type: 'button', 'data-r': r, text: ROLES[r],
      'aria-pressed': get() === r ? 'true' : 'false',
      onclick: () => { set(r); [...box.children].forEach(b => b.setAttribute('aria-pressed', b.dataset.r === r ? 'true' : 'false')); }
    }));
  });
};

twoTap($('pfLeave'), 'Tap again to leave the team', async () => {
  try {
    await sb.from('members').delete().eq('id', S.uid);
    S.me = null;
    closeSheet('meSheet');
    $('shell').hidden = true;
    showAuth('create');
  } catch (e) { toast(dbErr(e)); }
});

// ---------- password field with Show/Hide ----------
function pwField(id, placeholder, autocomplete) {
  const input = h('input', { id, type: 'password', placeholder, autocomplete, autocapitalize: 'off', spellcheck: 'false' });
  const tog = h('button', { class: 'pwtog', type: 'button', text: 'Show', 'aria-pressed': 'false', 'aria-label': 'Show password' });
  tog.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    tog.textContent = show ? 'Hide' : 'Show';
    tog.setAttribute('aria-pressed', show ? 'true' : 'false');
    tog.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.focus();
  });
  return h('div', { class: 'pw' }, input, tog);
}

// ---------- two tap ----------
function twoTap(btn, armed, fn) {
  const base = btn.textContent;
  let t = null;
  btn.addEventListener('click', () => {
    if (t) { clearTimeout(t); t = null; btn.textContent = base; btn.classList.remove('armed'); fn(); }
    else { btn.textContent = armed; btn.classList.add('armed'); t = setTimeout(() => { t = null; btn.textContent = base; btn.classList.remove('armed'); }, 3500); }
  });
}

// ---------- admin dashboard ----------

function showAdminNav() {
  const btn = $('adminNav');
  if (!btn) return;
  if (S.me && S.me.role === 'Admin') {
    btn.hidden = false;
  } else {
    btn.hidden = true;
  }
}

async function fetchAdminDashboard(fresh) {
  $('adminConnError').textContent = '';
  $('adminTeamError').textContent = '';
  $('adminJobsError').textContent = '';
  try {
    const res = await fetch('/api/admin-dashboard', {
      method: 'POST',
      headers: await authHeaders(),
      body: fresh ? JSON.stringify({ fresh: true }) : undefined
    });
    if (res.status === 401 || res.status === 403) {
      $('adminConnError').textContent = 'Not authorized. Sign out and sign in again.';
      $('adminConnLight').style.background = 'var(--bad)';
      $('adminConnText').textContent = 'Not authorized';
      $('adminConnMs').textContent = '';
      return;
    }
    if (!res.ok) {
      $('adminConnError').textContent = 'Could not load dashboard.';
      return;
    }
    const data = await res.json();
    renderAdminConnection(data && data.hermes);
    renderAdminTeam(data && data.people);
    renderAdminTaskScores(data && data.jobs, data && data.peopleScores, data && data.people);
  } catch (e) {
    $('adminConnError').textContent = 'Could not reach the server.';
    $('adminConnLight').style.background = 'var(--bad)';
    $('adminConnText').textContent = 'Offline';
    $('adminConnMs').textContent = '';
  }
}

function renderAdminConnection(h) {
  const light = $('adminConnLight');
  const text = $('adminConnText');
  const ms = $('adminConnMs');
  const err = $('adminConnError');
  if (!h) {
    err.textContent = 'Connection check unavailable.';
    light.style.background = 'var(--bad)';
    text.textContent = 'Offline';
    ms.textContent = '';
    return;
  }
  ms.textContent = h.ms ? '· ' + h.ms + ' ms' : '';
  if (h.status === 'online') {
    light.style.background = 'var(--ok)';
    text.textContent = 'Online';
  } else if (h.status === 'key_rejected') {
    light.style.background = 'var(--amber)';
    text.textContent = 'Key rejected';
  } else if (h.status === 'not_configured') {
    light.style.background = 'var(--muted)';
    text.textContent = 'Not set up';
  } else {
    light.style.background = 'var(--bad)';
    text.textContent = 'Offline';
  }
}

function agoStr(ts) {
  if (!ts) return 'Never';
  const s = Math.max(0, (Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return m + ' min' + (m > 1 ? 's' : '') + ' ago';
  const h = Math.floor(s / 3600);
  if (h < 24) return h + ' h ago';
  const d = Math.floor(s / 86400);
  if (d < 14) return d + ' day' + (d > 1 ? 's' : '') + ' ago';
  const w = Math.floor(d / 7);
  if (d < 60) return w + ' week' + (w > 1 ? 's' : '') + ' ago';
  const mo = Math.floor(d / 30);
  return mo + ' month' + (mo > 1 ? 's' : '') + ' ago';
}

function renderAdminTeam(people) {
  const list = $('adminTeamList');
  list.replaceChildren();
  if (!people || !people.length) {
    list.append(h('p', { class: 'empty', text: 'No team members.' }));
    return;
  }
  people.forEach(p => {
    const card = h('div', { class: 'admin-person' });
    const nameLine = h('div', { class: 'name-line' });
    nameLine.append(h('b', { class: 'name', text: p.name || 'Unnamed' }));
    nameLine.append(h('span', { class: 'chip r-' + (ROLES[p.role] ? p.role : 'Inspector'), text: p.role || 'Team' }));
    card.append(nameLine);
    const meta = h('div', { class: 'meta' });
    if (p.username) meta.append(h('small', { text: '@' + p.username }));
    if (p.title) meta.append(h('small', { text: p.title }));
    if (p.created_at || p.last_sign_in_at) {
      meta.append(h('small', { text: 'Joined ' + agoStr(p.created_at) }));
      meta.append(h('small', { text: 'Last signed in ' + agoStr(p.last_sign_in_at) }));
    }
    card.append(meta);
    const actions = h('div', { class: 'actions' });
    const editBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Edit' });
    editBtn.onclick = () => adminEditPerson(p);
    actions.append(editBtn);
    const rpBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Reset password' });
    rpBtn.onclick = () => adminResetPassword(p);
    actions.append(rpBtn);
    const rmBtn = h('button', { class: 'btn ghost sm', type: 'button', text: 'Remove' });
    twoTap(rmBtn, 'Remove?', () => adminRemovePerson(p));
    actions.append(rmBtn);
    card.append(actions);
    list.append(card);
  });
}

function renderAdminTaskScores(jobs, peopleScores, people) {
  const needs = $('adminNeedsAttention');
  const now = Date.now();
  const attention = [];
  (jobs || []).forEach(j => {
    if (j.readiness.pct < 60) attention.push(j.name + ' is at ' + j.readiness.pct + '% readiness');
    if (j.reportStatus === 'draft' && j.updatedAt) {
      const days = (now - new Date(j.updatedAt).getTime()) / 86400000;
      if (days > 2) attention.push(j.name + ' draft not approved after 2 days');
    }
  });
  (people || []).forEach(p => {
    if (p.last_sign_in_at) {
      const days = (now - new Date(p.last_sign_in_at).getTime()) / 86400000;
      if (days > 7) attention.push(p.name + ' has not signed in for ' + Math.floor(days) + ' days');
    } else {
      attention.push(p.name + ' has never signed in');
    }
  });
  needs.textContent = attention.length ? 'Needs attention: ' + attention.join('; ') : '';

  const jobsDiv = $('adminJobsTable');
  jobsDiv.replaceChildren();
  if (!jobs || !jobs.length) {
    jobsDiv.append(h('p', { class: 'empty', text: 'No jobs.' }));
  } else {
    const table = h('table', { style: 'width:100%;border-collapse:collapse' });
    const thead = h('thead');
    const headerRow = h('tr');
    ['Job', 'Template', 'Notes', 'NDT', 'Photos', 'Draft', 'Progress', 'Status'].forEach(text => {
      headerRow.append(h('th', { style: 'text-align:left;padding:6px;font-size:12px;color:var(--muted);border-bottom:1px solid var(--line)', text: text }));
    });
    thead.append(headerRow);
    table.append(thead);
    const tbody = h('tbody');
    (jobs || []).forEach(j => {
      const tr = h('tr', { style: 'border-bottom:1px solid var(--line)' });
      tr.append(h('td', { style: 'padding:6px;font-weight:700', text: j.name }));
      ['template', 'notes', 'ndt', 'photos', 'draft'].forEach(key => {
        const td = h('td', { style: 'padding:6px;text-align:center' });
        if (j.readiness[key]) {
          td.append(h('span', { class: 'chip', style: 'font-size:9px;padding:2px 6px;background:rgba(111,227,176,.2);color:var(--ok)', text: '✓' }));
        } else {
          td.append(h('span', { class: 'chip', style: 'font-size:9px;padding:2px 6px;background:rgba(255,255,255,.1);color:var(--muted)', text: '✗' }));
        }
        tr.append(td);
      });
      const progTd = h('td', { style: 'padding:6px' });
      const barWrap = h('div', { style: 'background:rgba(255,255,255,.1);border-radius:999px;height:8px;width:80px' });
      const barFill = h('div', { style: 'background:var(--grad);border-radius:999px;height:100%;width:' + j.readiness.pct + '%' });
      barWrap.append(barFill);
      progTd.append(barWrap);
      progTd.append(h('div', { style: 'font-size:11px;color:var(--muted);margin-top:2px', text: j.readiness.pct + '%' }));
      tr.append(progTd);
      const statusTd = h('td', { style: 'padding:6px' });
      if (j.reportStatus === 'approved') {
        statusTd.append(h('span', { class: 'pill', text: 'Approved' }));
      } else if (j.reportStatus === 'draft') {
        statusTd.append(h('span', { class: 'pill draft', text: 'Draft' }));
      } else {
        statusTd.append(h('span', { class: 'hint', text: '—' }));
      }
      tr.append(statusTd);
      tbody.append(tr);
    });
    table.append(tbody);
    jobsDiv.append(table);
  }

  const peopleDiv = $('adminPeopleTable');
  peopleDiv.replaceChildren();
  if (!peopleScores || !peopleScores.length) {
    peopleDiv.append(h('p', { class: 'empty', text: 'No scores.' }));
    return;
  }
  peopleDiv.append(h('p', { class: 'step', text: 'Task scores by person', style: 'margin:12px 0 6px' }));
  const maxTotal = Math.max(0, ...(peopleScores.map(s => s.total)));
  const ptTable = h('table', { style: 'width:100%;border-collapse:collapse' });
  const pthead = h('thead');
  const ptheadRow = h('tr');
  ['Person', 'NDT', 'Photos', 'Drafts', 'Approvals', 'Total', 'Progress'].forEach(text => {
    ptheadRow.append(h('th', { style: 'text-align:left;padding:6px;font-size:12px;color:var(--muted);border-bottom:1px solid var(--line)', text: text }));
  });
  pthead.append(ptheadRow);
  ptTable.append(pthead);
  const ptbody = h('tbody');
  (peopleScores || []).forEach(s => {
    const tr = h('tr', { style: 'border-bottom:1px solid var(--line)' });
    tr.append(h('td', { style: 'padding:6px;font-weight:700', text: s.name }));
    ['ndt', 'photos', 'drafts', 'approvals'].forEach(key => {
      tr.append(h('td', { style: 'padding:6px;text-align:center', text: s[key] }));
    });
    tr.append(h('td', { style: 'padding:6px;font-weight:700', text: s.total }));
    const progTd = h('td', { style: 'padding:6px' });
    const pct = maxTotal > 0 ? Math.round(s.total / maxTotal * 100) : 0;
    const barWrap = h('div', { style: 'background:rgba(255,255,255,.1);border-radius:999px;height:8px;width:80px' });
    const barFill = h('div', { style: 'background:var(--grad);border-radius:999px;height:100%;width:' + pct + '%' });
    barWrap.append(barFill);
    progTd.append(barWrap);
    tr.append(progTd);
    ptbody.append(tr);
  });
  ptTable.append(ptbody);
  peopleDiv.append(ptTable);
}

async function adminEditPerson(p) {
  const name = prompt('Edit name for ' + (p.name || 'this person') + ':', p.name || '');
  if (name === null) return;
  const title = prompt('Edit job title:', p.title || '');
  if (title === null) return;
  const role = prompt('Edit role (Inspector, NDT, Office):', p.role || '');
  if (role === null) return;

  try {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ action: 'updateProfile', targetUserId: p.id, name: name, title: title })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d.error || 'Update failed');
      return;
    }
    const allowedRoles = ['Inspector', 'NDT', 'Office'];
    if (role && role !== p.role && allowedRoles.includes(role)) {
      const res2 = await fetch('/api/admin', {
        method: 'POST',
        headers: await authHeaders(),
        body: JSON.stringify({ action: 'changeRole', targetUserId: p.id, newRole: role })
      });
      if (!res2.ok) {
        const d2 = await res2.json().catch(() => ({}));
        toast(d2.error || 'Role change failed');
        return;
      }
    }
    toast('Profile updated.');
    fetchAdminDashboard(true);
  } catch (e) {
    toast('Update failed: ' + e.message);
  }
}

async function adminResetPassword(p) {
  const newPassword = prompt('New password for ' + (p.name || 'this person') + ' (8+ chars):');
  if (!newPassword) return;
  if (newPassword.length < 8) { toast('Password must be at least 8 characters.'); return; }
  try {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ action: 'resetPassword', targetUserId: p.id, newPassword: newPassword })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d.error || 'Reset failed');
      return;
    }
    toast('Password reset. Tell the member the new password.');
    fetchAdminDashboard(true);
  } catch (e) {
    toast('Reset failed: ' + e.message);
  }
}

async function adminRemovePerson(p) {
  try {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: await authHeaders(),
      body: JSON.stringify({ action: 'removePerson', targetUserId: p.id })
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      toast(d.error || 'Remove failed');
      return;
    }
    toast('Person removed.');
    fetchAdminDashboard(true);
  } catch (e) {
    toast('Remove failed: ' + e.message);
  }
}

$('adminConnRefresh').addEventListener('click', () => fetchAdminDashboard(true));

// ---------- boot ----------
const boot = async () => {
  startBg();
  fillIcons();
  showAuth('loading');
  if (sb) {
    try {
      const { data: { session } } = await withTimeout(10000, sb.auth.getSession());
      if (session) {
        S.user = session.user;
        S.uid = session.user.id;
        await loadProfile();
      } else {
        showAuth('create');
      }
    } catch (e) {
      showAuth('signin', 'Couldn\'t sign you in, try again');
    }
  } else {
    showAuth('create');
  }
};

const startBg = () => {
  const cv = $('cv'), ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0, hh = 0, puffs = [], last = 0;
  const size = () => {
    const s = .5;
    w = cv.width = Math.ceil(innerWidth * s);
    hh = cv.height = Math.ceil(innerHeight * s);
    puffs = [];
    const n = 24, base = Math.max(w, hh);
    for (let i = 0; i < n; i++) puffs.push({ x: Math.random() * w, y: Math.random() * hh * 1.3, r: base * (.1 + Math.random() * .18), a: .04 + Math.random() * .06, v: 5 + Math.random() * 9, ph: Math.random() * 6.28, sw: 6 + Math.random() * 14 });
  };
  const draw = t => {
    const dt = Math.min(.1, (t - last) / 1000 || 0);
    last = t;
    const g = ctx.createLinearGradient(0, 0, 0, hh);
    g.addColorStop(0, '#1c0f27');
    g.addColorStop(1, '#0d0613');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, hh);
    const f = ctx.createRadialGradient(w * .12, hh * 1.05, 0, w * .12, hh * 1.05, w * .9);
    f.addColorStop(0, 'rgba(240,160,60,.2)');
    f.addColorStop(1, 'rgba(240,160,60,0)');
    ctx.fillStyle = f;
    ctx.fillRect(0, 0, w, hh);
    const p2 = ctx.createRadialGradient(w * .85, hh * .1, 0, w * .85, hh * .1, w * .7);
    p2.addColorStop(0, 'rgba(139,79,198,.28)');
    p2.addColorStop(1, 'rgba(139,79,198,0)');
    ctx.fillStyle = p2;
    ctx.fillRect(0, 0, w, hh);
    for (const p of puffs) {
      p.y -= p.v * dt;
      p.ph += dt * .35;
      if (p.y + p.r < 0) { p.y = hh + p.r; p.x = Math.random() * w; }
      const x = p.x + Math.sin(p.ph) * p.sw;
      const gr = ctx.createRadialGradient(x, p.y, 0, x, p.y, p.r);
      gr.addColorStop(0, `rgba(236,216,255,${p.a})`);
      gr.addColorStop(1, 'rgba(236,216,255,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, p.y, p.r, 0, 6.283);
      ctx.fill();
    }
  };
  size();
  addEventListener('resize', () => { size(); if (reduce) draw(0); });
  if (reduce) { draw(0); return; }
  const loop = t => { if (!document.hidden) draw(t); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
};

boot().catch(() => showAuth('create'));

})();
