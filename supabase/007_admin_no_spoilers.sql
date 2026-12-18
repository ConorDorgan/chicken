-- Find the Chicken: update 007 (no spoilers for the admin, ever)
-- Run this ONCE in Supabase -> SQL Editor if you set up the database before this update.
-- Pubs and games are kept. Safe to run twice.
--
-- The admin monitor no longer returns anything that would spoil the game: not the chicken's pub,
-- team positions, which pub a team is in, who has found the chicken, or the alert feed.
-- There is no "show everything" any more: the database never sends these to the admin.
-- Admin also can no longer open teams' photos (check-in photos would show the chicken's pub)
-- until the game has ended, when they're open to everyone anyway.

-- `reveal` is ignored: it is only kept so pages still open on the old version don't error.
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
    'codes', (select jsonb_build_object('team_code', c.team_code, 'chicken_username', c.chicken_username)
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
        'phones', (select count(*) from members m where m.team_id = t.id)
      ) order by t.created_at) from teams t where t.game_id = g and not t.removed), '[]'::jsonb)
  ) into result;
  return result;
end $$;

revoke execute on function public.admin_monitor(uuid, boolean) from public, anon;
grant execute on function public.admin_monitor(uuid, boolean) to authenticated;

-- photos: the admin no longer gets a pass. Everyone may see them once the game has ended.
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    drop policy if exists "chicken photos read" on storage.objects;
    create policy "chicken photos read" on storage.objects for select to authenticated
      using (
        bucket_id = 'photos' and (
          public.is_chicken((storage.foldername(name))[1]::uuid)
          or public.game_ended((storage.foldername(name))[1]::uuid)
          or (storage.foldername(name))[2]::uuid = public.my_team((storage.foldername(name))[1]::uuid)
          or public.my_team_found((storage.foldername(name))[1]::uuid)
        )
      );
  end if;
end $$;
