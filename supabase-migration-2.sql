-- supabase-migration-2.sql
-- Security hardening: membership checks, reports.uid, tighter report insert policy.
-- Run this AFTER supabase-schema.sql on an existing project.
-- Safe to re-run: uses IF NOT EXISTS / IF EXISTS where supported.

-- 1. Add uid column to reports (references auth.users, ON DELETE SET NULL)
alter table reports add column if not exists uid uuid references auth.users on delete set null;

-- 2. Replace the reports insert policy to require auth.uid() = uid + membership
drop policy if exists "reports: insert" on reports;
create policy "reports: insert" on reports for insert to authenticated
  with check (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
    and (
      status = 'draft'
      or exists (select 1 from members where id = auth.uid() and role in ('Inspector','Admin'))
    )
  );

-- 3. Add membership check to reports read policy
drop policy if exists "reports: read" on reports;
create policy "reports: read" on reports for select to authenticated
  using (exists (select 1 from members where id = auth.uid()));

-- 4. Add membership check to reports update policy
drop policy if exists "reports: update" on reports;
create policy "reports: update" on reports for update to authenticated
  using (
    exists (select 1 from members where id = auth.uid())
    and (status != 'approved' or exists (select 1 from members where id = auth.uid() and role = 'Admin'))
  )
  with check (
    exists (select 1 from members where id = auth.uid())
    and (
      NEW.status != 'approved'
      or exists (select 1 from members where id = auth.uid() and role in ('Inspector','Admin'))
    )
  );

-- 5. Add membership check to jobs policies
drop policy if exists "jobs: read all" on jobs;
create policy "jobs: read all" on jobs for select to authenticated
  using (exists (select 1 from members where id = auth.uid()));

drop policy if exists "jobs: insert" on jobs;
create policy "jobs: insert" on jobs for insert to authenticated
  with check (exists (select 1 from members where id = auth.uid()));

drop policy if exists "jobs: admin update" on jobs;
create policy "jobs: admin update" on jobs for update to authenticated
  using (
    exists (select 1 from members where id = auth.uid())
    and exists (select 1 from members where id = auth.uid() and role = 'Admin')
  )
  with check (
    exists (select 1 from members where id = auth.uid())
    and exists (select 1 from members where id = auth.uid() and role = 'Admin')
  );

drop policy if exists "jobs: admin delete" on jobs;
create policy "jobs: admin delete" on jobs for delete to authenticated
  using (
    exists (select 1 from members where id = auth.uid())
    and exists (select 1 from members where id = auth.uid() and role = 'Admin')
  );

-- 6. Add membership check to job_messages policies
drop policy if exists "job_messages: read" on job_messages;
create policy "job_messages: read" on job_messages for select to authenticated
  using (exists (select 1 from members where id = auth.uid()));

drop policy if exists "job_messages: insert" on job_messages;
create policy "job_messages: insert" on job_messages for insert to authenticated
  with check (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
  );

drop policy if exists "job_messages: delete own" on job_messages;
create policy "job_messages: delete own" on job_messages for delete to authenticated
  using (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
  );

-- 7. Add membership check to channel_messages policies
drop policy if exists "channel_messages: read" on channel_messages;
create policy "channel_messages: read" on channel_messages for select to authenticated
  using (exists (select 1 from members where id = auth.uid()));

drop policy if exists "channel_messages: insert" on channel_messages;
create policy "channel_messages: insert" on channel_messages for insert to authenticated
  with check (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
  );

drop policy if exists "channel_messages: delete own" on channel_messages;
create policy "channel_messages: delete own" on channel_messages for delete to authenticated
  using (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
  );

-- 8. Add membership check to ndt_records policies
drop policy if exists "ndt_records: read" on ndt_records;
create policy "ndt_records: read" on ndt_records for select to authenticated
  using (exists (select 1 from members where id = auth.uid()));

drop policy if exists "ndt_records: insert" on ndt_records;
create policy "ndt_records: insert" on ndt_records for insert to authenticated
  with check (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
    and exists (select 1 from members where id = auth.uid() and role in ('NDT','Admin'))
  );

drop policy if exists "ndt_records: delete own" on ndt_records;
create policy "ndt_records: delete own" on ndt_records for delete to authenticated
  using (
    auth.uid() = uid
    and exists (select 1 from members where id = auth.uid())
  );

-- 9. Add membership check to storage uploads bucket policies
drop policy if exists "uploads: read" on storage.objects;
create policy "uploads: read" on storage.objects for select to authenticated
  using (
    bucket_id = 'uploads'
    and exists (select 1 from members where id = auth.uid())
  );

drop policy if exists "uploads: insert" on storage.objects;
create policy "uploads: insert" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'uploads'
    and exists (select 1 from members where id = auth.uid())
  );

drop policy if exists "uploads: delete own" on storage.objects;
create policy "uploads: delete own" on storage.objects for delete to authenticated
  using (
    bucket_id = 'uploads'
    and auth.uid() = owner
    and exists (select 1 from members where id = auth.uid())
  );