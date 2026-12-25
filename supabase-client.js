// supabase-client.js
// Sets up the Supabase client for storage, auth, database, and realtime chat.
// Reads config from environment variables (VITE_* prefixed).
// Never hardcode keys here — they come from .env / Netlify environment.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase env vars not set. Copy .env.example to .env and fill in your values.');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

// Tables (match the original data shape):
// members        id (uuid, auth.users), name, role ('insp'|'ndt'|'off'), title, created_at
// jobs           id, title, client, unit, status ('open'|'closed'), created_by, created_at
// job_messages   id, job_id, author, role, uid, text, media_id, media_type, created_at
// channel_messages id, channel ('all'|'ndt'|'off'), author, role, uid, text, media_id, media_type, created_at
// ndt_records    id, job_id, method, date, instrument, serial, probe, block, settings, tech, cert, notes, ts, by, by_role, uid, created_at
// reports        job_id, template_name, template_text, notes, draft, status, draft_by, draft_ts, approved_by, approved_ts, updated_at

// Storage bucket: 'uploads' (private) — photos and clips, max 30 MB per file.
// Signed URLs are generated per download/view so the bucket stays private.
