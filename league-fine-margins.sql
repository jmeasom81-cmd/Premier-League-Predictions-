-- Read-only season analytics. Confirmed fixtures only; never exposes sealed predictions.
create or replace function private.get_league_fine_margins(p_league_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_season text; v_result jsonb;
begin
 if auth.uid() is null or not private.is_active_member(p_league_id,auth.uid()) then
   raise exception 'Active league members only';
 end if;
 select max(f.season) into v_season from public.fixtures f where f.league_id=p_league_id;
 with roster as (
 select entrant_id,entrant_type,manager_name,team_name,badge from public.league_standings_with_ai where league_id=p_league_id
), raw_picks as (
 select p.user_id::text id,p.fixture_id,p.prediction_cycle,p.home_score ph,p.away_score pa,r.home_score ah,r.away_score aa,public.result_points(p.home_score,p.away_score,r.home_score,r.away_score) points from public.predictions p join public.fixtures f on f.id=p.fixture_id join public.results r on r.fixture_id=f.id where f.league_id=p_league_id and f.season=v_season and f.kickoff_at<=now() and f.prediction_lock_at<=now() and r.home_score is not null and r.away_score is not null
 union all select ai_team_id::text,fixture_id,null,predicted_home,predicted_away,actual_home,actual_away,points from private.ai_prediction_outcomes where league_id=p_league_id and season=v_season and actual_home is not null and actual_away is not null
), picks as (
 select p.* from raw_picks p join roster s on s.entrant_id=p.id
), totals as (
 select id,sum(points)::integer total_points,count(*) filter(where points=3)::integer exact_scores,count(*) filter(where points=1)::integer correct_outcomes from picks group by id
), standings as (
 select s.*,coalesce(t.total_points,0) total_points,coalesce(t.exact_scores,0) exact_scores,coalesce(t.correct_outcomes,0) correct_outcomes,
 row_number() over(order by coalesce(t.total_points,0) desc,coalesce(t.exact_scores,0) desc,coalesce(t.correct_outcomes,0) desc,s.team_name,s.entrant_id) as rank
 from roster s left join totals t on t.id=s.entrant_id
), near as (
 select p.*,abs(ph-ah)+abs(pa-aa) error,
 (select max(case when v.h=p.ah and v.a=p.aa then 3 when sign(v.h-v.a)=sign(p.ah-p.aa) then 1 else 0 end) from (values(p.ph,p.pa),(p.ph+1,p.pa),(p.ph-1,p.pa),(p.ph,p.pa+1),(p.ph,p.pa-1)) v(h,a) where v.h>=0 and v.a>=0) best
 from picks p
), agg as (
 select id,count(*) picks,sum(points) audited_points,count(*) filter(where error=1) one_goal_exact,count(*) filter(where best>points) near_misses,count(*) filter(where best=3 and points=1) extra2,count(*) filter(where best=3 and points=0) extra3,count(*) filter(where best=1 and points=0) extra1,sum(best-points) extra,count(*) filter(where best=3 and points<3) extra_exacts,(count(*) filter(where best=1 and points=0)-count(*) filter(where best=3 and points=1)) extra_outcomes,round(avg(error),2) mae from near group by id
), joined as (
 select s.*,coalesce(a.picks,0) picks,a.audited_points,coalesce(a.one_goal_exact,0) one_goal_exact,coalesce(a.near_misses,0) near_misses,coalesce(a.extra1,0) extra1,coalesce(a.extra2,0) extra2,coalesce(a.extra3,0) extra3,coalesce(a.extra,0) extra,coalesce(a.extra_exacts,0) extra_exacts,coalesce(a.extra_outcomes,0) extra_outcomes,a.mae,s.total_points+coalesce(a.extra,0) hypothetical from standings s left join agg a on s.entrant_id=a.id
), ranked as (
 select j.*,row_number() over(order by hypothetical desc,exact_scores+extra_exacts desc,correct_outcomes+extra_outcomes desc,team_name,entrant_id) adjusted_rank,
 1+(select count(*) from joined o where o.entrant_id<>j.entrant_id and (o.total_points,o.exact_scores,o.correct_outcomes)>(j.hypothetical,j.exact_scores+j.extra_exacts,j.correct_outcomes+j.extra_outcomes)) solo_rank
 from joined j
), audit_rows as (
 select a.*,f.kickoff_at from public.prediction_audit_log a join public.fixtures f on f.id=a.fixture_id and f.prediction_cycle=a.prediction_cycle where a.league_id=p_league_id and a.season=v_season and a.new_home_score is not null and a.new_away_score is not null and a.recorded_at<=f.kickoff_at
), initial as (
 select distinct on(user_id,fixture_id,prediction_cycle) user_id,fixture_id,prediction_cycle,new_home_score ih,new_away_score ia from audit_rows order by user_id,fixture_id,prediction_cycle,recorded_at,audit_id
), updates as (
 select user_id,fixture_id,prediction_cycle,count(*) filter(where event_type='update' and audit_reason='player_save' and actor_user_id=user_id and (old_home_score,old_away_score) is distinct from (new_home_score,new_away_score)) edits,count(*) filter(where event_type='update' and audit_reason is distinct from 'player_save' and (old_home_score,old_away_score) is distinct from (new_home_score,new_away_score)) admin_edits
 from audit_rows group by 1,2,3
), comparison as (
 select p.*,i.ih,i.ia,u.edits,case when i.ih=p.ah and i.ia=p.aa then 3 when sign(i.ih-i.ia)=sign(p.ah-p.aa) then 1 else 0 end initial_pts
 from picks p join initial i on i.user_id::text=p.id and i.fixture_id=p.fixture_id and i.prediction_cycle=p.prediction_cycle join updates u on u.user_id=i.user_id and u.fixture_id=i.fixture_id and u.prediction_cycle=i.prediction_cycle where u.edits>0 and u.admin_edits=0
), change_agg as (
 select id,count(*) edited_fixtures,sum(edits) edits,count(*) filter(where points>initial_pts) improved,count(*) filter(where points<initial_pts) worsened,count(*) filter(where points=initial_pts) unchanged,sum(initial_pts) original_points,sum(points) final_points,sum(points-initial_pts) net,sum((points=3)::int-(initial_pts=3)::int) exact_delta,sum((points=1)::int-(initial_pts=1)::int) outcome_delta,count(*) filter(where ph=ih and pa=ia) returned from comparison group by id
), no_changes as (select s.*,s.total_points-coalesce(c.net,0) first_total,s.exact_scores-coalesce(c.exact_delta,0) first_exacts,s.correct_outcomes-coalesce(c.outcome_delta,0) first_outcomes,row_number() over(order by s.total_points-coalesce(c.net,0) desc,s.exact_scores-coalesce(c.exact_delta,0) desc,s.correct_outcomes-coalesce(c.outcome_delta,0) desc,s.team_name,s.entrant_id) first_rank from standings s left join change_agg c on c.id=s.entrant_id)
select jsonb_build_object('season',v_season,'confirmed_matches',(select count(*) from public.fixtures f join public.results r on r.fixture_id=f.id where f.league_id=p_league_id and f.season=v_season and f.kickoff_at<=now() and f.prediction_lock_at<=now() and r.home_score is not null and r.away_score is not null),'nearly',(select jsonb_agg(to_jsonb(r) - 'solo_rank' - 'audited_points' order by extra desc,near_misses desc) from ranked r),'changes',(select jsonb_agg(jsonb_build_object('entrant_id',s.entrant_id,'team_name',s.team_name,'badge',s.badge,'manager',s.manager_name,'edited_fixtures',c.edited_fixtures,'edits',c.edits,'improved',c.improved,'worsened',c.worsened,'unchanged',c.unchanged,'first',c.original_points,'final',c.final_points,'net',c.net,'returned',c.returned,'actual',s.total_points,'rank',s.rank,'no_change_points',s.total_points-c.net,'no_change_rank',s.first_rank,'solo_no_change_rank',1+(select count(*) from standings o where o.entrant_id<>s.entrant_id and (o.total_points,o.exact_scores,o.correct_outcomes)>(s.first_total,s.first_exacts,s.first_outcomes))) order by c.edited_fixtures desc) from no_changes s join change_agg c on c.id=s.entrant_id),'examples',(select jsonb_agg(to_jsonb(x)) from (select s.manager_name,f.home_team,f.away_team,c.ih,c.ia,c.ph,c.pa,c.ah,c.aa,c.initial_pts,c.points,c.edits from comparison c join standings s on s.entrant_id=c.id join public.fixtures f on f.id=c.fixture_id where c.points-c.initial_pts in (3,-3) order by f.kickoff_at desc limit 16)x),'coverage',(select jsonb_build_object('n',count(*),'original_available',count(i.user_id),'edited',count(*) filter(where u.edits>0),'excluded_admin',count(*) filter(where u.edits>0 and u.admin_edits>0)) from picks p left join initial i on i.user_id::text=p.id and i.fixture_id=p.fixture_id and i.prediction_cycle=p.prediction_cycle left join updates u on u.user_id=i.user_id and u.fixture_id=p.fixture_id and u.prediction_cycle=p.prediction_cycle where p.prediction_cycle is not null)) into v_result;
 return v_result;
end;
$$;
revoke all on function private.get_league_fine_margins(uuid) from public,anon,authenticated;
grant execute on function private.get_league_fine_margins(uuid) to authenticated;
create or replace function public.get_league_fine_margins(p_league_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.get_league_fine_margins(p_league_id)
$$;
revoke all on function public.get_league_fine_margins(uuid) from public,anon;
grant execute on function public.get_league_fine_margins(uuid) to authenticated;

