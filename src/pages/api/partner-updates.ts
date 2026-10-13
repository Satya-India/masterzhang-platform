/**
 * src/pages/api/partner-updates.ts
 * --------------------------------
 * Proxies partner updates (GET / POST) with Boss's ChatGPT Sandbox.
 */

import type { APIRoute } from 'astro';
import { BOSS_UPSTREAM_ORIGIN } from '@/lib/boss-sync';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  try {
    const res = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/partner-updates${url.search}`, {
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

  return new Response(JSON.stringify({ updates: [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async ({ request }) => {
  try {
    const bodyText = await request.text();
    const res = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/partner-updates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyText,
    });
    if (res.ok) {
      const data = await res.text();
      return new Response(data, {
        status: res.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  } catch {
    // Fallback
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 201,
    headers: { 'Content-Type': 'application/json' },
  });
};
