// Single Supabase client for all league modules. Keep the same auth storage key.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
// Deduplicate frequent context reads only; no scores, predictions or mutations are cached.
const contextReads=new Map(),contextInflight=new Map();let contextEpoch=0;
async function leagueFetch(input,init={}){
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
 const method=(init.method||input?.method||'GET').toUpperCase(),path=url.pathname;
 if(method!=='GET'&&/\/rest\/v1\/(league_members|leagues|rpc\/accept_(?:league|visitor)_invite)(?:$|\/)/.test(path)){contextEpoch++;contextReads.clear();contextInflight.clear()}
 if(method!=='GET'||!/^\/rest\/v1\/(league_members|leagues)$/.test(path)||init.signal)return fetch(input,init);
 const h=new Headers(init.headers||input?.headers||{}),token=h.get('authorization');if(!token)return fetch(input,init);
 const key=[url.href,token,h.get('accept'),h.get('accept-profile'),h.get('range'),h.get('prefer')].join('|'),now=Date.now(),cached=contextReads.get(key);
 if(cached&&now-cached.at<30000)return cached.response.clone();
 if(contextInflight.has(key))return (await contextInflight.get(key)).clone();
 const epoch=contextEpoch;const pending=fetch(input,init).then(r=>{if(r.ok&&epoch===contextEpoch){contextReads.set(key,{at:Date.now(),response:r.clone()});if(contextReads.size>64)contextReads.delete(contextReads.keys().next().value)}return r}).finally(()=>{if(contextInflight.get(key)===pending)contextInflight.delete(key)});
 contextInflight.set(key,pending);return(await pending).clone();
}
export const plpSupabase = window.plpSupabase || (window.plpSupabase = createClient('https://jzrbaeyvwagrwukntjbk.supabase.co', 'sb_publishable_OVczf1AxPQfYdwynkVlwaQ_9fdB9ij8', {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},global:{fetch:leagueFetch}}));
