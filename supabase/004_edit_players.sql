-- Find the Chicken: update 004 (the chicken can change any team's players, at any point in the game)
-- Run this ONCE in Supabase -> SQL Editor if you set up the database before this update.
-- It only adds a function: all pubs and games are kept. Safe to run twice.

create or replace function public.chicken_set_players(t uuid, players text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  g uuid;
  names text[] := chicken_private.clean_players(players);
begin
  select game_id into g from teams where id = t and not removed;
  if g is null or not is_chicken(g) then raise exception 'Only the chicken can do that'; end if;
  if public.game_ended(g) then raise exception 'That game has finished'; end if;
  if cardinality(names) = 0 then raise exception 'A team needs at least one player'; end if;
  if cardinality(names) > 12 then raise exception 'That''s a big team! 12 players at most'; end if;
  if exists (select 1 from unnest(names) n where length(n) > 30) then raise exception 'Keep each name under 30 characters'; end if;
  update teams set players = names where id = t;
end $$;

revoke execute on function public.chicken_set_players(uuid, text[]) from public, anon;
grant execute on function public.chicken_set_players(uuid, text[]) to authenticated;
