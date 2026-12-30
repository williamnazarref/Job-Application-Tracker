-- Job Application Tracker: private encrypted user snapshots, revision-safe sync.
-- Run once in your Supabase project's SQL Editor. Safe to re-run.
begin;
create table if not exists public.job_tracker_cloud (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  envelope jsonb not null check (jsonb_typeof(envelope) = 'object' and octet_length(envelope::text) <= 12000000),
  updated_at timestamptz not null default now()
);
alter table public.job_tracker_cloud enable row level security;
revoke all on table public.job_tracker_cloud from public, anon, authenticated;
grant select on table public.job_tracker_cloud to authenticated;
drop policy if exists "Own tracker reads" on public.job_tracker_cloud;
create policy "Own tracker reads" on public.job_tracker_cloud for select to authenticated
using ((select auth.uid()) = owner_id);
-- Writes go through a narrow, revision-checked RPC. Caller cannot specify owner_id.
create or replace function public.job_tracker_commit(expected_revision bigint, next_envelope jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); new_revision bigint;
begin
  if u is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if expected_revision is null or expected_revision < 0 or next_envelope is null
     or jsonb_typeof(next_envelope) <> 'object'
     or octet_length(next_envelope::text) > 12000000 then
     raise exception 'Invalid tracker snapshot';
  end if;
  if expected_revision = 0 then
    insert into public.job_tracker_cloud(owner_id,revision,envelope)
    values(u,1,next_envelope) on conflict(owner_id) do nothing
    returning revision into new_revision;
  else
    update public.job_tracker_cloud set revision=revision+1, envelope=next_envelope, updated_at=now()
    where owner_id=u and revision=expected_revision returning revision into new_revision;
  end if;
  return new_revision; -- NULL => revision changed; fetch and retry merge
end $$;
revoke all on function public.job_tracker_commit(bigint,jsonb) from public,anon;
grant execute on function public.job_tracker_commit(bigint,jsonb) to authenticated;
do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='job_tracker_cloud') then
    alter publication supabase_realtime add table public.job_tracker_cloud;
  end if;
end $$;
commit;
