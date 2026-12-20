-- Unified league social layer. Private storage; scoped public RPC wrappers.
create or replace function private.social_active_player(l uuid,u uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select u is not null and exists(select 1 from public.league_members m where m.league_id=l and m.user_id=u and m.status='active' and m.role<>'visitor')
$$;
revoke all on function private.social_active_player(uuid,uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.get_my_league_direct_inbox(p_league_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE v_uid uuid:=auth.uid();v_owner uuid;v_result jsonb;
BEGIN
 SELECT l.created_by INTO v_owner FROM public.leagues l WHERE l.id=p_league_id;
 IF v_uid IS NULL OR v_owner IS NULL OR NOT private.social_active_player(p_league_id,v_uid)
 THEN RAISE EXCEPTION 'Not an active league member'; END IF;
 WITH my_messages AS (
  SELECT m.*,
   CASE WHEN m.sender_id=v_uid THEN m.recipient_id ELSE m.sender_id END AS peer_id
  FROM private.league_direct_messages m
  WHERE m.league_id=p_league_id AND (m.sender_id=v_uid OR m.recipient_id=v_uid)
 ), latest AS (
  SELECT DISTINCT ON (peer_id) peer_id, body, created_at, sender_id, id
  FROM my_messages ORDER BY peer_id,created_at DESC,id DESC
 ), counts AS (
  SELECT peer_id,count(*) FILTER (WHERE recipient_id=v_uid AND read_at IS NULL)::int AS unread
  FROM my_messages GROUP BY peer_id
 ), active_peers AS (
  SELECT lm.user_id,coalesce(nullif(p.display_name,''),'Player') AS display_name,
    coalesce(nullif(p.team_name,''),'') AS team_name,coalesce(nullif(p.badge,''),'⚽') AS badge
  FROM public.league_members lm
  LEFT JOIN public.profiles p ON p.user_id=lm.user_id
  WHERE lm.league_id=p_league_id AND lm.status='active' AND lm.role<>'visitor'
 ), thread_rows AS (
  SELECT l.peer_id,ap.display_name,ap.team_name,ap.badge,
   l.body AS last_body,l.created_at AS last_at,l.sender_id AS last_sender_id,
   coalesce(c.unread,0) AS unread
  FROM latest l JOIN active_peers ap ON ap.user_id=l.peer_id
  LEFT JOIN counts c ON c.peer_id=l.peer_id
 )
 SELECT jsonb_build_object(
  'owner_id',v_owner,'is_owner',v_uid=v_owner,'server_now',now(),
  'unread_total',coalesce((SELECT sum(unread) FROM thread_rows),0),
  'threads',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'user_id',t.peer_id,'display_name',t.display_name,'team_name',t.team_name,
   'badge',t.badge,'last_body',t.last_body,'last_at',t.last_at,
   'last_sender_id',t.last_sender_id,'unread',t.unread
  ) ORDER BY t.last_at DESC) FROM thread_rows t),'[]'::jsonb),
  'roster',coalesce((SELECT jsonb_agg(jsonb_build_object(
    'user_id',p.user_id,'display_name',p.display_name,'team_name',p.team_name,'badge',p.badge
   ) ORDER BY p.display_name) FROM active_peers p WHERE p.user_id<>v_uid),'[]'::jsonb)
 ) INTO v_result;
 RETURN v_result;
END $function$
;

