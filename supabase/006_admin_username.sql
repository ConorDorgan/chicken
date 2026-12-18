-- Find the Chicken: update 006 (optional admin username)
-- Run this ONCE in Supabase -> SQL Editor if you set up the database before this update.
-- Pubs, games and the current admin password are kept. Safe to run twice.
--
-- With no username set, Admin logs in with the password alone, as before. Once a username is set
-- (Admin -> Settings, or the line at the bottom), the login needs both.

alter table chicken_private.config add column if not exists admin_username text;

-- admin_login gains a username parameter, so the old version is removed first
drop function if exists public.admin_login(text);

create or replace function public.admin_login(password text, username text default null) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from chicken_private.config c
             where c.admin_password_hash = crypt(admin_login.password, c.admin_password_hash)
               and (c.admin_username is null
                    or lower(c.admin_username) = lower(trim(coalesce(admin_login.username, ''))))) then
    insert into admins (uid) values (auth.uid()) on conflict do nothing;
    return true;
  end if;
  return false;
end $$;

-- the admin login screen asks for a username only when one is set
create or replace function public.admin_has_username() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin_username is not null from chicken_private.config limit 1), false)
$$;

-- set or clear (empty) the admin username
create or replace function public.admin_set_username(new_username text) returns void
language plpgsql security definer set search_path = public as $$
declare
  u text := nullif(trim(new_username), '');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if u is not null and (length(u) > 30 or u !~ '^[A-Za-z0-9._-]+$') then
    raise exception 'Usernames are up to 30 letters or numbers (dots, dashes and underscores are fine, no spaces)';
  end if;
  update chicken_private.config set admin_username = u;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
-- the login screen asks this before anyone is signed in as admin, so signed-in players may call it
grant execute on function public.admin_has_username() to authenticated;
