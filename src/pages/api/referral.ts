/**
 * src/pages/api/referral.ts
 * -------------------------
 * Proxies referral link verification with Boss's ChatGPT Sandbox.
 */

import type { APIRoute } from 'astro';
import { BOSS_UPSTREAM_ORIGIN } from '@/lib/boss-sync';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  try {
    const res = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/referral${url.search}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.text();
      return new Response(data, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  } catch {
    // Fallback
  }

  return new Response(JSON.stringify({ source: 'platform' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};