CREATE OR REPLACE FUNCTION public.get_my_league_direct_thread(p_league_id uuid, p_other_user_id uuid, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE v_uid uuid:=auth.uid();v_owner uuid;v_result jsonb;
BEGIN
 SELECT created_by INTO v_owner FROM public.leagues WHERE id=p_league_id;
 IF v_uid IS NULL OR v_owner IS NULL OR v_uid=p_other_user_id
  OR NOT private.social_active_player(p_league_id,v_uid)
  OR NOT private.social_active_player(p_league_id,p_other_user_id)
 THEN RAISE EXCEPTION 'Thread not accessible'; END IF;
 SELECT jsonb_build_object(
  'peer_id',p_other_user_id,
  'peer_name',coalesce((SELECT NULLIF(display_name,'') FROM public.profiles WHERE user_id=p_other_user_id),'Player'),
  'messages',coalesce(jsonb_agg(jsonb_build_object(
     'id',m.id,'mine',m.sender_id=v_uid,'body',m.body,
     'created_at',m.created_at,'read_at',m.read_at
  ) ORDER BY m.created_at,m.id),'[]'::jsonb)
 ) INTO v_result
 FROM (
  SELECT * FROM private.league_direct_messages m
  WHERE m.league_id=p_league_id AND
   ((m.sender_id=v_uid AND m.recipient_id=p_other_user_id)
    OR(m.sender_id=p_other_user_id AND m.recipient_id=v_uid))
  ORDER BY m.created_at DESC,m.id DESC
  LIMIT greatest(1,least(coalesce(p_limit,100),200))
 ) m;
 RETURN v_result;
END $function$
;

CREATE OR REPLACE FUNCTION public.mark_my_league_direct_thread_read(p_league_id uuid, p_other_user_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE v_uid uuid:=auth.uid();v_owner uuid;v_count integer;
BEGIN
 SELECT created_by INTO v_owner FROM public.leagues WHERE id=p_league_id;
 IF v_uid IS NULL OR v_owner IS NULL OR v_uid=p_other_user_id
  OR NOT private.social_active_player(p_league_id,v_uid)
  OR NOT private.social_active_player(p_league_id,p_other_user_id)
 THEN RAISE EXCEPTION 'Thread not accessible'; END IF;
 UPDATE private.league_direct_messages
 SET read_at=now() WHERE league_id=p_league_id AND recipient_id=v_uid
 AND sender_id=p_other_user_id AND read_at IS NULL;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN v_count;
END $function$
;

CREATE OR REPLACE FUNCTION public.send_league_direct_message(p_league_id uuid, p_recipient_user_id uuid, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE v_sender uuid:=auth.uid();v_owner uuid;v_text text:=btrim(coalesce(p_body,''));v_id uuid;
BEGIN
 IF v_sender IS NULL THEN RAISE EXCEPTION 'Sign in to send messages'; END IF;
 SELECT l.created_by INTO v_owner FROM public.leagues l WHERE l.id=p_league_id;
 IF v_owner IS NULL OR v_sender=p_recipient_user_id
   OR NOT private.social_active_player(p_league_id,v_sender)
   OR NOT private.social_active_player(p_league_id,p_recipient_user_id)
 THEN RAISE EXCEPTION 'Private messages are only between active league players'; END IF;
 IF length(v_text)<1 OR length(v_text)>1500 THEN RAISE EXCEPTION 'Message must be 1–1500 characters'; END IF;
 INSERT INTO private.league_direct_messages(league_id,sender_id,recipient_id,body)
 VALUES (p_league_id,v_sender,p_recipient_user_id,v_text)
 RETURNING id INTO v_id;
 RETURN jsonb_build_object('ok',true,'message_id',v_id);
END $function$
;

create table if not exists private.league_social_notifications (
 id uuid primary key default gen_random_uuid(),
 league_id uuid not null references public.leagues(id) on delete cascade,
 recipient_id uuid not null, actor_id uuid,
 kind text not null check(kind in ('mention','reaction')),
 target_type text not null, target_key text not null,
 emoji text, created_at timestamptz not null default now(), read_at timestamptz,
 unique(league_id,recipient_id,actor_id,kind,target_type,target_key)
);
create index if not exists league_social_notifications_recipient_idx on private.league_social_notifications(league_id,recipient_id,created_at desc);
alter table private.league_social_notifications enable row level security;
revoke all on private.league_social_notifications from public,anon,authenticated;
create table if not exists private.league_social_reactions (
 league_id uuid not null references public.leagues(id) on delete cascade,
 target_type text not null, target_key text not null, user_id uuid not null,
 emoji text not null check(emoji in ('👍','👏','😂','😭','🔥')),
 updated_at timestamptz not null default now(),
 primary key(league_id,target_type,target_key,user_id)
);
alter table private.league_social_reactions enable row level security;
revoke all on private.league_social_reactions from public,anon,authenticated;

-- Match whole normalized names, not substrings. A first name alone only matches
-- when it identifies exactly one active player in the league.
create or replace function private.social_mentioned_players(l uuid, message text)
returns setof uuid language sql stable security invoker set search_path='' as $$
 with names as (
   select m.user_id,
   btrim(regexp_replace(lower(coalesce(p.display_name,'')),'[^[:alnum:]]+',' ','g')) as name,
   btrim(regexp_replace(lower(coalesce(p.team_name,'')),'[^[:alnum:]]+',' ','g')) as team
   from public.league_members m join public.profiles p on p.user_id=m.user_id
   where m.league_id=l and m.status='active' and m.role<>'visitor'
 ), aliases as (
   select user_id,name as alias from names union
   select user_id,team from names union
   select user_id,split_part(name,' ',1) from names
 ), unique_alias as (
   select alias,(array_agg(user_id order by user_id))[1] as uid
   from aliases where length(alias)>=3 group by alias having count(distinct user_id)=1
 )
 select distinct uid from unique_alias
 where strpos(' '||regexp_replace(lower(coalesce(message,'')),'[^[:alnum:]]+',' ','g')||' ',' '||alias||' ')>0
$$;
revoke all on function private.social_mentioned_players(uuid,text) from public,anon,authenticated;

create or replace function private.social_message_mentions() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_title text; v_body text; v_actor uuid; v_kind text; v_recipient uuid;
begin
 if TG_TABLE_NAME='home_messages' then
   if new.recipient_user_id is not null or new.archived_at is not null or new.active_from>now() then return new; end if;
   if TG_OP='UPDATE' and new.title is not distinct from old.title and new.body is not distinct from old.body then return new; end if;
   v_title:=new.title;v_body:=new.body;v_actor:=new.created_by;v_kind:='home_message';
 elsif TG_TABLE_NAME='notices' then
   if new.active_from>now() or (new.active_until is not null and new.active_until<=now()) then return new; end if;
   if TG_OP='UPDATE' and new.title is not distinct from old.title and new.body is not distinct from old.body then return new; end if;
   v_title:=new.title;v_body:=new.body;v_actor:=new.created_by;v_kind:='notice';
 else
   if new.deleted_at is not null then return new; end if;
   v_title:='';v_body:=new.message;v_actor:=new.user_id;v_kind:='chat';
 end if;
 -- Automated announcements may not have an author; use the league owner
 -- for attribution only (not for authorization).
 if v_actor is null then select created_by into v_actor from public.leagues where id=new.league_id; end if;
 for v_recipient in select * from private.social_mentioned_players(new.league_id,v_title||' '||v_body)
 loop
   if v_recipient is distinct from v_actor then
     insert into private.league_social_notifications(league_id,recipient_id,actor_id,kind,target_type,target_key)
     values(new.league_id,v_recipient,v_actor,'mention',v_kind,new.id::text)
     on conflict do nothing;
   end if;
 end loop;
 return new;
end $$;
revoke all on function private.social_message_mentions() from public,anon,authenticated;
create trigger social_home_mentions after insert or update of title,body on private.home_messages for each row execute function private.social_message_mentions();
create trigger social_notice_mentions after insert or update of title,body on public.notices for each row execute function private.social_message_mentions();
create trigger social_chat_mentions after insert on public.chat_messages for each row execute function private.social_message_mentions();

create or replace function private.social_home_reaction_notice() returns trigger
language plpgsql security definer set search_path='' as $$
declare m private.home_messages%rowtype; v_actor uuid; v_recipient uuid; v_emoji text;
begin
 if TG_OP='DELETE' then
   select * into m from private.home_messages where id=old.message_id;v_actor:=old.user_id;
 else
   select * into m from private.home_messages where id=new.message_id;v_actor:=new.user_id;v_emoji:=new.reaction;
   if TG_OP='UPDATE' and new.reaction=old.reaction then return new; end if;
 end if;
 if m.id is null or m.archived_at is not null then return null; end if;
 if TG_OP='DELETE' then
   delete from private.league_social_notifications where league_id=m.league_id and actor_id=v_actor and kind='reaction' and target_type='home_message' and target_key=m.id::text;
   return old;
 end if;
 for v_recipient in
   select m.created_by where m.created_by is not null
   union select m.recipient_user_id where m.recipient_user_id is not null
   union select * from private.social_mentioned_players(m.league_id,m.title||' '||m.body) where m.recipient_user_id is null
 loop
   if v_recipient<>v_actor and private.social_active_player(m.league_id,v_recipient) then
     insert into private.league_social_notifications(league_id,recipient_id,actor_id,kind,target_type,target_key,emoji)
     values(m.league_id,v_recipient,v_actor,'reaction','home_message',m.id::text,v_emoji)
     on conflict(league_id,recipient_id,actor_id,kind,target_type,target_key) do update
     set emoji=excluded.emoji,created_at=now(),read_at=null;
   end if;
 end loop;
 return new;
end $$;
revoke all on function private.social_home_reaction_notice() from public,anon,authenticated;
create trigger social_home_reaction_alert after insert or update of reaction or delete on private.home_message_reactions for each row execute function private.social_home_reaction_notice();

-- Validate every reaction target before reading or writing. A human team ID
-- belongs to the league; a fixture-specific prediction must be publicly revealed.
create or replace function private.social_target(l uuid,k text,t text,u uuid)
returns table(valid boolean,recipient uuid) language plpgsql stable security invoker set search_path='' as $$
declare v_recipient uuid; v_id text; v_fixture text; v_type text; ok boolean:=false;
begin
 if k='stats' or k='prediction' then
   v_id:=split_part(t,':',1);v_fixture:=split_part(t,':',2);
   select s.entrant_type into v_type from public.league_standings_with_ai s where s.league_id=l and s.entrant_id=v_id;
   ok:=v_type is not null and ((k='stats' and t=v_id) or (k='prediction' and t=v_id||':'||v_fixture and exists(
     select 1 from public.fixtures f where f.league_id=l and f.id::text=v_fixture and f.prediction_lock_at<=now()
     and not exists(select 1 from private.prediction_deadline_overrides o where o.fixture_id=f.id and o.user_id=u and o.used_at is null and now()<least(o.valid_until,f.kickoff_at))
     and ((v_type='human' and exists(select 1 from public.predictions p where p.fixture_id=f.id and p.user_id::text=v_id))
       or (v_type='ai' and exists(select 1 from public.ai_predictions p where p.fixture_id=f.id and p.ai_team_id::text=v_id and p.eligible_for_points and p.published_at<=f.prediction_lock_at)))
   )));
   if ok and v_type='human' then v_recipient:=v_id::uuid;end if;
 elsif k='fixture' then
   select exists(select 1 from public.fixtures f where f.league_id=l and f.id::text=t and f.kickoff_at<=now()) into ok;
 elsif k='notice' then
   select true,n.created_by into ok,v_recipient from public.notices n where n.id::text=t and n.league_id=l and n.active_from<=now() and (n.active_until is null or n.active_until>now());
 elsif k='chat' then
   select true,c.user_id into ok,v_recipient from public.chat_messages c where c.id::text=t and c.league_id=l and c.deleted_at is null;
 elsif k='dm' then
   select true,m.sender_id into ok,v_recipient from private.league_direct_messages m where m.league_id=l and m.id::text=t and u in (m.sender_id,m.recipient_id);
 end if;
 return query select coalesce(ok,false),v_recipient;
end $$;
revoke all on function private.social_target(uuid,text,text,uuid) from public,anon,authenticated;

create or replace function private.social_react(l uuid,k text,t text,e text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec uuid; ok boolean; existing text;
begin
 if not private.social_active_player(l,u) then raise exception 'Active league players only';end if;
 if e is null or e not in ('👍','👏','😂','😭','🔥') then raise exception 'Unsupported reaction';end if;
 select valid,recipient into ok,rec from private.social_target(l,k,t,u);
 if not ok or (k='dm' and u=rec) then raise exception 'Reaction target unavailable';end if;
 select emoji into existing from private.league_social_reactions where league_id=l and target_type=k and target_key=t and user_id=u;
 if existing=e then
   delete from private.league_social_reactions where league_id=l and target_type=k and target_key=t and user_id=u;
   delete from private.league_social_notifications where league_id=l and actor_id=u and kind='reaction' and target_type=k and target_key=t;
   return jsonb_build_object('reaction',null);
 end if;
 insert into private.league_social_reactions values(l,k,t,u,e,now()) on conflict(league_id,target_type,target_key,user_id) do update set emoji=excluded.emoji,updated_at=now();
 if rec is not null and rec<>u and private.social_active_player(l,rec) then
   insert into private.league_social_notifications(league_id,recipient_id,actor_id,kind,target_type,target_key,emoji) values(l,rec,u,'reaction',k,t,e)
   on conflict(league_id,recipient_id,actor_id,kind,target_type,target_key) do update set emoji=excluded.emoji,created_at=now(),read_at=null;
 end if;
 return jsonb_build_object('reaction',e);
end $$;
create or replace function public.social_react(l uuid,k text,t text,e text) returns jsonb
language sql security invoker set search_path='' as $$select private.social_react(l,k,t,e)$$;

create or replace function private.social_get_reactions(l uuid,targets jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if not private.social_active_player(l,u) then raise exception 'Active league players only';end if;
 if jsonb_typeof(targets)<>'array' or jsonb_array_length(targets)>150 then raise exception 'Invalid reaction targets';end if;
 select coalesce(jsonb_agg(jsonb_build_object('kind',q.k,'key',q.t,'mine',r.mine,'counts',r.counts,'can_react',q.k<>'dm' or v.recipient<>u)),'[]'::jsonb)
 into result
 from (select distinct x->>'kind' as k,x->>'key' as t from jsonb_array_elements(targets) x) q
 cross join lateral private.social_target(l,q.k,q.t,u) v
 cross join lateral (
   select (select emoji from private.league_social_reactions a where a.league_id=l and a.target_type=q.k and a.target_key=q.t and a.user_id=u) as mine,
   coalesce((select jsonb_object_agg(z.emoji,z.n) from (select a.emoji,count(*) n from private.league_social_reactions a where a.league_id=l and a.target_type=q.k and a.target_key=q.t group by a.emoji) z),'{}'::jsonb) as counts
 ) r where v.valid;
 return result;
end $$;
create or replace function public.social_get_reactions(l uuid,targets jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$select private.social_get_reactions(l,targets)$$;

create or replace function private.social_notifications(l uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb;
begin
 if not private.social_active_player(l,u) then raise exception 'Active league players only';end if;
 with events as (
   select n.id::text,n.actor_id,n.kind,n.target_type,n.target_key,n.emoji,n.created_at,n.read_at
   from private.league_social_notifications n
   where n.league_id=l and n.recipient_id=u
   and (case n.target_type
      when 'home_message' then exists(select 1 from private.home_messages m where m.id::text=n.target_key and m.league_id=l and m.archived_at is null and (m.recipient_user_id is null or m.recipient_user_id=u) and m.active_from<=now() and (m.active_until is null or m.active_until>now() or m.source_type in ('owner_generator','daily_recap')))
      when 'notice' then exists(select 1 from public.notices m where m.id::text=n.target_key and m.league_id=l and m.active_from<=now() and (m.active_until is null or m.active_until>now()))
      when 'chat' then exists(select 1 from public.chat_messages m where m.id::text=n.target_key and m.league_id=l and m.deleted_at is null)
      else true end)
   union all
   select 'dm:'||m.id::text,m.sender_id,'message','dm',m.sender_id::text,null,m.created_at,m.read_at
   from private.league_direct_messages m where m.league_id=l and m.recipient_id=u and m.read_at is null
   and private.social_active_player(l,m.sender_id)
 ), recent as (select * from events order by (read_at is null) desc,created_at desc limit 60)
 select jsonb_build_object('unread',(select count(*) from events where read_at is null),'items',
   coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'actor',coalesce(p.display_name,'League'),'kind',x.kind,'target_type',x.target_type,'target_key',x.target_key,'emoji',x.emoji,'created_at',x.created_at,'read',x.read_at is not null) order by (x.read_at is null) desc,x.created_at desc)
    from recent x left join public.profiles p on p.user_id=x.actor_id),'[]'::jsonb)) into result;
 return result;
end $$;
create or replace function public.social_notifications(l uuid) returns jsonb
language sql stable security invoker set search_path='' as $$select private.social_notifications(l)$$;
create or replace function private.social_read_notification(l uuid,n text) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if not private.social_active_player(l,u) then raise exception 'Active league players only';end if;
 update private.league_social_notifications set read_at=now() where league_id=l and recipient_id=u and read_at is null and (n='all' or id::text=n);
end $$;
create or replace function public.social_read_notification(l uuid,n text) returns void
language sql security invoker set search_path='' as $$select private.social_read_notification(l,n)$$;
-- Direct message reactions open the sender's conversation rather than expose message contents.
create or replace function private.social_dm_peer(l uuid,t text) returns uuid
language sql stable security definer set search_path='' as $$
 select case when m.sender_id=auth.uid() then m.recipient_id else m.sender_id end
 from private.league_direct_messages m where m.league_id=l and m.id::text=t and auth.uid() in (m.sender_id,m.recipient_id)
 and private.social_active_player(l,auth.uid())
$$;
create or replace function public.social_dm_peer(l uuid,t text) returns uuid
language sql stable security invoker set search_path='' as $$select private.social_dm_peer(l,t)$$;
do $$
declare sig text; schema_name text;
begin
 foreach sig in array array['social_react(uuid,text,text,text)','social_get_reactions(uuid,jsonb)','social_notifications(uuid)','social_read_notification(uuid,text)','social_dm_peer(uuid,text)']
 loop
  foreach schema_name in array array['private','public'] loop
   execute 'revoke all on function '||schema_name||'.'||sig||' from public,anon';
   execute 'grant execute on function '||schema_name||'.'||sig||' to authenticated';
  end loop;
 end loop;
end $$;
