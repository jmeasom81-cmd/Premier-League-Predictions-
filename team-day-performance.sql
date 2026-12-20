-- Read-only Match Centre drill-down. Only today's UK fixtures; no pre-lock score disclosure.
create or replace function private.get_team_day_performance(p_league_id uuid, p_entrant_id text)
returns table(fixture_id uuid, home_team text, away_team text, kickoff_at timestamptz,
  prediction_lock_at timestamptz, fixture_status text, submitted boolean, sealed boolean,
  home_score integer, away_score integer, result_home_score integer, result_away_score integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_type text;
  v_start timestamptz := date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
  v_recent_start timestamptz;
  v_end timestamptz := (date_trunc('day', now() at time zone 'Europe/London') + interval '1 day') at time zone 'Europe/London';
begin
  if v_user is null or not private.is_active_member(p_league_id, v_user) then
    raise exception 'Active league members only';
  end if;
  select s.entrant_type into v_type from public.league_standings_with_ai s
    where s.league_id=p_league_id and s.entrant_id=p_entrant_id;
  if v_type is null then return; end if;
  -- Include the whole UK day containing the fifth latest confirmed match.
  select date_trunc('day',min(q.kickoff_at) at time zone 'Europe/London') at time zone 'Europe/London'
  into v_recent_start
  from (select f.kickoff_at from public.fixtures f join public.results r on r.fixture_id=f.id
    where f.league_id=p_league_id and f.status<>'postponed' and f.kickoff_at<=now()
      and r.home_score is not null and r.away_score is not null
    order by f.kickoff_at desc,f.id desc limit 5) q;
  return query
  select f.id, f.home_team, f.away_team, f.kickoff_at, f.prediction_lock_at, f.status,
    p.home_score is not null and p.away_score is not null,
    s.hidden,
    case when not s.hidden then p.home_score end,
    case when not s.hidden then p.away_score end,
    r.home_score, r.away_score
  from public.fixtures f
  left join public.results r on r.fixture_id=f.id
  left join lateral (
    select pr.home_score,pr.away_score from public.predictions pr
    where v_type <> 'ai' and pr.fixture_id=f.id and pr.user_id::text=p_entrant_id
    union all
    select ap.home_score,ap.away_score from public.ai_predictions ap
    join public.ai_teams a on a.id=ap.ai_team_id
    where v_type='ai' and ap.fixture_id=f.id and a.id::text=p_entrant_id
      and a.league_id=p_league_id and a.active and ap.eligible_for_points
      and ap.published_at is not null and ap.published_at <= least(now(),f.prediction_lock_at)
  ) p on true
  cross join lateral (
    select f.prediction_lock_at > now() or exists (
      select 1 from private.prediction_deadline_overrides o
      where o.fixture_id=f.id and o.user_id=v_user and o.used_at is null
        and now() < least(o.valid_until,f.kickoff_at)
    ) as hidden
  ) s
  where f.league_id=p_league_id and f.status <> 'postponed'
    and (
      (f.kickoff_at>=v_start and f.kickoff_at<v_end
        and (f.kickoff_at<=now() or (p.home_score is not null and p.away_score is not null)))
      or (f.kickoff_at>=v_recent_start and f.kickoff_at<=now()
        and r.home_score is not null and r.away_score is not null)
    )
  order by f.kickoff_at, f.id;
end;
$$;
revoke all on function private.get_team_day_performance(uuid,text) from public, anon;
grant execute on function private.get_team_day_performance(uuid,text) to authenticated;
create or replace function public.get_team_day_performance(p_league_id uuid, p_entrant_id text)
returns table(fixture_id uuid, home_team text, away_team text, kickoff_at timestamptz,
  prediction_lock_at timestamptz, fixture_status text, submitted boolean, sealed boolean,
  home_score integer, away_score integer, result_home_score integer, result_away_score integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.get_team_day_performance(p_league_id,p_entrant_id); $$;
revoke all on function public.get_team_day_performance(uuid,text) from public, anon;
grant execute on function public.get_team_day_performance(uuid,text) to authenticated;
