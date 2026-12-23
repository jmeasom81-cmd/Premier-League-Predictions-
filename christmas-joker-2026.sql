-- Christmas Joker: 26–27 December 2026 only.
CREATE TABLE private.christmas_jokers (
 league_id uuid NOT NULL REFERENCES public.leagues(id),
 entrant_kind text NOT NULL CHECK (entrant_kind IN ('human','ai')),
 entrant_id uuid NOT NULL,
 fixture_id uuid NOT NULL REFERENCES public.fixtures(id),
 prediction_cycle integer NOT NULL,
 selected_at timestamptz NOT NULL,
 lock_at timestamptz NOT NULL,
 PRIMARY KEY (league_id,entrant_kind,entrant_id),
 CHECK (selected_at < lock_at)
);
ALTER TABLE private.christmas_jokers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.christmas_jokers FROM PUBLIC, anon, authenticated;
CREATE FUNCTION private.christmas_joker_eligible(f public.fixtures)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT (f).season='2026/27' AND (f).matchweek=17
   AND (f).kickoff_at >= timestamptz '2026-12-26 00:00:00+00'
   AND (f).kickoff_at < timestamptz '2026-12-28 00:00:00+00'
$$;
CREATE FUNCTION private.select_christmas_joker(p_fixture_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid:=auth.uid(); f public.fixtures%ROWTYPE; t timestamptz; selected uuid;
BEGIN
 SELECT * INTO f FROM public.fixtures WHERE id=p_fixture_id;
 IF u IS NULL OR f.id IS NULL OR NOT private.is_competitor(f.league_id,u) THEN RAISE EXCEPTION 'Active contestants only'; END IF;
 t:=clock_timestamp();
 IF NOT private.christmas_joker_eligible(f) OR f.status<>'scheduled' OR t>=f.prediction_lock_at OR t<f.prediction_open_at THEN RAISE EXCEPTION 'This fixture is not open for the Christmas Joker'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.predictions p WHERE p.fixture_id=f.id AND p.user_id=u AND p.prediction_cycle=f.prediction_cycle AND p.home_score IS NOT NULL AND p.away_score IS NOT NULL) THEN RAISE EXCEPTION 'Save your prediction first'; END IF;
 INSERT INTO private.christmas_jokers AS j(league_id,entrant_kind,entrant_id,fixture_id,prediction_cycle,selected_at,lock_at)
 VALUES(f.league_id,'human',u,f.id,f.prediction_cycle,t,f.prediction_lock_at)
 ON CONFLICT(league_id,entrant_kind,entrant_id) DO UPDATE SET fixture_id=excluded.fixture_id,prediction_cycle=excluded.prediction_cycle,selected_at=excluded.selected_at,lock_at=excluded.lock_at
 WHERE clock_timestamp()<j.lock_at AND clock_timestamp()<excluded.lock_at AND EXISTS (SELECT 1 FROM public.fixtures old_f WHERE old_f.id=j.fixture_id AND clock_timestamp()<old_f.prediction_lock_at)
 RETURNING fixture_id INTO selected;
 IF selected IS NULL THEN RAISE EXCEPTION 'Your Christmas Joker is already locked'; END IF;
 RETURN selected;
