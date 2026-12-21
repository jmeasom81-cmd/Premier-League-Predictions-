-- Reconstruct the journey from the same confirmed results and eligible picks as the league table.
create or replace function private.get_league_journey_current(p_league_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare out_json jsonb;
begin
 if auth.uid() is null or not private.is_active_member(p_league_id,auth.uid()) then raise exception 'Active league members only'; end if;
 with roster as (
  select entrant_id,entrant_type,manager_name display_name,team_name,badge,total_points,exact_scores,correct_outcomes,completed_matches
  from public.league_standings_with_ai where league_id=p_league_id
 ), events as (
  select p.user_id::text entrant_id,f.id fixture_id,f.matchweek,f.kickoff_at,(f.kickoff_at at time zone 'Europe/London')::date event_day,
    p.home_score ph,p.away_score pa,r.home_score ah,r.away_score aa,public.result_points(p.home_score,p.away_score,r.home_score,r.away_score)::int points
  from public.predictions p join public.fixtures f on f.id=p.fixture_id join public.results r on r.fixture_id=f.id
  join roster s on s.entrant_id=p.user_id::text and s.entrant_type='human'
  where f.league_id=p_league_id and r.home_score is not null and r.away_score is not null
  union all
  select p.ai_team_id::text,f.id,f.matchweek,f.kickoff_at,(f.kickoff_at at time zone 'Europe/London')::date,p.home_score,p.away_score,r.home_score,r.away_score,public.result_points(p.home_score,p.away_score,r.home_score,r.away_score)::int
  from public.ai_predictions p join public.fixtures f on f.id=p.fixture_id join public.results r on r.fixture_id=f.id
  join roster s on s.entrant_id=p.ai_team_id::text and s.entrant_type='ai'
  where f.league_id=p_league_id and p.published_at<=f.prediction_lock_at and r.home_score is not null and r.away_score is not null
 ), days as (
  select distinct (f.kickoff_at at time zone 'Europe/London')::date checkpoint_day from public.fixtures f join public.results r on r.fixture_id=f.id where f.league_id=p_league_id
 ), weeks as (
  select matchweek,checkpoint_at from private.closed_matchweeks where league_id=p_league_id
 ), checkpoints as (
  select 'd:'||checkpoint_day::text key,to_char(checkpoint_day,'DD Mon') label,checkpoint_day,null::integer mw,null::timestamptz cutoff from days
  union all select 'mw:'||matchweek,'MW'||matchweek,(checkpoint_at at time zone 'Europe/London')::date,matchweek,checkpoint_at from weeks
 ), totals as (
  select c.key,s.entrant_id,s.team_name,coalesce(sum(e.points),0)::int points,count(*) filter(where e.points=3)::int exacts,count(*) filter(where e.points=1)::int outcomes
  from checkpoints c cross join roster s left join events e on e.entrant_id=s.entrant_id and (case when c.mw is null then e.event_day<=c.checkpoint_day else e.kickoff_at<=c.cutoff end)
  group by c.key,s.entrant_id,s.team_name
 ), ranks as (
  select *,row_number() over(partition by key order by points desc,exacts desc,outcomes desc,team_name,entrant_id)::int position from totals
 ), cp as (
  select c.*,jsonb_build_object('key',c.key,'label',c.label,'date',c.checkpoint_day,'matchweek',c.mw,'positions',coalesce((select jsonb_agg(to_jsonb(r)-'key'-'team_name' order by r.position) from ranks r where r.key=c.key),'[]'::jsonb)) obj from checkpoints c
 ), week_points as (
  select s.entrant_id,w.matchweek,coalesce(sum(e.points),0)::int pts from roster s cross join weeks w left join events e on e.entrant_id=s.entrant_id and e.matchweek=w.matchweek group by s.entrant_id,w.matchweek
 ), weekly as (
  select entrant_id,count(*) weeks,round(stddev_pop(pts),2) variation,max(pts) best_week,min(pts) worst_week,round(avg(pts),2) avg_week,count(*) filter(where pts>=7) strong_weeks from week_points group by entrant_id
 ), score_counts as (
  select entrant_id,ph,pa,count(*) uses,row_number() over(partition by entrant_id order by count(*) desc,ph,pa) rn from events group by entrant_id,ph,pa
 ), recent as (
  select *,row_number() over(partition by entrant_id order by kickoff_at desc,fixture_id desc) rn from events
 ), agg as (
  select entrant_id,count(*) picks,count(*) filter(where ph>pa) home,count(*) filter(where ph=pa) draw,count(*) filter(where ph<pa) away,
   count(*) filter(where ph+pa>=4) high,count(*) filter(where ph+pa<=2) low,count(*) filter(where ph=0 or pa=0) clean,count(*) filter(where ph>0 and pa>0) btts,
   count(*) filter(where points>0) scored,count(*) filter(where abs(ph-ah)+abs(pa-aa)=1) near_exact,
   round(avg(abs(ph-ah)+abs(pa-aa)),2) error,round(avg(ph+pa),2) goals,
   coalesce(sum(points) filter(where rn<=5),0) recent_points,
   count(*) filter(where points>0 and ph>pa) home_scored,count(*) filter(where points>0 and ph=pa) draw_scored,count(*) filter(where points>0 and ph<pa) away_scored,
   count(*) filter(where ph=2 and pa=1) two_one,count(*) filter(where ph=1 and pa=1) one_one,
   count(*) filter(where points=3 and ph+pa>=4) high_exacts
  from recent group by entrant_id
 )
 select jsonb_build_object('default_mode',case when coalesce((select max(matchweek) from weeks),0)>=6 then 'matchweek' else 'daily' end,
 'latest_closed_matchweek',coalesce((select max(matchweek) from weeks),0),'current_user_id',auth.uid()::text,
 'entrants',coalesce((select jsonb_agg(to_jsonb(s) order by team_name) from roster s),'[]'::jsonb),
 'daily',coalesce((select jsonb_agg(obj order by checkpoint_day) from cp where mw is null),'[]'::jsonb),
 'matchweeks',coalesce((select jsonb_agg(obj order by mw) from cp where mw is not null),'[]'::jsonb),
 'nickname_stats',coalesce((select jsonb_agg(to_jsonb(s)||coalesce(to_jsonb(a)-'entrant_id','{}')||coalesce(to_jsonb(w)-'entrant_id','{}')||jsonb_build_object('favourite',case when f.uses is null then null else jsonb_build_object('home',f.ph,'away',f.pa,'uses',f.uses) end)) from roster s left join agg a using(entrant_id) left join weekly w using(entrant_id) left join score_counts f on f.entrant_id=s.entrant_id and f.rn=1),'[]'::jsonb)) into out_json;
 return out_json;
end;$$;
revoke all on function private.get_league_journey_current(uuid) from public,anon,authenticated;
grant execute on function private.get_league_journey_current(uuid) to authenticated;
create or replace function public.get_league_journey_current(p_league_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$select private.get_league_journey_current(p_league_id)$$;
revoke all on function public.get_league_journey_current(uuid) from public,anon;
grant execute on function public.get_league_journey_current(uuid) to authenticated;
