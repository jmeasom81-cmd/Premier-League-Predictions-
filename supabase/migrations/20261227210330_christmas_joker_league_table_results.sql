-- Read-only projection, never modifies standings or Joker records.
create or replace function private.get_christmas_joker_results(p_league_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if auth.uid() is null or not private.is_active_member(p_league_id, auth.uid()) then
    raise exception 'Not an active league member';
  end if;
  -- Wait for Christmas fixtures to finish before revealing anyone's picks.
  if not exists (select 1 from public.fixtures f where f.league_id=p_league_id and private.christmas_joker_eligible(f))
     or exists (select 1 from public.fixtures f left join public.results r on r.fixture_id=f.id where f.league_id=p_league_id and private.christmas_joker_eligible(f) and (now()<f.prediction_lock_at or f.status<>'completed' or r.fixture_id is null))
     or (exists (select 1 from public.fixtures f where f.league_id=p_league_id and f.season='2026/27' and f.matchweek=18)
         and not exists (select 1 from public.fixtures f left join public.results r on r.fixture_id=f.id where f.league_id=p_league_id and f.season='2026/27' and f.matchweek=18 and (f.status<>'completed' or r.fixture_id is null))) then
    return jsonb_build_object('visible',false,'rows','[]'::jsonb);
  end if;
  with entrants as (
    select m.user_id as id, 'human'::text as kind, p.display_name as name, p.team_name
    from public.league_members m join public.profiles p on p.user_id=m.user_id
    where m.league_id=p_league_id and m.status='active' and m.role<>'visitor'
    union all
    select a.id,'ai',a.manager_name,a.team_name from public.ai_teams a where a.league_id=p_league_id and a.active
  ), picks as (
    select e.*, f.id as fixture_id, f.home_team,f.away_team,
      case when e.kind='human' then p.home_score else ap.home_score end as predicted_home,
      case when e.kind='human' then p.away_score else ap.away_score end as predicted_away,
      r.home_score as actual_home,r.away_score as actual_away,
      coalesce(private.christmas_joker_multiplier(f.id,e.id,e.kind),1) as multiplier
    from entrants e
    left join private.christmas_jokers j on j.league_id=p_league_id and j.entrant_id=e.id and j.entrant_kind=e.kind
    left join public.fixtures f on f.id=j.fixture_id and f.league_id=p_league_id and now()>=j.lock_at and now()>=f.prediction_lock_at and private.christmas_joker_eligible(f)
    left join public.predictions p on e.kind='human' and p.fixture_id=f.id and p.user_id=e.id
    left join public.ai_predictions ap on e.kind='ai' and ap.fixture_id=f.id and ap.ai_team_id=e.id and ap.published_at<=f.prediction_lock_at
    left join public.results r on r.fixture_id=f.id
  ), scored as (
    select *, case when fixture_id is not null and predicted_home is not null and predicted_away is not null and actual_home is not null and actual_away is not null then public.result_points(predicted_home,predicted_away,actual_home,actual_away) else 0 end as base_points
    from picks
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'name',name,'team_name',team_name,'fixture_id',fixture_id,'home_team',home_team,'away_team',away_team,'predicted_home',predicted_home,'predicted_away',predicted_away,'actual_home',actual_home,'actual_away',actual_away,'valid',multiplier=2,'points',case when fixture_id is not null then base_points*multiplier else 0 end,'bonus',base_points*(multiplier-1)) order by base_points*(multiplier-1) desc,name,id),'[]'::jsonb) into payload from scored;
  return jsonb_build_object('visible',true,'rows',payload);
end $$;
revoke all on function private.get_christmas_joker_results(uuid) from public,anon;
grant execute on function private.get_christmas_joker_results(uuid) to authenticated;
create or replace function public.get_christmas_joker_results(p_league_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$ select private.get_christmas_joker_results(p_league_id) $$;
revoke all on function public.get_christmas_joker_results(uuid) from public,anon;
grant execute on function public.get_christmas_joker_results(uuid) to authenticated;