END $$;
REVOKE ALL ON FUNCTION private.select_christmas_joker(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.select_christmas_joker(uuid) TO authenticated;
CREATE FUNCTION public.select_christmas_joker(p_fixture_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.select_christmas_joker(p_fixture_id) $$;
REVOKE ALL ON FUNCTION public.select_christmas_joker(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.select_christmas_joker(uuid) TO authenticated;
CREATE FUNCTION private.get_christmas_joker(p_league_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid:=auth.uid(); j private.christmas_jokers%ROWTYPE;
BEGIN
 IF u IS NULL OR NOT private.is_competitor(p_league_id,u) THEN RAISE EXCEPTION 'Active contestants only'; END IF;
 SELECT * INTO j FROM private.christmas_jokers WHERE league_id=p_league_id AND entrant_kind='human' AND entrant_id=u;
 RETURN jsonb_build_object('selected_fixture_id',j.fixture_id,'locked',coalesce(now()>=j.lock_at,false),
 'selected_fixture_name',(SELECT f.home_team||' v '||f.away_team FROM public.fixtures f WHERE f.id=j.fixture_id),
 'statuses',coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',m.user_id,'selected',s.fixture_id IS NOT NULL,'revealed_fixture_id',CASE WHEN now()>=s.lock_at THEN s.fixture_id ELSE NULL END))
 FROM public.league_members m LEFT JOIN private.christmas_jokers s ON s.league_id=m.league_id AND s.entrant_kind='human' AND s.entrant_id=m.user_id
 WHERE m.league_id=p_league_id AND m.status='active' AND m.role<>'visitor'),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION private.get_christmas_joker(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.get_christmas_joker(uuid) TO authenticated;
CREATE FUNCTION public.get_christmas_joker(p_league_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT private.get_christmas_joker(p_league_id) $$;
REVOKE ALL ON FUNCTION public.get_christmas_joker(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_christmas_joker(uuid) TO authenticated;
-- This lookup reveals a selection only to its owner or once the match locks.
CREATE FUNCTION private.christmas_joker_multiplier(p_fixture_id uuid,p_entrant_id uuid,p_kind text)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT CASE WHEN EXISTS (
 SELECT 1 FROM private.christmas_jokers j JOIN public.fixtures f ON f.id=j.fixture_id
 WHERE j.fixture_id=p_fixture_id AND j.entrant_id=p_entrant_id AND j.entrant_kind=p_kind
 AND j.prediction_cycle=f.prediction_cycle AND private.christmas_joker_eligible(f)
 AND j.selected_at < least(j.lock_at,f.prediction_lock_at)
 AND (auth.uid() IS NULL OR (private.is_active_member(j.league_id,auth.uid()) AND (now()>=j.lock_at OR (j.entrant_kind='human' AND j.entrant_id=auth.uid()))))
 ) THEN 2 ELSE 1 END
$$;
REVOKE ALL ON FUNCTION private.christmas_joker_multiplier(uuid,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.christmas_joker_multiplier(uuid,uuid,text) TO authenticated,service_role;
-- AI gets one deterministic, pre-deadline choice: its first eligible published pick.
CREATE FUNCTION private.auto_christmas_ai_joker()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE f public.fixtures%ROWTYPE; t timestamptz:=clock_timestamp();
BEGIN
 SELECT * INTO f FROM public.fixtures WHERE id=NEW.fixture_id;
 IF private.christmas_joker_eligible(f) AND f.status='scheduled' AND t<f.prediction_lock_at
 AND NEW.published_at<=t AND NEW.eligible_for_points IS TRUE AND NEW.is_retrospective IS NOT TRUE
 AND EXISTS (SELECT 1 FROM public.ai_teams a WHERE a.id=NEW.ai_team_id AND a.league_id=f.league_id AND a.active)
 THEN INSERT INTO private.christmas_jokers(league_id,entrant_kind,entrant_id,fixture_id,prediction_cycle,selected_at,lock_at)
 VALUES(f.league_id,'ai',NEW.ai_team_id,f.id,f.prediction_cycle,t,f.prediction_lock_at) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.auto_christmas_ai_joker() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER christmas_joker_ai_pick AFTER INSERT OR UPDATE ON public.ai_predictions
 FOR EACH ROW EXECUTE FUNCTION private.auto_christmas_ai_joker();
CREATE OR REPLACE VIEW private.sealed_prediction_outcomes AS  WITH official AS (
         SELECT s.league_id,
            s.season,
            s.matchweek,
            s.fixture_id,
            s.home_team,
            s.away_team,
            s.kickoff_at,
            s.prediction_cycle,
            s.user_id,
            s.display_name,
            s.team_name,
            s.has_prediction,
            s.home_score AS predicted_home,
            s.away_score AS predicted_away,
            r.home_score AS actual_home,
            r.away_score AS actual_away,
                CASE
                    WHEN s.has_prediction THEN (result_points(s.home_score, s.away_score, r.home_score, r.away_score) * private.christmas_joker_multiplier(s.fixture_id,s.user_id,'human'))
                    ELSE 0
                END AS points,
            (s.has_prediction AND (s.home_score = r.home_score) AND (s.away_score = r.away_score)) AS is_exact,
            (s.has_prediction AND (sign(((s.home_score - s.away_score))::double precision) = sign(((r.home_score - r.away_score))::double precision))) AS is_correct_outcome,
                CASE
                    WHEN s.has_prediction THEN sign(((s.home_score - s.away_score))::double precision)
                    ELSE NULL::double precision
                END AS predicted_outcome,
            sign(((r.home_score - r.away_score))::double precision) AS actual_outcome
           FROM (((prediction_lock_snapshots s
             JOIN prediction_lock_batches b ON ((b.batch_id = s.batch_id)))
             LEFT JOIN private.prediction_lock_batch_supersessions x ON ((x.batch_id = b.batch_id)))
             JOIN results r ON ((r.fixture_id = s.fixture_id)))
          WHERE ((x.batch_id IS NULL) AND (NOT (EXISTS ( SELECT 1
                   FROM private.prediction_deadline_overrides o
                  WHERE ((o.fixture_id = s.fixture_id) AND (o.user_id = s.user_id) AND (o.used_at IS NOT NULL))))))
        ), late_approved AS (
         SELECT o.league_id,
            f.season,
            f.matchweek,
            f.id AS fixture_id,
            f.home_team,
            f.away_team,
            f.kickoff_at,
            f.prediction_cycle,
            o.user_id,
            prf.display_name,
            prf.team_name,
            true AS has_prediction,
            p.home_score AS predicted_home,
            p.away_score AS predicted_away,
            r.home_score AS actual_home,
            r.away_score AS actual_away,
            (result_points(p.home_score, p.away_score, r.home_score, r.away_score) * private.christmas_joker_multiplier(f.id,o.user_id,'human')) AS points,
            ((p.home_score = r.home_score) AND (p.away_score = r.away_score)) AS is_exact,
            (sign(((p.home_score - p.away_score))::double precision) = sign(((r.home_score - r.away_score))::double precision)) AS is_correct_outcome,
            sign(((p.home_score - p.away_score))::double precision) AS predicted_outcome,
            sign(((r.home_score - r.away_score))::double precision) AS actual_outcome
           FROM ((((private.prediction_deadline_overrides o
             JOIN fixtures f ON ((f.id = o.fixture_id)))
             JOIN predictions p ON (((p.fixture_id = o.fixture_id) AND (p.user_id = o.user_id))))
             JOIN profiles prf ON ((prf.user_id = o.user_id)))
             JOIN results r ON ((r.fixture_id = o.fixture_id)))
          WHERE (o.used_at IS NOT NULL)
        )
 SELECT official.league_id,
    official.season,
    official.matchweek,
    official.fixture_id,
    official.home_team,
    official.away_team,
    official.kickoff_at,
    official.prediction_cycle,
    official.user_id,
    official.display_name,
    official.team_name,
    official.has_prediction,
    official.predicted_home,
    official.predicted_away,
    official.actual_home,
    official.actual_away,
    official.points,
    official.is_exact,
    official.is_correct_outcome,
    official.predicted_outcome,
    official.actual_outcome
   FROM official
UNION ALL
 SELECT late_approved.league_id,
    late_approved.season,
    late_approved.matchweek,
    late_approved.fixture_id,
    late_approved.home_team,
    late_approved.away_team,
    late_approved.kickoff_at,
    late_approved.prediction_cycle,
    late_approved.user_id,
    late_approved.display_name,
    late_approved.team_name,
    late_approved.has_prediction,
    late_approved.predicted_home,
    late_approved.predicted_away,
    late_approved.actual_home,
    late_approved.actual_away,
    late_approved.points,
    late_approved.is_exact,
    late_approved.is_correct_outcome,
    late_approved.predicted_outcome,
    late_approved.actual_outcome
   FROM late_approved;

CREATE OR REPLACE VIEW private.ai_prediction_outcomes AS  SELECT t.league_id,
    f.season,
    f.matchweek,
    f.id AS fixture_id,
    f.home_team,
    f.away_team,
    f.kickoff_at,
    t.id AS ai_team_id,
    t.team_name,
    t.manager_name,
    a.home_score AS predicted_home,
    a.away_score AS predicted_away,
    r.home_score AS actual_home,
    r.away_score AS actual_away,
    (result_points(a.home_score, a.away_score, r.home_score, r.away_score) * private.christmas_joker_multiplier(f.id,t.id,'ai')) AS points,
    ((a.home_score = r.home_score) AND (a.away_score = r.away_score)) AS is_exact,
    (sign(((a.home_score - a.away_score))::double precision) = sign(((r.home_score - r.away_score))::double precision)) AS is_correct_outcome
   FROM (((ai_predictions a
     JOIN ai_teams t ON ((t.id = a.ai_team_id)))
     JOIN fixtures f ON (((f.id = a.fixture_id) AND (f.league_id = t.league_id))))
     JOIN results r ON ((r.fixture_id = f.id)))
  WHERE ((t.active = true) AND (now() >= f.prediction_lock_at) AND (a.published_at <= f.prediction_lock_at));

CREATE OR REPLACE VIEW public.league_standings AS  SELECT m.league_id,
    m.user_id,
    p.display_name,
    p.team_name,
    p.badge,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (pr.fixture_id IS NOT NULL)) THEN (result_points(pr.home_score, pr.away_score, r.home_score, r.away_score) * private.christmas_joker_multiplier(f.id,m.user_id,'human'))
            ELSE 0
        END), (0)::bigint))::integer AS total_points,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (pr.home_score = r.home_score) AND (pr.away_score = r.away_score)) THEN 1
            ELSE 0
        END), (0)::bigint))::integer AS exact_scores,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (pr.fixture_id IS NOT NULL) AND (NOT ((pr.home_score = r.home_score) AND (pr.away_score = r.away_score))) AND (sign(((pr.home_score - pr.away_score))::double precision) = sign(((r.home_score - r.away_score))::double precision))) THEN 1
            ELSE 0
        END), (0)::bigint))::integer AS correct_outcomes,
    (count(DISTINCT r.fixture_id))::integer AS completed_matches
   FROM ((((league_members m
     JOIN profiles p ON ((p.user_id = m.user_id)))
     LEFT JOIN fixtures f ON ((f.league_id = m.league_id)))
     LEFT JOIN results r ON ((r.fixture_id = f.id)))
     LEFT JOIN predictions pr ON (((pr.fixture_id = f.id) AND (pr.user_id = m.user_id))))
  WHERE ((m.status = 'active'::text) AND (m.role <> 'visitor'::text) AND private.is_active_member(m.league_id, auth.uid()))
  GROUP BY m.league_id, m.user_id, p.display_name, p.team_name, p.badge;

