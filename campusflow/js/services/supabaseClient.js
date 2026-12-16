// Single Supabase client. supabase-js is vendored (vendor/) and exposes window.supabase.
import { ENV } from '../config/env.js';

export const isConfigured = Boolean(ENV.SUPABASE_URL && ENV.SUPABASE_PUBLISHABLE_KEY) && !/YOUR-PROJECT/i.test(ENV.SUPABASE_URL);

// "Remember me": persistent (localStorage) vs. tab-lifetime (sessionStorage) session storage.
const REMEMBER_KEY = 'cf.remember';
const backing = () => (localStorage.getItem(REMEMBER_KEY) === '0' ? sessionStorage : localStorage);
export const setRemember = (remember) => {
  const old = backing();
  localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0');
  const next = backing();
  if (old !== next) for (const k of Object.keys(old)) if (k.startsWith('sb-')) { next.setItem(k, old.getItem(k)); old.removeItem(k); }
};
const storage = { getItem: (k) => backing().getItem(k), setItem: (k, v) => backing().setItem(k, v), removeItem: (k) => backing().removeItem(k) };

export const supabase = isConfigured && window.supabase
  ? window.supabase.createClient(ENV.SUPABASE_URL, ENV.SUPABASE_PUBLISHABLE_KEY,
      { auth: { storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' } })
  : null;
