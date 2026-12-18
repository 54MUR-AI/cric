-- Fix sync_secretary_admin so a Secretary keeps admin rights when a
-- non-role column changes.
--
-- The previous UPDATE path granted super_admin from NEW, then revoked it
-- from OLD whenever no other profile held the Secretary title. Reordering
-- the row (sort_order) or editing any other column kept the same person
-- as Secretary, the revoke condition was true, and the grant was undone.
--
-- Rules:
--   * INSERT of a Secretary promotes that profile.
--   * UPDATE promotes only when the row becomes a Secretary assignment
--     (title or profile_id changed). sort_order and other columns do nothing.
--   * UPDATE demotes the previous profile only when they lost this
--     assignment and no Secretary row remains for them.
--   * DELETE of a Secretary demotes that profile only when they hold no
--     remaining Secretary row.

create or replace function public.sync_secretary_admin()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.title = 'Secretary' and new.profile_id is not null then
      update public.profiles
        set is_admin = true, role = 'super_admin'
        where id = new.profile_id;
      update auth.users
        set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'super_admin')
        where id = new.profile_id;
    end if;

  elsif tg_op = 'UPDATE' then
    if new.title = 'Secretary'
      and new.profile_id is not null
      and (
        old.title is distinct from 'Secretary'
        or old.profile_id is distinct from new.profile_id
      )
    then
      update public.profiles
        set is_admin = true, role = 'super_admin'
        where id = new.profile_id;
      update auth.users
        set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'super_admin')
        where id = new.profile_id;
    end if;

    if old.title = 'Secretary'
      and old.profile_id is not null
      and (
        new.title is distinct from 'Secretary'
        or old.profile_id is distinct from new.profile_id
      )
      and not exists (
        select 1
        from public.officers
        where title = 'Secretary'
          and profile_id = old.profile_id
      )
    then
      update public.profiles
        set is_admin = false, role = 'member'
        where id = old.profile_id;
      update auth.users
        set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'member')
        where id = old.profile_id;
    end if;

  elsif tg_op = 'DELETE' then
    if old.title = 'Secretary'
      and old.profile_id is not null
      and not exists (
        select 1
        from public.officers
        where title = 'Secretary'
          and profile_id = old.profile_id
      )
    then
      update public.profiles
        set is_admin = false, role = 'member'
        where id = old.profile_id;
      update auth.users
        set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('role', 'member')
        where id = old.profile_id;
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

-- Trigger-only. CREATE OR REPLACE keeps existing grants; re-assert the
-- client-role revoke from 20260704000001_fix_linter_warnings.sql.
revoke execute on function public.sync_secretary_admin() from anon, authenticated;