CREATE OR REPLACE VIEW public.league_standings_with_ai AS  SELECT s.league_id,
    'human'::text AS entrant_type,
    (s.user_id)::text AS entrant_id,
    s.display_name AS manager_name,
    s.team_name,
    s.badge,
    s.total_points,
    s.exact_scores,
    s.correct_outcomes,
    s.completed_matches
   FROM league_standings s
UNION ALL
 SELECT a.league_id,
    'ai'::text AS entrant_type,
    (a.id)::text AS entrant_id,
    a.manager_name,
    a.team_name,
    a.badge,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (p.fixture_id IS NOT NULL) AND (p.published_at <= f.prediction_lock_at)) THEN (result_points(p.home_score, p.away_score, r.home_score, r.away_score) * private.christmas_joker_multiplier(f.id,a.id,'ai'))
            ELSE 0
        END), (0)::bigint))::integer AS total_points,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (p.published_at <= f.prediction_lock_at) AND (p.home_score = r.home_score) AND (p.away_score = r.away_score)) THEN 1
            ELSE 0
        END), (0)::bigint))::integer AS exact_scores,
    (COALESCE(sum(
        CASE
            WHEN ((r.fixture_id IS NOT NULL) AND (p.fixture_id IS NOT NULL) AND (p.published_at <= f.prediction_lock_at) AND (NOT ((p.home_score = r.home_score) AND (p.away_score = r.away_score))) AND (sign(((p.home_score - p.away_score))::double precision) = sign(((r.home_score - r.away_score))::double precision))) THEN 1
            ELSE 0
        END), (0)::bigint))::integer AS correct_outcomes,
    (count(DISTINCT r.fixture_id))::integer AS completed_matches
   FROM (((ai_teams a
     LEFT JOIN fixtures f ON ((f.league_id = a.league_id)))
     LEFT JOIN results r ON ((r.fixture_id = f.id)))
     LEFT JOIN ai_predictions p ON (((p.fixture_id = f.id) AND (p.ai_team_id = a.id))))
  WHERE ((a.active = true) AND private.is_active_member(a.league_id, auth.uid()))
  GROUP BY a.league_id, a.id, a.manager_name, a.team_name, a.badge;

