-- Which side may save: the NUC or the standby. Never both. See docs/standby.md.
-- Put on both sides by `dk-data standby`, which fills in :side ('nuc' or 'standby').
-- Safe to run again. It changes none of your records.
--
-- TO UNDO: drop function public.can_save() cascade;   (removes the "Only the side in charge" rules too)
--          drop function public.standby_state(); drop function public.standby_take_over();
--          drop table public.standby_switch;
begin;

create table if not exists public.standby_switch (
  id         boolean primary key default true check (id),   -- only ever one row
  side       text not null check (side in ('nuc', 'standby')),
  in_charge  text not null default 'nuc' check (in_charge in ('nuc', 'standby', 'moving')),
  copied_at  timestamptz,   -- standby: when the last copy arrived
  checked_at timestamptz,   -- NUC: when it last heard from the standby who is in charge
  changed_at timestamptz not null default now()
);
alter table public.standby_switch enable row level security;
revoke all on public.standby_switch from anon, authenticated;
-- The apps only use the functions below, but every table asks for the code.
drop policy if exists "Needs login code" on public.standby_switch;
create policy "Needs login code" on public.standby_switch as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2') with check ((select auth.jwt() ->> 'aal') = 'aal2');
insert into public.standby_switch (side) values (:'side') on conflict (id) do update set side = excluded.side;

-- The NUC may only save once it has checked with the standby since it was switched on.
create or replace function public.can_save() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.in_charge = s.side and (s.side = 'standby' or s.checked_at >= pg_catalog.pg_postmaster_start_time())
                   from public.standby_switch s), false)
$$;

create or replace function public.standby_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('side', s.side, 'in_charge', s.in_charge, 'copied_at', s.copied_at, 'can_save', public.can_save())
  from public.standby_switch s where (auth.jwt() ->> 'aal') = 'aal2'
$$;

create or replace function public.standby_take_over() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'Log in with your code first.'; end if;
  update public.standby_switch set in_charge = 'standby', changed_at = pg_catalog.now()
    where side = 'standby' and in_charge in ('nuc', 'standby');
  if not found then raise exception 'Only the standby can be switched on, and not during a hand-back.'; end if;
  return public.standby_state();
end $$;

revoke all on function public.can_save(), public.standby_state(), public.standby_take_over() from public, anon;
grant execute on function public.can_save(), public.standby_state(), public.standby_take_over() to authenticated;

-- "Restrictive": must be met as well as the rules already there. Reading isn't affected.
do $$
declare t text;
begin
  foreach t in array array['public.timesheet_sync', 'public.timesheet_documents', 'public.expenses', 'public.jobs_sync', 'storage.objects'] loop
    execute format('drop policy if exists "Only the side in charge can add" on %s', t);
    execute format('drop policy if exists "Only the side in charge can change" on %s', t);
    execute format('drop policy if exists "Only the side in charge can delete" on %s', t);
    execute format('create policy "Only the side in charge can add" on %s as restrictive for insert to authenticated with check ((select public.can_save()))', t);
    execute format('create policy "Only the side in charge can change" on %s as restrictive for update to authenticated using ((select public.can_save()))', t);
    execute format('create policy "Only the side in charge can delete" on %s as restrictive for delete to authenticated using ((select public.can_save()))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
commit;
