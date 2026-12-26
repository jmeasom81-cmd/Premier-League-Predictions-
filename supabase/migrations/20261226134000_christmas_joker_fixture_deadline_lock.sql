LOCK TABLE public.predictions, public.ai_predictions, private.christmas_jokers IN SHARE ROW EXCLUSIVE MODE;
CREATE OR REPLACE FUNCTION private.select_christmas_joker(p_fixture_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid:=auth.uid(); f public.fixtures%ROWTYPE; t timestamptz; selected uuid; deadline timestamptz;
BEGIN
 SELECT * INTO f FROM public.fixtures WHERE id=p_fixture_id;
 IF u IS NULL OR f.id IS NULL OR NOT private.is_competitor(f.league_id,u) THEN RAISE EXCEPTION 'Active contestants only'; END IF;
 PERFORM 1 FROM public.predictions p WHERE p.fixture_id=f.id AND p.user_id=u AND p.prediction_cycle=f.prediction_cycle AND p.home_score IS NOT NULL AND p.away_score IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Save your prediction first'; END IF;
 SELECT * INTO f FROM public.fixtures WHERE id=p_fixture_id;
 t:=clock_timestamp(); deadline:=least(f.prediction_lock_at,f.kickoff_at-interval '15 minutes');
 IF EXISTS (SELECT 1 FROM private.christmas_jokers j JOIN public.fixtures old_f ON old_f.id=j.fixture_id WHERE j.league_id=f.league_id AND j.entrant_kind='human' AND j.entrant_id=u AND (t>=least(j.lock_at,old_f.prediction_lock_at,old_f.kickoff_at-interval '15 minutes') OR old_f.status<>'scheduled')) THEN RAISE EXCEPTION 'Your Christmas Joker is already locked'; END IF;
 IF NOT private.christmas_joker_eligible(f) OR f.status<>'scheduled' OR t>=deadline OR t<f.prediction_open_at THEN RAISE EXCEPTION 'This fixture is not open for the Christmas Joker'; END IF;
 INSERT INTO private.christmas_jokers AS j(league_id,entrant_kind,entrant_id,fixture_id,prediction_cycle,selected_at,lock_at)
 VALUES(f.league_id,'human',u,f.id,f.prediction_cycle,t,deadline)
 ON CONFLICT(league_id,entrant_kind,entrant_id) DO UPDATE SET fixture_id=excluded.fixture_id,prediction_cycle=excluded.prediction_cycle,selected_at=excluded.selected_at,lock_at=excluded.lock_at
 WHERE clock_timestamp()<j.lock_at AND clock_timestamp()<excluded.lock_at AND EXISTS (SELECT 1 FROM public.fixtures old_f WHERE old_f.id=j.fixture_id AND old_f.status='scheduled' AND clock_timestamp()<least(old_f.prediction_lock_at,old_f.kickoff_at-interval '15 minutes'))
 RETURNING fixture_id INTO selected;
 IF selected IS NULL THEN RAISE EXCEPTION 'Your Christmas Joker is already locked'; END IF;
 RETURN selected;
END $$;
CREATE OR REPLACE FUNCTION private.get_christmas_joker(p_league_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid:=auth.uid(); j private.christmas_jokers%ROWTYPE;
BEGIN
 IF u IS NULL OR NOT private.is_competitor(p_league_id,u) THEN RAISE EXCEPTION 'Active contestants only'; END IF;
 SELECT * INTO j FROM private.christmas_jokers WHERE league_id=p_league_id AND entrant_kind='human' AND entrant_id=u;
 RETURN jsonb_build_object('selected_fixture_id',j.fixture_id,'locked',coalesce((SELECT now()>=least(j.lock_at,f.prediction_lock_at,f.kickoff_at-interval '15 minutes') OR f.status<>'scheduled' FROM public.fixtures f WHERE f.id=j.fixture_id),false),
 'selected_fixture_name',(SELECT f.home_team||' v '||f.away_team FROM public.fixtures f WHERE f.id=j.fixture_id),
 'statuses',coalesce((SELECT jsonb_agg(jsonb_build_object('user_id',m.user_id,'selected',s.fixture_id IS NOT NULL,'revealed_fixture_id',CASE WHEN now()>=s.lock_at THEN s.fixture_id ELSE NULL END))
 FROM public.league_members m LEFT JOIN private.christmas_jokers s ON s.league_id=m.league_id AND s.entrant_kind='human' AND s.entrant_id=m.user_id
 WHERE m.league_id=p_league_id AND m.status='active' AND m.role<>'visitor'),'[]'::jsonb));
END $$;
CREATE OR REPLACE FUNCTION private.guard_christmas_joker_prediction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.fixture_id=OLD.fixture_id AND NEW.user_id=OLD.user_id AND NEW.prediction_cycle=OLD.prediction_cycle AND NEW.home_score IS NOT DISTINCT FROM OLD.home_score AND NEW.away_score IS NOT DISTINCT FROM OLD.away_score THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM private.christmas_jokers j JOIN public.fixtures f ON f.id=j.fixture_id WHERE j.entrant_kind='human' AND j.entrant_id=OLD.user_id AND j.fixture_id=OLD.fixture_id AND j.prediction_cycle=OLD.prediction_cycle AND (clock_timestamp()>=least(j.lock_at,f.prediction_lock_at,f.kickoff_at-interval '15 minutes') OR f.status<>'scheduled')) THEN RAISE EXCEPTION 'Your Christmas Joker prediction is locked and cannot be changed'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION private.guard_christmas_joker_ai_prediction()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF TG_OP='UPDATE' AND NEW.fixture_id=OLD.fixture_id AND NEW.ai_team_id=OLD.ai_team_id AND NEW.home_score IS NOT DISTINCT FROM OLD.home_score AND NEW.away_score IS NOT DISTINCT FROM OLD.away_score AND NEW.eligible_for_points IS NOT DISTINCT FROM OLD.eligible_for_points AND NEW.is_retrospective IS NOT DISTINCT FROM OLD.is_retrospective AND NEW.published_at IS NOT DISTINCT FROM OLD.published_at THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM private.christmas_jokers j JOIN public.fixtures f ON f.id=j.fixture_id WHERE j.entrant_kind='ai' AND j.entrant_id=OLD.ai_team_id AND j.fixture_id=OLD.fixture_id AND (clock_timestamp()>=least(j.lock_at,f.prediction_lock_at,f.kickoff_at-interval '15 minutes') OR f.status<>'scheduled')) THEN RAISE EXCEPTION 'Christmas Joker AI prediction is locked'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;