CREATE OR REPLACE FUNCTION public.get_league_history(p_league_id uuid, p_limit integer DEFAULT 60)
 RETURNS TABLE(fixture_id uuid, matchweek integer, home_team text, away_team text, kickoff_at timestamp with time zone, prediction_lock_at timestamp with time zone, fixture_status text, result_home_score integer, result_away_score integer, highlight_url text, highlight_title text, predictions jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.is_active_member(p_league_id,auth.uid()) then
    raise exception 'Not an active league member';
  end if;
  return query
  select
    f.id,f.matchweek,f.home_team,f.away_team,f.kickoff_at,f.prediction_lock_at,f.status,
    r.home_score,r.away_score,f.highlight_url,f.highlight_title,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',m.user_id,'display_name',p.display_name,'team_name',p.team_name,'badge',p.badge,
        'home_score',pr.home_score,'away_score',pr.away_score,
        'points',case when r.fixture_id is not null and pr.fixture_id is not null then (public.result_points(pr.home_score,pr.away_score,r.home_score,r.away_score) * private.christmas_joker_multiplier(f.id,m.user_id,'human')) else null end, 'christmas_joker',private.christmas_joker_multiplier(f.id,m.user_id,'human')=2
      ) order by p.team_name,p.display_name)
      from public.league_members m
      join public.profiles p on p.user_id=m.user_id
      left join public.predictions pr on pr.fixture_id=f.id and pr.user_id=m.user_id
      where m.league_id=p_league_id and m.status='active' and m.role <> 'visitor'
    ),'[]'::jsonb)
  from public.fixtures f
  left join public.results r on r.fixture_id=f.id
  where f.league_id=p_league_id
    and f.prediction_lock_at <= now()
    and not exists(
      select 1 from private.prediction_deadline_overrides o
      where o.fixture_id=f.id and o.user_id=auth.uid() and o.used_at is null
        and now() < least(o.valid_until,f.kickoff_at)
    )
  order by f.kickoff_at desc
  limit greatest(1,least(coalesce(p_limit,60),200));
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_completed_match_detail(p_league_id uuid, p_fixture_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_uid uuid:=auth.uid();
  v_out jsonb;
begin
  if v_uid is null or not private.is_active_member(p_league_id,v_uid) then
    raise exception 'Not an active league member';
  end if;

  select jsonb_build_object(
    'fixture_id',f.id,
    'matchweek',f.matchweek,
    'home_team',f.home_team,
    'away_team',f.away_team,
    'kickoff_at',f.kickoff_at,
    'home_score',r.home_score,
    'away_score',r.away_score,
    'predictions',coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'user_id',m.user_id,
          'display_name',p.display_name,
          'team_name',p.team_name,
          'badge',p.badge,
          'home_score',pr.home_score,
          'away_score',pr.away_score,
          'points',case
            when pr.fixture_id is not null
            then (public.result_points(pr.home_score,pr.away_score,r.home_score,r.away_score) * private.christmas_joker_multiplier(f.id,m.user_id,'human'))
            else null
          end, 'christmas_joker',private.christmas_joker_multiplier(f.id,m.user_id,'human')=2
        )
        order by
          case
            when pr.fixture_id is not null then (public.result_points(pr.home_score,pr.away_score,r.home_score,r.away_score) * private.christmas_joker_multiplier(f.id,m.user_id,'human'))
            else -1
          end desc,
          p.team_name,
          p.display_name
      )
      from public.league_members m
      join public.profiles p on p.user_id=m.user_id
      left join public.predictions pr
        on pr.fixture_id=f.id and pr.user_id=m.user_id
      where m.league_id=p_league_id
        and m.status='active'
        and m.role <> 'visitor'
    ),'[]'::jsonb)
  )
  into v_out
  from public.fixtures f
  join public.results r on r.fixture_id=f.id
  where f.id=p_fixture_id
    and f.league_id=p_league_id
  limit 1;

  if v_out is null then
    raise exception 'Completed match not found';
  end if;

  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_active_match_centre_history(p_league_id uuid)
 RETURNS TABLE(fixture_id uuid, matchweek integer, home_team text, away_team text, kickoff_at timestamp with time zone, prediction_lock_at timestamp with time zone, fixture_status text, result_home_score integer, result_away_score integer, predictions jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
begin
  if auth.uid() is null or not private.is_active_member(p_league_id, auth.uid()) then
    raise exception 'Not an active league member';
  end if;

  return query
  select
    f.id,
    f.matchweek,
    f.home_team,
    f.away_team,
    f.kickoff_at,
    f.prediction_lock_at,
    f.status,
    r.home_score,
    r.away_score,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',m.user_id,
        'display_name',p.display_name,
        'team_name',p.team_name,
        'badge',p.badge,
        'home_score',pr.home_score,
        'away_score',pr.away_score,
        'points',case
          when r.fixture_id is not null and pr.fixture_id is not null
          then (public.result_points(pr.home_score,pr.away_score,r.home_score,r.away_score) * private.christmas_joker_multiplier(f.id,m.user_id,'human'))
          else null
        end, 'christmas_joker',private.christmas_joker_multiplier(f.id,m.user_id,'human')=2
      ) order by p.team_name,p.display_name)
      from public.league_members m
      join public.profiles p on p.user_id=m.user_id
      left join public.predictions pr on pr.fixture_id=f.id and pr.user_id=m.user_id
      where m.league_id=p_league_id
        and m.status='active'
        and m.role <> 'visitor'
    ),'[]'::jsonb)
  from public.fixtures f
  left join public.results r on r.fixture_id=f.id
  where f.league_id=p_league_id
    and f.prediction_lock_at <= now()
    and f.kickoff_at >= now() - interval '6 hours'
    and f.kickoff_at <= now() + interval '4 hours'
    and not exists(
      select 1 from private.prediction_deadline_overrides o
      where o.fixture_id=f.id and o.user_id=auth.uid() and o.used_at is null
        and now() < least(o.valid_until,f.kickoff_at)
    )
  order by f.kickoff_at asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_fixture_match_centre(p_fixture_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_fixture public.fixtures%rowtype;
  v_result public.results%rowtype;
  v_predictions jsonb;
  v_ai jsonb;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  select * into v_fixture from public.fixtures where id=p_fixture_id;
  if v_fixture.id is null then raise exception 'Fixture not found'; end if;
  if not private.is_active_member(v_fixture.league_id,v_uid) then raise exception 'Not an active league member'; end if;
  if now() < v_fixture.prediction_lock_at then raise exception 'Predictions are still private'; end if;
  if exists (
    select 1 from private.prediction_deadline_overrides o
    where o.fixture_id=v_fixture.id and o.user_id=v_uid and o.used_at is null
      and now() < least(o.valid_until,v_fixture.kickoff_at)
  ) then raise exception 'Predictions are still private while your deadline extension is active'; end if;

  select * into v_result from public.results where fixture_id=v_fixture.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id',lm.user_id,'display_name',p.display_name,'team_name',p.team_name,'badge',p.badge,
    'has_prediction',pr.fixture_id is not null,'home_score',pr.home_score,'away_score',pr.away_score,
    'points',case when v_result.fixture_id is not null and pr.fixture_id is not null then (public.result_points(pr.home_score,pr.away_score,v_result.home_score,v_result.away_score) * private.christmas_joker_multiplier(v_fixture.id,lm.user_id,'human')) else null end, 'christmas_joker',private.christmas_joker_multiplier(v_fixture.id,lm.user_id,'human')=2,
    'goal_distance',case when v_result.fixture_id is not null and pr.fixture_id is not null then abs(pr.home_score-v_result.home_score)+abs(pr.away_score-v_result.away_score) else null end
  ) order by p.team_name,p.display_name),'[]'::jsonb)
  into v_predictions
  from public.league_members lm
  join public.profiles p on p.user_id=lm.user_id
  left join public.predictions pr on pr.fixture_id=v_fixture.id and pr.user_id=lm.user_id
  where lm.league_id=v_fixture.league_id and lm.status='active' and lm.role <> 'visitor';

  select jsonb_build_object(
    'team_name',at.team_name,'manager_name',at.manager_name,'badge',at.badge,
    'has_prediction',ap.fixture_id is not null,'home_score',ap.home_score,'away_score',ap.away_score,
    'reasoning',ap.reasoning,'confidence',ap.confidence,
    'retrospective',coalesce(ap.is_retrospective,false),
    'eligible_for_points',coalesce(ap.eligible_for_points,true),
    'points',case when v_result.fixture_id is not null and ap.fixture_id is not null and ap.eligible_for_points then (public.result_points(ap.home_score,ap.away_score,v_result.home_score,v_result.away_score) * private.christmas_joker_multiplier(v_fixture.id,at.id,'ai')) else null end, 'christmas_joker',private.christmas_joker_multiplier(v_fixture.id,at.id,'ai')=2,
    'goal_distance',case when v_result.fixture_id is not null and ap.fixture_id is not null then abs(ap.home_score-v_result.home_score)+abs(ap.away_score-v_result.away_score) else null end
  )
  into v_ai
  from public.ai_teams at
  left join public.ai_predictions ap on ap.ai_team_id=at.id and ap.fixture_id=v_fixture.id
  where at.league_id=v_fixture.league_id and at.active=true
  order by at.created_at limit 1;

  return jsonb_build_object(
    'fixture',jsonb_build_object('fixture_id',v_fixture.id,'league_id',v_fixture.league_id,'season',v_fixture.season,'matchweek',v_fixture.matchweek,'home_team',v_fixture.home_team,'away_team',v_fixture.away_team,'kickoff_at',v_fixture.kickoff_at,'prediction_lock_at',v_fixture.prediction_lock_at,'status',v_fixture.status,'highlight_url',v_fixture.highlight_url,'highlight_title',v_fixture.highlight_title),
    'result',case when v_result.fixture_id is null then null else jsonb_build_object('home_score',v_result.home_score,'away_score',v_result.away_score,'source',v_result.source,'updated_at',v_result.updated_at) end,
    'predictions',v_predictions,'ai',v_ai,'revealed_at',now()
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_team_player_stats(p_league_id uuid, p_season text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
 v_uid uuid:=auth.uid();
 v_season text;
 v_result jsonb;
BEGIN
 IF v_uid IS NULL OR NOT private.is_active_member(p_league_id,v_uid) THEN
  RAISE EXCEPTION 'Only active league members can view team statistics';
 END IF;
 SELECT coalesce(p_season,MAX(f.season)) INTO v_season
 FROM public.fixtures f WHERE f.league_id=p_league_id;
 IF v_season IS NULL THEN
  RETURN jsonb_build_object('season',null,'teams','[]'::jsonb,'players',0);
 END IF;

 WITH
 f AS (
  SELECT f.id, f.home_team, f.away_team, f.kickoff_at, f.matchweek, f.prediction_cycle
  FROM public.fixtures f
  WHERE f.league_id=p_league_id AND f.season=v_season
 ),
 team_fixture AS (
  SELECT f.id AS fixture_id, f.home_team, f.away_team, f.kickoff_at,
   f.matchweek, f.prediction_cycle, v.club, v.is_home
  FROM f CROSS JOIN LATERAL (VALUES
   (CASE WHEN f.home_team='Nott''m Forest' THEN 'Nottingham Forest' ELSE f.home_team END, true),
   (CASE WHEN f.away_team='Nott''m Forest' THEN 'Nottingham Forest' ELSE f.away_team END, false)
  ) v(club,is_home)
 ),
 scored AS (
  SELECT tf.*,r.home_score AS actual_home,r.away_score AS actual_away,
   CASE WHEN tf.is_home THEN r.home_score ELSE r.away_score END AS actual_for,
   CASE WHEN tf.is_home THEN r.away_score ELSE r.home_score END AS actual_against
  FROM team_fixture tf JOIN public.results r ON r.fixture_id=tf.fixture_id
  WHERE r.home_score IS NOT NULL AND r.away_score IS NOT NULL
 ),
 entrants AS (
  SELECT lm.user_id,
   coalesce(nullif(p.display_name,''),'Player') AS display_name,
   coalesce(nullif(p.team_name,''),nullif(p.display_name,''),'Player') AS team_name,
   coalesce(nullif(p.badge,''),'⚽') AS badge
  FROM public.league_members lm
  JOIN public.profiles p ON p.user_id=lm.user_id
  WHERE lm.league_id=p_league_id AND lm.status='active' AND lm.role<>'visitor'
 ),
 picks AS (
  SELECT sf.club,sf.fixture_id,sf.matchweek,sf.kickoff_at,sf.is_home,
   sf.home_team,sf.away_team,sf.actual_home,sf.actual_away,
   sf.actual_for,sf.actual_against,entrants.user_id,entrants.display_name,
   entrants.team_name,entrants.badge,
   (pr.fixture_id IS NOT NULL) AS has_pick,
   pr.home_score AS predicted_home,pr.away_score AS predicted_away,
   CASE WHEN sf.is_home THEN pr.home_score ELSE pr.away_score END AS predicted_for,
   CASE WHEN sf.is_home THEN pr.away_score ELSE pr.home_score END AS predicted_against,
   CASE WHEN pr.fixture_id IS NOT NULL
    THEN (public.result_points(pr.home_score,pr.away_score,sf.actual_home,sf.actual_away) * private.christmas_joker_multiplier(sf.fixture_id,entrants.user_id,'human'))
    ELSE 0 END AS points
  FROM scored sf CROSS JOIN entrants
  LEFT JOIN public.predictions pr ON pr.fixture_id=sf.fixture_id
    AND pr.user_id=entrants.user_id AND pr.prediction_cycle=sf.prediction_cycle
 ),
 player_agg AS (
  SELECT p.club,p.user_id,MAX(p.display_name) AS display_name,
   MAX(p.team_name) AS team_name,MAX(p.badge) AS badge,
   count(*)::int AS fixtures_scored,
   count(*) FILTER (WHERE has_pick)::int AS picks,
   count(*) FILTER (WHERE NOT has_pick)::int AS missed,
   coalesce(sum(points),0)::int AS points,
   count(*) FILTER (WHERE has_pick AND points IN (3,6))::int AS exacts,
   count(*) FILTER (WHERE has_pick AND points IN (1,2))::int AS outcomes,
   count(*) FILTER (WHERE has_pick AND points>0)::int AS scoring,
   count(*) FILTER (WHERE has_pick AND points=0)::int AS blanks,
   count(*) FILTER (WHERE has_pick AND predicted_for>predicted_against)::int AS backed_wins,
   count(*) FILTER (WHERE has_pick AND predicted_for<predicted_against)::int AS predicted_losses,
   count(*) FILTER (WHERE has_pick AND predicted_for=predicted_against)::int AS predicted_draws,
   count(*) FILTER (WHERE has_pick AND predicted_for>predicted_against AND actual_for>actual_against)::int AS backed_correct_wins,
   coalesce(sum(points) FILTER (WHERE is_home),0)::int AS home_points,
   coalesce(sum(points) FILTER (WHERE NOT is_home),0)::int AS away_points,
   coalesce(round(avg(points) FILTER (WHERE has_pick)::numeric,2),0) AS avg_points,
   coalesce(round(100.0 * count(*) FILTER (WHERE has_pick AND points>0)/
        nullif(count(*) FILTER (WHERE has_pick),0),1),0) AS scoring_pct,
   coalesce(round(avg(predicted_for) FILTER (WHERE has_pick)::numeric,1),0) AS avg_goals_for,
   coalesce(round(avg(predicted_against) FILTER (WHERE has_pick)::numeric,1),0) AS avg_goals_against
  FROM picks p GROUP BY p.club,p.user_id
 ),
 club_fixtures AS (
  SELECT tf.club,count(*)::int AS season_matches,
   count(r.fixture_id)::int AS scored_matches,
   count(r.fixture_id) FILTER (WHERE tf.is_home)::int AS home_scored,
   count(r.fixture_id) FILTER (WHERE NOT tf.is_home)::int AS away_scored,
   count(r.fixture_id) FILTER (WHERE
     CASE WHEN tf.is_home THEN r.home_score>r.away_score ELSE r.away_score>r.home_score END
   )::int AS wins,
   count(r.fixture_id) FILTER (WHERE r.home_score=r.away_score)::int AS draws,
   count(r.fixture_id) FILTER (WHERE
     CASE WHEN tf.is_home THEN r.home_score<r.away_score ELSE r.away_score<r.home_score END
   )::int AS losses
  FROM team_fixture tf LEFT JOIN public.results r ON r.fixture_id=tf.fixture_id
  GROUP BY tf.club
 ),
 club_picks AS (
  SELECT p.club,
   count(*) FILTER (WHERE p.has_pick)::int AS league_picks,
   count(*) FILTER (WHERE NOT p.has_pick)::int AS league_missed,
   coalesce(sum(p.points),0)::int AS league_points,
   count(*) FILTER (WHERE p.has_pick AND p.points IN (3,6))::int AS league_exacts,
   count(*) FILTER (WHERE p.has_pick AND p.points>0)::int AS league_scoring
  FROM picks p GROUP BY p.club
 ),
 match_picks AS (
  SELECT p.club,p.fixture_id,p.kickoff_at,p.matchweek,
    max(p.home_team) AS home_team,max(p.away_team) AS away_team,
    max(p.actual_home) AS actual_home,max(p.actual_away) AS actual_away,
    count(*) FILTER (WHERE p.has_pick)::int AS picks,
    count(*) FILTER (WHERE p.has_pick AND p.points>0)::int AS scoring,
    count(*) FILTER (WHERE p.has_pick AND p.points IN (3,6))::int AS exacts,
    coalesce(sum(p.points),0)::int AS points
  FROM picks p
  GROUP BY p.club,p.fixture_id,p.kickoff_at,p.matchweek
 ),
 recent AS (
  SELECT m.*,row_number() OVER (PARTITION BY m.club ORDER BY m.kickoff_at DESC,m.fixture_id) AS recent_rank
  FROM match_picks m
 )
 SELECT jsonb_build_object(
  'season',v_season,
  'player_count',(SELECT count(*)::int FROM entrants),
  'completed_fixtures',(SELECT count(*)::int FROM f JOIN public.results r ON r.fixture_id=f.id),
  'scoring_rule','3 exact; 1 outcome; 0 otherwise; Christmas Joker doubles points',
  'teams',coalesce(jsonb_agg(jsonb_build_object(
    'club',c.club,
    'season_matches',c.season_matches,
    'scored_matches',c.scored_matches,
    'home_scored',c.home_scored,
    'away_scored',c.away_scored,
    'wins',c.wins,'draws',c.draws,'losses',c.losses,
    'league_picks',coalesce(cp.league_picks,0),
    'league_missed',coalesce(cp.league_missed,0),
    'league_points',coalesce(cp.league_points,0),
    'league_exacts',coalesce(cp.league_exacts,0),
    'league_scoring',coalesce(cp.league_scoring,0),
    'players',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
       'user_id',a.user_id,'display_name',a.display_name,'team_name',a.team_name,'badge',a.badge,
       'fixtures_scored',a.fixtures_scored,'picks',a.picks,'missed',a.missed,
       'points',a.points,'exacts',a.exacts,'outcomes',a.outcomes,
       'scoring',a.scoring,'blanks',a.blanks,
       'backed_wins',a.backed_wins,'predicted_losses',a.predicted_losses,
       'predicted_draws',a.predicted_draws,'backed_correct_wins',a.backed_correct_wins,
       'home_points',a.home_points,'away_points',a.away_points,
       'avg_points',a.avg_points,'scoring_pct',a.scoring_pct,
       'avg_goals_for',a.avg_goals_for,'avg_goals_against',a.avg_goals_against
      ) ORDER BY a.points DESC,a.exacts DESC,a.picks DESC,a.display_name)
      FROM player_agg a WHERE a.club=c.club
    ),'[]'::jsonb),
    'recent_matches',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
       'fixture_id',m.fixture_id,'matchweek',m.matchweek,
       'home_team',m.home_team,'away_team',m.away_team,
       'actual_home',m.actual_home,'actual_away',m.actual_away,
       'kickoff_at',m.kickoff_at,'picks',m.picks,
       'points',m.points,'exacts',m.exacts,'scoring',m.scoring
      ) ORDER BY m.kickoff_at DESC)
      FROM recent m WHERE m.club=c.club AND m.recent_rank<=5
    ),'[]'::jsonb)
   ) ORDER BY c.club),'[]'::jsonb)
 ) INTO v_result
 FROM club_fixtures c LEFT JOIN club_picks cp ON cp.club=c.club;
 RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_nil_nil_stats(p_league_id uuid, p_season text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
 v_uid uuid:=auth.uid();
 v_season text;
 v_result jsonb;
BEGIN
 IF v_uid IS NULL OR NOT private.is_active_member(p_league_id,v_uid) THEN
  RAISE EXCEPTION 'Only active league members can access 0-0 statistics';
 END IF;
 SELECT coalesce(p_season,MAX(f.season)) INTO v_season
 FROM public.fixtures f WHERE f.league_id=p_league_id;
 IF v_season IS NULL THEN
  RETURN jsonb_build_object('season',null,'players','[]'::jsonb,'clubs','[]'::jsonb);
 END IF;

 WITH members AS (
   SELECT m.user_id,
    coalesce(nullif(p.display_name,''),'Player') AS display_name,
    coalesce(nullif(p.team_name,''),nullif(p.display_name,''),'Player') AS team_name,
    coalesce(nullif(p.badge,''),'⚽') AS badge
   FROM public.league_members m
   LEFT JOIN public.profiles p ON p.user_id=m.user_id
   WHERE m.league_id=p_league_id AND m.status='active' AND m.role<>'visitor'
 ),
 finished AS (
   SELECT f.id AS fixture_id,f.matchweek,f.home_team,f.away_team,
    f.kickoff_at,f.prediction_cycle,r.home_score AS actual_home,r.away_score AS actual_away,
    (r.home_score=0 AND r.away_score=0) AS actual_nil
   FROM public.fixtures f JOIN public.results r ON r.fixture_id=f.id
   WHERE f.league_id=p_league_id AND f.season=v_season
    AND r.home_score IS NOT NULL AND r.away_score IS NOT NULL
 ),
 observations AS (
   SELECT f.*,m.user_id,m.display_name,m.team_name,m.badge,
    pr.fixture_id IS NOT NULL AS has_pick,pr.home_score AS predicted_home,pr.away_score AS predicted_away,
    (pr.fixture_id IS NOT NULL AND pr.home_score=0 AND pr.away_score=0) AS called_nil,
    CASE WHEN pr.fixture_id IS NOT NULL AND pr.home_score=0 AND pr.away_score=0
      THEN (public.result_points(0,0,f.actual_home,f.actual_away) * private.christmas_joker_multiplier(f.fixture_id,m.user_id,'human'))
      ELSE 0 END AS nil_pts
   FROM finished f CROSS JOIN members m
   LEFT JOIN public.predictions pr ON pr.fixture_id=f.fixture_id
     AND pr.user_id=m.user_id AND pr.prediction_cycle=f.prediction_cycle
 ),
 player_agg AS (
   SELECT o.user_id,MAX(o.display_name) AS display_name,
    MAX(o.team_name) AS team_name,MAX(o.badge) AS badge,
    count(*)::int AS completed_matches,
    count(*) FILTER (WHERE has_pick)::int AS predictions,
    count(*) FILTER (WHERE called_nil)::int AS nil_picks,
    count(*) FILTER (WHERE called_nil AND actual_nil)::int AS exact_nil,
    count(*) FILTER (WHERE called_nil AND NOT actual_nil AND actual_home=actual_away)::int AS draw_nil,
    count(*) FILTER (WHERE called_nil AND actual_home<>actual_away)::int AS lost_nil,
    coalesce(sum(nil_pts),0)::int AS nil_points,
    count(*) FILTER (WHERE actual_nil)::int AS nil_opportunities,
    count(*) FILTER (WHERE actual_nil AND has_pick AND NOT called_nil)::int AS wrong_on_nil,
    count(*) FILTER (WHERE actual_nil AND NOT has_pick)::int AS missing_on_nil,
    coalesce(round(100.0*count(*) FILTER (WHERE called_nil AND actual_nil)/
      nullif(count(*) FILTER (WHERE called_nil),0),1),0) AS exact_pct,
    coalesce(round(100.0*count(*) FILTER (WHERE called_nil AND nil_pts>0)/
      nullif(count(*) FILTER (WHERE called_nil),0),1),0) AS scoring_pct,
    coalesce(round(100.0*count(*) FILTER (WHERE called_nil)/
      nullif(count(*) FILTER (WHERE has_pick),0),1),0) AS nil_share_pct
   FROM observations o GROUP BY user_id
 ),
 clubs AS (
   SELECT f.*,t.club
   FROM finished f CROSS JOIN LATERAL (
    VALUES
     (CASE WHEN f.home_team='Nott''m Forest' THEN 'Nottingham Forest' ELSE f.home_team END),
     (CASE WHEN f.away_team='Nott''m Forest' THEN 'Nottingham Forest' ELSE f.away_team END)
   ) AS t(club)
 ),
 club_agg AS (
   SELECT c.club,
    count(DISTINCT c.fixture_id)::int AS completed_matches,
    count(DISTINCT c.fixture_id) FILTER (WHERE c.actual_nil)::int AS actual_nil,
    count(*) FILTER (WHERE o.called_nil)::int AS nil_picks,
    count(*) FILTER (WHERE o.called_nil AND c.actual_nil)::int AS exact_nil,
    coalesce(sum(o.nil_pts),0)::int AS nil_points
   FROM clubs c JOIN observations o ON o.fixture_id=c.fixture_id
   GROUP BY c.club
 ),
 nil_fixtures AS (
   SELECT f.*,
    (SELECT count(*)::int FROM observations o
      WHERE o.fixture_id=f.fixture_id AND o.called_nil) AS exact_predictors,
    (SELECT count(*)::int FROM observations o
      WHERE o.fixture_id=f.fixture_id AND o.has_pick AND o.predicted_home=o.predicted_away
       AND NOT o.called_nil) AS other_draw_predictors,
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'user_id',o.user_id,'display_name',o.display_name,'badge',o.badge
      ) ORDER BY o.display_name),'[]'::jsonb)
      FROM observations o WHERE o.fixture_id=f.fixture_id AND o.called_nil) AS exact_players
   FROM finished f WHERE f.actual_nil
 ),
 bold_calls AS (
   SELECT f.fixture_id,f.home_team,f.away_team,f.kickoff_at,f.matchweek,
     f.actual_home,f.actual_away,f.actual_nil,
     count(*) FILTER (WHERE o.called_nil)::int AS nil_picks,
     count(*) FILTER (WHERE o.called_nil AND o.nil_pts>0)::int AS scoring_nil_picks
   FROM finished f JOIN observations o ON o.fixture_id=f.fixture_id
   GROUP BY f.fixture_id,f.home_team,f.away_team,f.kickoff_at,f.matchweek,
     f.actual_home,f.actual_away,f.actual_nil
   HAVING count(*) FILTER (WHERE o.called_nil)>0
 )
 SELECT jsonb_build_object(
  'season',v_season,
  'completed_matches',(SELECT count(*)::int FROM finished),
  'player_count',(SELECT count(*)::int FROM members),
  'actual_nil_matches',(SELECT count(*)::int FROM finished WHERE actual_nil),
  'completed_predictions',(SELECT count(*)::int FROM observations WHERE has_pick),
  'nil_picks',(SELECT count(*)::int FROM observations WHERE called_nil),
  'exact_nil',(SELECT count(*)::int FROM observations WHERE called_nil AND actual_nil),
  'other_draw_nil',(SELECT count(*)::int FROM observations WHERE called_nil
    AND NOT actual_nil AND actual_home=actual_away),
  'wrong_nil',(SELECT count(*)::int FROM observations WHERE called_nil
    AND actual_home<>actual_away),
  'nil_points',(SELECT coalesce(sum(nil_pts),0)::int FROM observations),
  'players',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'user_id',p.user_id,'display_name',p.display_name,'team_name',p.team_name,'badge',p.badge,
    'completed_matches',p.completed_matches,'predictions',p.predictions,
    'nil_picks',p.nil_picks,'exact_nil',p.exact_nil,
    'draw_nil',p.draw_nil,'lost_nil',p.lost_nil,'nil_points',p.nil_points,
    'nil_opportunities',p.nil_opportunities,'wrong_on_nil',p.wrong_on_nil,
    'missing_on_nil',p.missing_on_nil,'exact_pct',p.exact_pct,
    'scoring_pct',p.scoring_pct,'nil_share_pct',p.nil_share_pct
   ) ORDER BY p.nil_points DESC,p.exact_nil DESC,p.nil_picks DESC,p.display_name)
   FROM player_agg p),'[]'::jsonb),
  'clubs',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'club',c.club,'completed_matches',c.completed_matches,'actual_nil',c.actual_nil,
    'nil_picks',c.nil_picks,'exact_nil',c.exact_nil,'nil_points',c.nil_points
   ) ORDER BY c.nil_picks DESC,c.actual_nil DESC,c.club)
   FROM club_agg c),'[]'::jsonb),
  'nil_results',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'fixture_id',f.fixture_id,'home_team',f.home_team,'away_team',f.away_team,
    'matchweek',f.matchweek,'kickoff_at',f.kickoff_at,
    'exact_predictors',f.exact_predictors,
    'other_draw_predictors',f.other_draw_predictors,
    'exact_players',f.exact_players
   ) ORDER BY f.kickoff_at DESC)
   FROM nil_fixtures f),'[]'::jsonb),
  'bold_calls',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'fixture_id',b.fixture_id,'home_team',b.home_team,'away_team',b.away_team,
    'matchweek',b.matchweek,'kickoff_at',b.kickoff_at,
    'actual_home',b.actual_home,'actual_away',b.actual_away,
    'actual_nil',b.actual_nil,'nil_picks',b.nil_picks,
    'scoring_nil_picks',b.scoring_nil_picks
   ) ORDER BY b.nil_picks DESC,b.kickoff_at DESC)
   FROM (SELECT * FROM bold_calls ORDER BY nil_picks DESC,kickoff_at DESC LIMIT 20) b),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END;
