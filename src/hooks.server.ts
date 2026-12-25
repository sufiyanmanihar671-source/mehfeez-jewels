import { createServerClient } from '@supabase/ssr';
import { env } from '$env/dynamic/public';
import { redirect, type Handle } from '@sveltejs/kit';
import type { User } from '@supabase/supabase-js';
import type { Profile } from '$lib/types';

const PLACEHOLDER_URL = 'http://127.0.0.1:54321';

export const handle: Handle = async ({ event, resolve }) => {
  // One address for Google: www.mehfeezjewels.com -> mehfeezjewels.com (permanent).
  if (event.url.hostname === 'www.mehfeezjewels.com') {
    redirect(301, `https://mehfeezjewels.com${event.url.pathname}${event.url.search}`);
  }
  // Phone keyboards capitalise the first letter ("/Admin") or add a space: send such addresses
  // to the lowercase page instead of a 404. All page addresses on the site are lowercase.
  {
    const raw = event.url.pathname;
    let clean = raw;
    try {
      clean = decodeURIComponent(raw);
    } catch {
      /* keep raw */
    }
    clean = clean.trim().replace(/\s+$/, '').toLowerCase();
    if (/^\/(admin-?panel|admin\/login)\/?$/.test(clean)) clean = '/admin';
    if (!raw.startsWith('/_app/') && !/\.[a-z0-9]+$/i.test(raw) && clean !== raw && encodeURI(clean) !== raw) {
      redirect(308, `${encodeURI(clean)}${event.url.search}`);
    }
  }
  // Cloudflare preview addresses (*.pages.dev) must never show up in Google.
  const noindexHost = event.url.hostname.endsWith('.pages.dev');

  const url = env.PUBLIC_SUPABASE_URL || PLACEHOLDER_URL;
  const key = env.PUBLIC_SUPABASE_ANON_KEY || 'not-configured';
  event.locals.configured = Boolean(env.PUBLIC_SUPABASE_URL && env.PUBLIC_SUPABASE_ANON_KEY);

  event.locals.supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => event.cookies.getAll(),
      setAll: (cookies) => {
        for (const { name, value, options } of cookies) {
          event.cookies.set(name, value, { ...options, path: '/', httpOnly: true, sameSite: 'lax' });
        }
      }
    }
  });

  event.locals.user = null;
  event.locals.profile = null;
  event.locals.canSeePrices = false;
  event.locals.isAdmin = false;

  if (event.locals.configured) {
    // Never trust the cookie alone: getClaims() checks the token's signature (ES256 keys, verified
    // locally — no extra round trip to Supabase) and expiry. Anything it cannot verify falls back
    // to getUser(), which asks Supabase Auth directly.
    let user: User | null = null;
    const claims = await event.locals.supabase.auth.getClaims().catch(() => null);
    const c = claims && !claims.error ? claims.data?.claims : null;
    if (c?.sub && c.role === 'authenticated') {
      user = { id: c.sub, email: c.email, aud: String(c.aud ?? 'authenticated'), app_metadata: c.app_metadata ?? {}, user_metadata: c.user_metadata ?? {}, created_at: '' } as User;
    } else if (event.cookies.getAll().some((k) => k.name.startsWith('sb-'))) {
      const { data } = await event.locals.supabase.auth.getUser().catch(() => ({ data: { user: null } }));
      user = data.user ?? null;
    }
    if (user) {
      const data = { user };
      event.locals.user = data.user;
      const { data: profile } = await event.locals.supabase
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle<Profile>();
      event.locals.profile = profile ?? null;
      event.locals.isAdmin = profile?.role === 'admin';
      // Approved customers see prices only while "Show prices on website" is on (Admin > Settings).
      // The database enforces the same rule (RLS on product_prices).
      let showPrices = true;
      if (profile?.role !== 'admin' && profile?.status === 'approved') {
        const { data: s } = await event.locals.supabase.from('site_settings').select('show_prices').eq('id', 1).maybeSingle();
        showPrices = s?.show_prices !== false;
      }
      event.locals.canSeePrices = profile?.role === 'admin' || (profile?.status === 'approved' && showPrices);
    }
  }

  const path = event.url.pathname;
  if (path.startsWith('/admin') && !event.locals.isAdmin) {
    if (!event.locals.user) redirect(303, `/login?next=${encodeURIComponent(path)}`);
    redirect(303, '/account');
  }
  if (path.startsWith('/account') && !event.locals.user) {
    redirect(303, `/login?next=${encodeURIComponent(path)}`);
  }

  const response = await resolve(event, {
    filterSerializedResponseHeaders: (name) => name === 'content-range' || name === 'x-supabase-api-version'
  });

  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Browser features the site never uses stay switched off; Google sign-in popups keep working.
  response.headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  response.headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  // Always HTTPS on the live site (browsers remember this for a year).
  if (event.url.protocol === 'https:' && event.url.hostname.endsWith('mehfeezjewels.com')) {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (noindexHost) response.headers.set('X-Robots-Tag', 'noindex, nofollow');

  // Pages differ per visitor (guest / pending / approved), and the Cloudflare
  // edge cache keys only on URL. So dynamic pages must never be shared-cached:
  // logged-in responses may contain prices -> no-store; guest pages -> private.
  // Static assets (/_app/immutable) are cached at the edge by _headers instead;
  // user-independent endpoints (sitemap/robots) set their own public caching.
  if (event.locals.user || path.startsWith('/admin') || path.startsWith('/account')) {
    response.headers.set('Cache-Control', 'private, no-store');
  } else if (!response.headers.has('Cache-Control')) {
    response.headers.set('Cache-Control', 'private, no-cache');
  }
  response.headers.append('Vary', 'Cookie');
  return response;
};
