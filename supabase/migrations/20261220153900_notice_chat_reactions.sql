create or replace function private.social_react(l uuid,k text,t text,e text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); rec uuid; v_rec uuid; ok boolean; existing text; mentioned_text text;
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
 if k='notice' then select title||' '||body into mentioned_text from public.notices where league_id=l and id::text=t;
 elsif k='chat' then select message into mentioned_text from public.chat_messages where league_id=l and id::text=t;end if;
 for v_rec in select rec where rec is not null union select * from private.social_mentioned_players(l,mentioned_text) where mentioned_text is not null
 loop
 if v_rec<>u and private.social_active_player(l,v_rec) then
   insert into private.league_social_notifications(league_id,recipient_id,actor_id,kind,target_type,target_key,emoji) values(l,v_rec,u,'reaction',k,t,e)
   on conflict(league_id,recipient_id,actor_id,kind,target_type,target_key) do update set emoji=excluded.emoji,created_at=now(),read_at=null;
 end if;
 end loop;
 return jsonb_build_object('reaction',e);
end $$;