$function$;
CREATE OR REPLACE FUNCTION public.get_match_centre_context(p_league_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  v_user uuid := auth.uid();
  v_standings jsonb := '[]'::jsonb;
  v_ai_picks jsonb := '[]'::jsonb;
begin
  if v_user is null then
    raise exception 'Sign in first';
  end if;

  if not private.is_active_member(p_league_id,v_user) then
    raise exception 'Active league members only';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'entrant_type',s.entrant_type,
    'entrant_id',s.entrant_id,
    'manager_name',s.manager_name,
    'team_name',s.team_name,
    'badge',s.badge,
    'total_points',s.total_points,
    'exact_scores',s.exact_scores,
    'correct_outcomes',s.correct_outcomes,
    'completed_matches',s.completed_matches
  ) order by s.total_points desc,s.exact_scores desc,s.correct_outcomes desc,s.team_name),'[]'::jsonb)
  into v_standings
  from public.league_standings_with_ai s
  where s.league_id=p_league_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'fixture_id',f.id,
    'entrant_id',a.id::text,
    'team_name',a.team_name,
    'manager_name',a.manager_name,
    'badge',a.badge,
    'home_score',ap.home_score,
    'away_score',ap.away_score,
    'published_at',ap.published_at,'christmas_joker',private.christmas_joker_multiplier(f.id,a.id,'ai')=2
  ) order by f.kickoff_at,a.team_name),'[]'::jsonb)
  into v_ai_picks
  from public.ai_predictions ap
  join public.ai_teams a on a.id=ap.ai_team_id
  join public.fixtures f on f.id=ap.fixture_id
  where a.league_id=p_league_id
    and a.active=true
    and f.league_id=p_league_id
    and ap.eligible_for_points=true
    and ap.published_at is not null
    and ap.published_at<=f.prediction_lock_at
    and f.prediction_lock_at<=now()
    and f.kickoff_at>=now()-interval '6 hours'
    and f.kickoff_at<=now()+interval '4 hours';

  return jsonb_build_object(
    'current_user_id',v_user::text,
    'standings',v_standings,
    'ai_picks',v_ai_picks
  );
end;
$function$;