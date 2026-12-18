-- Find the Chicken: update 005 (admin game monitor + editing teams from Admin)
-- Run this ONCE in Supabase -> SQL Editor if you set up the database before this update.
-- It only adds functions: all pubs and games are kept. Safe to run twice.

-- Everything the admin monitor shows, in one call. With reveal = false nothing that would spoil
-- the game for a playing admin is returned: no chicken's pub, team positions, find status or alerts.
create or replace function public.admin_monitor(g uuid, reveal boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  result jsonb;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from games where id = g) then raise exception 'That game doesn’t exist any more'; end if;
  select jsonb_build_object(
    'game', (select jsonb_build_object('id', gm.id, 'status', gm.status, 'created_at', gm.created_at,
               'started_at', gm.started_at, 'hunt_starts_at', gm.hunt_starts_at, 'ended_at', gm.ended_at,
               'next_shrink_at', gm.next_shrink_at, 'settings', gm.settings, 'chicken_ready', gm.chicken_ready)
             from games gm where gm.id = g),
    'codes', (select jsonb_build_object('team_code', c.team_code, 'chicken_code', c.chicken_code,
                'setup_code', c.setup_code, 'chicken_username', c.chicken_username)
              from game_codes c where c.game_id = g),
    'pubs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'lat', p.lat, 'lng', p.lng) order by p.name)
                      from game_pubs gp join pubs p on p.id = gp.pub_id where gp.game_id = g), '[]'::jsonb),
    'zone', (select to_jsonb(z) from zones z where z.game_id = g order by z.seq desc limit 1),
    'clues', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.text, 'created_at', c.created_at) order by c.id desc)
                       from clues c where c.game_id = g), '[]'::jsonb),
    'progress', (select jsonb_build_object('found', count(*) filter (where t.status = 'found'), 'total', count(*))
                 from teams t where t.game_id = g and not t.removed),
    'teams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'players', t.players, 'created_at', t.created_at,
        'last_active_at', t.last_active_at,
        'pubs_visited', (select count(*) from visits v where v.team_id = t.id),
        'pints', (select count(*) from visits v where v.team_id = t.id and v.status in ('locked','done')),
        'left_early', (select count(*) from visits v where v.team_id = t.id and v.left_early_flagged),
        'phones', (select count(*) from members m where m.team_id = t.id),
        'status', case when reveal then t.status end,
        'finish_position', case when reveal then t.finish_position end,
        'found_at', case when reveal then t.found_at end,
        'lat', case when reveal then t.last_lat end,
        'lng', case when reveal then t.last_lng end,
        'current_pub', case when reveal then (select p.name from visits v join pubs p on p.id = v.pub_id
                                              where v.id = t.current_visit_id) end
      ) order by t.created_at) from teams t where t.game_id = g and not t.removed), '[]'::jsonb),
    'chicken_pub', case when reveal then (select jsonb_build_object('id', p.id, 'name', p.name, 'lat', p.lat, 'lng', p.lng)
                                          from game_secrets s join pubs p on p.id = s.chicken_pub_id where s.game_id = g) end,
    'alerts', case when reveal then coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'message', a.message,
                                                'created_at', a.created_at) order by a.id desc)
                                              from (select * from alerts where game_id = g order by id desc limit 100) a), '[]'::jsonb) end
  ) into result;
  return result;
end $$;

-- a team the admin can edit: exists, not removed, game not over
create or replace function chicken_private.admin_team(t uuid) returns teams
language plpgsql security definer set search_path = public as $$
declare
  tm teams%rowtype;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  select * into tm from teams where id = t and not removed;
  if tm.id is null then raise exception 'That team isn’t in the game any more'; end if;
  if public.game_ended(tm.game_id) then raise exception 'That game has finished'; end if;
  return tm;
end $$;

create or replace function public.admin_set_players(t uuid, players text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  tm teams%rowtype := chicken_private.admin_team(t);
  names text[] := chicken_private.clean_players(players);
begin
  if cardinality(names) = 0 then raise exception 'A team needs at least one player'; end if;
  if cardinality(names) > 12 then raise exception 'That''s a big team! 12 players at most'; end if;
  if exists (select 1 from unnest(names) n where length(n) > 30) then raise exception 'Keep each name under 30 characters'; end if;
  update teams set players = names where id = tm.id;
end $$;

create or replace function public.admin_rename_team(t uuid, new_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  tm teams%rowtype := chicken_private.admin_team(t);
  n text := trim(new_name);
begin
  if n is null or n = '' then raise exception 'Enter a team name'; end if;
  if length(n) > 40 then raise exception 'Team name is too long'; end if;
  if exists (select 1 from teams where game_id = tm.game_id and id <> tm.id and lower(name) = lower(n)) then
    raise exception 'There’s already a team called %', n;
  end if;
  update teams set name = n where id = tm.id;
end $$;

-- Add a team for people who can't join themselves. Their phones can join it later by typing the same team name.
create or replace function public.admin_add_team(g uuid, team_name text, players text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  n text := trim(team_name);
  names text[] := chicken_private.clean_players(players);
  t uuid;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from games where id = g) then raise exception 'That game doesn’t exist any more'; end if;
  if public.game_ended(g) then raise exception 'That game has finished'; end if;
  if n is null or n = '' then raise exception 'Enter a team name'; end if;
  if length(n) > 40 then raise exception 'Team name is too long'; end if;
  if cardinality(names) = 0 then raise exception 'Add at least one player'; end if;
  if cardinality(names) > 12 then raise exception 'That''s a big team! 12 players at most'; end if;
  if exists (select 1 from unnest(names) x where length(x) > 30) then raise exception 'Keep each name under 30 characters'; end if;
  if exists (select 1 from teams where game_id = g and lower(name) = lower(n)) then
    raise exception 'There’s already a team called %', n;
  end if;
  insert into teams (game_id, name, players) values (g, n, names) returning id into t;
  insert into alerts (game_id, team_id, kind, message)
    values (g, t, 'joined', n || ' was added by the organiser (' || array_to_string(names, ', ') || ')');
  return t;
end $$;

create or replace function public.admin_remove_team(t uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  tm teams%rowtype := chicken_private.admin_team(t);
begin
  update teams set removed = true where id = tm.id;
  delete from members where team_id = tm.id;
  perform chicken_private.maybe_end(tm.game_id);
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
