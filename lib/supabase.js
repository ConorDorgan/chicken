'use client';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let client;
export function supabase() {
  if (!client) {
    if (!url || !key) throw new Error('Supabase environment variables are missing');
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  }
  return client;
}

// Every device gets an anonymous Supabase session; codes and the admin password
// then attach roles to it on the server.
// The session is checked on every call: a phone left open for hours can lose it (the token
// expires and the background refresh fails), and calls would then go out signed out.
let pending;
export function ensureSession() {
  if (!pending) {
    pending = (async () => {
      const sb = supabase();
      const { data } = await sb.auth.getSession();
      const s = data.session;
      // still valid for at least another minute
      if (s && (!s.expires_at || s.expires_at * 1000 > Date.now() + 60000)) return s;
      // expired: renew it, which keeps the same identity (and so the same team or chicken role)
      if (s) {
        const { data: renewed } = await sb.auth.refreshSession();
        if (renewed?.session) return renewed.session;
      }
      // nothing to renew: start a fresh anonymous session
      const { data: signed, error } = await sb.auth.signInAnonymously();
      if (error) {
        throw new Error(
          error.message.includes('Anonymous')
            ? 'Anonymous sign-ins are turned off in Supabase (Authentication → Sign In / Providers).'
            : error.message
        );
      }
      return signed.session;
    })().finally(() => {
      pending = null;
    });
  }
  return pending;
}

const signedOutError = (e) =>
  e && (e.code === '42501' || e.code === 'PGRST301' || e.code === 'PGRST303' || /permission denied|JWT/i.test(e.message || ''));

// Call an RPC and throw a readable error. If the call was refused because this phone's
// sign-in had lapsed, renew it and try once more.
export async function rpc(fn, args = {}) {
  await ensureSession();
  let { data, error } = await supabase().rpc(fn, args);
  if (signedOutError(error)) {
    await supabase().auth.refreshSession().catch(() => {});
    await ensureSession();
    ({ data, error } = await supabase().rpc(fn, args));
  }
  if (error) {
    if (signedOutError(error)) throw new Error('Your phone lost its connection to the game. Reload the page and try again.');
    throw new Error(error.message);
  }
  return data;
}

export async function select(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}
