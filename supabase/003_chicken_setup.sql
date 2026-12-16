-- Find the Chicken: update 003 (chicken setup link + chicken username/password)
-- Run this ONCE in Supabase -> SQL Editor if you set up the database before this update.
-- It keeps all existing pubs and games. Safe to run twice.
--
-- What it adds:
--   * the admin can create a game "for the chicken to set up" and gets a setup link (HATCH-XXXXXX)
--   * the chicken opens the link, picks the pubs and the rules, then makes a username and password
--   * on the day the chicken logs in with that username and password and starts the game

-- games can now wait in 'setup' while the chicken fills in the setup link
alter table public.games drop constraint if exists games_status_check;
alter table public.games add constraint games_status_check
  check (status in ('setup','lobby','live','ended'));

alter table public.game_codes add column if not exists setup_code text unique;
alter table public.game_codes add column if not exists chicken_username text;

-- the chicken's login for a game; the password is only ever stored hashed
create table if not exists chicken_private.chicken_logins (
  game_id uuid primary key references public.games on delete cascade,
  username text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists chicken_logins_username on chicken_private.chicken_logins (lower(username));

-- ---------------------------------------------------------------- admin: invite the chicken
create or replace function public.admin_create_setup_invite()
returns table (game_id uuid, setup_code text)
language plpgsql security definer set search_path = public as $$
declare
  g uuid;
  tc text;
  cc text;
  sc text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  insert into games (settings, status)
    select to_jsonb(s) - 'id', 'setup' from app_settings s
    returning id into g;
  loop
    tc := chicken_private.gen_code('CLUCK', 4);
    cc := chicken_private.gen_code('EGG', 6);
    sc := chicken_private.gen_code('HATCH', 6);
    exit when not exists (select 1 from game_codes c
                          where c.team_code = tc or c.chicken_code = cc or c.setup_code = sc);
  end loop;
  insert into game_codes (game_id, team_code, chicken_code, setup_code) values (g, tc, cc, sc);
  insert into game_secrets (game_id) values (g);
  return query select g, sc;
end $$;

-- ---------------------------------------------------------------- chicken: setup link
-- Opening the setup link makes this phone the chicken for that game. Only works until setup is finished.
create or replace function public.setup_open(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c game_codes%rowtype;
  st text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into c from game_codes where setup_code = upper(trim(code));
  if c.game_id is null then
    raise exception 'That setup link isn’t valid. Ask whoever sent it for a new one.';
  end if;
  select status into st from games where id = c.game_id;
  if st <> 'setup' then
    raise exception 'This game is already set up. Log in with your chicken username and password.';
  end if;
  insert into members (uid, game_id, role) values (auth.uid(), c.game_id, 'chicken')
    on conflict (uid, game_id) do update set role = 'chicken', team_id = null;
  return c.game_id;
end $$;

-- The chicken's view of the codes: the team code to share, and their username
create or replace function public.chicken_codes(g uuid)
returns table (team_code text, username text)
language sql stable security definer set search_path = public as $$
  select c.team_code, c.chicken_username from game_codes c
  where c.game_id = g and public.is_chicken(g)
$$;

-- Save the pubs and/or the rules. Either argument may be null to leave it alone.
-- pubs: [{ "name": "...", "lat": 51.9, "lng": -8.47 }, ...] — matched to the master pub list by name
-- and position, and added to it if new.
create or replace function public.setup_save(g uuid, pubs jsonb default null, settings jsonb default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  st text;
  cur jsonb;
  item jsonb;
  pname text;
  plat double precision;
  plng double precision;
  pid uuid;
  ids uuid[] := '{}';
  k text;
  v numeric;
  lo numeric;
  hi numeric;
  limits jsonb := '{
    "head_start_min":      [0, 120],
    "pint_min":            [0, 120],
    "nearby_m":            [10, 2000],
    "left_early_m":        [10, 2000],
    "shrink_interval_min": [1, 240],
    "shrink_factor":       [0.15, 0.95],
    "zone_floor_pubs":     [1, 50]
  }';
begin
  if not is_chicken(g) then raise exception 'Only the chicken can do that'; end if;
  select status, games.settings into st, cur from games where id = g;
  if st not in ('setup','lobby') then raise exception 'The game has already started'; end if;

  if pubs is not null then
    if jsonb_typeof(pubs) <> 'array' then raise exception 'Bad pub list'; end if;
    if jsonb_array_length(pubs) < 2 then raise exception 'Pick at least 2 pubs'; end if;
    if jsonb_array_length(pubs) > 300 then raise exception 'That’s too many pubs (300 at most)'; end if;
    for item in select * from jsonb_array_elements(pubs) loop
      pname := trim(item->>'name');
      plat := (item->>'lat')::double precision;
      plng := (item->>'lng')::double precision;
      if pname is null or pname = '' or length(pname) > 100 then raise exception 'Every pub needs a name'; end if;
      if plat is null or plng is null or abs(plat) > 90 or abs(plng) > 180 then
        raise exception 'Bad position for %', pname;
      end if;
      select p.id into pid from public.pubs p
        where lower(p.name) = lower(pname)
          and chicken_private.dist_m(p.lat, p.lng, plat, plng) < 200
        order by chicken_private.dist_m(p.lat, p.lng, plat, plng)
        limit 1;
      if pid is null then
        insert into public.pubs (name, lat, lng) values (pname, plat, plng) returning id into pid;
      end if;
      ids := ids || pid;
      pid := null;
    end loop;
    delete from game_pubs where game_id = g;
    insert into game_pubs (game_id, pub_id) select g, unnest(ids) on conflict do nothing;
    -- the hiding pub must still be in the game
    if not exists (select 1 from game_secrets s join game_pubs gp on gp.game_id = s.game_id and gp.pub_id = s.chicken_pub_id
                   where s.game_id = g) then
      update game_secrets set chicken_pub_id = null where game_id = g;
      update games set chicken_ready = false where id = g;
    end if;
  end if;

  if settings is not null then
    for k in select jsonb_object_keys(limits) loop
      if settings ? k then
        begin
          v := (settings->>k)::numeric;
        exception when others then
          raise exception 'Bad value for %', k;
        end;
        lo := (limits->k->>0)::numeric;
        hi := (limits->k->>1)::numeric;
        if v is null or v < lo or v > hi then raise exception '% must be between % and %', k, lo, hi; end if;
        if k <> 'shrink_factor' then v := round(v); end if;
        cur := jsonb_set(cur, array[k], to_jsonb(v));
      end if;
    end loop;
    update games set settings = cur where id = g;
  end if;
end $$;

-- Finish setup: make the chicken's username and password. The game then waits in the lobby for the day.
create or replace function public.setup_finish(g uuid, username text, password text)
returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  u text := trim(username);
  tc text;
begin
  if not is_chicken(g) then raise exception 'Only the chicken can do that'; end if;
  if (select status from games where id = g) <> 'setup' then raise exception 'This game is already set up'; end if;
  if (select count(*) from game_pubs where game_id = g) < 2 then raise exception 'Pick at least 2 pubs first'; end if;
  if u is null or length(u) < 3 or length(u) > 30 then raise exception 'Usernames are 3 to 30 characters'; end if;
  if u !~ '^[A-Za-z0-9._-]+$' then raise exception 'Use only letters, numbers, dots, dashes and underscores in the username'; end if;
  if password is null or length(password) < 6 then raise exception 'Password must be at least 6 characters'; end if;
  if exists (select 1 from chicken_private.chicken_logins l join games gm on gm.id = l.game_id
             where lower(l.username) = lower(u) and l.game_id <> g and gm.status <> 'ended') then
    raise exception 'That username is taken. Try another.';
  end if;
  insert into chicken_private.chicken_logins (game_id, username, password_hash)
    values (g, u, crypt(password, gen_salt('bf')))
    on conflict (game_id) do update set username = excluded.username, password_hash = excluded.password_hash;
  update game_codes set chicken_username = u where game_id = g returning team_code into tc;
  update games set status = 'lobby' where id = g;
  return tc;
end $$;

-- On the day: log in as the chicken from any phone
create or replace function public.chicken_login(username text, password text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  g uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select l.game_id into g
    from chicken_private.chicken_logins l join games gm on gm.id = l.game_id
    where lower(l.username) = lower(trim(chicken_login.username))
      and l.password_hash = crypt(chicken_login.password, l.password_hash)
    order by (gm.status = 'ended'), gm.created_at desc
    limit 1;
  if g is null then raise exception 'Wrong username or password'; end if;
  insert into members (uid, game_id, role) values (auth.uid(), g, 'chicken')
    on conflict (uid, game_id) do update set role = 'chicken', team_id = null;
  return g;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
