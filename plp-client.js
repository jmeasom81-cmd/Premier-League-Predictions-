// Single Supabase client for all league modules. Keep the same auth storage key.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
export const plpSupabase = window.plpSupabase || (window.plpSupabase = createClient('https://jzrbaeyvwagrwukntjbk.supabase.co', 'sb_publishable_OVczf1AxPQfYdwynkVlwaQ_9fdB9ij8', {auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}));
