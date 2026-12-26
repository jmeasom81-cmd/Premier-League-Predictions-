create or replace function private.ai_fixture_prediction_history(p_league_id uuid,p_season text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_ai uuid; v_name text; result jsonb;
begin
 if v_uid is null or not private.is_active_member(p_league_id,v_uid) then raise exception 'Active league member required' using errcode='42501'; end if;
 select t.id,t.team_name into v_ai,v_name from public.ai_teams t where t.league_id=p_league_id and t.active order by t.created_at,t.id limit 1;
 if v_ai is null then return jsonb_build_object('season',p_season,'rows','[]'::jsonb); end if;
 select jsonb_build_object('season',p_season,'team_name',v_name,'rows',coalesce(jsonb_agg(jsonb_build_object(
 'fixture_id',f.id,'home_team',f.home_team,'away_team',f.away_team,'kickoff_at',f.kickoff_at,
 'actual_home',r.home_score,'actual_away',r.away_score,'predicted_home',p.home_score,'predicted_away',p.away_score,
 'points',case when p.fixture_id is null then 0 else public.result_points(p.home_score,p.away_score,r.home_score,r.away_score) *
 case when f.matchweek=17 and f.kickoff_at>=timestamptz '2026-12-26 00:00:00+00' and f.kickoff_at<timestamptz '2026-12-28 00:00:00+00'
 then private.christmas_joker_multiplier(f.id,v_ai,'ai') else 1 end end
 ) order by f.kickoff_at desc,f.id),'[]'::jsonb)) into result
 from public.fixtures f join public.results r on r.fixture_id=f.id
 left join public.ai_predictions p on p.fixture_id=f.id and p.ai_team_id=v_ai and p.published_at<=f.prediction_lock_at and p.published_at<=now() and p.eligible_for_points is true and p.is_retrospective is not true
 where f.league_id=p_league_id and f.season=p_season and f.prediction_lock_at<=now() and r.home_score is not null and r.away_score is not null;
 return result;
end; $$;
revoke all on function private.ai_fixture_prediction_history(uuid,text) from public,anon,authenticated;
grant execute on function private.ai_fixture_prediction_history(uuid,text) to authenticated;
create or replace function public.get_ai_fixture_prediction_history(p_league_id uuid,p_season text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.ai_fixture_prediction_history(p_league_id,p_season);
$$;
revoke all on function public.get_ai_fixture_prediction_history(uuid,text) from public,anon,authenticated;
grant execute on function public.get_ai_fixture_prediction_history(uuid,text) to authenticated;