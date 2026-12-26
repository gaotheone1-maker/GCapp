-- Complete corrected schema for QC Integration App
-- Run this entire block in Supabase -> SQL Editor

-- 1. members (team profiles)
-- id references auth.users ON DELETE CASCADE: when an auth user is removed,
-- their member profile is removed too, keeping data clean. (SET NULL is not
-- possible on a primary key.)
create table if not exists members (
  id uuid primary key references auth.users on delete cascade,
  name text not null,
  role text not null check (role in ('Inspector','NDT','Office','Admin')),
  title text,
  created_at timestamptz default now()
);

-- 2. jobs
create table if not exists jobs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  client text,
  unit text,
  status text default 'open' check (status in ('open','closed')),
  created_by text,
  created_at timestamptz default now()
);

-- 3. job_messages (chat inside a job: "This job")
-- uid ON DELETE SET NULL: removing a person keeps their messages, just unlinked.
create table if not exists job_messages (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  author text not null,
  role text,
  uid uuid references auth.users on delete set null,
  text text,
  media_id text,
  media_type text,
  created_at timestamptz default now()
);

-- 4. channel_messages (global channels: Everyone, NDT team, Office)
-- uid ON DELETE SET NULL
create table if not exists channel_messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('Everyone','NDT team','Office')),
  author text not null,
  role text,
  uid uuid references auth.users on delete set null,
  text text,
  media_id text,
  media_type text,
  created_at timestamptz default now()
);

-- 5. ndt_records (calibration records per job)
-- uid ON DELETE SET NULL; tech and cert columns added per app.js queries.
create table if not exists ndt_records (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references jobs(id) on delete cascade,
  ts bigint,
  by text,
  by_role text,
  uid uuid references auth.users on delete set null,
  method text,
  date text,
  instrument text,
  serial text,
  probe text,
  block text,
  settings text,
  notes text,
  tech text,
  cert text,
  created_at timestamptz default now()
);

-- 6. reports (per job)
-- status defaults to 'draft'; only Inspector/Admin can approve.
-- uid records which member owns the report row.
create table if not exists reports (
  job_id uuid primary key references jobs(id) on delete cascade,
  uid uuid references auth.users on delete set null,
  template_name text,
  template_text text,
  draft text,
  draft_by text,
  draft_ts timestamptz,
  notes text,
  status text default 'draft' check (status in ('draft','approved')),
  approved_by text,
  approved_ts timestamptz,
  updated_at timestamptz default now()
);

-- 7. signup_attempts (rate limiting for /api/signup)
create table if not exists signup_attempts (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  success boolean not null,
  created_at timestamptz default now()
);

-- 8. ai_requests (rate limiting for /api/ai)
create table if not exists ai_requests (
  id uuid primary key default gen_random_uuid(),
  ip text not null,
  user_id uuid,
  created_at timestamptz default now()
);

-- 9. Row Level Security on every table
alter table members enable row level security;
alter table jobs enable row level security;
alter table job_messages enable row level security;
alter table channel_messages enable row level security;
alter table ndt_records enable row level security;
alter table reports enable row level security;
alter table signup_attempts enable row level security;
alter table ai_requests enable row level security;

-- members: everyone can read; you can update your own name/title (not role);
-- only Admin can update roles or delete people.
create policy "members: read all" on members for select to authenticated using (true);
create policy "members: update own name and title" on members for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
create policy "members: admin update role" on members for update to authenticated using (
  exists (select 1 from members where id = auth.uid() and role = 'Admin')
) with check (
  exists (select 1 from members where id = auth.uid() and role = 'Admin')
);
create policy "members: admin delete" on members for delete to authenticated using (
  exists (select 1 from members where id = auth.uid() and role = 'Admin')
);

-- jobs: everyone who is a member can read and create; only Admin can close/reopen or delete.
create policy "jobs: read all" on jobs for select to authenticated using (
  exists (select 1 from members where id = auth.uid())
);
create policy "jobs: insert" on jobs for insert to authenticated with check (
  exists (select 1 from members where id = auth.uid())
);
create policy "jobs: admin update" on jobs for update to authenticated using (
  exists (select 1 from members where id = auth.uid())
  and exists (select 1 from members where id = auth.uid() and role = 'Admin')
) with check (
  exists (select 1 from members where id = auth.uid())
  and exists (select 1 from members where id = auth.uid() and role = 'Admin')
);
create policy "jobs: admin delete" on jobs for delete to authenticated using (
  exists (select 1 from members where id = auth.uid())
  and exists (select 1 from members where id = auth.uid() and role = 'Admin')
);

-- job_messages: only members can read; insert only as yourself (auth.uid() = uid); delete your own.
create policy "job_messages: read" on job_messages for select to authenticated using (
  exists (select 1 from members where id = auth.uid())
);
create policy "job_messages: insert" on job_messages for insert to authenticated with check (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
);
create policy "job_messages: delete own" on job_messages for delete to authenticated using (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
);

-- channel_messages: only members can read; insert only as yourself; delete your own.
create policy "channel_messages: read" on channel_messages for select to authenticated using (
  exists (select 1 from members where id = auth.uid())
);
create policy "channel_messages: insert" on channel_messages for insert to authenticated with check (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
);
create policy "channel_messages: delete own" on channel_messages for delete to authenticated using (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
);

-- ndt_records: only members can read; insert only NDT or Admin as yourself; delete your own.
create policy "ndt_records: read" on ndt_records for select to authenticated using (
  exists (select 1 from members where id = auth.uid())
);
create policy "ndt_records: insert" on ndt_records for insert to authenticated with check (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
  and exists (select 1 from members where id = auth.uid() and role in ('NDT','Admin'))
);
create policy "ndt_records: delete own" on ndt_records for delete to authenticated using (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
);

-- reports: only members can read; insert only as yourself (auth.uid() = uid) as draft unless Inspector/Admin;
-- only Inspector/Admin can approve; once approved, only Admin can change.
create policy "reports: read" on reports for select to authenticated using (
  exists (select 1 from members where id = auth.uid())
);
create policy "reports: insert" on reports for insert to authenticated with check (
  auth.uid() = uid
  and exists (select 1 from members where id = auth.uid())
  and (status = 'draft' or exists (select 1 from members where id = auth.uid() and role in ('Inspector','Admin')))
);
create policy "reports: update" on reports for update to authenticated using (
  exists (select 1 from members where id = auth.uid())
  and (status != 'approved' or exists (select 1 from members where id = auth.uid() and role = 'Admin'))
) with check (
  exists (select 1 from members where id = auth.uid())
  and (NEW.status != 'approved' or exists (select 1 from members where id = auth.uid() and role in ('Inspector','Admin')))
);

-- signup_attempts: insert only (used by server-side rate limiting; service role bypasses RLS).
create policy "signup_attempts: insert" on signup_attempts for insert to authenticated with check (true);

-- ai_requests: insert only (used by server-side rate limiting; service role bypasses RLS).
create policy "ai_requests: insert" on ai_requests for insert to authenticated with check (true);

-- 10. Realtime (live chat / NDT / report updates)
alter publication supabase_realtime add table job_messages;
alter publication supabase_realtime add table channel_messages;
alter publication supabase_realtime add table ndt_records;
alter publication supabase_realtime add table reports;

-- 11. Storage: private bucket 'uploads' (max 30 MB per file)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 31457280, array['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'])
on conflict (id) do nothing;
create policy "uploads: read" on storage.objects for select to authenticated using (
  bucket_id = 'uploads'
  and exists (select 1 from members where id = auth.uid())
);
create policy "uploads: insert" on storage.objects for insert to authenticated with check (
  bucket_id = 'uploads'
  and exists (select 1 from members where id = auth.uid())
);
create policy "uploads: delete own" on storage.objects for delete to authenticated using (
  bucket_id = 'uploads'
  and auth.uid() = owner
  and exists (select 1 from members where id = auth.uid())
);

-- 12. Trigger: only Admin can change the role column on members.
-- security invoker: auth.uid() is the real caller.
-- service role (auth.uid() is null) bypasses; normal users must be Admin.
create or replace function prevent_non_admin_role_change()
returns trigger as $$
begin
  if auth.uid() is not null then
    if not exists (select 1 from members where id = auth.uid() and role = 'Admin') then
      if NEW.role is distinct from OLD.role then
        raise exception 'Only Admin can change roles';
      end if;
    end if;
  end if;
  return NEW;
end;
$$ language plpgsql security invoker;

create trigger members_role_change_trigger
before update of role on members
for each row execute function prevent_non_admin_role_change();
